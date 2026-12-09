'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Bell,
  Bot,
  Calendar,
  Check,
  Clock,
  Copy,
  Lightbulb,
  Mic,
  MicOff,
  PlusCircle,
  RefreshCw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

const samplePromptsEn = [
  'How much profit did I earn today?',
  'Compare this month sales with last month',
  'Which product generates the highest profit?',
  'Which products are running out of stock?',
  'Show repeat & high-value customers',
  'Which customers have pending payments?',
  'What should I purchase next week?',
  'How can I improve my business?',
  'Which store performs best?',
];

const samplePromptsHi = [
  'आज कितना मुनाफा हुआ?',
  'इस महीने और पिछले महीने की बिक्री की तुलना करें',
  'सबसे ज़्यादा मुनाफा किस प्रोडक्ट से हो रहा है?',
  'कौन से प्रोडक्ट कम स्टॉक में हैं?',
  'नियमित और बड़े ग्राहकों का विश्लेषण दिखाएं',
  'किन ग्राहकों का पेमेंट बाकी है?',
  'अगले हफ्ते क्या खरीदना चाहिए?',
  'बिज़नेस बढ़ाने के सुझाव दें',
  'किस स्टोर का प्रदर्शन सबसे अच्छा है?',
];

function renderSafeMarkdown(text: string) {
  const lines = String(text || '').split(/\r?\n/);
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        // Render inline **bold** safely without HTML injection
        const renderInline = (raw: string) => {
          const parts = raw.split(/(\*\*[^*]+\*\*)/g);
          return parts.map((part, idx) =>
            part.startsWith('**') && part.endsWith('**') ? (
              <strong key={idx} className="font-bold text-slate-950">
                {part.slice(2, -2)}
              </strong>
            ) : (
              <React.Fragment key={idx}>{part}</React.Fragment>
            ),
          );
        };

        if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
          return (
            <div key={i} className="text-xs font-bold uppercase tracking-wide text-emerald-900 pt-1">
              {renderInline(trimmed.replace(/^#{2,3}\s+/, ''))}
            </div>
          );
        }
        if (trimmed.startsWith('•') || trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          const content = trimmed.replace(/^(?:•|-|\*)\s*/, '');
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-emerald-600 font-bold">•</span>
              <span>{renderInline(content)}</span>
            </div>
          );
        }
        return <div key={i}>{renderInline(trimmed)}</div>;
      })}
    </div>
  );
}

export default function AdvisorPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const { lang, setLang, t } = useI18n();
  const [question, setQuestion] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi'>(lang);
  const [datePreset, setDatePreset] = useState<'today' | '7d' | '30d' | 'mtd' | 'year'>('30d');
  const [newConvMode, setNewConvMode] = useState(false);

  const [conversations, setConversations] = useState<any[]>([]);
  const [advisorStatus, setAdvisorStatus] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [dailySummary, setDailySummary] = useState<any>(null);
  const [summaryCfg, setSummaryCfg] = useState<any>(null);
  const [streamingText, setStreamingText] = useState('');
  const [loading, setLoading] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [err, setErr] = useState('');
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    setLanguage(lang);
  }, [lang]);

  const samplePrompts = language === 'hi' ? samplePromptsHi : samplePromptsEn;

  const computeDateBounds = useCallback((preset: typeof datePreset) => {
    const now = new Date();
    const from = new Date(now);
    if (preset === 'today') from.setHours(0, 0, 0, 0);
    else if (preset === '7d') from.setDate(now.getDate() - 7);
    else if (preset === 'mtd') {
      from.setDate(1);
      from.setHours(0, 0, 0, 0);
    } else if (preset === 'year') {
      from.setMonth(0, 1);
      from.setHours(0, 0, 0, 0);
    } else from.setDate(now.getDate() - 30);
    return { from: from.toISOString(), to: now.toISOString() };
  }, []);

  const loadAll = useCallback(async () => {
    setErr('');
    const qs = new URLSearchParams();
    if (selectedBusinessId) qs.set('businessId', selectedBusinessId);
    if (selectedStoreId) qs.set('storeId', selectedStoreId);
    const bounds = computeDateBounds(datePreset);
    qs.set('from', bounds.from);
    qs.set('to', bounds.to);

    const scopeQs = new URLSearchParams();
    if (selectedBusinessId) scopeQs.set('businessId', selectedBusinessId);
    if (selectedStoreId) scopeQs.set('storeId', selectedStoreId);

    const [convRes, statusRes, analyticsRes, sumRes, cfgRes] = await Promise.all([
      apiFetch('/ai/conversations').catch(() => []),
      apiFetch('/ai/status').catch(() => null),
      apiFetch(`/ai/analytics-overview?${qs.toString()}`).catch(() => null),
      apiFetch(`/ai/daily-summary?${scopeQs.toString()}`).catch(() => null),
      apiFetch('/ai/daily-summary/settings').catch(() => null),
    ]);
    setConversations(Array.isArray(convRes) ? convRes : []);
    setAdvisorStatus(statusRes);
    setAnalytics(analyticsRes);
    setDailySummary(sumRes);
    setSummaryCfg(cfgRes);
  }, [selectedBusinessId, selectedStoreId, datePreset, computeDateBounds]);

  useEffect(() => {
    loadAll().catch((e: any) => setErr(e?.message || 'Could not load AI advisor workspace'));
  }, [loadAll]);

  function speakText(text: string) {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
      window.speechSynthesis.speak(u);
    } catch {
      // ignore speech synthesis errors safely
    }
  }

  async function ask(q: string) {
    if (!q.trim() || loading) return;
    setLoading(true);
    setStreamingText('');
    setErr('');
    try {
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('shopgen_access_token') : null;
      const orgId =
        typeof window !== 'undefined' ? localStorage.getItem('shopgen_org_id') : null;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (orgId) headers['x-organization-id'] = orgId;

      const resp = await fetch('/api/ai/ask/stream', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          question: q,
          language,
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          datePreset,
          newConversation: newConvMode,
        }),
      });

      if (resp.ok && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalAnswer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            try {
              const ev = JSON.parse(jsonStr);
              if (ev.type === 'chunk' && ev.text) {
                setStreamingText((prev) => prev + ev.text);
              } else if (ev.type === 'done' && ev.conversation?.answer) {
                finalAnswer = ev.conversation.answer;
              }
            } catch {
              // ignore malformed partial frame
            }
          }
        }
        setStreamingText('');
        setQuestion('');
        setNewConvMode(false);
        await loadAll();
        if (finalAnswer) speakText(finalAnswer);
      } else {
        const res = await apiFetch('/ai/ask', {
          method: 'POST',
          body: JSON.stringify({
            question: q,
            language,
            businessId: selectedBusinessId || undefined,
            storeId: selectedStoreId || undefined,
            datePreset,
            newConversation: newConvMode,
          }),
        });
        setQuestion('');
        setNewConvMode(false);
        await loadAll();
        if (res?.answer) speakText(res.answer);
      }
    } catch (e: any) {
      setErr(e?.message || 'Could not answer this question');
      setStreamingText('');
    } finally {
      setLoading(false);
    }
  }

  async function toggleVoiceInput() {
    setErr('');
    setVoiceNote('');
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    if (typeof window === 'undefined') return;
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec || !navigator.mediaDevices?.getUserMedia) {
      setVoiceNote(
        language === 'hi'
          ? 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है — कृपया टेक्स्ट टाइप करें।'
          : 'Voice recognition is not supported on this device/browser. Use text input cleanly.',
      );
      return;
    }

    try {
      // Explicit microphone permission request before listening
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());

      const recognition = new SpeechRec();
      recognition.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setQuestion(transcript);
        }
        setListening(false);
      };
      recognition.onerror = () => {
        setListening(false);
        setVoiceNote('Microphone capture cancelled or unavailable.');
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNote(
        language === 'hi'
          ? 'माइक्रोफ़ोन अनुमति अस्वीकृत। कृपया अनुमति दें या टाइप करें।'
          : 'Microphone permission denied. Type your question or allow microphone access.',
      );
    }
  }

  async function refreshDailySummary() {
    setGeneratingSummary(true);
    setErr('');
    try {
      const res = await apiFetch('/ai/daily-summary/generate', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          notify: true,
        }),
      });
      setDailySummary(res);
    } catch (e: any) {
      setErr(e?.message || 'Failed to generate daily summary');
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function toggleSummarySetting(key: 'enabled' | 'emailNotification') {
    if (!summaryCfg) return;
    try {
      const next = await apiFetch('/ai/daily-summary/settings', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: !summaryCfg[key] }),
      });
      setSummaryCfg(next);
    } catch (e: any) {
      setErr(e?.message || 'Could not update summary settings');
    }
  }

  async function sendFeedback(id: string, feedback: 'UP' | 'DOWN') {
    setErr('');
    try {
      await apiFetch(`/ai/conversations/${id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback }),
      });
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Failed to save feedback');
    }
  }

  function copyAnswer(id: string, text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  }

  const usage = advisorStatus?.usage || analytics?.usage;
  const kpis = analytics?.kpis || {};
  const hideCost = Boolean(analytics?.hideCostAndProfit);

  return (
    <div className="space-y-6 max-w-6xl min-w-0">
      <PageHeader
        title={t('advisorHeading')}
        subtitle={t('advisorSubtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {usage && (
              <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-[11px] font-medium text-slate-700">
                Tokens: <strong>{Number(usage.tokensUsed || 0).toLocaleString('en-IN')}</strong> /{' '}
                {Number(usage.tokenLimit || 150000).toLocaleString('en-IN')}
                {usage.limitReached && (
                  <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    Quota Reached (Fallback Active)
                  </span>
                )}
              </div>
            )}
            {advisorStatus && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                  advisorStatus.llmConfigured
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <Sparkles
                  className={`h-3.5 w-3.5 ${
                    advisorStatus.llmConfigured ? 'text-emerald-600' : 'text-slate-500'
                  }`}
                />
                <span>
                  {advisorStatus.llmConfigured
                    ? `Live LLM (${advisorStatus.provider}/${advisorStatus.model})`
                    : `Verified Deterministic (${advisorStatus.model || 'no API key'})`}
                </span>
              </div>
            )}
          </div>
        }
      />

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {err}
        </div>
      )}

      {/* Financial Summary Cards (Verified Database Analytics) */}
      {analytics && (
        <div className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Verified Revenue ({datePreset.toUpperCase()})</div>
            <div className="mt-1 text-xl font-bold text-slate-950">{formatInr(kpis.revenue || 0)}</div>
            <div className="text-[11px] text-slate-400">{kpis.orderCount || 0} completed orders</div>
          </div>
          {!hideCost && (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Net Profit</div>
                <div className="mt-1 text-xl font-bold text-emerald-700">
                  {formatInr(kpis.netProfit || 0)}
                </div>
                <div className="text-[11px] text-slate-400">
                  Gross margin {kpis.grossMarginPct ?? 0}%
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Operating Expenses</div>
                <div className="mt-1 text-xl font-bold text-rose-700">
                  {formatInr(kpis.expenses || 0)}
                </div>
                <div className="text-[11px] text-slate-400">Gross profit {formatInr(kpis.grossProfit || 0)}</div>
              </div>
            </>
          )}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Inventory Alerts</div>
            <div className="mt-1 text-xl font-bold text-amber-700">
              {kpis.lowStockCount || 0} Low / {kpis.outOfStockCount || 0} Out
            </div>
            <div className="text-[11px] text-slate-400">DB verified stock thresholds</div>
          </div>
        </div>
      )}

      {/* Store Comparison Chart & Daily Business Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Store Performance (Verified Revenue{hideCost ? '' : ' vs Net Profit'})
            </h2>
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as any)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="mtd">Month to Date</option>
              <option value="year">This Year</option>
            </select>
          </div>
          {(analytics?.storeChart || []).length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-400">
              No store sales data yet for this scope.
            </div>
          ) : (
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.storeChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="storeName" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#059669" radius={[4, 4, 0, 0]} name="Revenue" />
                  {!hideCost && (
                    <Bar dataKey="netProfit" fill="#0d9488" radius={[4, 4, 0, 0]} name="Net Profit" />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* AI Daily Business Summary */}
        <div className="lg:col-span-6 rounded-2xl border border-emerald-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-emerald-700" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-950">
                Daily Business Summary ({dailySummary?.date || 'Today'})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {summaryCfg && (
                <>
                  <button
                    type="button"
                    onClick={() => toggleSummarySetting('enabled')}
                    className={`rounded-lg border px-2 py-1 font-semibold ${
                      summaryCfg.enabled
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Daily Alerts: {summaryCfg.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSummarySetting('emailNotification')}
                    className={`rounded-lg border px-2 py-1 font-semibold ${
                      summaryCfg.emailNotification
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Email: {summaryCfg.emailNotification ? 'ON' : 'OFF'}
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={generatingSummary}
                onClick={refreshDailySummary}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${generatingSummary ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {dailySummary?.metrics ? (
            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] text-slate-500">Sales Today</div>
                  <div className="font-bold text-slate-900">
                    {formatInr(dailySummary.metrics.totalSales)}
                  </div>
                </div>
                {!hideCost && (
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Net Profit</div>
                    <div className="font-bold text-emerald-700">
                      {formatInr(dailySummary.metrics.netProfit || 0)}
                    </div>
                  </div>
                )}
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] text-slate-500">Pending Dues</div>
                  <div className="font-bold text-amber-700">
                    {formatInr(dailySummary.metrics.pendingPayments)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] text-slate-500">Recovered Today</div>
                  <div className="font-bold text-teal-700">
                    {formatInr(dailySummary.metrics.recoveredPayments)}
                  </div>
                </div>
              </div>
              {Array.isArray(dailySummary.recommendedActions) &&
                dailySummary.recommendedActions.length > 0 && (
                  <div className="rounded-xl border border-stone-200 bg-[#F7FAF8] p-2.5 text-[11px] text-slate-700">
                    <span className="font-bold text-emerald-900">Next Action: </span>
                    {dailySummary.recommendedActions[0]}
                  </div>
                )}
            </div>
          ) : (
            <div className="text-xs text-slate-400">Loading daily business summary...</div>
          )}
        </div>
      </div>

      {/* Actionable Recommendations */}
      {Array.isArray(analytics?.recommendations) && analytics.recommendations.length > 0 && (
        <div className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Lightbulb className="h-4 w-4 text-amber-500" />
              AI Data-Grounded Recommendations
            </h2>
            <span className="text-[10px] text-slate-500">{analytics.disclaimer}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            {analytics.recommendations.map((rec: any) => (
              <div
                key={rec.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                  <span>{rec.title}</span>
                  {rec.requiresOwnerApproval && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 shrink-0">
                      Owner Approval Required
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">{rec.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Prompt Pills */}
      <div className="flex flex-wrap gap-2">
        {samplePrompts.map((p) => (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => ask(p)}
            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 transition disabled:opacity-60"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Chat Input + Voice + Controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={language}
              onChange={(e) => {
                const val = e.target.value as 'en' | 'hi';
                setLanguage(val);
                setLang(val);
              }}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium"
            >
              <option value="en">English</option>
              <option value="hi">हिंदी (Hindi / Hinglish)</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setNewConvMode(true);
                setQuestion('');
              }}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold ${
                newConvMode
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <PlusCircle className="h-3.5 w-3.5" /> New Conversation
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold ${
                listening
                  ? 'border-rose-400 bg-rose-50 text-rose-700'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {listening ? 'Stop Mic' : 'Voice Input'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (ttsEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
                setTtsEnabled(!ttsEnabled);
              }}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold ${
                ttsEnabled
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              Voice Reply: {ttsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {voiceNote && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] text-amber-900">
            {voiceNote}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t('advisorPlaceholder')}
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <button
            disabled={loading}
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" /> {loading ? t('thinkingBtn') : t('askAiBtn')}
          </button>
        </div>
      </form>

      {/* Live Streaming Answer Card */}
      {loading && streamingText && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/30 p-5 text-sm text-slate-800 flex items-start gap-3">
          <Bot className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5 animate-pulse" />
          <div className="flex-1">{renderSafeMarkdown(streamingText)}</div>
        </div>
      )}

      {/* Conversation History */}
      <div className="space-y-4">
        {conversations.map((c, idx) => {
          const meta = c.meta || c.sqlOrMetricSummary?.meta || null;
          const isLiveLlm = meta?.mode === 'live-llm';
          const followUps: string[] = Array.isArray(meta?.followUps) ? meta.followUps : [];
          const unavailableNotes: string[] = Array.isArray(meta?.unavailableNotes)
            ? meta.unavailableNotes
            : [];

          return (
            <div
              key={c.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">Q: {c.question}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  {meta && (
                    <>
                      <span
                        className={`rounded-full px-2 py-0.5 ${
                          isLiveLlm
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isLiveLlm
                          ? `LLM: ${meta.provider}/${meta.model}`
                          : 'Verified Deterministic'}
                      </span>
                      {meta.cached && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">
                          Cached
                        </span>
                      )}
                      {meta.scopeLabel && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">
                          {meta.scopeLabel}
                        </span>
                      )}
                      {meta.hideCostAndProfit && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">
                          Profit Redacted (Role Scope)
                        </span>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => copyAnswer(c.id, c.answer)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50"
                  >
                    {copiedId === c.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-800 flex items-start gap-3">
                <Bot className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2 min-w-0">
                  {renderSafeMarkdown(c.answer)}
                  {unavailableNotes.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-700" />
                      <div>
                        <span className="font-semibold">Data Availability Note: </span>
                        {unavailableNotes.join(' ')}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {idx === 0 && followUps.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">
                    {language === 'hi' ? 'आगे पूछें:' : 'Follow-up:'}
                  </span>
                  {followUps.map((fu) => (
                    <button
                      key={fu}
                      type="button"
                      disabled={loading}
                      onClick={() => ask(fu)}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 transition disabled:opacity-60"
                    >
                      <Sparkles className="h-3 w-3" /> {fu}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span>Intent: {c.intent}</span>
                  {meta?.dateRange?.label && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> {meta.dateRange.label}
                    </span>
                  )}
                  {(meta?.generatedAt || c.createdAt) && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Freshness:{' '}
                      {new Date(meta?.generatedAt || c.createdAt).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => sendFeedback(c.id, 'UP')}
                    className={`p-1 rounded ${
                      c.feedback === 'UP'
                        ? 'text-emerald-600 bg-emerald-50'
                        : 'hover:text-slate-700'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => sendFeedback(c.id, 'DOWN')}
                    className={`p-1 rounded ${
                      c.feedback === 'DOWN'
                        ? 'text-rose-600 bg-rose-50'
                        : 'hover:text-slate-700'
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
