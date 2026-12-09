import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Job, JobsOptions, Processor, Queue, Worker, WorkerOptions } from 'bullmq';
import IORedis from 'ioredis';

export interface IdempotentEnqueueOptions {
  queueName: string;
  jobName: string;
  idempotencyKey: string;
  data: Record<string, any>;
  delayMs?: number;
  attempts?: number;
  backoffDelayMs?: number;
}

export interface EnqueueResult {
  queued: boolean;
  deduplicated: boolean;
  queueAvailable: boolean;
  jobId: string;
  state: string;
  reason?: string;
}

export interface TenantQueueSnapshot {
  redisConfigured: boolean;
  redisConnected: boolean;
  counts: {
    scheduled: number;
    active: number;
    completed: number;
    failed: number;
  };
  jobs: Array<{
    jobId: string;
    name: string;
    state: string;
    attemptsMade: number;
    maxAttempts: number;
    failedReason: string | null;
    timestamp: string;
    scheduledFor: string | null;
    processedOn: string | null;
    finishedOn: string | null;
    invoiceId: string | null;
    reminderId: string | null;
    invoiceNumber: string | null;
  }>;
}

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private connection: IORedis | null = null;
  private readonly queues = new Map<string, Queue>();
  private readonly workers = new Map<string, Worker>();
  private shuttingDown = false;

  getRedisUrl(): string | null {
    const raw = process.env.REDIS_URL?.trim();
    return raw || null;
  }

  isRedisConfigured(): boolean {
    return Boolean(this.getRedisUrl());
  }

  sanitizeJobId(key: string): string {
    return String(key || '')
      .replace(/[^a-zA-Z0-9_-]/g, '__')
      .slice(0, 180);
  }

  getConnection(): IORedis | null {
    const url = this.getRedisUrl();
    if (!url || this.shuttingDown) return null;

    if (!this.connection) {
      this.connection = new IORedis(url, {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });
      this.connection.on('ready', () => {
        this.logger.log(JSON.stringify({ event: 'redis_connected' }));
      });
      this.connection.on('error', (err) => {
        this.logger.warn(
          JSON.stringify({
            event: 'redis_connection_error',
            message: err?.message?.slice(0, 180) || 'Redis error',
          }),
        );
      });
    }
    return this.connection;
  }

  async pingRedis(): Promise<boolean> {
    const conn = this.getConnection();
    if (!conn) return false;
    try {
      const pong = await Promise.race([
        conn.ping(),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error('Redis ping timeout')), 1500),
        ),
      ]);
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  getQueue(name: string): Queue | null {
    const conn = this.getConnection();
    if (!conn) return null;

    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, {
        connection: conn as any,
        defaultJobOptions: {
          attempts: 4,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 200 },
          removeOnFail: { count: 200 },
        },
      });
      this.queues.set(name, queue);
    }
    return queue;
  }

  registerWorker<T = any>(
    queueName: string,
    processor: Processor<T>,
    options?: Partial<WorkerOptions>,
  ): Worker<T> | null {
    const conn = this.getConnection();
    if (!conn) return null;

    const existing = this.workers.get(queueName);
    if (existing) return existing as Worker<T>;

    const worker = new Worker<T>(queueName, processor, {
      connection: conn as any,
      concurrency: 3,
      ...options,
    });

    worker.on('completed', (job) => {
      this.logger.log(
        JSON.stringify({
          event: 'bullmq_job_completed',
          queue: queueName,
          jobId: job.id,
          name: job.name,
          attemptsMade: job.attemptsMade,
          organizationId: (job.data as any)?.organizationId ?? null,
        }),
      );
    });

    worker.on('failed', (job, err) => {
      this.logger.error(
        JSON.stringify({
          event: 'bullmq_job_failed',
          queue: queueName,
          jobId: job?.id ?? null,
          name: job?.name ?? null,
          attemptsMade: job?.attemptsMade ?? 0,
          maxAttempts: job?.opts?.attempts ?? 1,
          error: err?.message?.slice(0, 200) || 'Job failed',
          organizationId: (job?.data as any)?.organizationId ?? null,
        }),
      );
    });

    worker.on('error', (err) => {
      this.logger.warn(
        JSON.stringify({
          event: 'bullmq_worker_error',
          queue: queueName,
          message: err?.message?.slice(0, 180) || 'Worker error',
        }),
      );
    });

    this.workers.set(queueName, worker);
    return worker;
  }

  async enqueueIdempotent(opts: IdempotentEnqueueOptions): Promise<EnqueueResult> {
    const jobId = this.sanitizeJobId(opts.idempotencyKey);
    const queue = this.getQueue(opts.queueName);
    if (!queue) {
      return {
        queued: false,
        deduplicated: false,
        queueAvailable: false,
        jobId,
        state: 'QUEUE_UNAVAILABLE',
        reason: 'REDIS_URL is not configured',
      };
    }

    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state !== 'failed') {
        return {
          queued: false,
          deduplicated: true,
          queueAvailable: true,
          jobId,
          state,
        };
      }
      await existing.remove().catch(() => {});
    }

    const jobOptions: JobsOptions = {
      jobId,
      attempts: opts.attempts ?? 4,
      backoff: {
        type: 'exponential',
        delay: opts.backoffDelayMs ?? 2000,
      },
      ...(opts.delayMs && opts.delayMs > 0 ? { delay: opts.delayMs } : {}),
    };

    const job = await queue.add(opts.jobName, opts.data, jobOptions);
    const state = (await job.getState()) || (opts.delayMs && opts.delayMs > 0 ? 'delayed' : 'waiting');

    this.logger.log(
      JSON.stringify({
        event: 'bullmq_job_enqueued',
        queue: opts.queueName,
        jobId,
        name: opts.jobName,
        state,
        delayMs: opts.delayMs ?? 0,
        organizationId: opts.data?.organizationId ?? null,
      }),
    );

    return {
      queued: true,
      deduplicated: false,
      queueAvailable: true,
      jobId,
      state,
    };
  }

  async ensureRepeatableJob(
    queueName: string,
    jobName: string,
    everyMs: number,
    data: Record<string, any> = {},
  ): Promise<boolean> {
    const queue = this.getQueue(queueName);
    if (!queue) return false;
    await queue.add(jobName, data, {
      jobId: this.sanitizeJobId(`repeat__${queueName}__${jobName}`),
      repeat: { every: Math.max(10_000, everyMs) },
      removeOnComplete: { count: 20 },
      removeOnFail: { count: 20 },
    });
    return true;
  }

  async removePendingJobsWhere(
    queueName: string,
    predicate: (job: Job) => boolean,
  ): Promise<number> {
    const queue = this.getQueue(queueName);
    if (!queue) return 0;

    const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized'], 0, 200, true);
    let removed = 0;
    for (const job of jobs) {
      if (!job) continue;
      if (predicate(job)) {
        try {
          await job.remove();
          removed += 1;
        } catch {
          // Job may already be transitioning to active
        }
      }
    }
    return removed;
  }

  async getTenantQueueSnapshot(
    queueName: string,
    organizationId: string,
  ): Promise<TenantQueueSnapshot> {
    const configured = this.isRedisConfigured();
    const queue = this.getQueue(queueName);
    if (!configured || !queue) {
      return {
        redisConfigured: configured,
        redisConnected: false,
        counts: { scheduled: 0, active: 0, completed: 0, failed: 0 },
        jobs: [],
      };
    }

    const connected = await this.pingRedis();
    if (!connected) {
      return {
        redisConfigured: configured,
        redisConnected: false,
        counts: { scheduled: 0, active: 0, completed: 0, failed: 0 },
        jobs: [],
      };
    }

    const allJobs = await queue.getJobs(
      ['waiting', 'delayed', 'active', 'completed', 'failed'],
      0,
      100,
      true,
    );

    const tenantJobs = allJobs.filter(
      (j) => j && j.data && j.data.organizationId === organizationId,
    );

    const counts = { scheduled: 0, active: 0, completed: 0, failed: 0 };
    const mapped = await Promise.all(
      tenantJobs.map(async (job) => {
        const state = await job.getState();
        if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
          counts.scheduled += 1;
        } else if (state === 'active') {
          counts.active += 1;
        } else if (state === 'completed') {
          counts.completed += 1;
        } else if (state === 'failed') {
          counts.failed += 1;
        }

        const scheduledMs = job.timestamp + (job.delay || 0);
        return {
          jobId: String(job.id || ''),
          name: job.name,
          state,
          attemptsMade: job.attemptsMade || 0,
          maxAttempts: job.opts?.attempts || 1,
          failedReason: job.failedReason || null,
          timestamp: new Date(job.timestamp).toISOString(),
          scheduledFor: job.delay ? new Date(scheduledMs).toISOString() : null,
          processedOn: job.processedOn ? new Date(job.processedOn).toISOString() : null,
          finishedOn: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
          invoiceId: job.data?.invoiceId || null,
          reminderId: job.data?.reminderId || null,
          invoiceNumber: job.data?.invoiceNumber || null,
        };
      }),
    );

    return {
      redisConfigured: configured,
      redisConnected: true,
      counts,
      jobs: mapped.slice(0, 30),
    };
  }

  async onModuleDestroy() {
    this.shuttingDown = true;

    for (const [name, worker] of this.workers.entries()) {
      try {
        await worker.close();
        this.logger.log(JSON.stringify({ event: 'bullmq_worker_closed', queue: name }));
      } catch {
        // ignore shutdown error
      }
    }
    this.workers.clear();

    for (const [name, queue] of this.queues.entries()) {
      try {
        await queue.close();
        this.logger.log(JSON.stringify({ event: 'bullmq_queue_closed', queue: name }));
      } catch {
        // ignore shutdown error
      }
    }
    this.queues.clear();

    if (this.connection) {
      try {
        await this.connection.quit();
      } catch {
        this.connection.disconnect();
      }
      this.connection = null;
    }
  }
}
