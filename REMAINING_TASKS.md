# ShopGen AI — Remaining Tasks (Post-Private Beta)

All core application features, onboarding, support, SEO, and draft legal pages are complete for **Private Beta**. The remaining items below require **Founder credentials, external approvals, or cloud provisioning**:

1. **Cloud & Domain Provisioning:**
   - Purchase/configure production domain, DNS, and SSL certificates.
   - Provision AWS EC2/Lightsail, PostgreSQL, Redis, and private S3 bucket.
2. **External API Credentials & Approvals:**
   - **Razorpay:** Complete live KYC, create ₹299/month (`29900` paise) plan, and configure live webhook secret.
   - **Email:** Verify sender domain (SPF/DKIM/DMARC) for OTP & transactional emails.
   - **AI Service:** Configure production `AI_API_KEY` and `AI_MODEL` with spend limits.
   - **WhatsApp Cloud API:** Complete Meta Business Verification & template approvals.
   - **Meta / Google Ads:** Complete Meta Marketing API & Google Ads Developer Token approvals.
3. **Legal & Compliance:**
   - Have a qualified legal professional review the draft legal pages (`/privacy`, `/terms`, `/refund-policy`, `/subscription-policy`, `/cookies`, `/acceptable-use`, `/data-deletion`) and replace Founder entity placeholders.
4. **Founder Account:**
   - Set production `FOUNDER_ADMIN_EMAIL` / `FOUNDER_ADMIN_PASSWORD` and enable 2FA.
