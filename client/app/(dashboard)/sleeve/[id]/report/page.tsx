'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';
import { api } from '../../../../context/AuthContext';
import { unwrapApiData } from '../../../../utils/api';
import type { SleeveResult } from '../../components/SleeveResultView';

type Detail = {
  id: string; activity: string; muscle: string; startedAt: string; durationSec: number;
  simulated: boolean; legsPresent: string[]; rpe?: number | null; surface?: string | null;
  footwear?: string | null; notes?: string | null;
  comments?: { role: string; name: string; text: string; at: string }[];
  result: SleeveResult | null;
};

const ROWS: [string, 'emg' | 'acc', string, string?][] = [
  ['Muscle activity (RMS)', 'emg', 'rms_mean', 'a.u.'],
  ['Peak activity', 'emg', 'rms_peak', 'a.u.'],
  ['Active time', 'emg', 'active_pct', '%'],
  ['Bursts', 'emg', 'burst_count'],
  ['Onset → peak', 'emg', 'onset_to_peak_ms', 'ms'],
  ['Median frequency', 'emg', 'median_freq_hz', 'Hz'],
  ['Frequency trend', 'emg', 'mdf_slope_hz_per_min', 'Hz/min'],
  ['Fatigue trend', 'emg', 'fatigue_trend'],
  ['Steps', 'acc', 'steps'],
  ['Leg cadence', 'acc', 'cadence_spm', 'spm'],
  ['Stride time', 'acc', 'stride_time_ms', 'ms'],
  ['Consistency score', 'acc', 'consistency_score', '/100'],
  ['Peak impact', 'acc', 'peak_impact_g', 'g'],
  ['Mean impact', 'acc', 'mean_impact_g', 'g'],
];

/** Printable one-page session report. "Download PDF" uses the browser's Save as PDF. */
export default function SleeveReportPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    api.get(`/sensor-sessions/${params.id}`).then((r) => setD(unwrapApiData<Detail>(r))).catch(() => setErr('Session not found.'));
  }, [params?.id]);

  if (err) return <p className="p-6 text-sm text-red-700">{err}</p>;
  if (!d) return <div className="p-6"><Loader2 className="animate-spin text-[#8E8E93]" /></div>;
  const r = d.result;
  const legs = (['L', 'R'] as const).filter((l) => r?.legs?.[l]);
  const v = (x: unknown) => (x === null || x === undefined || typeof x === 'object' ? '—' : String(x));

  return (
    <div className="bg-white min-h-screen text-[#1C1C1E]">
      <style>{`@media print { .no-print, nav, aside, header { display:none !important } body { background:#fff } main, main > div { padding:0 !important; margin:0 !important } @page { margin: 12mm } }`}</style>
      <div className="no-print sticky top-0 bg-white/90 backdrop-blur border-b border-black/5 px-4 py-3 flex gap-2">
        <button onClick={() => router.back()} className="min-h-[40px] px-3 rounded-full bg-[#F2F2F7] text-sm font-semibold flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
        <button onClick={() => window.print()} className="min-h-[40px] px-4 rounded-full bg-[#FF4F21] text-white text-sm font-bold flex items-center gap-1.5"><Printer size={14} /> Download PDF</button>
        <span className="text-[11px] text-[#8E8E93] self-center">Choose “Save as PDF” in the print screen.</span>
      </div>

      <div className="max-w-[780px] mx-auto p-6 space-y-5">
        <div className="flex items-end justify-between border-b-4 border-[#FF4F21] pb-3">
          <div>
            <div className="text-2xl font-extrabold tracking-tight text-[#FF4F21]">ATHLIXIR</div>
            <div className="text-sm font-semibold">Sleeve session report</div>
          </div>
          <div className="text-right text-xs text-[#3A3A3C]">
            <div>{new Date(d.startedAt).toLocaleString()}</div>
            <div className="capitalize">{d.activity} · {Math.round(d.durationSec)} s · {d.muscle.replace(/_/g, ' ')}</div>
            {d.simulated && <div className="font-bold text-amber-700">SIMULATED DATA — not a real athlete result</div>}
          </div>
        </div>

        {!r ? <p className="text-sm">Analysis not available for this session.</p> : (
          <>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                ['Cadence', r.combined?.cadence_spm, 'spm'],
                ['L/R muscle diff', r.symmetry?.rms_mean?.si_pct, '%'],
                ['L/R impact diff', r.symmetry?.peak_impact_g?.si_pct, '%'],
                ['Signal quality', r.quality?.overall != null ? Math.round(r.quality.overall * 100) : null, '%'],
              ].map(([k, val, u]) => (
                <div key={k as string} className="border border-black/10 rounded-xl p-2">
                  <div className="text-[10px] uppercase text-[#8E8E93] font-semibold">{k}</div>
                  <div className="text-lg font-extrabold">{v(val)} <span className="text-xs font-medium text-[#8E8E93]">{val != null ? u : ''}</span></div>
                </div>
              ))}
            </div>

            <table className="w-full text-sm border-collapse">
              <thead><tr className="bg-[#FFF1EC] text-left"><th className="p-2">Metric</th>{legs.map((l) => <th key={l} className="p-2 text-right">{l === 'L' ? 'Left' : 'Right'}</th>)}</tr></thead>
              <tbody>
                {ROWS.map(([label, g, k, u]) => (
                  <tr key={k} className="border-b border-black/5">
                    <td className="p-2">{label}{u ? <span className="text-[#8E8E93] text-xs"> ({u})</span> : null}</td>
                    {legs.map((l) => <td key={l} className="p-2 text-right font-semibold tabular-nums">{v(r.legs[l]?.[g]?.[k])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>

            {(r.insights?.recommendations?.length ?? 0) > 0 && (
              <div>
                <div className="font-bold mb-1">Key observations</div>
                <ul className="text-sm list-disc pl-5 space-y-1">
                  {r.insights!.recommendations.map((x) => <li key={x.title}><b>{x.title}.</b> {x.evidence} <i className="text-[#3A3A3C]">{x.action}</i></li>)}
                </ul>
              </div>
            )}
            {(r.alerts?.length ?? 0) > 0 && (
              <ul className="text-sm list-disc pl-5">{r.alerts!.map((a) => <li key={a.code}>{a.message}</li>)}</ul>
            )}
            {r.baseline && r.baseline.items.length > 0 && (
              <div>
                <div className="font-bold mb-1">Compared with your usual ({r.baseline.sessionsCompared} sessions)</div>
                <div className="text-sm">{r.baseline.items.map((b) => `${b.label}: ${b.value} (usual ${b.usual}, ${b.direction})`).join(' · ')}</div>
              </div>
            )}
          </>
        )}

        {(d.rpe || d.surface || d.footwear || d.notes) && (
          <div className="text-sm"><b>Session details:</b> {[d.rpe && `RPE ${d.rpe}/10`, d.surface, d.footwear, d.notes].filter(Boolean).join(' · ')}</div>
        )}
        {(d.comments?.length ?? 0) > 0 && (
          <div className="text-sm">
            <div className="font-bold mb-1">Comments</div>
            {d.comments!.map((c) => <div key={c.at}><b>{c.name}</b> ({c.role}): {c.text}</div>)}
          </div>
        )}

        <p className="text-[10px] text-[#8E8E93] border-t border-black/10 pt-3">
          Metrics: {r?.model ?? 'rule-based'} (signal rules). One EMG sensor per leg; values in raw sensor units, not calibrated. Diff % = |L − R| ÷ average.
          Fatigue = fatigue-related EMG signs only. Training notes only — not medical or injury advice.
        </p>
      </div>
    </div>
  );
}
