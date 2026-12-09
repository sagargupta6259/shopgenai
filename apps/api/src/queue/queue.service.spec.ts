import { QueueService } from './queue.service';

describe('QueueService (BullMQ + Redis infrastructure)', () => {
  const originalRedisUrl = process.env.REDIS_URL;

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = originalRedisUrl;
    }
    jest.restoreAllMocks();
  });

  it('sanitizes idempotency keys into BullMQ v5-safe jobIds without colons', () => {
    const service = new QueueService();
    const sanitized = service.sanitizeJobId('recovery:org-1:inv-99/cycle:2026-12-09');
    expect(sanitized).toBe('recovery__org-1__inv-99__cycle__2026-12-09');
    expect(sanitized.includes(':')).toBe(false);
  });

  it('returns QUEUE_UNAVAILABLE safely when REDIS_URL is not configured', async () => {
    delete process.env.REDIS_URL;
    const service = new QueueService();

    const res = await service.enqueueIdempotent({
      queueName: 'payment-recovery',
      jobName: 'dispatch-overdue-reminder',
      idempotencyKey: 'key-1',
      data: { organizationId: 'org-1' },
    });

    expect(res.queued).toBe(false);
    expect(res.queueAvailable).toBe(false);
    expect(res.state).toBe('QUEUE_UNAVAILABLE');
  });

  it('enqueues with exponential backoff and deduplicates active/waiting idempotency keys', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    const service = new QueueService();

    const addMock = jest.fn().mockResolvedValue({
      id: 'recovery__org-1__inv-1__c1',
      getState: jest.fn().mockResolvedValue('waiting'),
    });
    const getJobMock = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'recovery__org-1__inv-1__c1',
        getState: jest.fn().mockResolvedValue('waiting'),
      });

    jest.spyOn(service, 'getQueue').mockReturnValue({
      add: addMock,
      getJob: getJobMock,
    } as any);

    const first = await service.enqueueIdempotent({
      queueName: 'payment-recovery',
      jobName: 'dispatch-overdue-reminder',
      idempotencyKey: 'recovery:org-1:inv-1:c1',
      attempts: 4,
      backoffDelayMs: 2000,
      delayMs: 5000,
      data: { organizationId: 'org-1', invoiceId: 'inv-1' },
    });

    expect(first.queued).toBe(true);
    expect(first.deduplicated).toBe(false);
    expect(addMock).toHaveBeenCalledWith(
      'dispatch-overdue-reminder',
      { organizationId: 'org-1', invoiceId: 'inv-1' },
      expect.objectContaining({
        jobId: 'recovery__org-1__inv-1__c1',
        attempts: 4,
        backoff: { type: 'exponential', delay: 2000 },
        delay: 5000,
      }),
    );

    const second = await service.enqueueIdempotent({
      queueName: 'payment-recovery',
      jobName: 'dispatch-overdue-reminder',
      idempotencyKey: 'recovery:org-1:inv-1:c1',
      data: { organizationId: 'org-1', invoiceId: 'inv-1' },
    });

    expect(second.queued).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(addMock).toHaveBeenCalledTimes(1);
  });

  it('removes a previously failed job before re-enqueueing the same idempotency key', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    const service = new QueueService();

    const removeFailedMock = jest.fn().mockResolvedValue(undefined);
    const addMock = jest.fn().mockResolvedValue({
      id: 'job-retry',
      getState: jest.fn().mockResolvedValue('waiting'),
    });

    jest.spyOn(service, 'getQueue').mockReturnValue({
      getJob: jest.fn().mockResolvedValue({
        id: 'job-retry',
        getState: jest.fn().mockResolvedValue('failed'),
        remove: removeFailedMock,
      }),
      add: addMock,
    } as any);

    const res = await service.enqueueIdempotent({
      queueName: 'payment-recovery',
      jobName: 'dispatch-overdue-reminder',
      idempotencyKey: 'job-retry',
      data: { organizationId: 'org-1' },
    });

    expect(removeFailedMock).toHaveBeenCalledTimes(1);
    expect(res.queued).toBe(true);
    expect(res.deduplicated).toBe(false);
  });

  it('filters queue snapshots strictly to the requesting organizationId', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    const service = new QueueService();

    jest.spyOn(service, 'pingRedis').mockResolvedValue(true);
    jest.spyOn(service, 'getQueue').mockReturnValue({
      getJobs: jest.fn().mockResolvedValue([
        {
          id: 'job-org-a',
          name: 'dispatch-overdue-reminder',
          timestamp: Date.now(),
          delay: 0,
          attemptsMade: 0,
          opts: { attempts: 4 },
          data: { organizationId: 'org-a', invoiceId: 'inv-a', invoiceNumber: 'INV-A1' },
          getState: jest.fn().mockResolvedValue('waiting'),
        },
        {
          id: 'job-org-b',
          name: 'dispatch-overdue-reminder',
          timestamp: Date.now(),
          delay: 0,
          attemptsMade: 1,
          failedReason: 'Network error',
          opts: { attempts: 4 },
          data: { organizationId: 'org-b', invoiceId: 'inv-b', invoiceNumber: 'INV-B1' },
          getState: jest.fn().mockResolvedValue('failed'),
        },
      ]),
    } as any);

    const snapshotA = await service.getTenantQueueSnapshot('payment-recovery', 'org-a');
    expect(snapshotA.counts.scheduled).toBe(1);
    expect(snapshotA.counts.failed).toBe(0);
    expect(snapshotA.jobs).toHaveLength(1);
    expect(snapshotA.jobs[0].invoiceNumber).toBe('INV-A1');
  });

  it('closes workers, queues, and Redis connection gracefully on shutdown', async () => {
    const service = new QueueService();
    const closeWorker = jest.fn().mockResolvedValue(undefined);
    const closeQueue = jest.fn().mockResolvedValue(undefined);
    const quitConn = jest.fn().mockResolvedValue('OK');

    (service as any).workers.set('payment-recovery', { close: closeWorker });
    (service as any).queues.set('payment-recovery', { close: closeQueue });
    (service as any).connection = { quit: quitConn };

    await service.onModuleDestroy();

    expect(closeWorker).toHaveBeenCalledTimes(1);
    expect(closeQueue).toHaveBeenCalledTimes(1);
    expect(quitConn).toHaveBeenCalledTimes(1);
  });
});
