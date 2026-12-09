import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { GlobalRole, InvoiceStatus, Prisma, TenantRole } from '@prisma/client';
import { Job } from 'bullmq';
import * as crypto from 'crypto';
import { RequestUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { fromPaise, toPaise } from '../common/money.util';
import { assertAssignedBusinessAccess } from '../common/tenant-scope.util';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { WhatsappService } from './whatsapp.service';

export const PAYMENT_RECOVERY_QUEUE = 'payment-recovery';
export const PAYMENT_RECOVERY_JOB_DISPATCH = 'dispatch-overdue-reminder';
export const PAYMENT_RECOVERY_JOB_SCAN = 'scan-overdue-invoices';
const RECOVERY_TRIGGER_TYPE = 'OVERDUE_PAYMENT_RECOVERY';

export interface RecoveryScheduleRules {
  before3Days: boolean;
  onDueDate: boolean;
  after3Days: boolean;
  after7Days: boolean;
  customFollowUpDays: number[];
}

export interface RecoverySendingHours {
  startHour: number;
  endHour: number;
  timezone: string;
}

export interface RecoveryPolicyConfig {
  intervalHours: number;
  maxReminders: number;
  simulationMode: boolean;
  schedules: RecoveryScheduleRules;
  sendingHours: RecoverySendingHours;
}

export interface RecoveryReminderJobPayload {
  organizationId: string;
  invoiceId: string;
  reminderId: string;
  invoiceNumber: string;
  cycleKey: string;
  simulationMode?: boolean;
}

@Injectable()
export class PaymentRecoveryQueueService implements OnModuleInit {
  private readonly logger = new Logger(PaymentRecoveryQueueService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly whatsappService: WhatsappService,
    private readonly auditService: AuditService,
  ) {}

  async onModuleInit() {
    if (!this.queueService.isRedisConfigured()) {
      this.logger.warn(
        JSON.stringify({
          event: 'payment_recovery_queue_disabled',
          reason: 'REDIS_URL not configured',
        }),
      );
      return;
    }

    this.queueService.registerWorker(
      PAYMENT_RECOVERY_QUEUE,
      async (job: Job) => {
        if (job.name === PAYMENT_RECOVERY_JOB_SCAN) {
          return this.scanAllEnabledOrganizations();
        }
        if (job.name === PAYMENT_RECOVERY_JOB_DISPATCH) {
          return this.processReminderJob(job.data as RecoveryReminderJobPayload, job);
        }
        return null;
      },
      { concurrency: 3 },
    );

    const scanIntervalMs = Math.max(
      30_000,
      Number(process.env.PAYMENT_RECOVERY_SCAN_INTERVAL_MS) || 300_000,
    );
    await this.queueService
      .ensureRepeatableJob(PAYMENT_RECOVERY_QUEUE, PAYMENT_RECOVERY_JOB_SCAN, scanIntervalMs, {
        source: 'repeatable-cron',
      })
      .catch((err) => {
        this.logger.warn(
          JSON.stringify({
            event: 'payment_recovery_repeat_schedule_skipped',
            message: err?.message?.slice(0, 180) || 'Redis unreachable',
          }),
        );
      });
  }

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return user.organizationId;
  }

  private ensureOwnerOrAdmin(user: RequestUser) {
    const allowed =
      user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN ||
      user.tenantRole === TenantRole.BUSINESS_OWNER ||
      user.tenantRole === TenantRole.BUSINESS_ADMIN;
    if (!allowed) {
      throw new ForbiddenException(
        'Only Business Owners or Admins can modify automated payment recovery policies',
      );
    }
  }

  private parsePolicyConfig(rule: any): RecoveryPolicyConfig {
    const json = (rule?.conditionJson || {}) as Record<string, any>;
    const rawHours = Number(json.intervalHours);
    const intervalHours = Number.isFinite(rawHours) && rawHours >= 1 ? Math.min(720, rawHours) : 24;
    const rawMax = Number(json.maxReminders);
    const maxReminders = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(20, Math.floor(rawMax)) : 5;
    const simulationMode =
      json.simulationMode !== undefined
        ? Boolean(json.simulationMode)
        : !this.whatsappService.getConfigStatus().configured;

    const rawSchedules = (json.schedules || {}) as Record<string, any>;
    const customDays = Array.isArray(rawSchedules.customFollowUpDays)
      ? rawSchedules.customFollowUpDays
          .map((d: any) => Math.floor(Number(d)))
          .filter((d: number) => Number.isFinite(d) && d >= -30 && d <= 180)
          .slice(0, 10)
      : [];
    const schedules: RecoveryScheduleRules = {
      before3Days: rawSchedules.before3Days !== false,
      onDueDate: rawSchedules.onDueDate !== false,
      after3Days: rawSchedules.after3Days !== false,
      after7Days: rawSchedules.after7Days !== false,
      customFollowUpDays: customDays,
    };

    const rawSending = (json.sendingHours || {}) as Record<string, any>;
    const startHour = Number.isFinite(Number(rawSending.startHour))
      ? Math.max(0, Math.min(23, Math.floor(Number(rawSending.startHour))))
      : 9;
    const endHour = Number.isFinite(Number(rawSending.endHour))
      ? Math.max(1, Math.min(24, Math.floor(Number(rawSending.endHour))))
      : 20;

    return {
      intervalHours,
      maxReminders,
      simulationMode,
      schedules,
      sendingHours: {
        startHour,
        endHour: endHour > startHour ? endHour : 20,
        timezone: String(rawSending.timezone || 'Asia/Kolkata'),
      },
    };
  }

  private alignDelayToSendingHours(
    requestedDelayMs: number,
    sendingHours: RecoverySendingHours,
  ): number {
    const targetMs = Date.now() + Math.max(0, requestedDelayMs);
    const targetDate = new Date(targetMs);
    const istParts = new Intl.DateTimeFormat('en-US', {
      timeZone: sendingHours.timezone || 'Asia/Kolkata',
      hour12: false,
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(targetDate);
    const hourPart = Number(istParts.find((p) => p.type === 'hour')?.value ?? '12');
    const minPart = Number(istParts.find((p) => p.type === 'minute')?.value ?? '0');

    if (hourPart >= sendingHours.startHour && hourPart < sendingHours.endHour) {
      return requestedDelayMs;
    }

    const minutesNow = hourPart * 60 + minPart;
    const startMinutes = sendingHours.startHour * 60;
    const addMinutes =
      minutesNow < startMinutes
        ? startMinutes - minutesNow
        : 24 * 60 - minutesNow + startMinutes;

    return Math.min(7 * 24 * 3600 * 1000, requestedDelayMs + addMinutes * 60 * 1000);
  }

  private buildReminderMessage(params: {
    businessName?: string | null;
    customerName?: string | null;
    invoiceNumber: string;
    balance: number;
    dueDate: Date;
    paymentLinkUrl?: string | null;
  }): string {
    const biz = params.businessName || 'our store';
    const cust = params.customerName || 'Customer';
    const dueStr = params.dueDate.toISOString().slice(0, 10);
    const linkPart = params.paymentLinkUrl
      ? ` Pay securely online: ${params.paymentLinkUrl}`
      : '';
    return `Namaste ${cust}, gentle reminder from ${biz} for Invoice #${params.invoiceNumber} of ₹${params.balance.toLocaleString('en-IN')} due on ${dueStr}.${linkPart} Please share payment confirmation. Thank you!`;
  }

  private resolveScheduleRuleLabel(
    daysFromDue: number,
    schedules: RecoveryScheduleRules,
  ): string | null {
    if (daysFromDue === -3 && schedules.before3Days) return 'BEFORE_3_DAYS';
    if (daysFromDue === 0 && schedules.onDueDate) return 'ON_DUE_DATE';
    if (daysFromDue === 3 && schedules.after3Days) return 'AFTER_3_DAYS';
    if (daysFromDue === 7 && schedules.after7Days) return 'AFTER_7_DAYS';
    if (schedules.customFollowUpDays.includes(daysFromDue)) return `CUSTOM_${daysFromDue}D`;
    if (daysFromDue > 0) return 'OVERDUE_CADENCE';
    return null;
  }

  async ensureOrganizationPolicy(organizationId: string) {
    return this.prisma.withTenantContext(organizationId, false, async (tx) => {
      const existing = await tx.automationRule.findFirst({
        where: { organizationId, triggerType: RECOVERY_TRIGGER_TYPE },
        orderBy: { createdAt: 'asc' },
      });
      if (existing) return existing;

      return tx.automationRule.create({
        data: {
          organizationId,
          name: 'Automated Overdue Payment Recovery',
          triggerType: RECOVERY_TRIGGER_TYPE,
          conditionJson: {
            intervalHours: 24,
            maxReminders: 5,
            simulationMode: !this.whatsappService.getConfigStatus().configured,
            schedules: {
              before3Days: true,
              onDueDate: true,
              after3Days: true,
              after7Days: true,
              customFollowUpDays: [],
            },
            sendingHours: {
              startHour: 9,
              endHour: 20,
              timezone: 'Asia/Kolkata',
            },
          },
          actionType: 'WHATSAPP_REMINDER',
          requiresApproval: true,
          isEnabled: true,
        },
      });
    });
  }

  async updateOrganizationPolicy(
    user: RequestUser,
    dto: {
      isEnabled?: boolean;
      intervalHours?: number;
      maxReminders?: number;
      requiresApproval?: boolean;
      simulationMode?: boolean;
      schedules?: Partial<RecoveryScheduleRules>;
      sendingHours?: Partial<RecoverySendingHours>;
    },
  ) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdmin(user);

    const existing = await this.ensureOrganizationPolicy(orgId);
    const prevCfg = this.parsePolicyConfig(existing);

    const intervalHours =
      dto.intervalHours !== undefined
        ? Math.max(1, Math.min(720, Number(dto.intervalHours) || 24))
        : prevCfg.intervalHours;
    const maxReminders =
      dto.maxReminders !== undefined
        ? Math.max(1, Math.min(20, Math.floor(Number(dto.maxReminders) || 5)))
        : prevCfg.maxReminders;
    const simulationMode =
      dto.simulationMode !== undefined ? Boolean(dto.simulationMode) : prevCfg.simulationMode;

    const nextSchedules: RecoveryScheduleRules = {
      before3Days:
        dto.schedules?.before3Days !== undefined
          ? Boolean(dto.schedules.before3Days)
          : prevCfg.schedules.before3Days,
      onDueDate:
        dto.schedules?.onDueDate !== undefined
          ? Boolean(dto.schedules.onDueDate)
          : prevCfg.schedules.onDueDate,
      after3Days:
        dto.schedules?.after3Days !== undefined
          ? Boolean(dto.schedules.after3Days)
          : prevCfg.schedules.after3Days,
      after7Days:
        dto.schedules?.after7Days !== undefined
          ? Boolean(dto.schedules.after7Days)
          : prevCfg.schedules.after7Days,
      customFollowUpDays: Array.isArray(dto.schedules?.customFollowUpDays)
        ? dto.schedules.customFollowUpDays
            .map((d) => Math.floor(Number(d)))
            .filter((d) => Number.isFinite(d) && d >= -30 && d <= 180)
            .slice(0, 10)
        : prevCfg.schedules.customFollowUpDays,
    };

    const nextStart =
      dto.sendingHours?.startHour !== undefined
        ? Math.max(0, Math.min(23, Math.floor(Number(dto.sendingHours.startHour))))
        : prevCfg.sendingHours.startHour;
    const nextEnd =
      dto.sendingHours?.endHour !== undefined
        ? Math.max(1, Math.min(24, Math.floor(Number(dto.sendingHours.endHour))))
        : prevCfg.sendingHours.endHour;

    const nextSendingHours: RecoverySendingHours = {
      startHour: nextStart,
      endHour: nextEnd > nextStart ? nextEnd : Math.min(24, nextStart + 1),
      timezone: dto.sendingHours?.timezone?.trim() || prevCfg.sendingHours.timezone,
    };

    const updated = await this.prisma.automationRule.update({
      where: { id: existing.id },
      data: {
        isEnabled: dto.isEnabled !== undefined ? Boolean(dto.isEnabled) : existing.isEnabled,
        requiresApproval:
          dto.requiresApproval !== undefined
            ? Boolean(dto.requiresApproval)
            : existing.requiresApproval,
        conditionJson: {
          intervalHours,
          maxReminders,
          simulationMode,
          schedules: nextSchedules,
          sendingHours: nextSendingHours,
        } as any,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action:
        dto.isEnabled === false
          ? 'PAYMENT_RECOVERY_AUTOMATION_PAUSED'
          : dto.isEnabled === true
            ? 'PAYMENT_RECOVERY_AUTOMATION_RESUMED'
            : 'PAYMENT_RECOVERY_POLICY_UPDATED',
      entityType: 'AutomationRule',
      entityId: updated.id,
      afterJson: {
        isEnabled: updated.isEnabled,
        requiresApproval: updated.requiresApproval,
        intervalHours,
        maxReminders,
        simulationMode,
      },
    });

    return {
      policy: {
        id: updated.id,
        isEnabled: updated.isEnabled,
        requiresApproval: updated.requiresApproval,
        lastTriggeredAt: updated.lastTriggeredAt,
        ...this.parsePolicyConfig(updated),
      },
    };
  }

  async getAutomationStatus(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    const rule = await this.ensureOrganizationPolicy(orgId);
    const cfg = this.parsePolicyConfig(rule);

    const [queueSnapshot, reminderRows, paidCancelledCount] = await Promise.all([
      this.queueService.getTenantQueueSnapshot(PAYMENT_RECOVERY_QUEUE, orgId),
      this.prisma.paymentReminder.groupBy({
        by: ['status'],
        where: { organizationId: orgId },
        _count: { _all: true },
      }),
      this.prisma.paymentReminder.count({
        where: { organizationId: orgId, deliveryStatus: 'PAID_CANCELLED' },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of reminderRows) {
      statusCounts[row.status] = row._count._all;
    }

    const globalKillSwitch = await this.isGlobalKillSwitchActive();

    return {
      policy: {
        id: rule.id,
        isEnabled: rule.isEnabled,
        requiresApproval: rule.requiresApproval,
        lastTriggeredAt: rule.lastTriggeredAt,
        globalKillSwitchActive: globalKillSwitch,
        ...cfg,
      },
      whatsappStatus: this.whatsappService.getConfigStatus(),
      queue: queueSnapshot,
      reminderSummary: {
        scheduled: statusCounts.SCHEDULED || 0,
        awaitingApproval: statusCounts.AWAITING_OWNER_APPROVAL || 0,
        sent: statusCounts.SENT || 0,
        simulated: statusCounts.SIMULATED || 0,
        delivered: (statusCounts.DELIVERED || 0) + (statusCounts.READ || 0),
        failed: statusCounts.FAILED || 0,
        cancelled: statusCounts.CANCELLED || 0,
        paidCancelled: paidCancelledCount,
      },
    };
  }

  private async isGlobalKillSwitchActive(): Promise<boolean> {
    try {
      const setting = await this.prisma.withFounderContext((tx) =>
        tx.platformSetting.findUnique({
          where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
        }),
      );
      return Boolean((setting?.valueJson as any)?.enabled);
    } catch {
      return false;
    }
  }

  async scheduleReminderForInvoice(
    user: RequestUser,
    invoiceId: string,
    dto: {
      delayMs?: number;
      scheduledAt?: string;
      ownerApproved?: boolean;
      idempotencyKey?: string;
      customMessage?: string;
      cycleKey?: string;
      scheduleRule?: string;
      respectSendingHours?: boolean;
    } = {},
  ) {
    const orgId = this.ensureOrg(user);
    if (dto.ownerApproved) {
      this.ensureOwnerOrAdmin(user);
    }

    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
      include: { customer: true, business: { select: { id: true, name: true } } },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('You can only schedule reminders for your assigned store');
    }

    if (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException(`Cannot schedule reminders for a ${inv.status.toLowerCase()} invoice`);
    }
    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
    if (balance <= 0) {
      throw new BadRequestException('Invoice has zero outstanding balance');
    }
    if (inv.remindersPaused || inv.status === InvoiceStatus.DISPUTED) {
      throw new BadRequestException('Reminders are paused for this disputed invoice');
    }
    if (inv.customer && !inv.customer.whatsappOptIn) {
      throw new BadRequestException('Customer has opted out of WhatsApp reminders');
    }

    const rule = await this.ensureOrganizationPolicy(orgId);
    if (!rule.isEnabled) {
      throw new BadRequestException('Automated payment recovery is currently paused for this organization');
    }
    const cfg = this.parsePolicyConfig(rule);

    const activeCount = await this.prisma.paymentReminder.count({
      where: {
        organizationId: orgId,
        invoiceId: inv.id,
        status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'SENT', 'SIMULATED', 'DELIVERED', 'READ'] },
      },
    });
    if (activeCount >= cfg.maxReminders) {
      throw new BadRequestException(
        `Reminder frequency cap reached (${cfg.maxReminders} reminders max for this invoice)`,
      );
    }

    const cycleKey =
      dto.cycleKey?.trim() ||
      dto.idempotencyKey?.trim() ||
      `cycle_${Math.floor(Date.now() / (cfg.intervalHours * 3600 * 1000))}`;
    const idempotencyKey = `recovery__${orgId}__${inv.id}__${cycleKey}`;
    const sanitizedJobId = this.queueService.sanitizeJobId(idempotencyKey);

    const existingReminder = await this.prisma.paymentReminder.findFirst({
      where: {
        organizationId: orgId,
        invoiceId: inv.id,
        aiAction: `bullmq:${sanitizedJobId}`,
      },
    });
    if (existingReminder) {
      return {
        scheduled: false,
        deduplicated: true,
        reminder: existingReminder,
        job: { jobId: sanitizedJobId, state: existingReminder.status },
      };
    }

    let rawDelayMs = Number(dto.delayMs) || 0;
    if (dto.scheduledAt) {
      const targetTs = new Date(dto.scheduledAt).getTime();
      if (!Number.isFinite(targetTs)) {
        throw new BadRequestException('Invalid scheduledAt date');
      }
      rawDelayMs = Math.max(0, targetTs - Date.now());
    }
    if (dto.respectSendingHours) {
      rawDelayMs = this.alignDelayToSendingHours(rawDelayMs, cfg.sendingHours);
    }

    const delayMs = Math.max(0, Math.min(14 * 24 * 3600 * 1000, rawDelayMs));
    const scheduledFor = new Date(Date.now() + delayMs);
    const ownerApproved = Boolean(dto.ownerApproved);
    const configStatus = this.whatsappService.getConfigStatus();
    const messageBody =
      dto.customMessage?.trim() ||
      this.buildReminderMessage({
        businessName: inv.business?.name,
        customerName: inv.customer?.name,
        invoiceNumber: inv.invoiceNumber,
        balance,
        dueDate: inv.dueDate,
        paymentLinkUrl: inv.paymentLinkUrl,
      });

    const reminder = await this.prisma.paymentReminder.create({
      data: {
        organizationId: orgId,
        businessId: inv.businessId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        channel: 'WHATSAPP',
        templateName: configStatus.templateName,
        scheduleRule: dto.scheduleRule || (dto.scheduledAt ? 'CUSTOM' : 'MANUAL'),
        paymentLinkIncluded: inv.paymentLinkUrl || null,
        messageBody,
        scheduledFor,
        ownerApproved,
        status: ownerApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
        deliveryStatus: ownerApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
        aiAction: `bullmq:${sanitizedJobId}`,
      },
    });

    if (!ownerApproved) {
      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: 'PAYMENT_REMINDER_STAGED_FOR_APPROVAL',
        entityType: 'PaymentReminder',
        entityId: reminder.id,
        afterJson: { invoiceId: inv.id, scheduledFor: scheduledFor.toISOString() },
      });

      return {
        scheduled: false,
        deduplicated: false,
        awaitingOwnerApproval: true,
        reminder,
        job: { queued: false, jobId: sanitizedJobId, state: 'AWAITING_OWNER_APPROVAL' },
      };
    }

    const jobResult = await this.queueService.enqueueIdempotent({
      queueName: PAYMENT_RECOVERY_QUEUE,
      jobName: PAYMENT_RECOVERY_JOB_DISPATCH,
      idempotencyKey,
      delayMs,
      attempts: 4,
      backoffDelayMs: 2000,
      data: {
        organizationId: orgId,
        invoiceId: inv.id,
        reminderId: reminder.id,
        invoiceNumber: inv.invoiceNumber,
        cycleKey,
        simulationMode: cfg.simulationMode,
      } satisfies RecoveryReminderJobPayload,
    });

    await this.prisma.automationRule.update({
      where: { id: rule.id },
      data: { lastTriggeredAt: new Date() },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PAYMENT_REMINDER_SCHEDULED',
      entityType: 'PaymentReminder',
      entityId: reminder.id,
      afterJson: {
        invoiceId: inv.id,
        jobId: jobResult.jobId,
        queued: jobResult.queued,
        scheduledFor: scheduledFor.toISOString(),
      },
    });

    return {
      scheduled: jobResult.queued,
      deduplicated: jobResult.deduplicated,
      awaitingOwnerApproval: false,
      reminder,
      job: jobResult,
    };
  }

  async enqueueApprovedDraftReminder(
    organizationId: string,
    reminderId: string,
    invoiceId: string,
    invoiceNumber: string,
  ) {
    const idempotencyKey = `recovery__${organizationId}__${invoiceId}__draft_${reminderId}`;
    return this.queueService.enqueueIdempotent({
      queueName: PAYMENT_RECOVERY_QUEUE,
      jobName: PAYMENT_RECOVERY_JOB_DISPATCH,
      idempotencyKey,
      attempts: 4,
      backoffDelayMs: 2000,
      data: {
        organizationId,
        invoiceId,
        reminderId,
        invoiceNumber,
        cycleKey: `draft_${reminderId}`,
      } satisfies RecoveryReminderJobPayload,
    });
  }

  async cancelPendingJobsForInvoice(organizationId: string, invoiceId: string): Promise<number> {
    return this.queueService.removePendingJobsWhere(
      PAYMENT_RECOVERY_QUEUE,
      (job) =>
        job.data?.organizationId === organizationId &&
        job.data?.invoiceId === invoiceId,
    );
  }

  async scanOrganizationOverdueInvoices(
    organizationId: string,
    actorUser?: RequestUser,
  ): Promise<{ scanned: number; scheduled: number; skipped: number }> {
    const rule = await this.ensureOrganizationPolicy(organizationId);
    if (!rule.isEnabled) {
      return { scanned: 0, scheduled: 0, skipped: 0 };
    }

    if (await this.isGlobalKillSwitchActive()) {
      return { scanned: 0, scheduled: 0, skipped: 0 };
    }

    const cfg = this.parsePolicyConfig(rule);
    const now = new Date();
    const cooldownCutoff = new Date(now.getTime() - cfg.intervalHours * 3600 * 1000);

    return this.prisma.withTenantContext(organizationId, false, async (tx) => {
      const candidateInvoices = await tx.invoice.findMany({
        where: {
          organizationId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] },
          remindersPaused: false,
          confirmedByOwner: true,
        },
        include: {
          customer: true,
          business: { select: { id: true, name: true } },
          paymentReminders: { orderBy: { createdAt: 'desc' }, take: 15 },
        },
      });

      let scheduled = 0;
      let skipped = 0;

      for (const inv of candidateInvoices) {
        if (actorUser && actorUser.tenantRole !== TenantRole.BUSINESS_OWNER && actorUser.assignedBusinessId) {
          if (inv.businessId !== actorUser.assignedBusinessId) {
            skipped += 1;
            continue;
          }
        }

        const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
        if (balance <= 0) {
          skipped += 1;
          continue;
        }
        if (inv.customer && !inv.customer.whatsappOptIn) {
          skipped += 1;
          continue;
        }

        const daysFromDue = Math.round(
          (now.getTime() - inv.dueDate.getTime()) / (24 * 3600 * 1000),
        );
        const scheduleRule = this.resolveScheduleRuleLabel(daysFromDue, cfg.schedules);
        if (!scheduleRule) {
          skipped += 1;
          continue;
        }

        const activeOrSentCount = inv.paymentReminders.filter((r) =>
          ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'SENT', 'SIMULATED', 'DELIVERED', 'READ'].includes(
            r.status,
          ),
        ).length;
        if (activeOrSentCount >= cfg.maxReminders) {
          skipped += 1;
          continue;
        }
        const recent = inv.paymentReminders[0];
        if (recent && recent.createdAt > cooldownCutoff && recent.status !== 'CANCELLED') {
          skipped += 1;
          continue;
        }

        const delayMs = this.alignDelayToSendingHours(0, cfg.sendingHours);
        const scheduledFor = new Date(now.getTime() + delayMs);
        const cycleKey = `auto_${scheduleRule.toLowerCase()}_${Math.floor(now.getTime() / (cfg.intervalHours * 3600 * 1000))}`;
        const idempotencyKey = `recovery__${organizationId}__${inv.id}__${cycleKey}`;
        const sanitizedJobId = this.queueService.sanitizeJobId(idempotencyKey);
        const autoApproved = !rule.requiresApproval;

        const configStatus = this.whatsappService.getConfigStatus();
        const messageBody = this.buildReminderMessage({
          businessName: inv.business?.name,
          customerName: inv.customer?.name,
          invoiceNumber: inv.invoiceNumber,
          balance,
          dueDate: inv.dueDate,
          paymentLinkUrl: inv.paymentLinkUrl,
        });

        const reminder = await tx.paymentReminder.create({
          data: {
            organizationId,
            businessId: inv.businessId,
            invoiceId: inv.id,
            customerId: inv.customerId,
            channel: 'WHATSAPP',
            templateName: configStatus.templateName,
            scheduleRule,
            paymentLinkIncluded: inv.paymentLinkUrl || null,
            messageBody,
            scheduledFor,
            ownerApproved: autoApproved,
            status: autoApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
            deliveryStatus: autoApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
            aiAction: `bullmq:${sanitizedJobId}`,
          },
        });

        if (autoApproved) {
          await this.queueService.enqueueIdempotent({
            queueName: PAYMENT_RECOVERY_QUEUE,
            jobName: PAYMENT_RECOVERY_JOB_DISPATCH,
            idempotencyKey,
            delayMs,
            attempts: 4,
            backoffDelayMs: 2000,
            data: {
              organizationId,
              invoiceId: inv.id,
              reminderId: reminder.id,
              invoiceNumber: inv.invoiceNumber,
              cycleKey,
              simulationMode: cfg.simulationMode,
            },
          });
        }
        scheduled += 1;
      }

      if (scheduled > 0) {
        await tx.automationRule.update({
          where: { id: rule.id },
          data: { lastTriggeredAt: now },
        });
      }

      return { scanned: candidateInvoices.length, scheduled, skipped };
    });
  }

  private async scanAllEnabledOrganizations() {
    if (await this.isGlobalKillSwitchActive()) {
      return { scannedOrgs: 0, skippedReason: 'GLOBAL_KILL_SWITCH' };
    }

    const rules = await this.prisma.withFounderContext((tx) =>
      tx.automationRule.findMany({
        where: { triggerType: RECOVERY_TRIGGER_TYPE, isEnabled: true },
        select: { organizationId: true },
      }),
    );

    let totalScheduled = 0;
    for (const r of rules) {
      const res = await this.scanOrganizationOverdueInvoices(r.organizationId);
      totalScheduled += res.scheduled;
    }
    return { scannedOrgs: rules.length, totalScheduled };
  }

  async processReminderJob(
    payload: RecoveryReminderJobPayload,
    job?: Pick<Job, 'attemptsMade' | 'opts'>,
  ) {
    const { organizationId, invoiceId, reminderId } = payload;

    if (await this.isGlobalKillSwitchActive()) {
      return this.markReminderCancelled(
        organizationId,
        reminderId,
        'PAUSED_CANCELLED',
        'Skipped: global automation kill switch enabled',
      );
    }

    return this.prisma.withTenantContext(organizationId, false, async (tx) => {
      const rule = await tx.automationRule.findFirst({
        where: { organizationId, triggerType: RECOVERY_TRIGGER_TYPE },
      });
      if (rule && !rule.isEnabled) {
        return this.applyReminderCancellation(
          tx,
          reminderId,
          'PAUSED_CANCELLED',
          'Skipped: automated payment recovery paused by owner',
        );
      }

      const [inv, reminder] = await Promise.all([
        tx.invoice.findFirst({
          where: { id: invoiceId, organizationId },
          include: {
            customer: true,
            business: { select: { id: true, name: true } },
            store: { select: { id: true, name: true } },
          },
        }),
        tx.paymentReminder.findFirst({
          where: { id: reminderId, organizationId },
        }),
      ]);

      if (!inv || !reminder) {
        return { outcome: 'NOT_FOUND' };
      }

      const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
      if (inv.status === InvoiceStatus.CANCELLED) {
        return this.applyReminderCancellation(
          tx,
          reminder.id,
          'INVOICE_CANCELLED',
          'Cancelled automatically: invoice was cancelled',
        );
      }

      if (inv.status === InvoiceStatus.PAID || balance <= 0) {
        return this.applyReminderCancellation(
          tx,
          reminder.id,
          'PAID_CANCELLED',
          'Cancelled automatically: invoice paid in full',
        );
      }

      if (inv.remindersPaused || inv.status === InvoiceStatus.DISPUTED) {
        return this.applyReminderCancellation(
          tx,
          reminder.id,
          'PAUSED_CANCELLED',
          'Cancelled: reminders paused for disputed/halted invoice',
        );
      }

      if (inv.customer && !inv.customer.whatsappOptIn) {
        return this.applyReminderCancellation(
          tx,
          reminder.id,
          'OPTED_OUT_CANCELLED',
          'Cancelled: customer opted out of WhatsApp reminders',
        );
      }

      if (!reminder.ownerApproved) {
        await tx.paymentReminder.update({
          where: { id: reminder.id },
          data: {
            status: 'AWAITING_OWNER_APPROVAL',
            deliveryStatus: 'AWAITING_OWNER_APPROVAL',
            errorMessage: 'Owner approval is required before sending reminder.',
          },
        });
        return { outcome: 'AWAITING_OWNER_APPROVAL' };
      }

      const waConfig = this.whatsappService.getConfigStatus();
      const bizWaConnected =
        typeof tx.whatsappAccount?.findFirst === 'function'
          ? Boolean(
              await tx.whatsappAccount
                .findFirst({
                  where: {
                    businessId: inv.businessId,
                    status: { in: ['CONNECTED', 'PENDING_VERIFICATION'] },
                    encryptedAccessToken: { not: null },
                  },
                  select: { id: true },
                })
                .catch(() => null),
            )
          : false;
      const hasLiveCreds = bizWaConnected || waConfig.configured;
      const forceSim = !hasLiveCreds || payload.simulationMode === true;

      if (forceSim) {
        const simId = `sim_wa_${crypto.randomBytes(8).toString('hex')}`;
        const now = new Date();
        const simNote = hasLiveCreds
          ? 'Safe simulation mode active for automated recovery; no external WhatsApp message sent.'
          : 'Safe simulation mode: Meta WhatsApp credentials not configured; no real external message sent.';

        await tx.paymentReminder.update({
          where: { id: reminder.id },
          data: {
            status: 'SIMULATED',
            deliveryStatus: 'SIMULATED',
            sentAt: now,
            externalMessageId: simId,
            errorMessage: simNote,
          },
        });

        await tx.whatsappMessage.create({
          data: {
            organizationId,
            customerId: inv.customerId,
            invoiceId: inv.id,
            reminderId: reminder.id,
            waMessageId: simId,
            direction: 'OUTBOUND',
            toPhone: this.whatsappService.normalizePhone(inv.customer?.phone),
            messageType: 'template_simulation',
            templateName: waConfig.templateName,
            bodyText: reminder.messageBody,
            status: 'SIMULATED',
            errorMessage: simNote,
          },
        });

        this.logger.log(
          JSON.stringify({
            event: 'payment_reminder_simulated',
            organizationId,
            invoiceId: inv.id,
            reminderId: reminder.id,
            simulationId: simId,
          }),
        );

        return { outcome: 'SIMULATED', externalMessageId: simId };
      }

      // Live Meta WhatsApp Cloud API dispatch (only when credentials + owner approval both exist)
      const dispatch = await this.whatsappService.sendPaymentReminderTemplate({
        organizationId,
        businessId: inv.businessId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        reminderId: reminder.id,
        toPhoneRaw: inv.customer?.phone,
        businessName: inv.business?.name,
        customerName: inv.customer?.name || 'Customer',
        invoiceNumber: inv.invoiceNumber,
        pendingAmount: balance,
        dueDate: inv.dueDate,
        paymentLinkUrl: inv.paymentLinkUrl,
        messageBody: reminder.messageBody,
      });

      if (!dispatch.sent) {
        const attemptsMade = (job?.attemptsMade ?? 0) + 1;
        const maxAttempts = job?.opts?.attempts ?? 4;
        const failureMsg = `${dispatch.deliveryError || 'WhatsApp dispatch failed'} (attempt ${attemptsMade}/${maxAttempts})`;

        await tx.paymentReminder.update({
          where: { id: reminder.id },
          data: {
            status: 'FAILED',
            deliveryStatus: 'FAILED',
            retryCount: attemptsMade,
            maxRetries: maxAttempts,
            errorMessage: failureMsg,
          },
        });

        throw new Error(failureMsg);
      }

      await tx.paymentReminder.update({
        where: { id: reminder.id },
        data: {
          status: dispatch.status,
          deliveryStatus: dispatch.deliveryStatus,
          sentAt: new Date(),
          externalMessageId: dispatch.externalMessageId,
          errorMessage: null,
        },
      });

      await tx.whatsappMessage.create({
        data: {
          organizationId,
          customerId: inv.customerId,
          invoiceId: inv.id,
          reminderId: reminder.id,
          waMessageId: dispatch.externalMessageId,
          direction: 'OUTBOUND',
          toPhone: dispatch.recipientPhone,
          messageType: 'template',
          templateName: dispatch.templateName,
          bodyText: reminder.messageBody,
          status: dispatch.status,
          rawPayloadJson: dispatch.rawResponse
            ? (dispatch.rawResponse as Prisma.InputJsonValue)
            : undefined,
        },
      });

      return { outcome: 'SENT', externalMessageId: dispatch.externalMessageId };
    });
  }

  private async markReminderCancelled(
    organizationId: string,
    reminderId: string,
    deliveryStatus: string,
    reason: string,
  ) {
    return this.prisma.withTenantContext(organizationId, false, (tx) =>
      this.applyReminderCancellation(tx, reminderId, deliveryStatus, reason),
    );
  }

  private async applyReminderCancellation(
    tx: Prisma.TransactionClient,
    reminderId: string,
    deliveryStatus: string,
    reason: string,
  ) {
    await tx.paymentReminder.updateMany({
      where: { id: reminderId, status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] } },
      data: {
        status: 'CANCELLED',
        deliveryStatus,
        cancelledAt: new Date(),
        errorMessage: reason,
      },
    });
    return { outcome: deliveryStatus, reason };
  }
}
