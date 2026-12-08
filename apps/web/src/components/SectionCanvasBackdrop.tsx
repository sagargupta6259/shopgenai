'use client';

import React, { useEffect, useRef } from 'react';

export type SectionBackdropVariant =
  | 'problems'
  | 'network'
  | 'workflow'
  | 'showcase'
  | 'about'
  | 'footer';

/**
 * Lightweight GPU-friendly Canvas2D animated backdrop giving each ShopGen AI section
 * its own coordinated AI atmosphere (neural graph, flowing energy wave, connected workflow light packets,
 * drifting particles) while pausing offscreen/hidden and honoring prefers-reduced-motion.
 */
export function SectionCanvasBackdrop({
  variant,
  dark = false,
}: {
  variant: SectionBackdropVariant;
  dark?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isCompact = window.innerWidth < 768;

    let rafId = 0;
    let disposed = false;
    let inView = true;
    let tabVisible = !document.hidden;

    const pointer = { x: -9999, y: -9999 };
    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pointer.x = e.clientX - rect.left;
        pointer.y = e.clientY - rect.top;
      } else {
        pointer.x = -9999;
        pointer.y = -9999;
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onVisibility = () => {
      tabVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 },
    );
    observer.observe(canvas);

    const count =
      variant === 'network'
        ? isCompact
          ? 24
          : 44
        : variant === 'workflow'
          ? isCompact
            ? 14
            : 24
          : isCompact
            ? 20
            : 36;

    const nodes = Array.from({ length: count }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * (variant === 'about' ? 0.00025 : 0.00045),
      vy:
        variant === 'problems'
          ? -0.00025 - Math.random() * 0.0003
          : (Math.random() - 0.5) * 0.00042,
      r: 1.4 + (i % 3) * 0.75,
      gold: i % 6 === 0,
    }));

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth || 1200;
      const h = parent?.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const render = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(render);
      if ((!inView || !tabVisible) && now > 120) return;

      const parent = canvas.parentElement;
      const w = parent?.clientWidth || 1200;
      const h = parent?.clientHeight || 420;
      ctx.clearRect(0, 0, w, h);

      const t = now * 0.001;

      // Flowing subtle energy wave layer for showcase / workflow / about
      if (variant === 'showcase' || variant === 'workflow' || variant === 'about' || variant === 'footer') {
        const waveCount = variant === 'footer' ? 2 : 3;
        for (let wIdx = 0; wIdx < waveCount; wIdx++) {
          ctx.beginPath();
          const amp = variant === 'footer' ? 14 : 24 + wIdx * 10;
          const baseY = h * (0.28 + wIdx * 0.24);
          for (let x = 0; x <= w; x += 28) {
            const y =
              baseY +
              Math.sin(x * 0.0045 + t * (0.45 + wIdx * 0.14) + wIdx) * amp +
              Math.cos(x * 0.002 - t * 0.3) * 10;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = dark
            ? wIdx === 1
              ? 'rgba(45, 212, 191, 0.14)'
              : 'rgba(16, 185, 129, 0.11)'
            : 'rgba(5, 150, 105, 0.10)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
      }

      // Travelling light packets along horizontal workflow path
      if (variant === 'workflow' && !prefersReduced) {
        const laneY = h * 0.56;
        for (let p = 0; p < 3; p++) {
          const prog = ((t * 0.16 + p * 0.33) % 1);
          const px = prog * w;
          const py = laneY + Math.sin(prog * Math.PI * 3 + t) * 18;
          const g = ctx.createRadialGradient(px, py, 0, px, py, 26);
          g.addColorStop(0, 'rgba(16, 185, 129, 0.45)');
          g.addColorStop(1, 'rgba(16, 185, 129, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, 26, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Update nodes & draw network connections
      for (const n of nodes) {
        if (!prefersReduced) {
          n.x = (n.x + n.vx + 1) % 1;
          n.y = (n.y + n.vy + 1) % 1;
        }
      }

      const maxDist = variant === 'network' ? 155 : variant === 'footer' ? 125 : 115;
      for (let i = 0; i < nodes.length; i++) {
        let ax = nodes[i].x * w;
        let ay = nodes[i].y * h;

        // Gentle mouse cursor reaction
        if (pointer.x > -1000) {
          const dx = ax - pointer.x;
          const dy = ay - pointer.y;
          const d = Math.hypot(dx, dy);
          if (d < 140 && d > 1) {
            ax += (dx / d) * ((140 - d) * 0.12);
            ay += (dy / d) * ((140 - d) * 0.12);
          }
        }

        ctx.fillStyle = dark
          ? nodes[i].gold
            ? 'rgba(251, 191, 36, 0.48)'
            : 'rgba(52, 211, 153, 0.52)'
          : nodes[i].gold
            ? 'rgba(217, 119, 6, 0.25)'
            : 'rgba(5, 150, 105, 0.28)';
        ctx.beginPath();
        ctx.arc(ax, ay, nodes[i].r, 0, Math.PI * 2);
        ctx.fill();

        if (variant === 'network' || variant === 'footer' || variant === 'problems') {
          for (let j = i + 1; j < nodes.length; j++) {
            const bx = nodes[j].x * w;
            const by = nodes[j].y * h;
            const dist = Math.hypot(ax - bx, ay - by);
            if (dist < maxDist) {
              const alpha = (1 - dist / maxDist) * (dark ? 0.16 : 0.11);
              ctx.strokeStyle = dark
                ? `rgba(45, 212, 191, ${alpha})`
                : `rgba(13, 148, 136, ${alpha})`;
              ctx.lineWidth = 0.9;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
              ctx.stroke();
            }
          }
        }
      }

      if (prefersReduced) cancelAnimationFrame(rafId);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [variant, dark]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
