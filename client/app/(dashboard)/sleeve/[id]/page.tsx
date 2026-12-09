'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Area, AreaChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, Loader2, Trash2, FileDown, Send } from 'lucide-react';
import { api } from '../../../context/AuthContext';
import { unwrapApiData } from '../../../utils/api';
import SleeveResultView, {
  hasAccel, CARD, ChartBox, GRADIENTS, L_COLOR, R_COLOR, SimulatedBadge, SleeveResult,
} from '../components/SleeveResultView';

type Comment = { by: string; role: 'athlete' | 'coach'; name: string; text: string; at: string };
type SessionDetail = {
  id: string; activity: string; muscle: string; startedAt: string; durationSec: number;
  simulated: boolean; legsPresent: string[]; status: string; error?: string | null;
  rpe?: number | null; surface?: string | null; footwear?: string | null; notes?: string | null;
  comments?: Comment[]; viewerIsOwner?: boolean; result: SleeveResult | null;
};

const TABS = ['Overview', 'Muscle', 'Fatigue', 'Movement', 'Notes'] as const;
type Tab = (typeof TABS)[number];
type Legs = 'L' | 'R';
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export default function SleeveSessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('Overview');
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!params?.id) return;
    api.get(`/sensor-sessions/${params.id}`)
      .then((res) => setSession(unwrapApiData<SessionDetail>(res)))
      .catch(() => setError('Session not found.'));
  }, [params?.id]);

  const remove = async () => {
    if (!session) return;
    setDeleting(true);
    try {
      await api.delete(`/sensor-sessions/${session.id}`);
      router.push('/sleeve');
    } catch {
      setError('Delete failed. Try again.');
      setDeleting(false);
    }
  };

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-4 pb-28 space-y-4 text-[#1C1C1E]">
      <button onClick={() => router.back()} className="inline-flex items-center gap-1 text-sm font-semibold text-[#8E8E93]">
        <ArrowLeft size={16} /> Back
      </button>
      {error && <p className="text-sm text-red-800 bg-red-50 rounded-2xl px-4 py-3">{error}</p>}
      {!session && !error && <Loader2 className="animate-spin text-[#8E8E93]" />}

      {session && (
        <>
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-extrabold capitalize">{session.activity}</h1>
                {session.simulated && <SimulatedBadge />}
                {session.result?.insights?.anomaly.flagged && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">Unusual</span>
                )}
              </div>
              <p className="text-xs text-[#8E8E93]">
                {new Date(session.startedAt).toLocaleString()} · {Math.round(session.durationSec)} s · {session.muscle.replace(/_/g, ' ')} · legs {session.legsPresent.join(' + ')}
              </p>
            </div>
            <Link href={`/sleeve/${session.id}/report`} className="shrink-0 min-h-[40px] px-4 rounded-full bg-[#1C1C1E] text-white text-xs font-semibold flex items-center gap-1.5">
              <FileDown size={14} /> Report
            </Link>
          </div>

          <div className="flex gap-1 overflow-x-auto -mx-1 px-1">
            {TABS.filter((t) => t !== 'Movement' || !session.result || hasAccel(session.result)).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`shrink-0 px-4 min-h-[36px] rounded-full text-sm font-semibold transition ${tab === t ? 'bg-[#FF4F21] text-white' : 'bg-white text-[#3A3A3C] border border-black/[0.05]'}`}
              >
                {t}
              </button>
            ))}
          </div>

          {!session.result ? (
            <p className="text-sm text-orange-800 bg-orange-50 rounded-2xl px-4 py-3">{session.error || `Analysis not available (${session.status}).`}</p>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                {tab === 'Overview' && <SleeveResultView result={session.result} />}
                {tab === 'Muscle' && <MuscleTab r={session.result} />}
                {tab === 'Fatigue' && <FatigueTab r={session.result} />}
                {tab === 'Movement' && <MovementTab r={session.result} />}
                {tab === 'Notes' && <NotesTab session={session} onComment={(c) => setSession({ ...session, comments: [...(session.comments || []), c] })} />}
              </motion.div>
            </AnimatePresence>
          )}

          {session.viewerIsOwner !== false && (
            <div className="pt-2">
              {confirming ? (
                <div className="flex items-center gap-2 text-sm flex-wrap">
                  <span>Delete this session for good?</span>
                  <button onClick={remove} disabled={deleting} className="min-h-[40px] px-4 rounded-full bg-red-600 text-white font-semibold">{deleting ? 'Deleting…' : 'Delete'}</button>
                  <button onClick={() => setConfirming(false)} className="min-h-[40px] px-4 rounded-full bg-white font-semibold">Cancel</button>
                </div>
              ) : (
                <button onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-red-600">
                  <Trash2 size={14} /> Delete session
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Pair({ r, rows }: { r: SleeveResult; rows: { label: string; g: 'emg' | 'acc'; k: string; unit?: string; help?: string }[] }) {
  const legs = (['L', 'R'] as Legs[]).filter((l) => r.legs[l]);
  return (
    <div className={`${CARD} divide-y divide-black/[0.04]`}>
      {rows.map((row) => (
        <div key={row.k} className="flex items-center gap-3 px-4 py-3">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium">{row.label}{row.unit && <span className="text-xs text-[#8E8E93]"> ({row.unit})</span>}</div>
            {row.help && <div className="text-[11px] text-[#8E8E93]">{row.help}</div>}
          </div>
          {legs.map((l) => (
            <div key={l} className="w-20 text-right">
              <div className="text-[10px] font-bold" style={{ color: l === 'L' ? L_COLOR : R_COLOR }}>{l === 'L' ? 'LEFT' : 'RIGHT'}</div>
              <div className="font-bold tabular-nums">{num(r.legs[l]?.[row.g]?.[row.k]) ?? '—'}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function MuscleTab({ r }: { r: SleeveResult }) {
  return (
    <div className="space-y-3">
      <Pair r={r} rows={[
        { label: 'Muscle activity (RMS)', g: 'emg', k: 'rms_mean', unit: 'a.u.', help: 'Average strength of the muscle signal' },
        { label: 'Peak activity', g: 'emg', k: 'rms_peak', unit: 'a.u.' },
        { label: 'MAV', g: 'emg', k: 'mav', unit: 'a.u.', help: 'Mean absolute value' },
        { label: 'iEMG', g: 'emg', k: 'iemg', unit: 'a.u.·s', help: 'Total muscle work in the session' },
        { label: 'Active time', g: 'emg', k: 'active_pct', unit: '%' },
        { label: 'Bursts', g: 'emg', k: 'burst_count', help: 'Times the muscle switched on' },
        { label: 'Burst length', g: 'emg', k: 'burst_mean_ms', unit: 'ms' },
        { label: 'Gap between bursts', g: 'emg', k: 'inter_burst_ms', unit: 'ms' },
        { label: 'Onset → peak', g: 'emg', k: 'onset_to_peak_ms', unit: 'ms', help: 'How fast the muscle reaches its peak' },
        { label: 'Median frequency', g: 'emg', k: 'median_freq_hz', unit: 'Hz' },
        { label: 'Mean frequency', g: 'emg', k: 'mean_freq_hz', unit: 'Hz' },
        { label: 'Zero crossings', g: 'emg', k: 'zc_per_s', unit: '/s' },
        { label: 'Waveform length', g: 'emg', k: 'wl_per_s', unit: '/s' },
        { label: 'Slope sign changes', g: 'emg', k: 'ssc_per_s', unit: '/s' },
        { label: 'Signal clipping', g: 'emg', k: 'saturation_pct', unit: '%', help: 'Should be 0. Higher = check the Patchy' },
      ]} />
      <p className="text-[11px] text-[#8E8E93] px-1">One muscle sensor per leg: values are raw sensor units (a.u.), not calibrated. Muscle coordination needs 2+ sensors per leg.</p>
    </div>
  );
}

function FatigueTab({ r }: { r: SleeveResult }) {
  const tl = (l: Legs) => (r.legs[l]?.emg?.timeline as unknown as { seg_s: number; rms: (number | null)[]; mdf: (number | null)[] } | undefined);
  const L = tl('L');
  const R = tl('R');
  const n = Math.max(L?.rms.length ?? 0, R?.rms.length ?? 0);
  const seg = L?.seg_s ?? R?.seg_s ?? 5;
  const data = Array.from({ length: n }, (_, i) => ({
    t: `${i * seg}–${(i + 1) * seg}s`,
    mdfL: L?.mdf[i], mdfR: R?.mdf[i], rmsL: L?.rms[i], rmsR: R?.rms[i],
  }));
  return (
    <div className="space-y-3">
      <Pair r={r} rows={[
        { label: 'Frequency trend', g: 'emg', k: 'mdf_slope_hz_per_min', unit: 'Hz/min', help: 'Falling (negative) = fatigue-related sign' },
        { label: 'Activity start → end', g: 'emg', k: 'activity_change_pct', unit: '%', help: 'Last third vs first third of the session' },
      ]} />
      {n > 1 ? (
        <>
          <ChartBox title="Median frequency over time (Hz)">
            <LineChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="t" tick={{ fontSize: 9 }} minTickGap={20} />
              <YAxis tick={{ fontSize: 10 }} width={34} domain={['auto', 'auto']} />
              <Tooltip />
              {L && <Line dataKey="mdfL" name="Left" stroke={L_COLOR} strokeWidth={2} dot={false} isAnimationActive />}
              {R && <Line dataKey="mdfR" name="Right" stroke={R_COLOR} strokeWidth={2} dot={false} isAnimationActive />}
            </LineChart>
          </ChartBox>
          <ChartBox title="Muscle activity over time (RMS)">
            <AreaChart data={data}>
              {GRADIENTS}
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="t" tick={{ fontSize: 9 }} minTickGap={20} />
              <YAxis tick={{ fontSize: 10 }} width={34} />
              <Tooltip />
              {L && <Area dataKey="rmsL" name="Left" stroke={L_COLOR} fill="url(#gL)" strokeWidth={2} />}
              {R && <Area dataKey="rmsR" name="Right" stroke={R_COLOR} fill="url(#gR)" strokeWidth={2} />}
            </AreaChart>
          </ChartBox>
        </>
      ) : (
        <p className="text-sm text-[#8E8E93]">Record at least 10 seconds to see the fatigue timeline (30 s+ for the trend).</p>
      )}
      <p className="text-[11px] text-[#8E8E93] px-1">These are fatigue-related EMG signs, not a direct measurement of tiredness. Add your RPE when saving to compare over time.</p>
    </div>
  );
}

function MovementTab({ r }: { r: SleeveResult }) {
  return (
    <div className="space-y-3">
      <Pair r={r} rows={[
        { label: 'Steps / repetitions', g: 'acc', k: 'steps' },
        { label: 'Leg cadence', g: 'acc', k: 'cadence_spm', unit: 'spm' },
        { label: 'Stride time', g: 'acc', k: 'stride_time_ms', unit: 'ms' },
        { label: 'Consistency score', g: 'acc', k: 'consistency_score', unit: '/100', help: '100 = every stride the same length of time' },
        { label: 'Stride variation', g: 'acc', k: 'stride_cv_pct', unit: '%' },
        { label: 'Impact variation', g: 'acc', k: 'impact_cv_pct', unit: '%' },
        { label: 'Peak impact', g: 'acc', k: 'peak_impact_g', unit: 'g' },
        { label: 'Mean impact', g: 'acc', k: 'mean_impact_g', unit: 'g' },
        { label: 'Peak acceleration', g: 'acc', k: 'peak_accel_g', unit: 'g' },
        { label: 'Movement frequency', g: 'acc', k: 'movement_freq_hz', unit: 'Hz' },
        { label: 'Moving time', g: 'acc', k: 'active_time_s', unit: 's' },
      ]} />
      {(['L', 'R'] as Legs[]).map((l) => {
        const el = r.legs[l]?.acc?.consistency_early_late as unknown as { early_cv_pct: number; late_cv_pct: number } | null | undefined;
        return el ? (
          <div key={l} className={`${CARD} p-4 text-sm`}>
            <b style={{ color: l === 'L' ? L_COLOR : R_COLOR }}>{l === 'L' ? 'Left' : 'Right'}</b> stride variation: start {el.early_cv_pct}% → end {el.late_cv_pct}%
          </div>
        ) : null;
      })}
      <p className="text-[11px] text-[#8E8E93] px-1">The ADXL375 has no gyroscope, so joint angles, rotation and range of motion are not measured.</p>
    </div>
  );
}

function NotesTab({ session, onComment }: { session: SessionDetail; onComment: (c: Comment) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    if (!text.trim()) { setErr('Write a comment first.'); return; }
    setBusy(true); setErr(null);
    try {
      onComment(unwrapApiData<Comment>(await api.post(`/sensor-sessions/${session.id}/comments`, { text })));
      setText('');
    } catch {
      setErr('Could not save the comment.');
    } finally { setBusy(false); }
  };
  const ctx = [
    ['RPE', session.rpe ? `${session.rpe} / 10` : null],
    ['Surface', session.surface], ['Footwear', session.footwear], ['Notes', session.notes],
  ].filter(([, v]) => v);
  return (
    <div className="space-y-3">
      <div className={`${CARD} p-4 space-y-1 text-sm`}>
        <div className="font-bold mb-1">Session details</div>
        {ctx.length ? ctx.map(([k, v]) => <div key={k as string}><span className="text-[#8E8E93]">{k}:</span> {v}</div>) : <div className="text-[#8E8E93]">No details were added when saving.</div>}
      </div>
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="font-bold text-sm">Comments</div>
        {(session.comments || []).length === 0 && <div className="text-sm text-[#8E8E93]">No comments yet. Coaches you share with can comment here.</div>}
        {(session.comments || []).map((c) => (
          <div key={c.at + c.by} className="text-sm">
            <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded mr-1 ${c.role === 'coach' ? 'bg-[#1C1C1E] text-white' : 'bg-[#FFF1EC] text-[#FF4F21]'}`}>{c.role}</span>
            <b>{c.name}</b> <span className="text-[11px] text-[#8E8E93]">{new Date(c.at).toLocaleString()}</span>
            <div className="mt-0.5">{c.text}</div>
          </div>
        ))}
        <div className="flex gap-2">
          <input value={text} onChange={(e) => { setText(e.target.value); setErr(null); }} maxLength={1000} placeholder="Add a comment" className="flex-1 min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-sm border-0" />
          <button onClick={send} disabled={busy} aria-label="Send comment" className="min-w-[44px] min-h-[44px] rounded-full bg-[#FF4F21] text-white flex items-center justify-center disabled:opacity-50">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>
        {err && <div className="text-xs text-red-600">{err}</div>}
      </div>
    </div>
  );
}
