import { BadRequestException, HttpException } from '@nestjs/common';
import { sha256 } from '../common/crypto.util';
import { AuthService } from './auth.service';

describe('AuthService security hardening', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEmailKey = process.env.EMAIL_PROVIDER_KEY;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalEmailKey === undefined) {
      delete process.env.EMAIL_PROVIDER_KEY;
    } else {
      process.env.EMAIL_PROVIDER_KEY = originalEmailKey;
    }
  });

  function createService(overrides?: {
    userRecord?: any;
    existingUser?: any;
  }) {
    const emailVerificationCreate = jest.fn().mockResolvedValue({ id: 'ev-1' });
    const passwordResetCreate = jest.fn().mockResolvedValue({ id: 'pr-1' });
    const userCreate = jest.fn().mockResolvedValue({
      id: 'user-1',
      email: 'owner@test.in',
      fullName: 'Owner',
    });

    const prismaMock: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue(
          overrides && 'userRecord' in overrides ? overrides.userRecord : null,
        ),
      },
      passwordReset: {
        create: passwordResetCreate,
      },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          user: { create: userCreate },
          emailVerification: { create: emailVerificationCreate },
        }),
      ),
    };

    const auditServiceMock: any = { log: jest.fn().mockResolvedValue(undefined) };
    const integrationMock: any = {
      sendTransactionalEmailIfReady: jest.fn().mockResolvedValue({ sent: true }),
    };

    const service = new AuthService(
      prismaMock,
      {} as any,
      auditServiceMock,
      integrationMock,
    );

    return {
      service,
      prismaMock,
      emailVerificationCreate,
      passwordResetCreate,
      integrationMock,
    };
  }

  it('never returns verificationToken in API response and stores only SHA-256 hash', async () => {
    delete process.env.EMAIL_PROVIDER_KEY;
    process.env.NODE_ENV = 'production';

    const { service, emailVerificationCreate } = createService({ userRecord: null });
    const res = await service.register({
      fullName: 'Prod Owner',
      email: 'prod.owner@test.in',
      password: 'StrongPassword!123',
      businessName: 'Prod Store',
    } as any);

    expect((res as any).verificationToken).toBeUndefined();
    expect(res).not.toHaveProperty('verificationToken');

    const stored = emailVerificationCreate.mock.calls[0][0].data;
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('forgotPassword returns identical response for existing, deleted, and non-existent emails without exposing resetToken', async () => {
    delete process.env.EMAIL_PROVIDER_KEY;
    process.env.NODE_ENV = 'production';

    const existingSetup = createService({
      userRecord: {
        id: 'user-existing',
        email: 'existing@test.in',
        deletedAt: null,
      },
    });
    const unknownSetup = createService({ userRecord: null });
    const deletedSetup = createService({
      userRecord: {
        id: 'user-deleted',
        email: 'deleted@test.in',
        deletedAt: new Date(),
      },
    });

    const existingRes = await existingSetup.service.forgotPassword({ email: 'existing@test.in' });
    const unknownRes = await unknownSetup.service.forgotPassword({ email: 'nobody@test.in' });
    const deletedRes = await deletedSetup.service.forgotPassword({ email: 'deleted@test.in' });

    expect(existingRes).toEqual(unknownRes);
    expect(deletedRes).toEqual(unknownRes);
    expect((existingRes as any).resetToken).toBeUndefined();
    expect((unknownRes as any).resetToken).toBeUndefined();

    expect(existingSetup.passwordResetCreate).toHaveBeenCalledTimes(1);
    const storedHash = existingSetup.passwordResetCreate.mock.calls[0][0].data.tokenHash;
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(storedHash).not.toBe(sha256(''));
    expect(unknownSetup.passwordResetCreate).not.toHaveBeenCalled();
    expect(deletedSetup.passwordResetCreate).not.toHaveBeenCalled();
  });

  it('stores 6-digit hashed OTP with 5m expiry, blocks disposable domains & weak passwords, and never returns OTP', async () => {
    const { service, emailVerificationCreate } = createService({ userRecord: null });

    await expect(
      service.register({
        fullName: 'Disposable',
        email: 'bot@mailinator.com',
        password: 'StrongPassword!123',
      } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.register({
        fullName: 'Weak Pass',
        email: 'good@business.in',
        password: 'password123',
      } as any),
    ).rejects.toThrow(BadRequestException);

    const res = await service.register({
      fullName: 'Verified Owner',
      email: 'verified.owner@business.in',
      password: 'StrongPassword!123',
      confirmPassword: 'StrongPassword!123',
      businessName: 'Bharat Traders',
    } as any);

    expect((res as any).otp).toBeUndefined();
    expect((res as any).verificationToken).toBeUndefined();
    expect(res.otpExpiresInSeconds).toBe(300);
    expect(res.resendCooldownSeconds).toBe(60);

    const stored = emailVerificationCreate.mock.calls[0][0].data;
    expect(stored.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.maxAttempts).toBe(5);
    expect(stored.attempts).toBe(0);
    expect(stored.otpExpiresAt.getTime()).toBeGreaterThan(Date.now() + 4 * 60 * 1000);
  });

  it('enforces 60-second resend cooldown on pending verification accounts', async () => {
    const { service, prismaMock } = createService({
      userRecord: {
        id: 'user-pending-1',
        email: 'pending@business.in',
        emailVerified: false,
        deletedAt: null,
      },
    });
    prismaMock.emailVerification = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'ev-latest',
        lastSentAt: new Date(Date.now() - 10 * 1000),
      }),
    };

    await expect(service.resendVerificationOtp('pending@business.in')).rejects.toThrow(
      HttpException,
    );
  });
});
