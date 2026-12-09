'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Area, AreaChart, CartesianGrid, YAxis } from 'recharts';
import {
  Square, UploadCloud, Trash2, ChevronRight, Loader2,
  CheckCircle2, AlertCircle, Brain, Activity,
  Usb,
} from 'lucide-react';
import { api } from '../../context/AuthContext';
import { unwrapApiData } from '../../utils/api';
import { Leg, MAX_SESSION_SEC, SleeveStatus } from '../../lib/sleeve/protocol';
import { SerialSleeveSource, SimSleeveSource, SleeveSource, webSerialSupport } from '../../lib/sleeve/sources';
import { SleeveRecorder } from '../../lib/sleeve/recorder';
import SleeveHero from './components/SleeveHero';
import SleeveResultView, {
  CARD, ChartBox, GRADIENTS, L_COLOR, R_COLOR, SimulatedBadge, SleeveResult,
} from './components/SleeveResultView';

const MUSCLES = [
  { id: 'gastrocnemius_medial', label: 'Calf — inner' },
  { id: 'gastrocnemius_lateral', label: 'Calf — outer' },
  { id: 'soleus', label: 'Soleus (deep calf)' },
  { id: 'tibialis_anterior', label: 'Shin (front)' },
  { id: 'peroneus_longus', label: 'Shin (outer)' },
  { id: 'vastus_medialis', label: 'Quad — inner' },
  { id: 'rectus_femoris', label: 'Quad — front' },
  { id: 'biceps_femoris', label: 'Hamstring' },
  { id: 'other', label: 'Other' },
];
const ACTIVITIES = ['running', 'walking', 'jumps', 'drills', 'other'];

type SessionListItem = {
  id: string; activity: string; muscle: string; startedAt: string; durationSec: number;
  simulated: boolean; legsPresent: Leg[]; status: string;
  summary: { combined?: { cadence_spm?: number } | null; alertCount: number; quality: number | null; rmsSymmetryPct: number | null } | null;
};
type MlStatus = {
  realSessions: number; minSessions: number;
  model: { classes: string[]; cvSessionAccuracy: number | null; trainedOnSessions: number | null; trainedAt: string | null } | null;
};
type LegUi = { name: string; status: SleeveStatus | null; rate: number };
type Phase = 'idle' | 'recording' | 'review' | 'uploading';

const STEPS = ['Connect', 'Set up', 'Record', 'Results'];

export default function SleevePage() {
  const reduce = useReducedMotion();
  const [demo, setDemo] = useState(false);
  const [support, setSupport] = useState<{ ok: boolean; reason?: string }>({ ok: true });
  const [legsUi, setLegsUi] = useState<Partial<Record<Leg, LegUi>>>({});
  const [connecting, setConnecting] = useState<Leg | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muscle, setMuscle] = useState(MUSCLES[0].id);
  const [activity, setActivity] = useState(ACTIVITIES[0]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState<{ i: number; eL?: number; eR?: number; aL?: number; aR?: number }[]>([]);
  const [result, setResult] = useState<{ id: string; result: SleeveResult | null; status: string } | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[] | null>(null);
  const [ml, setMl] = useState<MlStatus | null>(null);
  const [rpe, setRpe] = useState<number | null>(null);
  const [surface, setSurface] = useState('');
  const [footwear, setFootwear] = useState('');
  const [notes, setNotes] = useState('');

  const sources = useRef<Partial<Record<Leg, SleeveSource>>>({});
  const recorder = useRef(new SleeveRecorder());
  const packetCount = useRef<Record<Leg, number>>({ L: 0, R: 0 });

  // Wired only: the pods connect by USB cable (Web Serial, Chrome/Edge on a laptop/PC).
  useEffect(() => setSupport(webSerialSupport()
    ? { ok: true }
    : { ok: false, reason: 'Wired mode needs Chrome or Edge on a laptop/PC (Web Serial). Phones and Safari cannot read USB.' }), []);

  // Free hosting sleeps: wake the analysis service as soon as this page opens.
  useEffect(() => { api.get('/sensor-sessions/warmup').catch(() => undefined); }, []);
  const lastBody = useRef<Record<string, unknown> | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const res = await api.get('/sensor-sessions');
      const list = unwrapApiData<SessionListItem[]>(res);
      setSessions(Array.isArray(list) ? list : []);
    } catch {
      setSessions([]);
    }
    try {
      setMl(unwrapApiData<MlStatus>(await api.get('/sensor-sessions/ml/status')));
    } catch {
      setMl(null);
    }
  }, []);
  useEffect(() => { void loadSessions(); }, [loadSessions]);

  // Live charts, timer and packet rate, 5x per second.
  useEffect(() => {
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      const lv = recorder.current.live;
      const n = Math.max(lv.L?.env.length ?? 0, lv.R?.env.length ?? 0);
      setLive(Array.from({ length: n }, (_, i) => ({ i, eL: lv.L?.env[i], eR: lv.R?.env[i], aL: lv.L?.acc[i], aR: lv.R?.acc[i] })));
      const dt = (now - last) / 1000;
      last = now;
      const rates = { L: Math.round(packetCount.current.L / dt), R: Math.round(packetCount.current.R / dt) };
      packetCount.current = { L: 0, R: 0 };
      setLegsUi((u) => {
        const c = { ...u };
        (['L', 'R'] as Leg[]).forEach((l) => {
          if (c[l]) c[l] = { ...c[l]!, rate: rates[l] };
        });
        return c;
      });
      if (recorder.current.recording) setElapsed(recorder.current.elapsedSec());
      else if (phase === 'recording') setPhase('review'); // auto-stop at 120 s
    }, 200);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => () => { Object.values(sources.current).forEach((s) => s?.disconnect()); }, []);

  const attach = (src: SleeveSource) => {
    const leg = src.leg;
    src.onPacket = (p, at) => { packetCount.current[leg] += 1; recorder.current.push(p, at); };
    src.onStatus = (s) => setLegsUi((u) => ({ ...u, [leg]: { ...(u[leg] || { name: src.name, rate: 0 }), status: s } }));
    src.onDisconnect = () => {
      delete sources.current[leg];
      delete recorder.current.live[leg];
      setLegsUi((u) => { const c = { ...u }; delete c[leg]; return c; });
    };
    sources.current[leg] = src;
    setLegsUi((u) => ({ ...u, [leg]: { name: src.name, status: u[leg]?.status ?? null, rate: 0 } }));
  };

  const connect = async (leg: Leg) => {
    setError(null);
    setConnecting(leg);
    try {
      sources.current[leg]?.disconnect();
      const src = demo ? new SimSleeveSource(leg) : await SerialSleeveSource.connect(leg);
      attach(src);
      try {
        await src.start();
      } catch (err) {
        src.disconnect();
        throw err;
      }
    } catch (e) {
      const msg = (e as Error)?.message || String(e);
      if (!/cancel/i.test(msg)) setError(`Could not connect ${leg === 'L' ? 'left' : 'right'}: ${msg}`);
    } finally {
      setConnecting(null);
    }
  };

  const startRecording = () => {
    const names: Partial<Record<Leg, string>> = {};
    (Object.keys(sources.current) as Leg[]).forEach((l) => { names[l] = sources.current[l]!.name; });
    recorder.current.begin(names);
    setResult(null);
    setElapsed(0);
    setPhase('recording');
  };
  const stopRecording = () => { recorder.current.end(); setPhase('review'); };

  const isSimulated = Object.values(sources.current).some((s) => s?.simulated);

  const upload = async () => {
    setPhase('uploading');
    setError(null);
    try {
      const fw = Object.values(legsUi).find((l) => l?.status)?.status?.firmwareVersion;
      const body = {
        ...recorder.current.buildPayload({ activity, muscle, simulated: isSimulated, firmwareVersion: fw }),
        ...(rpe ? { rpe } : {}),
        ...(surface ? { surface } : {}),
        ...(footwear.trim() ? { footwear: footwear.trim().slice(0, 40) } : {}),
        ...(notes.trim() ? { notes: notes.trim().slice(0, 500) } : {}),
      };
      if (Object.keys(body.legs).length === 0) throw new Error('Recording too short — record at least a few seconds.');
      lastBody.current = body;
      const saved = unwrapApiData<{ id: string; result: SleeveResult | null; status: string }>(await api.post('/sensor-sessions', body, { timeout: 240_000 }));
      setResult(saved);
      setPhase('idle');
      setRpe(null);
      setNotes('');
      void loadSessions();
      setTimeout(() => document.getElementById('sleeve-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    } catch (e: unknown) {
      const err = e as { response?: { status?: number; data?: { message?: string } }; message?: string };
      const msg = /timeout/i.test(err.message || '') ? 'The server took too long. Your recording is still here — tap Save again.' : err.response?.data?.message || err.message || 'Upload failed';
      setError(err.response?.status === 403 ? `${msg} Go to Profile → consent.` : msg);
      setPhase('review');
    }
  };

  /** Analysis failed (service asleep): delete the failed record and send the same recording again. */
  const retryAnalysis = async () => {
    const body = lastBody.current;
    const failedId = (result as { id?: string } | null)?.id;
    if (!body) return;
    setPhase('uploading');
    setError(null);
    try {
      const saved = unwrapApiData<{ id: string; result: SleeveResult | null; status: string }>(await api.post('/sensor-sessions', body, { timeout: 240_000 }));
      if (failedId && saved.status !== 'ANALYSIS_FAILED') await api.delete(`/sensor-sessions/${failedId}`).catch(() => undefined);
      setResult(saved);
      void loadSessions();
    } catch (e: unknown) {
      setError((e as Error)?.message || 'Retry failed');
    } finally {
      setPhase('idle');
    }
  };

  const connected = Object.keys(legsUi) as Leg[];
  // BioAmp-only pods have no accelerometer: hide impact charts.
  const liveAccel = connected.some((l) => legsUi[l]?.status?.adxlOk);
  const step = result ? 3 : phase !== 'idle' ? 2 : connected.length ? 1 : 0;

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-5 pb-28 space-y-5 font-poppins text-[#1C1C1E]">
      <SleeveHero legs={{ L: !!legsUi.L, R: !!legsUi.R }} recording={phase === 'recording'} />

      {/* Stepper */}
      <div className="flex items-center gap-2">
        {STEPS.map((s, i) => (
          <div key={s} className="flex-1">
            <div className="h-1.5 rounded-full bg-[#E5E5EA] overflow-hidden">
              <motion.div className="h-full bg-[#FF4F21]" initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.4 }} />
            </div>
            <div className={`mt-1.5 text-[11px] font-semibold ${i <= step ? 'text-[#FF4F21]' : 'text-[#AEAEB2]'}`}>{i + 1}. {s}</div>
          </div>
        ))}
      </div>

      {/* Mode switch */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex bg-white rounded-full p-1 border border-black/[0.05]">
          {[{ d: false, label: 'Real sleeve' }, { d: true, label: 'Demo' }].map((m) => (
            <button
              key={m.label}
              disabled={phase !== 'idle' || connected.length > 0}
              onClick={() => setDemo(m.d)}
              className={`relative z-10 px-5 min-h-[40px] rounded-full text-sm font-semibold transition-colors disabled:cursor-not-allowed ${demo === m.d ? 'text-white' : 'text-[#8E8E93]'}`}
            >
              {demo === m.d && (
                <motion.span layoutId="mode-pill" className="absolute inset-0 -z-10 rounded-full bg-[#FF4F21]" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />
              )}
              {m.label}
            </button>
          ))}
        </div>
        {demo && <span className="text-xs text-[#8E8E93] flex items-center gap-1">Fake signals to try the app. Saved as <SimulatedBadge /></span>}
      </div>
      {!demo && !support.ok && (
        <p className="text-sm text-red-800 bg-red-50 rounded-2xl px-4 py-3 flex gap-2">
          <Usb size={16} className="shrink-0 mt-0.5" /> {support.reason} Demo mode still works.
        </p>
      )}

      {/* 1. Connect */}
      <div className="grid grid-cols-2 gap-3">
        {(['L', 'R'] as Leg[]).map((leg) => {
          const ui = legsUi[leg];
          return (
            <motion.div key={leg} layout className={`${CARD} p-4`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">{leg === 'L' ? 'Left leg' : 'Right leg'}</div>
                  <div className="font-extrabold text-base truncate">{ui ? ui.name : 'Off'}</div>
                </div>
                <div className={`h-10 w-10 shrink-0 rounded-2xl flex items-center justify-center ${ui ? 'bg-[#FF4F21] text-white' : 'bg-[#F2F2F7] text-[#AEAEB2]'}`}>
                  {ui ? <CheckCircle2 size={20} /> : <Usb size={20} />}
                </div>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                {ui ? (
                  <motion.div key="on" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 space-y-2">
                    <SignalBars rate={ui.rate} />
                    <div className="text-[11px] text-[#8E8E93]">
                      {ui.status ? (ui.status.adxlOk ? 'Muscle + impact sensor' : 'Muscle sensor only') : '…'}
                    </div>
                    <button onClick={() => sources.current[leg]?.disconnect()} disabled={phase === 'recording'} className="text-xs font-semibold text-[#8E8E93] underline disabled:opacity-40">
                      Disconnect
                    </button>
                  </motion.div>
                ) : (
                  <motion.button
                    key="off"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => connect(leg)}
                    disabled={connecting !== null || phase !== 'idle' || (!demo && !support.ok)}
                    className="mt-3 w-full min-h-[46px] rounded-full text-sm font-semibold text-white bg-[#FF4F21] disabled:opacity-40 flex items-center justify-center gap-2 shadow-[0_8px_20px_-8px_rgba(255,79,33,0.7)]"
                  >
                    {connecting === leg ? <Loader2 size={16} className="animate-spin" /> : demo ? <Activity size={16} /> : <Usb size={16} />}
                    {demo ? `Connect ${leg}` : `USB ${leg}`}
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>

      {/* 2. Set up */}
      <div className={`${CARD} p-4 space-y-3`}>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93] mb-2">Activity</div>
          <div className="flex flex-wrap gap-2">
            {ACTIVITIES.map((a) => (
              <button
                key={a}
                disabled={phase !== 'idle'}
                onClick={() => setActivity(a)}
                className={`px-4 min-h-[38px] rounded-full text-sm font-semibold capitalize transition ${activity === a ? 'bg-[#FF4F21] text-white' : 'bg-[#F2F2F7] text-[#3A3A3C]'}`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">Electrodes on</span>
          <select value={muscle} onChange={(e) => setMuscle(e.target.value)} disabled={phase !== 'idle'} className="mt-1.5 w-full min-h-[46px] rounded-2xl border-0 bg-[#F2F2F7] px-4 text-sm font-medium focus:ring-2 focus:ring-[#FF4F21]">
            {MUSCLES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      </div>

      {/* Live */}
      <AnimatePresence>
        {connected.length > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className={`grid gap-3 ${liveAccel ? 'md:grid-cols-2' : ''}`}>
            <ChartBox title="Live muscle" right={<LiveDot />}>
              <AreaChart data={live}>
                {GRADIENTS}
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Area dataKey="eL" stroke={L_COLOR} fill="url(#gL)" strokeWidth={1.6} isAnimationActive={false} />
                <Area dataKey="eR" stroke={R_COLOR} fill="url(#gR)" strokeWidth={1.6} isAnimationActive={false} />
              </AreaChart>
            </ChartBox>
            {liveAccel && <ChartBox title="Live impact (g)" right={<LiveDot />}>
              <AreaChart data={live}>
                {GRADIENTS}
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Area dataKey="aL" stroke={L_COLOR} fill="url(#gL)" strokeWidth={1.6} isAnimationActive={false} />
                <Area dataKey="aR" stroke={R_COLOR} fill="url(#gR)" strokeWidth={1.6} isAnimationActive={false} />
              </AreaChart>
            </ChartBox>}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Record */}
      <div className={`${CARD} p-6 flex flex-col items-center gap-4`}>
        <RecordButton
          phase={phase}
          elapsed={elapsed}
          disabled={connected.length === 0}
          reduce={!!reduce}
          onStart={startRecording}
          onStop={stopRecording}
        />
        <div className="text-center">
          <div className="text-3xl font-extrabold tabular-nums">
            {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}
          </div>
          <div className="text-xs text-[#8E8E93]">
            {phase === 'idle' && (connected.length ? 'Tap to start recording' : 'Connect at least one leg first')}
            {phase === 'recording' && `Recording · max ${MAX_SESSION_SEC / 60}:00`}
            {phase === 'review' && connected.map((l) => {
              const s = recorder.current.stats(l);
              return s ? <span key={l} className="mr-3">{l}: {s.seconds.toFixed(1)} s{s.lost ? ` · ${s.lost} lost` : ''}</span> : null;
            })}
            {phase === 'uploading' && 'Analysing… first save after a break can take up to a minute.'}
          </div>
        </div>
        <AnimatePresence>
          {(phase === 'review' || phase === 'uploading') && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="w-full max-w-md space-y-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93] mb-1.5">How hard did it feel? (RPE 1–10, optional)</div>
                <div className="grid grid-cols-10 gap-1">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
                    <button
                      key={v}
                      onClick={() => setRpe(rpe === v ? null : v)}
                      className={`min-h-[38px] rounded-xl text-sm font-bold transition ${rpe === v ? 'bg-[#FF4F21] text-white' : 'bg-[#F2F2F7] text-[#3A3A3C]'}`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={surface} onChange={(e) => setSurface(e.target.value)} className="min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-sm border-0">
                  <option value="">Surface (optional)</option>
                  {['synthetic track', 'grass', 'road', 'treadmill', 'indoor court', 'sand', 'other'].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
                <input value={footwear} onChange={(e) => setFootwear(e.target.value)} maxLength={40} placeholder="Footwear (optional)" className="min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-sm border-0" />
              </div>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} placeholder="Notes, e.g. 6 × 60 m sprints (optional)" className="w-full rounded-2xl bg-[#F2F2F7] px-3 py-2 text-sm border-0 resize-none" />
            <div className="flex gap-2 w-full">
              <button onClick={() => setPhase('idle')} disabled={phase === 'uploading'} className="flex-1 min-h-[50px] rounded-full bg-[#F2F2F7] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
                <Trash2 size={16} /> Discard
              </button>
              <motion.button whileTap={{ scale: 0.96 }} onClick={upload} disabled={phase === 'uploading'} className="flex-[1.4] min-h-[50px] rounded-full bg-[#FF4F21] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-70 shadow-[0_10px_24px_-10px_rgba(255,79,33,0.8)]">
                {phase === 'uploading' ? <Loader2 size={18} className="animate-spin" /> : <UploadCloud size={18} />}
                {phase === 'uploading' ? 'Analysing…' : 'Save & analyse'}
              </motion.button>
            </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {error && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-sm text-red-800 bg-red-50 rounded-2xl px-4 py-3 flex gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" /> {error}
          </motion.p>
        )}
      </AnimatePresence>

      {/* 4. Results */}
      {result && (
        <motion.section id="sleeve-result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3 scroll-mt-4">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold">Your results</h2>
            {result.result?.simulated && <SimulatedBadge />}
            <Link href={`/sleeve/${result.id}`} className="ml-auto text-sm font-semibold text-[#FF4F21]">Open →</Link>
          </div>
          {result.result ? (
            <SleeveResultView result={result.result} />
          ) : (
            <div className="text-sm text-orange-800 bg-orange-50 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3">
              <span>The analysis service was waking up, so this recording was saved without results.</span>
              {lastBody.current && (
                <button onClick={retryAnalysis} disabled={phase === 'uploading'} className="rounded-full bg-[#FF4F21] text-white text-xs font-semibold px-4 py-2 disabled:opacity-50">
                  {phase === 'uploading' ? 'Analysing…' : 'Analyse again'}
                </button>
              )}
            </div>
          )}
        </motion.section>
      )}

      {/* AI model status */}
      {ml && <MlCard ml={ml} onTrained={(m) => setMl(m)} />}

      {/* History */}
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">My sessions</h2>
        {sessions === null ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-2xl bg-white animate-pulse" />)}</div>
        ) : sessions.length === 0 ? (
          <div className={`${CARD} p-6 text-center text-sm text-[#8E8E93]`}>
            <Activity className="mx-auto mb-2 text-[#FF4F21]" /> No sessions yet. Connect, record, then save.
          </div>
        ) : (
          sessions.map((s, i) => (
            <motion.div key={s.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}>
              <Link href={`/sleeve/${s.id}`} className={`${CARD} flex items-center gap-3 px-4 py-3 active:scale-[0.99] transition`}>
                <div className="h-10 w-10 shrink-0 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center font-extrabold text-xs">
                  {s.legsPresent?.join('')}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm flex items-center gap-2 capitalize">{s.activity} {s.simulated && <SimulatedBadge />}</div>
                  <div className="text-xs text-[#8E8E93] truncate">
                    {new Date(s.startedAt).toLocaleDateString()} · {Math.round(s.durationSec)} s · {s.muscle.replace(/_/g, ' ')}
                  </div>
                </div>
                <div className="text-right text-xs">
                  {s.summary?.combined?.cadence_spm != null && <div className="font-bold">{s.summary.combined.cadence_spm} <span className="font-normal text-[#8E8E93]">spm</span></div>}
                  {s.summary?.rmsSymmetryPct != null && <div className="text-[#8E8E93]">L/R {s.summary.rmsSymmetryPct}%</div>}
                  {s.status !== 'COMPLETED' && <div className="text-orange-700">Failed</div>}
                </div>
                <ChevronRight size={16} className="text-[#C7C7CC]" />
              </Link>
            </motion.div>
          ))
        )}
      </section>
    </div>
  );
}

function LiveDot() {
  return (
    <span className="flex items-center gap-1.5 text-[10px] font-bold text-[#FF4F21]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#FF4F21] animate-pulse" /> LIVE
    </span>
  );
}

function SignalBars({ rate }: { rate: number }) {
  // firmware sends 50 packets/s; the bars show how much is arriving
  const level = rate >= 45 ? 4 : rate >= 30 ? 3 : rate >= 15 ? 2 : rate > 0 ? 1 : 0;
  return (
    <div className="flex items-end gap-1 h-4" title={`${rate} packets/s`}>
      {[1, 2, 3, 4].map((b) => (
        <motion.span
          key={b}
          className="w-1.5 rounded-sm"
          style={{ height: `${b * 25}%` }}
          animate={{ backgroundColor: b <= level ? '#FF4F21' : '#E5E5EA' }}
        />
      ))}
      <span className="ml-1.5 text-[11px] text-[#8E8E93] leading-none">{rate}/s</span>
    </div>
  );
}

function RecordButton({ phase, elapsed, disabled, reduce, onStart, onStop }: {
  phase: Phase; elapsed: number; disabled: boolean; reduce: boolean; onStart: () => void; onStop: () => void;
}) {
  const R = 58;
  const C = 2 * Math.PI * R;
  const frac = Math.min(1, elapsed / MAX_SESSION_SEC);
  const recording = phase === 'recording';
  return (
    <div className="relative h-[136px] w-[136px]">
      {recording && !reduce && (
        <motion.span
          className="absolute inset-2 rounded-full bg-[#FF4F21]"
          animate={{ scale: [1, 1.25], opacity: [0.35, 0] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
        />
      )}
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 136 136">
        <circle cx="68" cy="68" r={R} fill="none" stroke="#F2F2F7" strokeWidth="6" />
        <motion.circle
          cx="68" cy="68" r={R} fill="none" stroke="#FF4F21" strokeWidth="6" strokeLinecap="round"
          strokeDasharray={C} animate={{ strokeDashoffset: C * (1 - frac) }} transition={{ duration: 0.2 }}
        />
      </svg>
      <motion.button
        whileTap={{ scale: 0.92 }}
        onClick={recording ? onStop : onStart}
        disabled={!recording && (disabled || phase !== 'idle')}
        aria-label={recording ? 'Stop recording' : 'Start recording'}
        className="absolute inset-[14px] rounded-full bg-gradient-to-br from-[#FF4F21] to-[#FF8A3D] text-white flex items-center justify-center shadow-[0_14px_30px_-10px_rgba(255,79,33,0.9)] disabled:from-[#D1D1D6] disabled:to-[#D1D1D6] disabled:shadow-none"
      >
        {recording ? <Square size={30} fill="white" /> : <span className="text-base font-extrabold tracking-wide">START</span>}
      </motion.button>
    </div>
  );
}

function MlCard({ ml, onTrained }: { ml: MlStatus; onTrained: (m: MlStatus) => void }) {
  const pct = Math.min(100, Math.round((ml.realSessions / ml.minSessions) * 100));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const train = async () => {
    setBusy(true);
    setMsg(null);
    try {
      onTrained(unwrapApiData<MlStatus>(await api.post('/sensor-sessions/ml/train')));
      setMsg('Model trained.');
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      setMsg(err.response?.data?.message || 'Training failed.');
    } finally {
      setBusy(false);
    }
  };
  // Hidden until there is something to show (a trained model, or enough sessions to train one).
  if (!ml.model && ml.realSessions < ml.minSessions) return null;
  return (
    <div className={`${CARD} p-5 flex gap-4 items-center`}>
      <div className="h-12 w-12 shrink-0 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center">
        <Brain size={22} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-bold text-sm">AI model</div>
        {ml.model ? (
          <div className="text-xs text-[#8E8E93]">
            Trained on {ml.model.trainedOnSessions} real sessions · recognises {ml.model.classes.join(', ')} ·
            tested accuracy {ml.model.cvSessionAccuracy != null ? `${Math.round(ml.model.cvSessionAccuracy * 100)}%` : '—'}
          </div>
        ) : (
          <>
            <div className="text-xs text-[#8E8E93]">
              Learning from real sessions: {ml.realSessions} of {ml.minSessions} needed (demo sessions don&apos;t count).
            </div>
            <div className="mt-2 h-2 rounded-full bg-[#F2F2F7] overflow-hidden">
              <motion.div className="h-full bg-[#FF4F21] rounded-full" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8 }} />
            </div>
          </>
        )}
        {msg && <div className="mt-1 text-[11px] text-[#FF4F21]">{msg}</div>}
      </div>
      {ml.realSessions >= ml.minSessions && (
        <button onClick={train} disabled={busy} className="shrink-0 min-h-[40px] px-4 rounded-full bg-[#1C1C1E] text-white text-xs font-semibold disabled:opacity-50">
          {busy ? 'Training…' : ml.model ? 'Retrain' : 'Train'}
        </button>
      )}
    </div>
  );
}
