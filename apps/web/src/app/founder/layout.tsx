'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { apiFetch, clearClientTokens } from '@/lib/api';

export default function FounderLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/founder/login';
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (isLoginPage) {
      setAuthorized(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const me = await apiFetch<{ id: string; globalRole: string }>('/auth/me');
        if (cancelled) return;
        if (me?.globalRole === 'FOUNDER_SUPER_ADMIN') {
          setAuthorized(true);
        } else {
          setAuthorized(false);
          router.replace('/founder/login?reason=founder_only');
        }
      } catch {
        if (cancelled) return;
        setAuthorized(false);
        clearClientTokens();
        router.replace('/founder/login');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoginPage, router]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (!authorized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-page)] text-[var(--text-primary)]">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-6 shadow-xl">
          <div className="flex items-center gap-2 text-[var(--accent-primary)]">
            <ShieldCheck className="h-5 w-5" />
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--accent-primary)] border-t-transparent" />
          </div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Verifying Founder Super Admin credentials…
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
