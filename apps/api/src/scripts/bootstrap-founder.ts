import * as path from 'path';
import * as dotenv from 'dotenv';
dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  try {
    // Ensure the single ShopGen AI All Access plan exists
    await prisma.plan.upsert({
      where: { code: 'ALL_ACCESS' },
      update: {
        name: 'ShopGen AI All Access',
        description: 'Everything your business needs, in one simple plan.',
        priceInr: 299.0,
        currency: 'INR',
        trialDays: 10,
        isActive: true,
        featuresJson: [
          'All business management features',
          'Multi-store management',
          'Sales and billing',
          'Inventory management',
          'Smart Profit Tracker',
          'AI Payment Recovery',
          'AI Advertising Manager',
          'AI Business Advisor',
          'Reports and analytics',
          'Customer management',
        ],
      },
      create: {
        code: 'ALL_ACCESS',
        name: 'ShopGen AI All Access',
        description: 'Everything your business needs, in one simple plan.',
        priceInr: 299.0,
        currency: 'INR',
        trialDays: 10,
        isActive: true,
        featuresJson: [
          'All business management features',
          'Multi-store management',
          'Sales and billing',
          'Inventory management',
          'Smart Profit Tracker',
          'AI Payment Recovery',
          'AI Advertising Manager',
          'AI Business Advisor',
          'Reports and analytics',
          'Customer management',
        ],
      },
    });
    console.log('✓ Single subscription plan "ShopGen AI All Access" (₹299/month, 10-day free trial) ensured.');

    const founderEmail = process.env.FOUNDER_EMAIL?.trim().toLowerCase();
    const founderPassword = process.env.FOUNDER_PASSWORD;
    const founderName = process.env.FOUNDER_NAME?.trim() || 'Sagar Kumar Gupta';

    if (!founderEmail || !founderPassword) {
      console.log('');
      console.log('⚠️  FOUNDER_EMAIL or FOUNDER_PASSWORD environment variables are missing.');
      console.log('   For security, no default Founder account or password was created.');
      console.log('   To create your secure Founder Super Admin account, run:');
      console.log('   FOUNDER_EMAIL="you@domain.com" FOUNDER_PASSWORD="StrongPassword!123" npm run bootstrap:founder');
      console.log('');
      return;
    }

    if (founderPassword.length < 8) {
      console.error('❌ FOUNDER_PASSWORD must be at least 8 characters long.');
      process.exitCode = 1;
      return;
    }

    const passwordHash = await argon2.hash(founderPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const existing = await prisma.user.findUnique({ where: { email: founderEmail } });
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          fullName: founderName,
          passwordHash,
          globalRole: 'FOUNDER_SUPER_ADMIN',
          status: 'ACTIVE',
          emailVerified: true,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        },
      });
      console.log(`✓ Updated Founder Super Admin account for ${founderEmail}.`);
    } else {
      const created = await prisma.user.create({
        data: {
          email: founderEmail,
          fullName: founderName,
          passwordHash,
          globalRole: 'FOUNDER_SUPER_ADMIN',
          status: 'ACTIVE',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: created.id,
          actorRole: 'FOUNDER_SUPER_ADMIN',
          action: 'FOUNDER_ACCOUNT_BOOTSTRAPPED',
          entityType: 'User',
          entityId: created.id,
        },
      });
      console.log(`✓ Created Founder Super Admin account for ${founderEmail}.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
