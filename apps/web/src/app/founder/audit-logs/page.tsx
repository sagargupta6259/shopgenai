'use client';

import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { apiFetch } from '@/lib/api';

type LogCategory = 'ALL' | 'ADMIN' | 'USER' | 'LOGIN' | 'SECURITY' | 'SYSTEM';

function formatAuditTimes(iso: string) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { ist: iso, utc: iso };
  const ist = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(dt);
  const utc = dt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  return { ist: `${ist} IST`, utc };
}

export default function FounderAuditLogsPage() {
  const [category, setCategory] = useState<LogCategory>('ALL');
  const [logs, setLogs] = useState<any[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [filterMeta, setFilterMeta] = useState<{
    actions: { value: string; count: number }[];
    actorRoles: { value: string; count: number }[];
  }>({ actions: [], actorRoles: [] });
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsErr, setLogsErr] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  async function loadLogs(
    targetPage = 1,
    q = search,
    act = actionFilter,
    role = roleFilter,
  ) {
    setLogsLoading(true);
    setLogsErr('');
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
      });
      if (q.trim()) params.set('search', q.trim());
      if (act !== 'ALL') params.set('action', act);
      if (role !== 'ALL') params.set('actorRole', role);

      const res = await apiFetch(`/founder/audit-logs?${params.toString()}`);
      setLogs(res.data || []);
      setTotalLogs(res.total || 0);
      setPage(res.page || targetPage);
      setTotalPages(res.totalPages || 1);
      if (res.filters) setFilterMeta(res.filters);
    } catch (e: any) {
      setLogsErr(e?.message || 'Could not load audit logs');
    } finally {
      setLogsLoading(false);
    }
  }

  useEffect(() => {
    loadLogs(1, '', 'ALL', 'ALL');
  }, []);

  function applyCategory(cat: LogCategory) {
    setCategory(cat);
    let nextSearch = '';
    let nextRole = 'ALL';
    if (cat === 'ADMIN') nextRole = 'FOUNDER_SUPER_ADMIN';
    if (cat === 'USER') nextRole = 'BUSINESS_OWNER';
    if (cat === 'SYSTEM') nextRole = 'SYSTEM';
    if (cat === 'LOGIN') nextSearch = 'LOGIN';
    if (cat === 'SECURITY') nextSearch = 'REJECTED';
    setSearch(nextSearch);
    setRoleFilter(nextRole);
    setActionFilter('ALL');
    loadLogs(1, nextSearch, 'ALL', nextRole);
  }

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Audit Logs</h1>
          <p className="text-xs text-slate-500">
            Immutable security &amp; operational log stream ({totalLogs.toLocaleString('en-IN')} events · IST &amp; UTC)
          </p>
        </div>

        {/* Quick Audit Category Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL' as LogCategory, label: 'All Events' },
            { id: 'ADMIN' as LogCategory, label: 'Admin Activity' },
            { id: 'USER' as LogCategory, label: 'User Activity' },
            { id: 'LOGIN' as LogCategory, label: 'Login History' },
            { id: 'SECURITY' as LogCategory, label: 'Security Events' },
            { id: 'SYSTEM' as LogCategory, label: 'System Events' },
          ].map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => applyCategory(c.id)}
                className={`rounded-xl px-3.5 py-2 min-h-[38px] text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                    : 'border border-stone-200 bg-white text-slate-700 hover:bg-emerald-50'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadLogs(1, search, actionFilter, roleFilter);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-3" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search action, actor email, entity ID, IP..."
                className="min-h-[38px] w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs text-slate-900"
              />
            </div>
            <select
              value={actionFilter}
              onChange={(e) => {
                const next = e.target.value;
                setActionFilter(next);
                loadLogs(1, search, next, roleFilter);
              }}
              className="min-h-[38px] rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-800 max-w-[200px]"
            >
              <option value="ALL">All Actions</option>
              {filterMeta.actions.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.value} ({a.count})
                </option>
              ))}
            </select>
            <select
              value={roleFilter}
              onChange={(e) => {
                const next = e.target.value;
                setRoleFilter(next);
                loadLogs(1, search, actionFilter, next);
              }}
              className="min-h-[38px] rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-800"
            >
              <option value="ALL">All Roles</option>
              {filterMeta.actorRoles.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.value} ({r.count})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center min-h-[38px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-105"
            >
              Search
            </button>
          </form>

          {logsErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
              {logsErr}
            </div>
          )}

          <div className="space-y-2">
            {logsLoading && logs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Loading audit events...</p>
            ) : logs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No audit events matched your current filters.
              </p>
            ) : (
              logs.map((log) => {
                const times = formatAuditTimes(log.createdAt);
                const isExpanded = expandedLogId === log.id;
                return (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                          <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                          <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                            {log.entityType}
                            {log.entityId ? ` · ${String(log.entityId).slice(0, 12)}` : ''}
                          </span>
                          <span className="rounded-md bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            {log.actorRole}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-2">
                          <span>{log.actor?.email || 'System / Webhook'}</span>
                          {log.organization?.name && <span>· Org: {log.organization.name}</span>}
                          {log.ipAddress && <span className="font-mono">· IP: {log.ipAddress}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="text-[11px] font-medium text-slate-700">{times.ist}</div>
                          <div className="text-[10px] font-mono text-slate-400">{times.utc}</div>
                        </div>
                        {(log.beforeJson || log.afterJson) && (
                          <button
                            type="button"
                            onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                            className="inline-flex items-center justify-center gap-1 min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            Payload
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-2 border-t border-slate-200 pt-2.5">
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">Before</div>
                          <pre className="rounded-lg bg-slate-900 p-2.5 text-[10px] text-slate-100 overflow-x-auto max-h-48">
                            {log.beforeJson ? JSON.stringify(log.beforeJson, null, 2) : 'null'}
                          </pre>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">After</div>
                          <pre className="rounded-lg bg-slate-900 p-2.5 text-[10px] text-slate-100 overflow-x-auto max-h-48">
                            {log.afterJson ? JSON.stringify(log.afterJson, null, 2) : 'null'}
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-600">
            <span>
              Page <strong>{page}</strong> of <strong>{totalPages}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || logsLoading}
                onClick={() => loadLogs(page - 1, search, actionFilter, roleFilter)}
                className="inline-flex items-center justify-center gap-1 min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages || logsLoading}
                onClick={() => loadLogs(page + 1, search, actionFilter, roleFilter)}
                className="inline-flex items-center justify-center gap-1 min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </FounderShell>
  );
}
