import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { MotionConfig } from 'framer-motion';
import './globals.css';
import { I18nProvider } from '@/lib/i18n';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'ShopGen AI — AI Business Operating System | Shop. Smile. Repeat.',
  description:
    'Run your entire business smarter with AI. Multi-store management, Smart Profit Tracker, AI Payment Recovery, AI Advertising Manager, Inventory & Billing for Indian SMBs.',
  icons: {
    icon: '/shopgen-logo.png',
    shortcut: '/shopgen-logo.png',
    apple: '/shopgen-logo.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.className} min-h-screen bg-[#f7f6f2] text-slate-900 antialiased selection:bg-emerald-100 selection:text-emerald-950`}>
        <MotionConfig reducedMotion="user">
          <I18nProvider>{children}</I18nProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
