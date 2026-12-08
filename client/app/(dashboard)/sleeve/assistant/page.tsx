'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Send, Loader2, Sparkles } from 'lucide-react';
import { api } from '../../../context/AuthContext';
import { unwrapApiData } from '../../../utils/api';
import { CARD } from '../components/SleeveResultView';

type Msg = { from: 'me' | 'ai'; text: string; meta?: string };
type Athlete = { athleteUid: string; name: string };

const SUGGESTED = [
  'Am I improving?',
  'Is there any difference between my legs?',
  'Am I getting fatigued during sessions?',
  'Was my movement consistent today?',
  'Compare my last session with my usual.',
  'What should I discuss with my coach?',
];

export default function SleeveAssistantPage() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [who, setWho] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.get('/sensor-sessions/coach/athletes')
      .then((r) => setAthletes(unwrapApiData<Athlete[]>(r) || []))
      .catch(() => setAthletes([]));
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy]);

  const ask = async (text: string) => {
    const question = text.trim();
    if (!question) { setErr('Type a question first.'); return; }
    setErr(null);
    setQ('');
    setMsgs((m) => [...m, { from: 'me', text: question }]);
    setBusy(true);
    try {
      const res = unwrapApiData<{ answer: string; source: string; sessionsUsed: number; intent?: string }>(
        await api.post('/sensor-sessions/assistant', { question, ...(who ? { athleteUid: who } : {}) }),
      );
      setMsgs((m) => [...m, { from: 'ai', text: res.answer, meta: `ATHLIXIR model · ${res.sessionsUsed} real session${res.sessionsUsed === 1 ? '' : 's'}${res.source === 'rules' ? ' · plain data summary' : res.intent ? ` · topic: ${res.intent.replace(/_/g, ' ')}` : ''}` }]);
    } catch {
      setMsgs((m) => [...m, { from: 'ai', text: 'Sorry, I could not answer right now. Try again in a minute.' }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-[760px] mx-auto px-4 sm:px-6 pt-3 pb-40 space-y-4 text-[#1C1C1E]">
      <div className="flex items-center gap-2">
        <div className="h-10 w-10 rounded-2xl bg-[#FF4F21] text-white flex items-center justify-center"><Sparkles size={20} /></div>
        <div className="flex-1">
          <h1 className="text-xl font-extrabold leading-tight">Ask about your sleeve data</h1>
          <p className="text-xs text-[#8E8E93]">ATHLIXIR’s own model — answers only from your real sessions, with the numbers. No outside AI, no medical advice.</p>
        </div>
      </div>

      {athletes.length > 0 && (
        <select value={who} onChange={(e) => setWho(e.target.value)} className="w-full min-h-[44px] rounded-2xl bg-white border border-black/[0.06] px-4 text-sm font-semibold">
          <option value="">About: me</option>
          {athletes.map((a) => <option key={a.athleteUid} value={a.athleteUid}>About athlete: {a.name}</option>)}
        </select>
      )}

      {msgs.length === 0 && (
        <div className="grid sm:grid-cols-2 gap-2">
          {SUGGESTED.map((s, i) => (
            <motion.button
              key={s}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => ask(s)}
              className={`${CARD} px-4 py-3 text-left text-sm font-medium hover:border-[#FF4F21]/40`}
            >
              {s}
            </motion.button>
          ))}
        </div>
      )}

      <div className="space-y-3">
        <AnimatePresence initial={false}>
          {msgs.map((m, i) => (
            <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={`flex ${m.from === 'me' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${m.from === 'me' ? 'bg-[#FF4F21] text-white rounded-br-lg' : 'bg-white border border-black/[0.05] rounded-bl-lg'}`}>
                {m.text}
                {m.meta && <div className="mt-1.5 text-[10px] text-[#8E8E93]">{m.meta}</div>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {busy && (
          <div className="flex gap-1 pl-2">
            {[0, 1, 2].map((d) => (
              <motion.span key={d} className="h-2 w-2 rounded-full bg-[#FF4F21]" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: d * 0.2 }} />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="fixed left-0 right-0 bottom-[76px] md:bottom-4 md:left-60 px-4 z-30">
        <form
          onSubmit={(e) => { e.preventDefault(); void ask(q); }}
          className="max-w-[760px] mx-auto flex gap-2 bg-white rounded-full border border-black/[0.08] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.25)] p-1.5"
        >
          <input value={q} onChange={(e) => { setQ(e.target.value); setErr(null); }} maxLength={500} placeholder="Ask a question…" className="flex-1 min-h-[44px] rounded-full px-4 text-sm border-0 focus:ring-0" />
          <button type="submit" disabled={busy} aria-label="Send" className="min-w-[44px] min-h-[44px] rounded-full bg-[#FF4F21] text-white flex items-center justify-center disabled:opacity-50">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </form>
        {err && <div className="max-w-[760px] mx-auto text-xs text-red-600 mt-1 px-4">{err}</div>}
      </div>
    </div>
  );
}
