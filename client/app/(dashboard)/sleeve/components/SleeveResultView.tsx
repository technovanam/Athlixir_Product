'use client';

import React from 'react';
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { AlertTriangle, Info, FlaskConical } from 'lucide-react';

export interface LegResult {
  emg: Record<string, number | string | null | undefined>;
  acc: Record<string, number | string | null | undefined>;
  preview?: { fs: number; emg_envelope: number[]; acc_mag: number[] };
}

export interface SleeveResult {
  model: string;
  simulated: boolean;
  legs: Partial<Record<'L' | 'R', LegResult>>;
  combined?: { cadence_spm?: number | null };
  symmetry?: Record<string, { L: number | null; R: number | null; si_pct: number | null }>;
  alerts?: { level: 'info' | 'notice' | 'warning'; code: string; message: string }[];
  quality?: { overall: number | null; notes: string[] };
}

export const L_COLOR = '#FF4F21';
export const R_COLOR = '#2563EB';

const ROWS: { label: string; group: 'emg' | 'acc'; key: string; unit?: string; sym?: string }[] = [
  { label: 'EMG RMS (mean)', group: 'emg', key: 'rms_mean', unit: 'a.u.', sym: 'rms_mean' },
  { label: 'EMG RMS (peak)', group: 'emg', key: 'rms_peak', unit: 'a.u.' },
  { label: 'Active time', group: 'emg', key: 'active_pct', unit: '%' },
  { label: 'Bursts', group: 'emg', key: 'burst_count', sym: 'burst_count' },
  { label: 'Burst length', group: 'emg', key: 'burst_mean_ms', unit: 'ms' },
  { label: 'Onset → peak', group: 'emg', key: 'onset_to_peak_ms', unit: 'ms' },
  { label: 'Median frequency', group: 'emg', key: 'median_freq_hz', unit: 'Hz' },
  { label: 'MDF trend', group: 'emg', key: 'mdf_slope_hz_per_min', unit: 'Hz/min' },
  { label: 'Fatigue trend', group: 'emg', key: 'fatigue_trend' },
  { label: 'Steps (this leg)', group: 'acc', key: 'steps', sym: 'steps' },
  { label: 'Leg cadence', group: 'acc', key: 'cadence_spm', unit: 'spm' },
  { label: 'Peak impact', group: 'acc', key: 'peak_impact_g', unit: 'g', sym: 'peak_impact_g' },
  { label: 'Mean impact', group: 'acc', key: 'mean_impact_g', unit: 'g', sym: 'mean_impact_g' },
];

function fmt(v: unknown) {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

export function SimulatedBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
      <FlaskConical size={11} /> Simulated
    </span>
  );
}

export default function SleeveResultView({ result }: { result: SleeveResult }) {
  const legs = (['L', 'R'] as const).filter((l) => result.legs?.[l]);

  const preview = (() => {
    const n = Math.max(
      ...legs.map((l) => result.legs[l]?.preview?.emg_envelope.length ?? 0),
      0,
    );
    const fs = result.legs[legs[0]]?.preview?.fs ?? 10;
    const accFsRatio = 1; // both previews are resampled to the same fs
    return Array.from({ length: n }, (_, i) => ({
      t: Math.round((i / fs) * 10) / 10,
      emgL: result.legs.L?.preview?.emg_envelope[i],
      emgR: result.legs.R?.preview?.emg_envelope[i],
      accL: result.legs.L?.preview?.acc_mag[i * accFsRatio],
      accR: result.legs.R?.preview?.acc_mag[i * accFsRatio],
    }));
  })();

  return (
    <div className="space-y-5">
      {/* Alerts */}
      {(result.alerts?.length ?? 0) > 0 && (
        <div className="space-y-2">
          {result.alerts!.map((a) => (
            <div
              key={a.code + a.message}
              className={`flex gap-2 rounded-2xl px-4 py-3 text-sm ${
                a.level === 'warning'
                  ? 'bg-red-50 text-red-800'
                  : a.level === 'notice'
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-blue-50 text-blue-800'
              }`}
            >
              {a.level === 'info' ? <Info size={16} className="shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="shrink-0 mt-0.5" />}
              <span>{a.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Headline numbers */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Total cadence" value={result.combined?.cadence_spm} unit="spm" />
        <Stat label="L/R EMG diff" value={result.symmetry?.rms_mean?.si_pct} unit="%" />
        <Stat label="L/R impact diff" value={result.symmetry?.peak_impact_g?.si_pct} unit="%" />
        <Stat
          label="Signal quality"
          value={result.quality?.overall != null ? Math.round(result.quality.overall * 100) : null}
          unit="%"
        />
      </div>

      {/* Charts */}
      {preview.length > 0 && (
        <div className="grid md:grid-cols-2 gap-4">
          <ChartBox title="Muscle activity (EMG envelope)">
            <LineChart data={preview}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="t" unit="s" tick={{ fontSize: 10 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 10 }} width={36} />
              <Tooltip />
              <Legend />
              {result.legs.L && <Line dataKey="emgL" name="Left" stroke={L_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
              {result.legs.R && <Line dataKey="emgR" name="Right" stroke={R_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
            </LineChart>
          </ChartBox>
          <ChartBox title="Impact (acceleration, g)">
            <LineChart data={preview}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="t" unit="s" tick={{ fontSize: 10 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 10 }} width={36} />
              <Tooltip />
              <Legend />
              {result.legs.L && <Line dataKey="accL" name="Left" stroke={L_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
              {result.legs.R && <Line dataKey="accR" name="Right" stroke={R_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
            </LineChart>
          </ChartBox>
        </div>
      )}

      {/* L vs R table */}
      <div className="bg-white rounded-[20px] border border-black/[0.06] overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[#F7F7F8] text-[11px] uppercase tracking-wide text-[#8E8E93]">
            <tr>
              <th className="text-left px-4 py-2">Metric</th>
              {legs.map((l) => (
                <th key={l} className="text-right px-3 py-2" style={{ color: l === 'L' ? L_COLOR : R_COLOR }}>
                  {l === 'L' ? 'Left' : 'Right'}
                </th>
              ))}
              {legs.length === 2 && <th className="text-right px-4 py-2">Diff</th>}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.key} className="border-t border-black/[0.04]">
                <td className="px-4 py-2 text-[#3A3A3C]">
                  {r.label} {r.unit && <span className="text-[#8E8E93] text-xs">({r.unit})</span>}
                </td>
                {legs.map((l) => (
                  <td key={l} className="text-right px-3 py-2 font-semibold tabular-nums">
                    {fmt(result.legs[l]?.[r.group]?.[r.key])}
                  </td>
                ))}
                {legs.length === 2 && (
                  <td className="text-right px-4 py-2 tabular-nums text-[#8E8E93]">
                    {r.sym && result.symmetry?.[r.sym]?.si_pct != null ? `${result.symmetry[r.sym].si_pct}%` : ''}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Honesty notes */}
      <div className="text-xs text-[#8E8E93] space-y-1">
        {result.quality?.notes?.map((n) => <p key={n}>• {n}</p>)}
        <p>
          • Model: {result.model} (rule-based, not a trained model). EMG is in raw sensor units, not calibrated.
          Diff % = |L − R| ÷ average. These are training notes, not medical or injury advice.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: number | null | undefined; unit?: string }) {
  const has = value !== null && value !== undefined;
  return (
    <div className="bg-white rounded-[20px] border border-black/[0.06] p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">{label}</div>
      <div className={`mt-2 font-bold ${has ? 'text-2xl text-[#1C1C1E]' : 'text-xl text-[#C7C7CC]'}`}>
        {has ? value : '—'} {has && unit && <span className="text-sm font-medium text-[#8E8E93]">{unit}</span>}
      </div>
    </div>
  );
}

export function ChartBox({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div className="bg-white rounded-[20px] border border-black/[0.06] p-4">
      <div className="text-sm font-bold text-[#1C1C1E] mb-2">{title}</div>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
