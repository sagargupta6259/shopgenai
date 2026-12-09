# ShopGen AI — Domain & DNS Setup Guide

**Status:** `PENDING FOUNDER DOMAIN PURCHASE`

## Recommended Domain Structure
- **Public Website & App:** `example.com` / `app.example.com` -> Next.js (`:3000`)
- **Backend API & Webhooks:** `api.example.com` -> NestJS (`:3001`)
- **Founder Admin:** `app.example.com/founder/login`
- **Support Email:** `support@example.com`

## Required DNS Records (Once Hosting IP Is Provisioned)
| Type | Name | Value |
| :--- | :--- | :--- |
| `A` | `@` | `<SERVER_PUBLIC_IP>` |
| `A` | `app` | `<SERVER_PUBLIC_IP>` |
| `A` | `api` | `<SERVER_PUBLIC_IP>` |
| `TXT` | `@` | SPF/DKIM/DMARC records from Email Provider |
