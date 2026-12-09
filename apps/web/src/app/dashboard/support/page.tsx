'use client';

import React, { useEffect, useState } from 'react';
import { LifeBuoy, MessageSquarePlus, Send } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';

export default function SupportPage() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [priority, setPriority] = useState('MEDIUM');
  const [message, setMessage] = useState('');
  const [fbCategory, setFbCategory] = useState('USABILITY');
  const [fbSeverity, setFbSeverity] = useState('LOW');
  const [fbComment, setFbComment] = useState('');
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');

  async function loadTickets() {
    try {
      const data = await apiFetch<any[]>('/support/tickets');
      setTickets(Array.isArray(data) ? data : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadTickets();
  }, []);

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setNotice('');
    try {
      await apiFetch('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, category, priority, message }),
      });
      setSubject('');
      setMessage('');
      setNotice('Support ticket created. Our team will respond shortly.');
      await loadTickets();
    } catch (e: any) {
      setErr(e?.message || 'Could not create ticket');
    }
  }

  async function handleFeedback(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setNotice('');
    try {
      await apiFetch('/support/feedback', {
        method: 'POST',
        body: JSON.stringify({ category: fbCategory, severity: fbSeverity, comment: fbComment }),
      });
      setFbComment('');
      setNotice('Thank you! Your beta feedback was submitted privately to the founder.');
    } catch (e: any) {
      setErr(e?.message || 'Could not submit feedback');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Help Center & Support"
        subtitle="Create support tickets, track status, or share private beta feedback."
      />

      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">{notice}</div>}
      {err && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">{err}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreateTicket} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2"><LifeBuoy className="h-4 w-4 text-emerald-600" /> Open Support Ticket</h2>
          <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject (e.g., Need help importing CSV)" className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs" />
          <div className="grid grid-cols-2 gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-stone-200 px-3 py-2 text-xs">
              <option value="GENERAL">General</option>
              <option value="BILLING">Billing (₹299)</option>
              <option value="INVENTORY">Inventory / POS</option>
              <option value="BUG">Bug Report</option>
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-xl border border-stone-200 px-3 py-2 text-xs">
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
            </select>
          </div>
          <textarea required rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your issue..." className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs" />
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
            <Send className="h-3.5 w-3.5" /> Submit Ticket
          </button>
        </form>

        <form onSubmit={handleFeedback} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2"><MessageSquarePlus className="h-4 w-4 text-emerald-600" /> Beta Feedback</h2>
          <div className="grid grid-cols-2 gap-2">
            <select value={fbCategory} onChange={(e) => setFbCategory(e.target.value)} className="rounded-xl border border-stone-200 px-3 py-2 text-xs">
              <option value="USABILITY">Usability</option>
              <option value="BUG">Bug</option>
              <option value="FEATURE_REQUEST">Feature Request</option>
              <option value="AI_QUALITY">AI Advisor Quality</option>
              <option value="MOBILE">Mobile Layout</option>
            </select>
            <select value={fbSeverity} onChange={(e) => setFbSeverity(e.target.value)} className="rounded-xl border border-stone-200 px-3 py-2 text-xs">
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
            </select>
          </div>
          <textarea required rows={3} value={fbComment} onChange={(e) => setFbComment(e.target.value)} placeholder="Share feedback on anything confusing, slow, or missing..." className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs" />
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
            Send Private Feedback
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Your Support Tickets ({tickets.length})</h2>
        {tickets.length === 0 ? (
          <p className="text-xs text-slate-500">No support tickets submitted yet.</p>
        ) : (
          <div className="divide-y divide-stone-100">
            {tickets.map((t) => (
              <div key={t.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-slate-900">{t.subject}</div>
                  <div className="text-slate-600">{t.message}</div>
                  {t.founderReply && <div className="mt-1 text-emerald-700 font-medium">Reply: {t.founderReply}</div>}
                </div>
                <span className="self-start rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  {t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
