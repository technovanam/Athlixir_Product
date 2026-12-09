'use client';

import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion, animate } from 'framer-motion';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, Info, FlaskConical, Brain, TrendingUp, TrendingDown, Minus, ChevronDown, Lightbulb,
} from 'lucide-react';

export interface LegResult {
  emg: Record<string, number | string | null | undefined>;
  acc: Record<string, number | string | null | undefined>;
  preview?: { fs: number; emg_envelope: number[]; acc_mag: number[] };
}

export interface BaselineItem {
  key: string; label: string; value: number; usual: number; z: number; direction: 'higher' | 'lower' | 'usual';
}

export interface SleeveResult {
  model: string;
  simulated: boolean;
  legs: Partial<Record<'L' | 'R', LegResult>>;
  combined?: { cadence_spm?: number | null };
  symmetry?: Record<string, { L: number | null; R: number | null; si_pct: number | null }>;
  alerts?: { level: 'info' | 'notice' | 'warning'; code: string; message: string }[];
  quality?: { overall: number | null; notes: string[] };
  baseline?: { sessionsCompared: number; minNeeded: number; items: BaselineItem[] } | null;
  insights?: {
    anomaly: { flagged: boolean; reason: string | null };
    recommendations: { level: 'info' | 'notice' | 'warning'; title: string; evidence: string; action: string }[];
  } | null;
  ml?: {
    predicted_activity: string; probability: number; probs: Record<string, number>;
    cv_session_accuracy: number | null; trained_on_sessions: number | null; matches_label: boolean;
  } | null;
}

export const L_COLOR = '#FF4F21';
export const R_COLOR = '#1C1C1E';
export const CARD = 'bg-white rounded-[22px] border border-black/[0.05] shadow-[0_6px_24px_-12px_rgba(0,0,0,0.12)]';

const ROWS: { label: string; group: 'emg' | 'acc'; key: string; unit?: string; sym?: string }[] = [
  { label: 'Muscle activity (mean)', group: 'emg', key: 'rms_mean', unit: 'a.u.', sym: 'rms_mean' },
  { label: 'Muscle activity (peak)', group: 'emg', key: 'rms_peak', unit: 'a.u.' },
  { label: 'Active time', group: 'emg', key: 'active_pct', unit: '%' },
  { label: 'Bursts', group: 'emg', key: 'burst_count', sym: 'burst_count' },
  { label: 'Burst length', group: 'emg', key: 'burst_mean_ms', unit: 'ms' },
  { label: 'Onset → peak', group: 'emg', key: 'onset_to_peak_ms', unit: 'ms' },
  { label: 'Median frequency', group: 'emg', key: 'median_freq_hz', unit: 'Hz' },
  { label: 'Frequency trend', group: 'emg', key: 'mdf_slope_hz_per_min', unit: 'Hz/min' },
  { label: 'Fatigue trend', group: 'emg', key: 'fatigue_trend' },
  { label: 'Mean frequency', group: 'emg', key: 'mean_freq_hz', unit: 'Hz' },
  { label: 'MAV', group: 'emg', key: 'mav', unit: 'a.u.' },
  { label: 'iEMG', group: 'emg', key: 'iemg', unit: 'a.u.·s' },
  { label: 'Variance', group: 'emg', key: 'variance' },
  { label: 'Zero crossings', group: 'emg', key: 'zc_per_s', unit: '/s' },
  { label: 'Waveform length', group: 'emg', key: 'wl_per_s', unit: '/s' },
  { label: 'Slope sign changes', group: 'emg', key: 'ssc_per_s', unit: '/s' },
  { label: 'Gap between bursts', group: 'emg', key: 'inter_burst_ms', unit: 'ms' },
  { label: 'Activity start→end change', group: 'emg', key: 'activity_change_pct', unit: '%' },
  { label: 'Steps (this leg)', group: 'acc', key: 'steps', sym: 'steps' },
  { label: 'Stride time', group: 'acc', key: 'stride_time_ms', unit: 'ms', sym: 'stride_time_ms' },
  { label: 'Stride variation', group: 'acc', key: 'stride_cv_pct', unit: '%' },
  { label: 'Consistency score', group: 'acc', key: 'consistency_score', unit: '/100' },
  { label: 'Impact variation', group: 'acc', key: 'impact_cv_pct', unit: '%' },
  { label: 'Peak acceleration', group: 'acc', key: 'peak_accel_g', unit: 'g' },
  { label: 'Movement frequency', group: 'acc', key: 'movement_freq_hz', unit: 'Hz' },
  { label: 'Moving time', group: 'acc', key: 'active_time_s', unit: 's' },
  { label: 'Leg cadence', group: 'acc', key: 'cadence_spm', unit: 'spm' },
  { label: 'Peak impact', group: 'acc', key: 'peak_impact_g', unit: 'g', sym: 'peak_impact_g' },
  { label: 'Mean impact', group: 'acc', key: 'mean_impact_g', unit: 'g', sym: 'mean_impact_g' },
];

const fmt = (v: unknown) => (v === null || v === undefined || v === '' || typeof v === 'object' ? '—' : String(v));

export function SimulatedBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
      <FlaskConical size={11} /> Simulated
    </span>
  );
}

function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const reduce = useReducedMotion();
  const [v, setV] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { setV(value); return; }
    const c = animate(0, value, { duration: 0.9, ease: 'easeOut', onUpdate: setV });
    return () => c.stop();
  }, [value, reduce]);
  return <>{v.toFixed(decimals)}</>;
}

const fade = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { delay: 0.05 * i, duration: 0.4, ease: 'easeOut' },
});

export default function SleeveResultView({ result }: { result: SleeveResult }) {
  const legs = (['L', 'R'] as const).filter((l) => result.legs?.[l]);
  const [showAll, setShowAll] = useState(false);

  const preview = (() => {
    const n = Math.max(...legs.map((l) => result.legs[l]?.preview?.emg_envelope.length ?? 0), 0);
    const fs = result.legs[legs[0]]?.preview?.fs ?? 10;
    return Array.from({ length: n }, (_, i) => ({
      t: Math.round((i / fs) * 10) / 10,
      emgL: result.legs.L?.preview?.emg_envelope[i],
      emgR: result.legs.R?.preview?.emg_envelope[i],
      accL: result.legs.L?.preview?.acc_mag[i],
      accR: result.legs.R?.preview?.acc_mag[i],
    }));
  })();

  // Alerts already explained (with evidence) in "What to look at" are not repeated.
  const covered = result.insights ? /^(LR_DIFF_RMS_MEAN|EMG_MDF_DROP|CONSISTENCY_DROP)/ : null;
  const visibleAlerts = (result.alerts || []).filter((a) => !covered || !covered.test(a.code));
  const legKeys = Object.keys(result.legs || {}) as ('L' | 'R')[];
  const oneLeg = legKeys.length === 1 ? legKeys[0] : null;
  const quality = result.quality?.overall != null ? Math.round(result.quality.overall * 100) : null;
  const accel = hasAccel(result);
  const rows = accel ? ROWS : ROWS.filter((r) => r.group !== 'acc');
  const qualityNotes = (result.quality?.notes || []).filter((n) => accel || !/accelerometer/i.test(n));

  return (
    <div className="space-y-4">
      {/* Headline stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {!accel ? (
          <>
            <Stat i={0} label="Muscle activity (mean)" value={avgLegs(result, 'emg', 'rms_mean')} unit="a.u." decimals={1} />
            <Stat i={1} label="Muscle bursts" value={avgLegs(result, 'emg', 'burst_count')} />
            <Stat i={2} label="Active time" value={avgLegs(result, 'emg', 'active_pct')} unit="%" />
          </>
        ) : (
          <>
            {oneLeg ? (
              <Stat i={0} label={`Cadence (${oneLeg === 'L' ? 'left' : 'right'} leg)`} value={result.legs?.[oneLeg]?.acc?.cadence_spm as number | null | undefined} unit="spm" />
            ) : (
              <Stat i={0} label="Cadence" value={result.combined?.cadence_spm} unit="spm" />
            )}
            <Stat i={1} label="L/R muscle diff" value={result.symmetry?.rms_mean?.si_pct} unit="%" decimals={1} hint={oneLeg ? 'Needs both legs' : undefined} />
            <Stat i={2} label="Consistency" value={avgLegs(result, 'acc', 'consistency_score')} unit="/100" />
          </>
        )}
        <Stat i={3} label="Signal quality" value={quality} unit="%" />
      </div>

      {/* Alerts */}
      {visibleAlerts.length > 0 && (
        <div className="space-y-2">
          {visibleAlerts.map((a, i) => (
            <motion.div
              key={a.code + a.message}
              {...fade(i + 4)}
              className={`flex gap-2 rounded-2xl px-4 py-3 text-sm ${
                a.level === 'warning' ? 'bg-red-50 text-red-800' : a.level === 'notice' ? 'bg-orange-50 text-orange-800' : 'bg-[#F2F2F7] text-[#3A3A3C]'
              }`}
            >
              {a.level === 'info' ? <Info size={16} className="shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="shrink-0 mt-0.5" />}
              <span>{a.message}</span>
            </motion.div>
          ))}
        </div>
      )}

      {/* Left vs right balance */}
      {legs.length === 2 && result.symmetry && (
        <motion.div {...fade(5)} className={`${CARD} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold">Left vs right</h3>
            <div className="flex gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: L_COLOR }} /> Left</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: R_COLOR }} /> Right</span>
            </div>
          </div>
          <div className="space-y-4">
            {[
              { k: 'rms_mean', label: 'Muscle activity' },
              { k: 'peak_impact_g', label: 'Peak impact' },
              { k: 'steps', label: 'Steps' },
            ].map(({ k, label }, i) => {
              const s = result.symmetry?.[k];
              if (!s || s.L == null || s.R == null) return null;
              const tot = Math.abs(s.L) + Math.abs(s.R) || 1;
              const lp = (Math.abs(s.L) / tot) * 100;
              return (
                <div key={k}>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold tabular-nums" style={{ color: L_COLOR }}>{s.L}</span>
                    <span className="text-[#8E8E93]">{label} · {s.si_pct ?? 0}% diff</span>
                    <span className="font-semibold tabular-nums">{s.R}</span>
                  </div>
                  <div className="relative h-3 rounded-full bg-[#F2F2F7] overflow-hidden flex">
                    <motion.div className="h-full rounded-l-full" style={{ background: L_COLOR }} initial={{ width: '50%' }} animate={{ width: `${lp}%` }} transition={{ duration: 0.8, delay: 0.1 * i }} />
                    <motion.div className="h-full rounded-r-full" style={{ background: R_COLOR }} initial={{ width: '50%' }} animate={{ width: `${100 - lp}%` }} transition={{ duration: 0.8, delay: 0.1 * i }} />
                    <span className="absolute left-1/2 top-0 h-full w-0.5 bg-white" />
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      )}

      {/* Recommendations with evidence */}
      {(result.insights?.anomaly.flagged || (result.insights?.recommendations.length ?? 0) > 0) && (
        <motion.div {...fade(6)} className={`${CARD} p-5 space-y-3`}>
          <h3 className="font-bold flex items-center gap-2"><Lightbulb size={16} className="text-[#FF4F21]" /> What to look at</h3>
          {result.insights?.anomaly.flagged && (
            <div className="rounded-2xl bg-orange-50 text-orange-900 px-4 py-3 text-sm">
              <b>Unusual session.</b> {result.insights.anomaly.reason}
            </div>
          )}
          {result.insights?.recommendations.map((r) => (
            <div key={r.title} className="border-l-4 pl-3" style={{ borderColor: r.level === 'warning' ? '#DC2626' : r.level === 'notice' ? '#FF4F21' : '#D1D1D6' }}>
              <div className="text-sm font-semibold">{r.title}</div>
              <div className="text-xs text-[#3A3A3C]">{r.evidence}</div>
              <div className="text-xs text-[#8E8E93]">→ {r.action}</div>
            </div>
          ))}
        </motion.div>
      )}

      {/* ML + baseline */}
      <div className={`grid gap-3 ${result.ml ? 'md:grid-cols-2' : ''}`}>
        {result.ml && (
        <motion.div {...fade(6)} className={`${CARD} p-5`}>
          <h3 className="font-bold flex items-center gap-2 mb-2"><Brain size={16} className="text-[#FF4F21]" /> AI activity check</h3>
          {result.ml && (
            <div className="space-y-2">
              <p className="text-sm">
                Looks like <b className="capitalize">{result.ml.predicted_activity}</b>{' '}
                <span className="text-[#8E8E93]">({Math.round(result.ml.probability * 100)}% sure)</span>
              </p>
              {Object.entries(result.ml.probs).sort((a, b) => b[1] - a[1]).map(([c, p]) => (
                <div key={c} className="flex items-center gap-2 text-xs">
                  <span className="w-16 capitalize text-[#3A3A3C]">{c}</span>
                  <div className="flex-1 h-2 rounded-full bg-[#F2F2F7] overflow-hidden">
                    <motion.div className="h-full bg-[#FF4F21] rounded-full" initial={{ width: 0 }} animate={{ width: `${p * 100}%` }} transition={{ duration: 0.7 }} />
                  </div>
                  <span className="w-9 text-right tabular-nums">{Math.round(p * 100)}%</span>
                </div>
              ))}
              <p className="text-[11px] text-[#8E8E93]">
                Model trained on {result.ml.trained_on_sessions} real sessions · tested accuracy {result.ml.cv_session_accuracy != null ? `${Math.round(result.ml.cv_session_accuracy * 100)}%` : '—'}.
                {!result.ml.matches_label && ' It disagrees with the activity you picked.'}
              </p>
            </div>
          )}
        </motion.div>
        )}

        <motion.div {...fade(7)} className={`${CARD} p-5`}>
          <h3 className="font-bold mb-2">Compared with your usual</h3>
          {result.baseline && result.baseline.items.length > 0 ? (
            <ul className="space-y-2">
              {result.baseline.items.map((b) => (
                <li key={b.key} className="flex items-center gap-2 text-sm">
                  {b.direction === 'higher' ? <TrendingUp size={16} className="text-[#FF4F21]" /> : b.direction === 'lower' ? <TrendingDown size={16} className="text-[#FF4F21]" /> : <Minus size={16} className="text-[#C7C7CC]" />}
                  <span className="flex-1">{b.label}</span>
                  <span className="tabular-nums font-semibold">{b.value}</span>
                  <span className="text-xs text-[#8E8E93] tabular-nums w-24 text-right">usual {b.usual}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[#8E8E93]">
              {result.simulated
                ? 'Not shown for simulated sessions.'
                : `Needs ${result.baseline?.minNeeded ?? 3} earlier real sessions of this activity (you have ${result.baseline?.sessionsCompared ?? 0}).`}
            </p>
          )}
        </motion.div>
      </div>

      {/* Charts */}
      {preview.length > 0 && (
        <div className={`grid gap-3 ${accel ? 'md:grid-cols-2' : ''}`}>
          <ChartBox title="Muscle activity">
            <AreaChart data={preview}>
              {GRADIENTS}
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="t" unit="s" tick={{ fontSize: 10 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 10 }} width={34} />
              <Tooltip />
              {result.legs.L && <Area dataKey="emgL" name="Left" stroke={L_COLOR} fill="url(#gL)" strokeWidth={1.6} isAnimationActive={false} />}
              {result.legs.R && <Area dataKey="emgR" name="Right" stroke={R_COLOR} fill="url(#gR)" strokeWidth={1.6} isAnimationActive={false} />}
            </AreaChart>
          </ChartBox>
          {accel && <ChartBox title="Impact (g)">
            <AreaChart data={preview}>
              {GRADIENTS}
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="t" unit="s" tick={{ fontSize: 10 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 10 }} width={34} />
              <Tooltip />
              {result.legs.L && <Area dataKey="accL" name="Left" stroke={L_COLOR} fill="url(#gL)" strokeWidth={1.6} isAnimationActive={false} />}
              {result.legs.R && <Area dataKey="accR" name="Right" stroke={R_COLOR} fill="url(#gR)" strokeWidth={1.6} isAnimationActive={false} />}
            </AreaChart>
          </ChartBox>}
        </div>
      )}

      {/* All metrics (collapsed) */}
      <div className={`${CARD} overflow-hidden`}>
        <button onClick={() => setShowAll((s) => !s)} className="w-full flex items-center justify-between px-5 py-4 font-bold text-sm">
          All metrics
          <ChevronDown size={18} className={`transition-transform ${showAll ? 'rotate-180' : ''}`} />
        </button>
        {showAll && (
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wide text-[#8E8E93]">
              <tr>
                <th className="text-left px-5 py-2">Metric</th>
                {legs.map((l) => (
                  <th key={l} className="text-right px-3 py-2" style={{ color: l === 'L' ? L_COLOR : R_COLOR }}>{l === 'L' ? 'Left' : 'Right'}</th>
                ))}
                {legs.length === 2 && <th className="text-right px-5 py-2">Diff</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-black/[0.04]">
                  <td className="px-5 py-2 text-[#3A3A3C]">{r.label} {r.unit && <span className="text-[#8E8E93] text-xs">({r.unit})</span>}</td>
                  {legs.map((l) => (
                    <td key={l} className="text-right px-3 py-2 font-semibold tabular-nums">{fmt(result.legs[l]?.[r.group]?.[r.key])}</td>
                  ))}
                  {legs.length === 2 && (
                    <td className="text-right px-5 py-2 tabular-nums text-[#8E8E93]">
                      {r.sym && result.symmetry?.[r.sym]?.si_pct != null ? `${result.symmetry[r.sym].si_pct}%` : ''}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="text-[11px] text-[#8E8E93] space-y-1 px-1">
        {qualityNotes.map((n) => <p key={n}>• {n}</p>)}
        <p>
          • Metrics: {result.model} (signal rules). Muscle values are raw sensor units, not calibrated. Diff % = |L − R| ÷ average.
          Training notes only — not medical or injury advice.
        </p>
      </div>
    </div>
  );
}

export const GRADIENTS = (
    <defs>
      <linearGradient id="gL" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={L_COLOR} stopOpacity={0.35} />
        <stop offset="100%" stopColor={L_COLOR} stopOpacity={0} />
      </linearGradient>
      <linearGradient id="gR" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={R_COLOR} stopOpacity={0.18} />
        <stop offset="100%" stopColor={R_COLOR} stopOpacity={0} />
      </linearGradient>
    </defs>
);

/** True when at least one leg had a working accelerometer. BioAmp-only pods send zeros (peak < 0.3 g). */
export function hasAccel(r: SleeveResult): boolean {
  return (['L', 'R'] as const).some((l) => {
    const p = r.legs?.[l]?.acc?.peak_impact_g;
    return typeof p === 'number' && p >= 0.3;
  });
}

export function avgLegs(r: SleeveResult, g: 'emg' | 'acc', k: string): number | null {
  const v = (['L', 'R'] as const)
    .map((l) => r.legs?.[l]?.[g]?.[k])
    .filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

function Stat({ i, label, value, unit, decimals = 0, hint }: { i: number; label: string; value: number | null | undefined; unit?: string; decimals?: number; hint?: string }) {
  const has = typeof value === 'number' && Number.isFinite(value);
  return (
    <motion.div {...fade(i)} className={`${CARD} p-4`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">{label}</div>
      <div className={`mt-1.5 font-extrabold tracking-tight ${has ? 'text-[28px] text-[#1C1C1E]' : 'text-xl text-[#C7C7CC]'}`}>
        {has ? <CountUp value={value as number} decimals={decimals} /> : '—'}
        {has && unit && <span className="ml-1 text-sm font-medium text-[#8E8E93]">{unit}</span>}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-[#8E8E93]">{hint}</div>}
    </motion.div>
  );
}

export function ChartBox({ title, children, right }: { title: string; children: React.ReactElement; right?: React.ReactNode }) {
  return (
    <div className={`${CARD} p-4`}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm font-bold">{title}</div>
        {right}
      </div>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </div>
    </div>
  );
}
