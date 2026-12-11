'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X, Globe, ArrowRight, Mail, MapPin, Phone } from 'lucide-react';
import { BUSINESS_INFO } from '@/lib/business-info';

function InstagramBrandIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="ig-brand-grad" cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#fdf497" />
          <stop offset="5%" stopColor="#fdf497" />
          <stop offset="45%" stopColor="#fd5949" />
          <stop offset="60%" stopColor="#d6249f" />
          <stop offset="90%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#ig-brand-grad)" />
      <rect
        x="5"
        y="5"
        width="14"
        height="14"
        rx="4"
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="12" r="3.4" fill="none" stroke="#ffffff" strokeWidth="1.8" />
      <circle cx="16.4" cy="7.6" r="1.1" fill="#ffffff" />
    </svg>
  );
}

function YouTubeBrandIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#FF0000"
        d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
      />
      <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}
import { BrandLogo } from './BrandLogo';
import { PREMIUM_EASE } from './MotionPrimitives';
import { SectionCanvasBackdrop } from './SectionCanvasBackdrop';
import { useI18n } from '@/lib/i18n';

export function PublicNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { lang, setLang, t } = useI18n();

  const navLinks = [
    { href: '/features', label: t('navFeatures') },
    { href: '/how-it-works', label: t('navHowItWorks') },
    { href: '/pricing', label: t('navPricing') },
    { href: '/about', label: t('navAbout') },
    { href: '/contact', label: t('navContact') },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-stone-200/80 bg-[#f7f6f2]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <BrandLogo />

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-700">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-emerald-700 transition-colors"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 transition"
            title="Switch Language (English / हिंदी)"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-600" />
            {lang === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}
          </button>
          <Link
            href="/login"
            className="rounded-xl px-3.5 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-200/60 hover:text-stone-950 transition"
          >
            {t('login')}
          </Link>
          <Link
            href="/register"
            className="sg-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-700/25 hover:brightness-110 hover:-translate-y-0.5 transition-all"
          >
            {t('startTrial')}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <button
          type="button"
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-700 hover:bg-stone-200/60"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle Menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: PREMIUM_EASE }}
            className="md:hidden overflow-hidden border-t border-stone-200 bg-[#f7f6f2] px-4 py-4 space-y-2"
          >
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="flex items-center min-h-[44px] rounded-xl px-3 text-sm font-medium text-stone-700 hover:bg-white"
              >
                {link.label}
              </Link>
            ))}
            <div className="pt-3 border-t border-stone-200 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700"
              >
                <Globe className="h-3.5 w-3.5 text-emerald-600" />
                {lang === 'en' ? 'Switch to हिंदी' : 'Switch to English'}
              </button>
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-stone-800"
              >
                {t('login')}
              </Link>
              <Link
                href="/register"
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center justify-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3 text-sm font-semibold text-white"
              >
                {t('startTrial')}
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

export function PublicFooter() {
  const { lang, t } = useI18n();
  return (
    <footer className="relative overflow-hidden border-t border-emerald-950/70 bg-[#050D0C] text-slate-300">
      <SectionCanvasBackdrop variant="footer" dark />
      <div className="relative z-10 h-px w-full bg-gradient-to-r from-transparent via-emerald-400/55 to-transparent" />
      <div className="relative z-10 mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          {/* Brand Summary */}
          <div className="space-y-3.5 lg:col-span-4">
            <BrandLogo dark />
            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              {t('footerDesc')}
            </p>
          </div>

          {/* Quick Links */}
          <div className="lg:col-span-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/80 mb-4">
              {t('footerQuickLinks')}
            </h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li><Link href="/" className="hover:text-emerald-300 transition-colors">{t('footerHome')}</Link></li>
              <li><Link href="/features" className="hover:text-emerald-300 transition-colors">{t('navFeatures')}</Link></li>
              <li><Link href="/how-it-works" className="hover:text-emerald-300 transition-colors">{t('navHowItWorks')}</Link></li>
              <li><Link href="/pricing" className="hover:text-emerald-300 transition-colors">{lang === 'hi' ? 'प्राइसिंग (₹299/माह)' : 'Pricing (₹299/mo)'}</Link></li>
              <li><Link href="/#team" className="hover:text-emerald-300 transition-colors">{lang === 'hi' ? 'हमारी टीम से मिलें' : 'Meet Our Team'}</Link></li>
              <li><Link href="/about" className="hover:text-emerald-300 transition-colors">{t('navAbout')}</Link></li>
              <li><Link href="/contact" className="hover:text-emerald-300 transition-colors">{t('navContact')}</Link></li>
            </ul>
          </div>

          {/* Account & Legal */}
          <div className="lg:col-span-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/80 mb-4">
              {t('footerAccountLegal')}
            </h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li><Link href="/login" className="hover:text-emerald-300 transition-colors">{t('footerCustomerLogin')}</Link></li>
              <li><Link href="/register" className="hover:text-emerald-300 transition-colors">{t('footerFreeTrial')}</Link></li>
              <li><Link href="/terms" className="hover:text-emerald-300 transition-colors">{lang === 'hi' ? 'नियम और शर्तें' : 'Terms & Conditions'}</Link></li>
              <li><Link href="/privacy" className="hover:text-emerald-300 transition-colors">{t('footerPrivacy')}</Link></li>
              <li><Link href="/refund-policy" className="hover:text-emerald-300 transition-colors">{lang === 'hi' ? 'रिफंड और कैंसलेशन नीति' : 'Refund & Cancellation Policy'}</Link></li>
              <li><Link href="/shipping-policy" className="hover:text-emerald-300 transition-colors">{lang === 'hi' ? 'शिपिंग और डिलीवरी नीति' : 'Shipping & Delivery Policy'}</Link></li>
            </ul>
          </div>

          {/* Connect With Us */}
          <div className="lg:col-span-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/80 mb-4">
              {t('footerConnect')}
            </h3>
            <ul className="space-y-3 text-sm">
              <li>
                <a
                  href={`mailto:${BUSINESS_INFO.supportEmail}`}
                  className="inline-flex items-center gap-2.5 text-slate-300 hover:text-emerald-300 transition-colors"
                >
                  <Mail className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>{BUSINESS_INFO.supportEmail}</span>
                </a>
              </li>
              <li>
                <a
                  href={`tel:${BUSINESS_INFO.supportPhoneTel}`}
                  className="inline-flex items-center gap-2.5 text-slate-300 hover:text-emerald-300 transition-colors"
                >
                  <Phone className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>{BUSINESS_INFO.supportPhoneDisplay}</span>
                </a>
              </li>
              <li className="inline-flex items-start gap-2.5 text-slate-400">
                <MapPin className="h-4 w-4 shrink-0 text-teal-400 mt-0.5" aria-hidden="true" />
                <span>{BUSINESS_INFO.registeredAddress}</span>
              </li>
            </ul>

            <div className="mt-5 flex items-center gap-3" aria-label="Official Social Channels">
              <motion.a
                href="https://www.instagram.com/shopgenai31/?hl=en"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="ShopGen AI on Instagram"
                title="Instagram (@shopgenai31)"
                whileHover={{ y: -2, scale: 1.07 }}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.18, ease: PREMIUM_EASE }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#0D1E1B] ring-1 ring-emerald-900/70 hover:ring-pink-500/50 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <InstagramBrandIcon className="h-5 w-5" />
              </motion.a>
              <motion.a
                href="https://www.youtube.com/@Shopgenai"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="ShopGen AI on YouTube"
                title="YouTube (@Shopgenai)"
                whileHover={{ y: -2, scale: 1.07 }}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.18, ease: PREMIUM_EASE }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#0D1E1B] ring-1 ring-emerald-900/70 hover:ring-red-500/50 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <YouTubeBrandIcon className="h-5 w-5" />
              </motion.a>
            </div>
          </div>
        </div>

        <div className="mt-10 border-t border-emerald-950/70 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400 text-center sm:text-left">
          <p>© 2026 {BUSINESS_INFO.businessName} (Proprietor: {BUSINESS_INFO.proprietor} • Udyam: {BUSINESS_INFO.udyamNumber}). All rights reserved.</p>
          <p className="text-slate-500">
            {t('footerSupportNote')}
          </p>
        </div>
      </div>
    </footer>
  );
}
