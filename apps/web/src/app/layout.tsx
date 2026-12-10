import type { Metadata } from 'next';
import { Inter, Playfair_Display, Noto_Sans_Devanagari } from 'next/font/google';
import { MotionConfig } from 'framer-motion';
import './globals.css';
import { I18nProvider } from '@/lib/i18n';

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-serif' });
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-devanagari',
});

export const metadata: Metadata = {
  title: 'ShopGen AI — AI Business Operating System | Shop. Smile. Repeat.',
  description:
    'Run your entire business smarter with AI. Multi-store management, Smart Profit Tracker, AI Payment Recovery, AI Advertising Manager, Inventory & Billing for Indian SMBs.',
  icons: {
    icon: '/shopgen-favicon.svg',
    shortcut: '/shopgen-favicon.svg',
    apple: '/shopgen-favicon.svg',
  },
  other: {
    'facebook-domain-verification': 'n3sauhndyt2o347hlt68ok9pe4mb7h',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${playfair.variable} ${notoDevanagari.variable}`}
      suppressHydrationWarning
    >
      <body
        className={`${inter.className} min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] antialiased selection:bg-[#3B352D] selection:text-[#F5E9D2]`}
      >
        <MotionConfig reducedMotion="user">
          <I18nProvider>{children}</I18nProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
