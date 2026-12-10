'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Calendar, Cpu, ExternalLink, Sparkles, Users } from 'lucide-react';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

interface TeamMemberProfile {
  id: string;
  photoSrc: string;
  nameEn: string;
  nameHi: string;
  roleEn: string;
  roleHi: string;
  branchEn: string;
  branchHi: string;
  detailLabelEn: string;
  detailLabelHi: string;
  detailValueEn: string;
  detailValueHi: string;
  linkedinUrl: string;
  accentGradient: string;
  introEn: string;
  introHi: string;
}

function LinkedInIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

const TEAM_MEMBERS: TeamMemberProfile[] = [
  {
    id: 'member-1',
    photoSrc: '/team/member-1.jpg',
    nameEn: 'Rahul Kumar Gupta',
    nameHi: 'राहुल कुमार गुप्ता',
    roleEn: 'Co-Founder · Product & Core Engineering',
    roleHi: 'सह-संस्थापक · प्रोडक्ट और कोर इंजीनियरिंग',
    branchEn: 'Electrical Engineering · NIT Durgapur',
    branchHi: 'इलेक्ट्रिकल इंजीनियरिंग · एनआईटी दुर्गापुर',
    detailLabelEn: 'Academic Year',
    detailLabelHi: 'शैक्षणिक वर्ष',
    detailValueEn: 'First Year',
    detailValueHi: 'प्रथम वर्ष (First Year)',
    linkedinUrl: 'https://www.linkedin.com/in/rahul-gupta-168912430/',
    accentGradient: 'from-emerald-400 via-teal-400 to-purple-500',
    introEn:
      'Focused on building reliable business infrastructure, hardware-friendly POS workflows, and scalable system architecture for growing Indian retail stores and multi-branch enterprises.',
    introHi:
      'बढ़ते भारतीय रिटेल स्टोर्स और मल्टी-ब्रांच व्यवसायों के लिए विश्वसनीय बिज़नेस इंफ्रास्ट्रक्चर, तेज़ POS बिलिंग और स्केलेबल सिस्टम आर्किटेक्चर निर्माण पर केंद्रित।',
  },
  {
    id: 'member-2',
    photoSrc: '/team/member-2.png',
    nameEn: 'Sagar Kumar Gupta',
    nameHi: 'सागर कुमार गुप्ता',
    roleEn: 'Co-Founder · AI Systems & Software Engineering',
    roleHi: 'सह-संस्थापक · AI सिस्टम्स और सॉफ्टवेयर इंजीनियरिंग',
    branchEn: 'Computer Science & Engineering (CSE)',
    branchHi: 'कंप्यूटर साइंस एंड इंजीनियरिंग (CSE)',
    detailLabelEn: 'Specialization',
    detailLabelHi: 'विशेषज्ञता',
    detailValueEn: 'AI & ML',
    detailValueHi: 'AI और ML',
    linkedinUrl: 'https://www.linkedin.com/in/sagar-kr-gupta-075149415/',
    accentGradient: 'from-purple-400 via-fuchsia-400 to-emerald-400',
    introEn:
      'Architecting intelligent automation, bilingual AI advisory workflows, automated payment recovery intelligence, and modern SaaS user experiences powered by applied machine learning.',
    introHi:
      'अप्लाइड मशीन लर्निंग द्वारा संचालित बुद्धिमान ऑटोमेशन, द्विभाषी AI बिज़नेस सलाहकार, स्मार्ट पेमेंट रिकवरी और आधुनिक SaaS अनुभवों का निर्माण।',
  },
];

export function TeamShowcaseSection({
  variant = 'home',
}: {
  variant?: 'home' | 'about';
}) {
  const { L } = useI18n();
  const isAbout = variant === 'about';

  return (
    <section
      id="team"
      aria-labelledby="team-section-heading"
      className={`gsap-stagger-section relative overflow-hidden bg-gradient-to-b from-[#050E0C] via-[#081518] to-[#061210] text-white ${
        isAbout
          ? 'rounded-3xl border border-emerald-500/25 shadow-2xl shadow-emerald-950/30 py-12 sm:py-16 px-5 sm:px-10'
          : 'border-b border-emerald-950/70 py-20 sm:py-24'
      }`}
    >
      <SectionCanvasBackdrop variant="network" dark />

      {/* Dual Emerald + Purple ambient illumination matching dark SaaS aesthetic */}
      <div className="pointer-events-none absolute -left-24 top-10 h-80 w-80 rounded-full bg-purple-600/20 blur-3xl sg-aurora" />
      <div className="pointer-events-none absolute -right-24 bottom-8 h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl sg-float-slow" />

      <div className={`relative z-10 ${isAbout ? '' : 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'}`}>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.45 }}
          className="text-center max-w-2xl mx-auto"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-purple-400/35 bg-gradient-to-r from-purple-500/15 to-emerald-500/15 backdrop-blur-md px-3.5 py-1 text-xs font-semibold text-emerald-200 mb-4 shadow-sm">
            <Users className="h-3.5 w-3.5 text-purple-300" />
            {L('Founding Builders', 'संस्थापक टीम')}
          </span>

          <h2
            id="team-section-heading"
            className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white"
          >
            {L('Meet the Team Behind ShopGen AI', 'ShopGen AI के पीछे की टीम से मिलें')}
          </h2>

          <p className="mt-3 text-base sm:text-lg text-slate-300 leading-relaxed">
            {L(
              'Building smarter solutions for modern businesses.',
              'आधुनिक बिज़नेस के लिए अधिक स्मार्ट और सरल समाधान बनाना।',
            )}
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8 max-w-5xl mx-auto">
          {TEAM_MEMBERS.map((member) => (
            <Tilt3DCard
              key={member.id}
              maxTilt={3.5}
              dark
              className="gsap-stagger-item group relative flex flex-col rounded-2xl border border-emerald-500/25 bg-[#091916]/90 backdrop-blur-xl overflow-hidden shadow-[0_20px_50px_-15px_rgba(0,0,0,0.65)] ring-1 ring-purple-400/15 hover:border-purple-400/50 transition-all"
            >
              {/* Top Emerald-Purple accent bar */}
              <div className={`h-1.5 w-full bg-gradient-to-r ${member.accentGradient}`} />

              {/* Large Prominent Square Portrait Frame */}
              <div className="p-5 sm:p-6 pb-0">
                <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-emerald-400/25 bg-[#050D0B] ring-1 ring-purple-400/20 shadow-[0_14px_38px_-10px_rgba(16,185,129,0.28)]">
                  <img
                    src={member.photoSrc}
                    alt={`${L(member.nameEn, member.nameHi)} — ${L(member.branchEn, member.branchHi)}`}
                    className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.02]"
                    loading={isAbout ? 'eager' : 'lazy'}
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#050D0B]/55 to-transparent" />
                </div>
                {member.nameEn === 'Rahul Kumar Gupta' && (
                  <p className="mt-3 text-center text-base font-bold tracking-wide text-[#DCBE7A]">
                    {L('NIT Durgapur', 'एनआईटी दुर्गापुर')}
                  </p>
                )}
              </div>

              {/* Card Body — Equally Prominent Structured Metadata */}
              <div className="flex-1 p-5 sm:p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3.5">
                  <div>
                    <h3 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                      {L(member.nameEn, member.nameHi)}
                    </h3>
                    <p className="mt-0.5 text-xs sm:text-sm font-medium text-emerald-300">
                      {L(member.roleEn, member.roleHi)}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
                    <div className="flex items-start gap-2.5 rounded-xl border border-purple-500/20 bg-[#0B1219]/90 px-3.5 py-2.5 min-h-[68px]">
                      <Cpu className="h-4 w-4 text-purple-300 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {L('Branch', 'शाखा / ब्रांच')}
                        </div>
                        <div className="text-sm font-semibold text-slate-100">
                          {L(member.branchEn, member.branchHi)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-[#071311]/90 px-3.5 py-2.5">
                      {member.id === 'member-1' ? (
                        <Calendar className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
                      ) : (
                        <Sparkles className="h-4 w-4 text-purple-300 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {L(member.detailLabelEn, member.detailLabelHi)}
                        </div>
                        <div className="text-sm font-semibold text-slate-100">
                          {L(member.detailValueEn, member.detailValueHi)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {isAbout && (
                    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 text-xs sm:text-sm text-slate-300 leading-relaxed">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300 mb-1">
                        {L('Professional Introduction', 'परिचय')}
                      </div>
                      <p>{L(member.introEn, member.introHi)}</p>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-emerald-950/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <a
                    href={member.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 hover:border-sky-300/50 transition-all"
                  >
                    <LinkedInIcon className="h-3.5 w-3.5 text-sky-300" />
                    <span>{L('LinkedIn', 'लिंक्डइन')}</span>
                    <ExternalLink className="h-3 w-3 opacity-80" />
                  </a>

                  {!isAbout && (
                    <Link
                      href="/about#team"
                      className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:text-purple-300 transition-colors"
                    >
                      {L('Full Profile', 'पूरा विवरण')}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
                {member.nameEn === 'Rahul Kumar Gupta' && (
                  <p className="mt-3 text-center text-base font-bold tracking-wide text-[#DCBE7A]">
                    {L('NIT Durgapur', 'एनआईटी दुर्गापुर')}
                  </p>
                )}
              </div>
            </Tilt3DCard>
          ))}
        </div>
      </div>
    </section>
  );
}
