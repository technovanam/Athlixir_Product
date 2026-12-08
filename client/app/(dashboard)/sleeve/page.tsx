'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CartesianGrid, Line, LineChart, XAxis, YAxis,
} from 'recharts';
import {
  Bluetooth, BluetoothOff, Play, Square, UploadCloud, Trash2, ChevronRight, Loader2,
  Radio, CheckCircle2, AlertCircle,
} from 'lucide-react';
import { api } from '../../context/AuthContext';
import { unwrapApiData } from '../../utils/api';
import { Leg, MAX_SESSION_SEC, SleeveStatus } from '../../lib/sleeve/protocol';
import { BleSleeveSource, SimSleeveSource, SleeveSource, webBluetoothSupport } from '../../lib/sleeve/sources';
import { SleeveRecorder } from '../../lib/sleeve/recorder';
import SleeveResultView, { ChartBox, L_COLOR, R_COLOR, SimulatedBadge, SleeveResult } from './components/SleeveResultView';

const MUSCLES = [
  { id: 'gastrocnemius_medial', label: 'Calf — inner (gastrocnemius medial)' },
  { id: 'gastrocnemius_lateral', label: 'Calf — outer (gastrocnemius lateral)' },
  { id: 'soleus', label: 'Soleus' },
  { id: 'tibialis_anterior', label: 'Shin (tibialis anterior)' },
  { id: 'peroneus_longus', label: 'Outer shin (peroneus longus)' },
  { id: 'vastus_medialis', label: 'Quad — inner (vastus medialis)' },
  { id: 'rectus_femoris', label: 'Quad — front (rectus femoris)' },
  { id: 'biceps_femoris', label: 'Hamstring (biceps femoris)' },
  { id: 'other', label: 'Other' },
];
const ACTIVITIES = [
  { id: 'running', label: 'Running' },
  { id: 'walking', label: 'Walking' },
  { id: 'jumps', label: 'Jumps' },
  { id: 'drills', label: 'Drills' },
  { id: 'other', label: 'Other' },
];

type SessionListItem = {
  id: string;
  activity: string;
  muscle: string;
  startedAt: string;
  durationSec: number;
  simulated: boolean;
  legsPresent: Leg[];
  status: string;
  summary: { combined?: { cadence_spm?: number } | null; alertCount: number; quality: number | null; rmsSymmetryPct: number | null } | null;
};

type LegUi = { name: string; status: SleeveStatus | null; packets: number };

export default function SleevePage() {
  const [demo, setDemo] = useState(false);
  const [support, setSupport] = useState<{ ok: boolean; reason?: string }>({ ok: true });
  const [legsUi, setLegsUi] = useState<Partial<Record<Leg, LegUi>>>({});
  const [connecting, setConnecting] = useState<Leg | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muscle, setMuscle] = useState(MUSCLES[0].id);
  const [activity, setActivity] = useState(ACTIVITIES[0].id);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'uploading'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState<{ i: number; eL?: number; eR?: number; aL?: number; aR?: number }[]>([]);
  const [result, setResult] = useState<{ id: string; result: SleeveResult | null; status: string } | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[] | null>(null);

  const sources = useRef<Partial<Record<Leg, SleeveSource>>>({});
  const recorder = useRef(new SleeveRecorder());

  useEffect(() => setSupport(webBluetoothSupport()), []);

  const loadSessions = useCallback(async () => {
    try {
      const res = await api.get('/sensor-sessions');
      const list = unwrapApiData<SessionListItem[]>(res);
      setSessions(Array.isArray(list) ? list : []);
    } catch {
      setSessions([]);
    }
  }, []);
  useEffect(() => { void loadSessions(); }, [loadSessions]);

  // Refresh live charts + timer ~5x per second.
  useEffect(() => {
    const t = setInterval(() => {
      const lv = recorder.current.live;
      const n = Math.max(lv.L?.env.length ?? 0, lv.R?.env.length ?? 0);
      setLive(Array.from({ length: n }, (_, i) => ({
        i,
        eL: lv.L?.env[i], eR: lv.R?.env[i], aL: lv.L?.acc[i], aR: lv.R?.acc[i],
      })));
      if (recorder.current.recording) {
        setElapsed(recorder.current.elapsedSec());
      } else if (phase === 'recording') {
        // auto-stopped at the 120 s limit
        void stopRecording();
      }
    }, 200);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Disconnect everything when leaving the page.
  useEffect(() => () => {
    Object.values(sources.current).forEach((s) => s?.disconnect());
  }, []);

  const attach = (src: SleeveSource) => {
    const leg = src.leg;
    src.onPacket = (p, at) => {
      recorder.current.push(p, at);
    };
    src.onStatus = (s) => setLegsUi((u) => ({ ...u, [leg]: { ...(u[leg] || { name: src.name, packets: 0 }), status: s } }));
    src.onDisconnect = () => {
      delete sources.current[leg];
      delete recorder.current.live[leg];
      setLegsUi((u) => { const c = { ...u }; delete c[leg]; return c; });
    };
    sources.current[leg] = src;
    setLegsUi((u) => ({ ...u, [leg]: { name: src.name, status: u[leg]?.status ?? null, packets: 0 } }));
  };

  const connect = async (leg: Leg) => {
    setError(null);
    setConnecting(leg);
    try {
      sources.current[leg]?.disconnect();
      const src = demo ? new SimSleeveSource(leg) : await BleSleeveSource.connect(leg);
      attach(src);
      await src.start(); // stream right away so the athlete can check the signal
    } catch (e) {
      const msg = (e as Error)?.message || String(e);
      if (!/cancel/i.test(msg)) setError(`Could not connect ${leg}: ${msg}`);
    } finally {
      setConnecting(null);
    }
  };

  const disconnect = (leg: Leg) => sources.current[leg]?.disconnect();

  const startRecording = () => {
    const names: Partial<Record<Leg, string>> = {};
    (Object.keys(sources.current) as Leg[]).forEach((l) => { names[l] = sources.current[l]!.name; });
    recorder.current.begin(names);
    setResult(null);
    setElapsed(0);
    setPhase('recording');
  };

  async function stopRecording() {
    recorder.current.end();
    setPhase('review');
  }

  const isSimulated = Object.values(sources.current).some((s) => s?.simulated);

  const upload = async () => {
    setPhase('uploading');
    setError(null);
    try {
      const fw = Object.values(legsUi).find((l) => l?.status)?.status?.firmwareVersion;
      const body = recorder.current.buildPayload({ activity, muscle, simulated: isSimulated, firmwareVersion: fw });
      if (Object.keys(body.legs).length === 0) throw new Error('Recording too short (need at least 1 s).');
      const res = await api.post('/sensor-sessions', body);
      const saved = unwrapApiData<{ id: string; result: SleeveResult | null; status: string }>(res);
      setResult(saved);
      setPhase('idle');
      void loadSessions();
    } catch (e: unknown) {
      const err = e as { response?: { status?: number; data?: { message?: string } }; message?: string };
      const msg = err.response?.data?.message || err.message || 'Upload failed';
      setError(err.response?.status === 403 ? `${msg} (Profile → consent)` : msg);
      setPhase('review');
    }
  };

  const connected = Object.keys(legsUi) as Leg[];
  const recSec = (l: Leg) => recorder.current.stats(l);

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-6 pb-28 space-y-5 font-poppins text-[#1C1C1E]">
      <div>
        <span className="text-[11px] font-bold tracking-wider text-[#8E8E93] uppercase">ATHLIXIR Sleeve · EMG + impact</span>
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2">
          Sleeve <Radio size={22} className="text-[#FF4F21]" />
        </h1>
      </div>

      {/* Mode */}
      <div className="flex gap-2 bg-[#F2F2F7] rounded-full p-1 w-fit">
        {[{ d: false, label: 'Real sleeve' }, { d: true, label: 'Demo (simulated)' }].map((m) => (
          <button
            key={m.label}
            disabled={phase !== 'idle' || connected.length > 0}
            onClick={() => setDemo(m.d)}
            className={`px-4 min-h-[40px] rounded-full text-sm font-semibold transition disabled:opacity-60 ${demo === m.d ? 'bg-white shadow text-[#1C1C1E]' : 'text-[#8E8E93]'}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {demo && (
        <p className="text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
          Demo mode makes fake signals so you can try the app without the sleeve. Saved demo sessions are marked “Simulated”.
        </p>
      )}
      {!demo && !support.ok && (
        <p className="text-sm text-red-800 bg-red-50 rounded-xl px-3 py-2 flex gap-2">
          <BluetoothOff size={16} className="shrink-0 mt-0.5" /> {support.reason} You can still use Demo mode.
        </p>
      )}

      {/* Step 1: connect */}
      <div className="grid grid-cols-2 gap-3">
        {(['L', 'R'] as Leg[]).map((leg) => {
          const ui = legsUi[leg];
          const color = leg === 'L' ? L_COLOR : R_COLOR;
          return (
            <div key={leg} className="bg-white rounded-[20px] border border-black/[0.06] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-lg" style={{ color }}>{leg === 'L' ? 'Left' : 'Right'}</span>
                {ui ? <CheckCircle2 size={18} className="text-emerald-600" /> : <Bluetooth size={18} className="text-[#C7C7CC]" />}
              </div>
              {ui ? (
                <>
                  <div className="text-xs text-[#3A3A3C]">{ui.name}</div>
                  <div className="text-[11px] text-[#8E8E93]">
                    Accel: {ui.status ? (ui.status.adxlOk ? 'OK' : 'not found') : '…'} · Battery: {ui.status?.batteryPct ?? '—'}
                  </div>
                  <button onClick={() => disconnect(leg)} disabled={phase === 'recording'} className="text-xs font-semibold text-[#8E8E93] underline disabled:opacity-40">
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  onClick={() => connect(leg)}
                  disabled={connecting !== null || phase !== 'idle' || (!demo && !support.ok)}
                  className="w-full min-h-[44px] rounded-full text-sm font-semibold text-white disabled:opacity-40 flex items-center justify-center gap-2"
                  style={{ background: color }}
                >
                  {connecting === leg ? <Loader2 size={16} className="animate-spin" /> : <Bluetooth size={16} />}
                  Connect {leg}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Step 2: setup */}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">Muscle (electrodes on)</span>
          <select value={muscle} onChange={(e) => setMuscle(e.target.value)} disabled={phase !== 'idle'} className="mt-1 w-full min-h-[44px] rounded-xl border border-black/10 bg-white px-3 text-sm">
            {MUSCLES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">Activity</span>
          <select value={activity} onChange={(e) => setActivity(e.target.value)} disabled={phase !== 'idle'} className="mt-1 w-full min-h-[44px] rounded-xl border border-black/10 bg-white px-3 text-sm">
            {ACTIVITIES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
      </div>

      {/* Live signal */}
      {connected.length > 0 && (
        <div className="grid md:grid-cols-2 gap-4">
          <ChartBox title="Live muscle signal (last 5 s)">
            <LineChart data={live}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="i" hide />
              <YAxis tick={{ fontSize: 10 }} width={36} />
              <Line dataKey="eL" name="Left" stroke={L_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />
              <Line dataKey="eR" name="Right" stroke={R_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </LineChart>
          </ChartBox>
          <ChartBox title="Live impact (g, last 5 s)">
            <LineChart data={live}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="i" hide />
              <YAxis tick={{ fontSize: 10 }} width={36} />
              <Line dataKey="aL" name="Left" stroke={L_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />
              <Line dataKey="aR" name="Right" stroke={R_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </LineChart>
          </ChartBox>
        </div>
      )}

      {/* Step 3: record */}
      <div className="bg-white rounded-[20px] border border-black/[0.06] p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div>
          <div className="text-3xl font-black tabular-nums">
            {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}
            <span className="text-sm font-medium text-[#8E8E93]"> / {MAX_SESSION_SEC / 60}:00 max</span>
          </div>
          {phase === 'review' && (
            <div className="text-xs text-[#8E8E93]">
              {connected.map((l) => {
                const s = recSec(l);
                return s ? <span key={l} className="mr-3">{l}: {s.seconds.toFixed(1)} s{s.lost ? `, ${s.lost} lost packets` : ''}</span> : null;
              })}
            </div>
          )}
        </div>
        <div className="flex gap-2">
          {phase === 'idle' && (
            <button onClick={startRecording} disabled={connected.length === 0} className="min-h-[48px] px-6 rounded-full bg-[#FF4F21] text-white font-bold flex items-center gap-2 disabled:opacity-40">
              <Play size={18} /> Start
            </button>
          )}
          {phase === 'recording' && (
            <button onClick={() => void stopRecording()} className="min-h-[48px] px-6 rounded-full bg-[#1C1C1E] text-white font-bold flex items-center gap-2">
              <Square size={16} /> Stop
            </button>
          )}
          {(phase === 'review' || phase === 'uploading') && (
            <>
              <button onClick={() => setPhase('idle')} disabled={phase === 'uploading'} className="min-h-[48px] px-4 rounded-full bg-[#F2F2F7] font-semibold flex items-center gap-2">
                <Trash2 size={16} /> Discard
              </button>
              <button onClick={upload} disabled={phase === 'uploading'} className="min-h-[48px] px-6 rounded-full bg-[#FF4F21] text-white font-bold flex items-center gap-2 disabled:opacity-60">
                {phase === 'uploading' ? <Loader2 size={18} className="animate-spin" /> : <UploadCloud size={18} />}
                {phase === 'uploading' ? 'Analysing…' : 'Save & analyse'}
              </button>
            </>
          )}
        </div>
      </div>
      {phase === 'uploading' && (
        <p className="text-xs text-[#8E8E93]">The first upload after a while can take up to a minute while the server wakes up.</p>
      )}

      {error && (
        <p className="text-sm text-red-800 bg-red-50 rounded-xl px-3 py-2 flex gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5" /> {error}
        </p>
      )}

      {/* Result */}
      {result && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-black">This session</h2>
            {result.result?.simulated && <SimulatedBadge />}
            <Link href={`/sleeve/${result.id}`} className="ml-auto text-sm font-semibold text-[#FF4F21]">Open</Link>
          </div>
          {result.result ? (
            <SleeveResultView result={result.result} />
          ) : (
            <p className="text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
              Saved, but analysis failed ({result.status}). Try again later.
            </p>
          )}
        </div>
      )}

      {/* History */}
      <div className="space-y-2">
        <h2 className="text-lg font-black">My sleeve sessions</h2>
        {sessions === null ? (
          <Loader2 className="animate-spin text-[#8E8E93]" />
        ) : sessions.length === 0 ? (
          <p className="text-sm text-[#8E8E93]">No sessions yet. Connect, press Start, then Save.</p>
        ) : (
          sessions.map((s) => (
            <Link key={s.id} href={`/sleeve/${s.id}`} className="flex items-center gap-3 bg-white rounded-2xl border border-black/[0.06] px-4 py-3">
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm flex items-center gap-2 capitalize">
                  {s.activity} · {s.legsPresent?.join('+')}
                  {s.simulated && <SimulatedBadge />}
                </div>
                <div className="text-xs text-[#8E8E93] truncate">
                  {new Date(s.startedAt).toLocaleString()} · {Math.round(s.durationSec)} s · {s.muscle.replace(/_/g, ' ')}
                </div>
              </div>
              <div className="text-right text-xs text-[#3A3A3C]">
                {s.summary?.combined?.cadence_spm != null && <div>{s.summary.combined.cadence_spm} spm</div>}
                {s.summary?.rmsSymmetryPct != null && <div>L/R {s.summary.rmsSymmetryPct}%</div>}
                {s.status !== 'COMPLETED' && <div className="text-amber-700">{s.status}</div>}
              </div>
              <ChevronRight size={16} className="text-[#C7C7CC]" />
            </Link>
          ))
        )}
      </div>

    </div>
  );
}
