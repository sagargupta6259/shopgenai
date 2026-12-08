'use client';

import React from 'react';
import { usePathname } from 'next/navigation';

export function LogoWatermark() {
  const pathname = usePathname();
  const isDarkAuth = pathname === '/founder/login';
  const hasSidebar =
    pathname.startsWith('/dashboard') ||
    (pathname.startsWith('/founder') && pathname !== '/founder/login');

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none fixed inset-0 z-[5] flex items-center justify-center overflow-hidden ${
        hasSidebar ? 'lg:pl-64' : ''
      }`}
    >
      <img
        src={isDarkAuth ? '/shopgen-logo-dark.png' : '/shopgen-logo.png'}
        alt=""
        className={`w-[500px] max-w-[80vw] h-auto object-contain ${
          isDarkAuth ? 'opacity-[0.045]' : 'opacity-[0.032]'
        }`}
      />
    </div>
  );
}
