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
      className="inline-flex items-center gap-2.5 group shrink-0 focus:outline-none"
      aria-label="ShopGen AI — Shop. Smile. Repeat."
    >
      <svg
        viewBox="0 0 40 40"
        className={`${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 transition-transform duration-200 group-hover:scale-[1.03]`}
        fill="none"
      >
        {/* Shopping bag outline */}
        <path
          d="M14 13V10.5C14 7.46 16.46 5 19.5 5H20.5C23.54 5 26 7.46 26 10.5V13"
          stroke="#DCBE7A"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M9.5 13H30.5L32.5 32.5C32.7 34.2 31.35 35.5 29.65 35.5H10.35C8.65 35.5 7.3 34.2 7.5 32.5L9.5 13Z"
          stroke="#DCBE7A"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Crown / AI spark inside bag */}
        <path
          d="M13.5 22L16.5 26.5H23.5L26.5 22L22.5 23.8L20 18.5L17.5 23.8L13.5 22Z"
          stroke="#DCBE7A"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
      </svg>

      <span className="flex flex-col leading-none">
        <span
          className={`font-serif font-bold tracking-tight ${compact ? 'text-lg' : 'text-2xl'} text-[var(--text-primary)]`}
        >
          ShopGen <span className="font-sans font-semibold text-[#DCBE7A]">AI</span>
        </span>
        {!compact && (
          <span className="mt-1 text-[9px] font-medium tracking-[0.26em] text-[#AAB7C8]">
            SHOP ▪ SMILE ▪ REPEAT
          </span>
        )}
      </span>
    </Link>
  );
}
