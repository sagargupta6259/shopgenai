import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { GlobalRole } from '@prisma/client';
import { CurrentUser, FounderOnly, RequestUser } from '../auth/auth.types';
import { FounderGuard, JwtAuthGuard } from '../auth/guards';
import { AuditService } from '../audit/audit.service';
import { notifyFounders } from '../common/founder-notify.util';
import { PrismaService } from '../prisma/prisma.service';

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async createTicket(
    user: RequestUser,
    dto: { subject?: string; category?: string; priority?: string; message?: string },
  ) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const subject = dto?.subject?.trim() || '';
    const message = dto?.message?.trim() || '';
    if (!subject || subject.length < 3) throw new BadRequestException('Ticket subject is required');
    if (!message || message.length < 5) throw new BadRequestException('Ticket description is required');

    const id = crypto.randomUUID();
    const record = {
      id,
      organizationId: user.organizationId,
      userId: user.id,
      userEmail: user.email,
      subject: subject.slice(0, 140),
      category: (dto.category || 'GENERAL').toUpperCase(),
      priority: (dto.priority || 'MEDIUM').toUpperCase(),
      status: 'OPEN' as TicketStatus,
      message: message.slice(0, 2000),
      founderReply: null as string | null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await this.prisma.platformSetting.create({
      data: { key: `SUPPORT_TICKET:${user.organizationId}:${id}`, valueJson: record },
    });

    await notifyFounders(this.prisma, {
      type: 'SUPPORT_TICKET_CREATED',
      title: `New Support Ticket: ${record.subject}`,
      message: `${user.email} (${record.category}): ${record.message.slice(0, 180)}`,
      actionUrl: '/founder/dashboard',
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'SUPPORT_TICKET_CREATED',
      entityType: 'SupportTicket',
      entityId: id,
    });

    return record;
  }

  async listOrgTickets(user: RequestUser) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const rows = await this.prisma.platformSetting.findMany({
      where: { key: { startsWith: `SUPPORT_TICKET:${user.organizationId}:` } },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => r.valueJson);
  }

  async submitBetaFeedback(
    user: RequestUser,
    dto: { category?: string; severity?: string; comment?: string; page?: string },
  ) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const comment = dto?.comment?.trim() || '';
    if (!comment || comment.length < 5) throw new BadRequestException('Feedback comment is required');

    const id = crypto.randomUUID();
    const record = {
      id,
      organizationId: user.organizationId,
      userId: user.id,
      userEmail: user.email,
      category: (dto.category || 'USABILITY').toUpperCase(),
      severity: (dto.severity || 'LOW').toUpperCase(),
      page: dto.page?.trim()?.slice(0, 120) || null,
      comment: comment.slice(0, 2000),
      createdAt: new Date().toISOString(),
    };

    await this.prisma.platformSetting.create({
      data: { key: `BETA_FEEDBACK:${user.organizationId}:${id}`, valueJson: record },
    });

    return record;
  }

  async listAllTicketsForFounder(status?: string) {
    const rows = await this.prisma.platformSetting.findMany({
      where: { key: { startsWith: 'SUPPORT_TICKET:' } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    const list = rows.map((r) => r.valueJson as any);
    return status ? list.filter((t) => t.status === status.toUpperCase()) : list;
  }

  async updateTicketForFounder(
    actorId: string,
    ticketId: string,
    dto: { status?: TicketStatus; founderReply?: string },
  ) {
    const row = await this.prisma.platformSetting.findFirst({
      where: { key: { endsWith: `:${ticketId}` }, AND: { key: { startsWith: 'SUPPORT_TICKET:' } } },
    });
    if (!row) throw new NotFoundException('Support ticket not found');
    const current = row.valueJson as any;
    const updated = {
      ...current,
      status: dto.status || current.status,
      founderReply: dto.founderReply !== undefined ? dto.founderReply.trim() : current.founderReply,
      updatedAt: new Date().toISOString(),
    };
    await this.prisma.platformSetting.update({
      where: { id: row.id },
      data: { valueJson: updated },
    });
    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'SUPPORT_TICKET_UPDATED',
      entityType: 'SupportTicket',
      entityId: ticketId,
      afterJson: { status: updated.status },
    });
    return updated;
  }

  async listBetaFeedbackForFounder() {
    const rows = await this.prisma.platformSetting.findMany({
      where: { key: { startsWith: 'BETA_FEEDBACK:' } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => r.valueJson);
  }
}

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post('tickets')
  @UseGuards(JwtAuthGuard)
  createTicket(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.supportService.createTicket(user, body);
  }

  @Get('tickets')
  @UseGuards(JwtAuthGuard)
  listMyTickets(@CurrentUser() user: RequestUser) {
    return this.supportService.listOrgTickets(user);
  }

  @Post('feedback')
  @UseGuards(JwtAuthGuard)
  submitFeedback(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.supportService.submitBetaFeedback(user, body);
  }

  @Get('founder/tickets')
  @UseGuards(JwtAuthGuard, FounderGuard)
  @FounderOnly()
  listFounderTickets(@Query('status') status?: string) {
    return this.supportService.listAllTicketsForFounder(status);
  }

  @Patch('founder/tickets/:ticketId')
  @UseGuards(JwtAuthGuard, FounderGuard)
  @FounderOnly()
  updateFounderTicket(
    @CurrentUser() actor: RequestUser,
    @Param('ticketId') ticketId: string,
    @Body() body: { status?: TicketStatus; founderReply?: string },
  ) {
    return this.supportService.updateTicketForFounder(actor.id, ticketId, body);
  }

  @Get('founder/feedback')
  @UseGuards(JwtAuthGuard, FounderGuard)
  @FounderOnly()
  listFounderFeedback() {
    return this.supportService.listBetaFeedbackForFounder();
  }
}

@Module({
  controllers: [SupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
