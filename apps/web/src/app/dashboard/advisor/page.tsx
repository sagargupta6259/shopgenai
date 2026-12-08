'use client';

import React, { useEffect, useState } from 'react';
import { Bot, Send, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

const samplePromptsEn = [
  'How much profit did I make today?',
  "What was yesterday's revenue?",
  'Which product generated the highest profit?',
  'Which store performed best this month?',
  'Which customers have pending payments?',
  'Which products are low in stock?',
  "Show me this month's expenses.",
  'आज कितना प्रॉफिट हुआ?',
];

const samplePromptsHi = [
  'आज कितना प्रॉफिट हुआ?',
  'कल की कुल बिक्री कितनी थी?',
  'किस प्रोडक्ट से सबसे ज़्यादा मुनाफ़ा हुआ?',
  'इस महीने किस स्टोर का प्रदर्शन सबसे अच्छा रहा?',
  'किन ग्राहकों का पेमेंट बाकी है?',
  'कौन से प्रोडक्ट कम स्टॉक में हैं?',
  'इस महीने का कुल खर्च दिखाएं।',
];

export default function AdvisorPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const { lang, setLang, t } = useI18n();
  const [question, setQuestion] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi'>(lang);
  const [conversations, setConversations] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setLanguage(lang);
  }, [lang]);

  const samplePrompts = language === 'hi' ? samplePromptsHi : samplePromptsEn;

  async function load() {
    setErr('');
    const res = await apiFetch('/ai/conversations');
    setConversations(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load advisor history'));
  }, []);

  async function ask(q: string) {
    if (!q.trim() || loading) return;
    setLoading(true);
    setErr('');
    try {
      await apiFetch('/ai/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          language,
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
        }),
      });
      setQuestion('');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not answer this question');
    } finally {
      setLoading(false);
    }
  }

  async function sendFeedback(id: string, feedback: 'UP' | 'DOWN') {
    setErr('');
    try {
      await apiFetch(`/ai/conversations/${id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback }),
      });
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Failed to save feedback');
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader title={t('advisorHeading')} subtitle={t('advisorSubtitle')} />

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {err}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {samplePrompts.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => ask(p)}
            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 transition"
          >
            {p}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row gap-3"
      >
        <select
          value={language}
          onChange={(e) => {
            const val = e.target.value as 'en' | 'hi';
            setLanguage(val);
            setLang(val);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium"
        >
          <option value="en">English</option>
          <option value="hi">हिंदी (Hindi)</option>
        </select>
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
      </form>

      <div className="space-y-4">
        {conversations.map((c) => (
          <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
            <div className="text-xs font-bold text-slate-900">Q: {c.question}</div>
            <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-800 whitespace-pre-line flex items-start gap-3">
              <Bot className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1">{c.answer}</div>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Intent: {c.intent} • Verified SQL Source</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => sendFeedback(c.id, 'UP')} className={`p-1 rounded ${c.feedback === 'UP' ? 'text-emerald-600 bg-emerald-50' : 'hover:text-slate-700'}`}>
                  <ThumbsUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => sendFeedback(c.id, 'DOWN')} className={`p-1 rounded ${c.feedback === 'DOWN' ? 'text-rose-600 bg-rose-50' : 'hover:text-slate-700'}`}>
                  <ThumbsDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
