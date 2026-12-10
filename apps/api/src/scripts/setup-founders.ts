import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaClient, GlobalRole, UserStatus } from '@prisma/client';

const prisma = new PrismaClient();
const REGISTRY_KEY = 'CO_FOUNDER_REGISTRY';

interface CoFounderEntry {
  userId: string;
  email: string;
  name: string;
  tier: 'CO_FOUNDER_1' | 'CO_FOUNDER_2';
  permissions: string[];
  mustChangePassword: boolean;
  isActive: boolean;
  createdAt: string;
}

const DEFAULT_CO_FOUNDER_PERMISSIONS = [
  'VIEW_OVERVIEW',
  'VIEW_BUSINESSES',
  'VIEW_USERS',
  'VIEW_SUBSCRIPTIONS',
  'VIEW_REVENUE',
];

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function main() {
  const mainFounderEmail = (process.env.FOUNDER_EMAIL || '').trim().toLowerCase();

  const existingSetting = await prisma.platformSetting.findUnique({
    where: { key: REGISTRY_KEY },
  });
  const registry: CoFounderEntry[] = Array.isArray(existingSetting?.valueJson)
    ? (existingSetting.valueJson as unknown as CoFounderEntry[])
    : [];

  const slots: Array<{ tier: 'CO_FOUNDER_1' | 'CO_FOUNDER_2'; prefix: string }> = [
    { tier: 'CO_FOUNDER_1', prefix: 'CO_FOUNDER_1' },
    { tier: 'CO_FOUNDER_2', prefix: 'CO_FOUNDER_2' },
  ];

  for (const slot of slots) {
    const name = (process.env[`${slot.prefix}_NAME`] || '').trim();
    const email = (process.env[`${slot.prefix}_EMAIL`] || '').trim().toLowerCase();
    const password = process.env[`${slot.prefix}_PASSWORD`] || '';

    if (!name && !email && !password) {
      console.log(`- ${slot.tier}: empty configuration, skipped.`);
      continue;
    }

    if (!name || !email || !password) {
      console.warn(`⚠️  ${slot.tier}: incomplete configuration (name, email, and password are all required). Skipped.`);
      continue;
    }

    if (!isValidEmail(email)) {
      console.warn(`⚠️  ${slot.tier}: invalid email format. Skipped.`);
      continue;
    }

    if (mainFounderEmail && email === mainFounderEmail) {
      console.warn(`⚠️  ${slot.tier}: cannot overwrite Main Founder email. Skipped.`);
      continue;
    }

    if (password.length < 16) {
      console.warn(`⚠️  ${slot.tier}: temporary password must be at least 16 characters long. Skipped.`);
      continue;
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      console.log(`✓ ${slot.tier} (${email}): account already exists — password preserved (no accidental reset).`);
      if (!registry.some((r) => r.email === email)) {
        registry.push({
          userId: existingUser.id,
          email,
          name: existingUser.fullName,
          tier: slot.tier,
          permissions: DEFAULT_CO_FOUNDER_PERMISSIONS,
          mustChangePassword: false,
          isActive: existingUser.status === UserStatus.ACTIVE,
          createdAt: new Date().toISOString(),
        });
      }
      continue;
    }

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const created = await prisma.user.create({
      data: {
        email,
        fullName: name,
        passwordHash,
        globalRole: GlobalRole.FOUNDER_SUPER_ADMIN,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    registry.push({
      userId: created.id,
      email,
      name,
      tier: slot.tier,
      permissions: DEFAULT_CO_FOUNDER_PERMISSIONS,
      mustChangePassword: true,
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    console.log(`✓ ${slot.tier} (${email}): created securely. You may now remove ${slot.prefix}_PASSWORD from .env.`);
  }

  await prisma.platformSetting.upsert({
    where: { key: REGISTRY_KEY },
    update: { valueJson: registry as any },
    create: { key: REGISTRY_KEY, valueJson: registry as any },
  });
}

main()
  .catch((err) => {
    console.error('Founder setup failed:', err?.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
