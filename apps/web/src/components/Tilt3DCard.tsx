'use client';

import React, { useRef, useState } from 'react';

/**
 * Interactive 3D perspective cursor-tilt surface with subtle cursor-tracked edge glow.
 * Automatically preserves native touch scrolling on mobile and respects prefers-reduced-motion.
 */
export function Tilt3DCard({
  children,
  className = '',
  maxTilt = 6,
  dark = false,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  dark?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [transform, setTransform] = useState('perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0px)');
  const [spot, setSpot] = useState({ x: 50, y: 50, active: false });

  function handleMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * (maxTilt * 2);
    const ry = (px - 0.5) * (maxTilt * 2);
    setTransform(`perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateZ(6px)`);
    setSpot({ x: px * 100, y: py * 100, active: true });
  }

  function handleLeave() {
    setTransform('perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0px)');
    setSpot((prev) => ({ ...prev, active: false }));
  }

  return (
    <div
      ref={cardRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={{ transform, transformStyle: 'preserve-3d' }}
      className={`relative transition-transform duration-200 ease-out will-change-transform ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: dark
            ? `radial-gradient(360px circle at ${spot.x}% ${spot.y}%, rgba(52, 211, 153, 0.16), transparent 60%)`
            : `radial-gradient(340px circle at ${spot.x}% ${spot.y}%, rgba(16, 185, 129, 0.11), transparent 60%)`,
        }}
      />
      {children}
    </div>
  );
}
