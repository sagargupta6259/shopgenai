# Authentication, 6-Digit OTP & Account Recovery Security Report

**Report Date:** 2026-12-09  
**Files:** `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/dto/auth.dto.ts`, `apps/api/src/auth/guards.ts`, `apps/web/src/app/{register,verify-email,forgot-password,reset-password}/page.tsx`

## 1. Registration & Email Verification OTP Security
- **Cryptographic 6-Digit OTP**: Generated via `crypto.randomInt(100000, 1000000)` (`otpHash = sha256(userId + ':' + otp)`) alongside a single-use 32-byte link token (`tokenHash`) for email button clicks.
- **Zero Secret Leakage**: Neither OTPs nor verification/reset tokens are returned in API responses or written to logs.
- **5-Minute Expiration**: Enforces `otpExpiresAt = now + 300s` on OTP checks cleanly.
- **60-Second Resend Cooldown**: `POST /api/auth/resend-verification` checks `lastSentAt`, invalidates previous unused OTPs inside a transaction, and returns `429 Too Many Requests` (`retryAfterSeconds`) if requested before 60 seconds.
- **Brute-Force Lockout**: Tracks `attempts` per `EmailVerification` record (`maxAttempts = 5`) using constant-time `crypto.timingSafeEqual`; reaching 5 failed attempts locks verification for 15 minutes (`429`).
- **Abuse & Disposable Email Prevention**: Rejects disposable email domains (`mailinator.com`, `guerrillamail.com`, `tempmail.com`, `10minutemail.com`, `yopmail.com`, etc.), enforces password strength (`>=8 chars`, upper, lower, number, special char), confirms password match, enforces `@Throttle` limits, and preserves the 10-day free trial (`TRIAL_ACTIVE`) & single-trial phone protection.
- **Welcome Email**: Automatically triggers `WELCOME_TRIAL_ACTIVATED` email upon verified registration.

## 2. Password Recovery & Session Revocation
- **Indistinguishable Forgot Password**: `POST /api/auth/forgot-password` returns the exact same generic response for existing, non-existent, and deleted accounts, issuing a 6-digit recovery OTP (`10m` expiry) + single-use reset link (`60m` expiry).
- **Strong Reset & Confirm Password Check**: `POST /api/auth/reset-password` accepts either `?token` link OR `email + 6-digit OTP` (`attempts < maxAttempts`), validates password strength and `confirmPassword` equality, updates Argon2id `passwordHash`, sets `passwordChangedAt`, and marks all unused `PasswordReset` rows consumed.
- **Immediate Session Revocation (Access + Refresh)**:
  - Revokes all `RefreshToken` rows for the user inside the reset transaction.
  - Encodes `pwdTs` (`passwordChangedAt.getTime()`) into JWT claims (`issueSessionTokens`) and validates `payload.pwdTs >= user.passwordChangedAt.getTime()` inside `JwtAuthGuard`, rejecting all pre-reset JWT access tokens immediately (`401`).
  - Sends `PASSWORD_CHANGED_CONFIRMATION` security alert email on password reset completion.
