'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { Share2, UserPlus, Users, Loader2, Copy, Check, ChevronRight, AlertTriangle, X } from 'lucide-react';
import { api } from '../../../context/AuthContext';
import { unwrapApiData } from '../../../utils/api';
import { CARD } from '../components/SleeveResultView';
import type { TrendPoint } from '../components/ProgressCharts';

type Coach = { coachUid: string; name: string; since: string | null };
type AthleteRow = { athleteUid: string; name: string; realSessions: number; sessionsThisWeek: number; last: TrendPoint | null; needsReview: boolean };

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function SleeveCoachPage() {
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [coaches, setCoaches] = useState<Coach[] | null>(null);
  const [athletes, setAthletes] = useState<AthleteRow[] | null>(null);
  const [linkCode, setLinkCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [c, a] = await Promise.allSettled([api.get('/sensor-sessions/coaches'), api.get('/sensor-sessions/coach/athletes')]);
    setCoaches(c.status === 'fulfilled' ? unwrapApiData<Coach[]>(c.value) || [] : []);
    setAthletes(a.status === 'fulfilled' ? unwrapApiData<AthleteRow[]>(a.value) || [] : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const makeCode = async () => {
    setBusy('code'); setMsg(null);
    try { setCode(unwrapApiData(await api.post('/sensor-sessions/share-code'))); }
    catch (e) { setMsg({ ok: false, text: errMsg(e, 'Could not create a code.') }); }
    finally { setBusy(null); }
  };

  const revoke = async (c: Coach) => {
    setBusy(c.coachUid);
    try { await api.delete(`/sensor-sessions/coaches/${c.coachUid}`); await load(); }
    finally { setBusy(null); }
  };

  const link = async () => {
    const c = linkCode.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(c)) { setMsg({ ok: false, text: 'Enter the 6-character code from the athlete.' }); return; }
    setBusy('link'); setMsg(null);
    try {
      const r = unwrapApiData<{ name: string }>(await api.post('/sensor-sessions/coach/link', { code: c }));
      setMsg({ ok: true, text: `Linked: ${r.name}` });
      setLinkCode('');
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e, 'Could not link.') });
    } finally { setBusy(null); }
  };

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-3 pb-28 space-y-5 text-[#1C1C1E]">
      <h1 className="text-2xl font-extrabold">Coach</h1>

      {/* Athlete side: share */}
      <section className={`${CARD} p-5 space-y-3`}>
        <h2 className="font-bold flex items-center gap-2"><Share2 size={16} className="text-[#FF4F21]" /> Share my sessions with a coach</h2>
        <p className="text-xs text-[#8E8E93]">Your coach can view your sleeve sessions and add comments. They cannot delete anything. You can stop sharing anytime.</p>
        <AnimatePresence mode="wait">
          {code ? (
            <motion.div key="code" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="rounded-2xl bg-[#FFF1EC] p-4 flex items-center gap-3">
              <div className="flex-1">
                <div className="text-[11px] font-semibold uppercase text-[#FF4F21]">Give this code to your coach</div>
                <div className="text-3xl font-extrabold tracking-[0.3em] tabular-nums">{code.code}</div>
                <div className="text-[11px] text-[#8E8E93]">Works once · expires {new Date(code.expiresAt).toLocaleString()}</div>
              </div>
              <button
                onClick={() => { void navigator.clipboard?.writeText(code.code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                aria-label="Copy code"
                className="min-w-[44px] min-h-[44px] rounded-full bg-white flex items-center justify-center"
              >
                {copied ? <Check size={18} className="text-emerald-600" /> : <Copy size={18} />}
              </button>
            </motion.div>
          ) : (
            <motion.button key="btn" whileTap={{ scale: 0.97 }} onClick={makeCode} disabled={busy === 'code'} className="min-h-[46px] px-5 rounded-full bg-[#FF4F21] text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60">
              {busy === 'code' ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />} Create share code
            </motion.button>
          )}
        </AnimatePresence>
        {coaches && coaches.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">Coaches who can see my sessions</div>
            {coaches.map((c) => (
              <div key={c.coachUid} className="flex items-center gap-2 rounded-2xl bg-[#F7F7F8] px-3 py-2 text-sm">
                <span className="flex-1 font-semibold">{c.name}</span>
                <button onClick={() => revoke(c)} disabled={busy === c.coachUid} className="text-xs font-semibold text-red-600 flex items-center gap-1"><X size={12} /> Stop sharing</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Coach side */}
      <section className={`${CARD} p-5 space-y-3`}>
        <h2 className="font-bold flex items-center gap-2"><UserPlus size={16} className="text-[#FF4F21]" /> I am a coach: add an athlete</h2>
        <div className="flex gap-2">
          <input
            value={linkCode}
            onChange={(e) => { setLinkCode(e.target.value.toUpperCase()); setMsg(null); }}
            maxLength={6}
            placeholder="ATHLETE CODE"
            className="flex-1 min-w-0 min-h-[46px] rounded-2xl bg-[#F2F2F7] px-4 text-lg font-bold tracking-[0.2em] uppercase border-0"
          />
          <button onClick={link} disabled={busy === 'link'} className="shrink-0 min-h-[46px] px-5 rounded-full bg-[#1C1C1E] text-white text-sm font-bold disabled:opacity-60">
            {busy === 'link' ? <Loader2 size={16} className="animate-spin" /> : 'Add'}
          </button>
        </div>
        {msg && <div className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</div>}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-extrabold flex items-center gap-2"><Users size={18} /> My athletes</h2>
        {athletes === null ? (
          <Loader2 className="animate-spin text-[#8E8E93]" />
        ) : athletes.length === 0 ? (
          <div className={`${CARD} p-6 text-center text-sm text-[#8E8E93]`}>No athletes yet. Ask an athlete to create a share code on this page.</div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              {[
                ['Athletes', athletes.length],
                ['Active this week', athletes.filter((a) => a.sessionsThisWeek > 0).length],
                ['Need review', athletes.filter((a) => a.needsReview).length],
              ].map(([k, v]) => (
                <div key={k as string} className={`${CARD} p-4`}>
                  <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">{k}</div>
                  <div className="text-2xl font-extrabold">{v}</div>
                </div>
              ))}
            </div>
            {athletes.map((a, i) => (
              <motion.div key={a.athleteUid} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <Link href={`/sleeve/coach/${a.athleteUid}`} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
                  <div className="h-10 w-10 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center font-extrabold">{a.name.slice(0, 1).toUpperCase()}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm flex items-center gap-2">
                      {a.name}
                      {a.needsReview && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 flex items-center gap-1"><AlertTriangle size={10} /> review</span>}
                    </div>
                    <div className="text-xs text-[#8E8E93]">
                      {a.realSessions} sessions · {a.sessionsThisWeek} this week
                      {a.last ? ` · last ${new Date(a.last.date).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    {a.last?.consistency != null && <div><b>{a.last.consistency}</b> <span className="text-[#8E8E93]">consistency</span></div>}
                    {a.last?.lrMuscleDiff != null && <div className="text-[#8E8E93]">L/R {a.last.lrMuscleDiff}%</div>}
                  </div>
                  <ChevronRight size={16} className="text-[#C7C7CC]" />
                </Link>
              </motion.div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
