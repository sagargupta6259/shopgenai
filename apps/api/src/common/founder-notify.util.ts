import { GlobalRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface FounderNotificationInput {
  type: string;
  title: string;
  message: string;
  actionUrl?: string;
}

/**
 * Creates non-tenant platform notifications visible to all active Founder Super Admins.
 */
export async function notifyFounders(
  prisma: PrismaService,
  input: FounderNotificationInput,
): Promise<void> {
  try {
    const founders = await prisma.user.findMany({
      where: { globalRole: GlobalRole.FOUNDER_SUPER_ADMIN, deletedAt: null },
      select: { id: true },
    });
    if (founders.length === 0) return;

    await prisma.notification.createMany({
      data: founders.map((f) => ({
        organizationId: null,
        userId: f.id,
        type: input.type,
        title: input.title,
        message: input.message,
        actionUrl: input.actionUrl || '/founder/dashboard',
      })),
    });
  } catch {
    // Non-blocking platform alert helper; core transaction should not fail on notification error
  }
}
