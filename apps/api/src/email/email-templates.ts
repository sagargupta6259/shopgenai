function escHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapBrandedHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#064e3b,#047857);padding:20px 28px;">
              <div style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">ShopGen AI</div>
              <div style="font-size:12px;color:#d1fae5;margin-top:2px;">Smart Business Management • Inventory • Billing • Recovery • AI</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#f1f5f9;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;">
              <div>Sent securely by <strong>ShopGen AI</strong>.</div>
              <div>If you did not request this email, please ignore it or review your account security settings.</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildVerificationOtpEmail(input: {
  fullName: string;
  otp: string;
  verifyUrl: string;
  expiresMinutes: number;
}) {
  const safeName = escHtml(input.fullName || 'Merchant');
  const safeOtp = escHtml(input.otp);
  const safeUrl = escHtml(input.verifyUrl);
  const subject = 'Your ShopGen AI Verification Code (Expires in 5 Minutes)';

  const html = wrapBrandedHtml(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Verify your ShopGen AI account</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
      Hi ${safeName}, use the one-time 6-digit verification code below to verify your email and activate your <strong>10-day free trial</strong> of ShopGen AI All Access (₹299/month afterward).
    </p>
    <div style="margin:22px 0;padding:18px;border-radius:12px;background-color:#ecfdf5;border:1px solid #a7f3d0;text-align:center;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#065f46;">6-Digit Verification OTP</div>
      <div style="margin-top:6px;font-size:34px;font-weight:800;letter-spacing:8px;color:#064e3b;font-family:monospace;">${safeOtp}</div>
      <div style="margin-top:8px;font-size:12px;color:#047857;">Expires in ${input.expiresMinutes} minutes • Single-use only</div>
    </div>
    <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#475569;">
      Or click the secure verification button below:
    </p>
    <p style="margin:0 0 20px;">
      <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;background-color:#059669;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;border-radius:10px;">
        Verify Email &amp; Start 10-Day Trial
      </a>
    </p>
    <p style="margin:0;font-size:12px;color:#64748b;">Never share this OTP with anyone. ShopGen AI support will never ask for your verification code.</p>
    `,
  );

  const text = `Hi ${input.fullName || 'Merchant'},\n\nYour ShopGen AI 6-digit verification OTP is: ${input.otp}\nIt expires in ${input.expiresMinutes} minutes and can be used only once.\n\nYou can also verify using this link:\n${input.verifyUrl}\n\nNever share this code with anyone.`;

  return { subject, html, text };
}

export function buildWelcomeTrialEmail(input: {
  fullName: string;
  businessName: string;
  trialEndsAt: Date;
  dashboardUrl: string;
}) {
  const safeName = escHtml(input.fullName || 'Merchant');
  const safeBiz = escHtml(input.businessName || 'your business');
  const safeDate = escHtml(input.trialEndsAt.toDateString());
  const safeDash = escHtml(input.dashboardUrl);
  const subject = 'Welcome to ShopGen AI — Your 10-Day Free Trial is Active';

  const html = wrapBrandedHtml(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Welcome to ShopGen AI, ${safeName}!</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
      Your email has been verified and <strong>${safeBiz}</strong> is now live on your <strong>10-day All Access free trial</strong> (active until <strong>${safeDate}</strong>).
    </p>
    <div style="margin:16px 0;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:13px;color:#334155;">
      <strong>Included in ShopGen AI All Access (₹299/month after trial):</strong>
      <ul style="margin:8px 0 0;padding-left:18px;line-height:1.7;">
        <li>Multi-Store POS Billing &amp; Inventory Tracking</li>
        <li>Smart Profit Tracker (COGS &amp; Expenses)</li>
        <li>WhatsApp AI Payment Recovery &amp; Invoice OCR</li>
        <li>AI Business Advisor &amp; AI Advertising Studio</li>
      </ul>
    </div>
    <p style="margin:18px 0 0;">
      <a href="${safeDash}" style="display:inline-block;padding:12px 22px;background-color:#059669;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;border-radius:10px;">
        Open Business Dashboard
      </a>
    </p>
    `,
  );

  const text = `Welcome to ShopGen AI, ${input.fullName || 'Merchant'}!\n\nYour email is verified and ${input.businessName} is active on a 10-day free trial until ${input.trialEndsAt.toDateString()} (₹299/month All Access plan afterward).\n\nOpen your dashboard: ${input.dashboardUrl}`;

  return { subject, html, text };
}

export function buildPasswordResetEmail(input: {
  fullName: string;
  otp: string;
  resetUrl: string;
  otpExpiresMinutes: number;
  linkExpiresMinutes: number;
}) {
  const safeName = escHtml(input.fullName || 'User');
  const safeOtp = escHtml(input.otp);
  const safeUrl = escHtml(input.resetUrl);
  const subject = 'Reset Your ShopGen AI Password';

  const html = wrapBrandedHtml(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Password Reset Request</h1>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
      Hi ${safeName}, we received a request to reset the password for your ShopGen AI account.
    </p>
    <div style="margin:18px 0;padding:16px;border-radius:12px;background-color:#f0fdf4;border:1px solid #bbf7d0;text-align:center;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#166534;">6-Digit Recovery Code</div>
      <div style="margin-top:6px;font-size:32px;font-weight:800;letter-spacing:7px;color:#14532d;font-family:monospace;">${safeOtp}</div>
      <div style="margin-top:6px;font-size:12px;color:#15803d;">OTP valid for ${input.otpExpiresMinutes} minutes • Single-use</div>
    </div>
    <p style="margin:0 0 16px;">
      <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;background-color:#0f172a;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;border-radius:10px;">
        Reset Password via Secure Link
      </a>
    </p>
    <p style="margin:0;font-size:12px;color:#64748b;">
      This reset link expires in ${input.linkExpiresMinutes} minutes. If you did not request a password change, ignore this email — your password stays unchanged.
    </p>
    `,
  );

  const text = `Hi ${input.fullName || 'User'},\n\nUse this single-use 6-digit OTP to reset your ShopGen AI password (valid ${input.otpExpiresMinutes} minutes): ${input.otp}\n\nOr open this secure reset link (valid ${input.linkExpiresMinutes} minutes):\n${input.resetUrl}\n\nIf you did not request this, ignore this email.`;

  return { subject, html, text };
}

export function buildPasswordChangedEmail(input: {
  fullName: string;
  changedAtIso: string;
  loginUrl: string;
}) {
  const safeName = escHtml(input.fullName || 'User');
  const safeTime = escHtml(input.changedAtIso);
  const safeLogin = escHtml(input.loginUrl);
  const subject = 'Security Alert: Your ShopGen AI Password Was Changed';

  const html = wrapBrandedHtml(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Password Successfully Changed</h1>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
      Hi ${safeName}, this confirms your ShopGen AI account password was changed on <strong>${safeTime}</strong>. All previous active sessions have been revoked for your security.
    </p>
    <p style="margin:16px 0;">
      <a href="${safeLogin}" style="display:inline-block;padding:11px 20px;background-color:#059669;color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;">
        Sign In with New Password
      </a>
    </p>
    <p style="margin:0;font-size:12px;color:#b91c1c;">
      If you did NOT make this change, contact ShopGen AI support immediately and reset your password.
    </p>
    `,
  );

  const text = `Hi ${input.fullName || 'User'},\n\nYour ShopGen AI password was changed on ${input.changedAtIso}. All previous sessions were revoked.\nSign in: ${input.loginUrl}\n\nIf you did not authorize this change, contact support immediately.`;

  return { subject, html, text };
}

export function buildBrandedNotificationEmail(input: {
  title: string;
  bodyText: string;
  ctaLabel?: string;
  ctaUrl?: string;
}) {
  const safeTitle = escHtml(input.title);
  const safeBody = escHtml(input.bodyText).replace(/\n/g, '<br/>');
  const ctaHtml =
    input.ctaLabel && input.ctaUrl
      ? `<p style="margin:18px 0 0;"><a href="${escHtml(input.ctaUrl)}" style="display:inline-block;padding:11px 20px;background-color:#059669;color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;">${escHtml(input.ctaLabel)}</a></p>`
      : '';

  const html = wrapBrandedHtml(
    input.title,
    `<h1 style="margin:0 0 12px;font-size:18px;color:#0f172a;">${safeTitle}</h1>
     <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${safeBody}</p>
     ${ctaHtml}`,
  );
  return {
    subject: input.title,
    html,
    text: `${input.title}\n\n${input.bodyText}${input.ctaUrl ? `\n\n${input.ctaUrl}` : ''}`,
  };
}
