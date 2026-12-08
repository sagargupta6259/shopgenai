import React from 'react';
import Link from 'next/link';

export function BrandLogo({
  href = '/',
  dark = false,
  compact = false,
}: {
  href?: string;
  dark?: boolean;
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 group shrink-0 focus:outline-none"
    >
      <img
        src={dark ? '/shopgen-logo-dark.png' : '/shopgen-logo.png'}
        alt="ShopGen AI — Shop. Smile. Repeat."
        className={`w-auto object-contain transition-transform duration-200 group-hover:scale-[1.03] ${
          compact ? 'h-9' : 'h-11'
        }`}
      />
      <span className="sr-only">ShopGen AI — Shop. Smile. Repeat.</span>
    </Link>
  );
}
