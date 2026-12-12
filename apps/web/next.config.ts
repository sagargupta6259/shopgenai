import fs from 'fs';
import path from 'path';
import type { NextConfig } from 'next';

function readRootPublicRazorpayKey(): string {
  if (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    return process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  }
  try {
    const rootEnvPath = path.resolve(process.cwd(), '../../.env');
    if (fs.existsSync(rootEnvPath)) {
      const content = fs.readFileSync(rootEnvPath, 'utf8');
      const m =
        content.match(/^NEXT_PUBLIC_RAZORPAY_KEY_ID\s*=\s*"?([^"\r\n]*)"?/m) ||
        content.match(/^RAZORPAY_KEY_ID\s*=\s*"?(rzp_test_[^"\r\n]*)"?/m);
      if (m?.[1]?.trim()) return m[1].trim();
    }
  } catch {
    // ignore fs read errors in edge/worker runtime
  }
  return '';
}

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_RAZORPAY_KEY_ID: readRootPublicRazorpayKey(),
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts', 'framer-motion'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
    ];
  },
  async rewrites() {
    const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:4000';
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
