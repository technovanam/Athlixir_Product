'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Trophy, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { CARD, ChartBox } from './SleeveResultView';

export type TrendPoint = {
  id: string; date: string; activity: string; simulated: boolean; durationSec: number; rpe: number | null;
  cadence: number | null; muscleActivity: number | null; medianFreq: number | null; mdfSlope: number | null;
  peakImpact: number | null; consistency: number | null; lrMuscleDiff: number | null; lrImpactDiff: number | null;
  quality: number | null; anomaly: boolean;
};

const ORANGE = '#FF4F21';
const short = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function weekKey(d: string) {
  const t = new Date(d);
  const day = (t.getDay() + 6) % 7; // Monday = 0
  t.setDate(t.getDate() - day);
  return t.toISOString().slice(0, 10);
}

function change(pts: TrendPoint[], k: keyof TrendPoint) {
  const v = pts.map((p) => p[k]).filter((x): x is number => typeof x === 'number');
  if (v.length < 4) return null;
  const h = Math.floor(v.length / 2);
  const a = v.slice(0, h).reduce((x, y) => x + y, 0) / h;
  const b = v.slice(h).reduce((x, y) => x + y, 0) / (v.length - h);
  return a ? ((b - a) / Math.abs(a)) * 100 : null;
}

export function ProgressCharts({ points, linkBase = '/sleeve' }: { points: TrendPoint[]; linkBase?: string }) {
  const data = points.map((p) => ({ ...p, d: short(p.date) }));
  const weekly = useMemo(() => {
    const m = new Map<string, number>();
    points.forEach((p) => m.set(weekKey(p.date), (m.get(weekKey(p.date)) || 0) + 1));
    return Array.from(m.entries()).sort().slice(-12).map(([w, n]) => ({ w: short(w), n }));
  }, [points]);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const best = [...points].filter((p) => p.consistency != null).sort((a, b) => (b.consistency ?? 0) - (a.consistency ?? 0))[0];

  const cards: { label: string; value: string; k?: keyof TrendPoint; goodUp?: boolean }[] = [
    { label: 'Sessions', value: String(points.length) },
    { label: 'This week', value: String(points.filter((p) => p.date >= weekAgo).length) },
    { label: 'Cadence trend', value: '', k: 'cadence', goodUp: true },
    { label: 'Consistency trend', value: '', k: 'consistency', goodUp: true },
  ];

  const line = (title: string, k: keyof TrendPoint, unit = '') => {
    if (!points.some((p) => typeof p[k] === 'number')) return null;
    return (
      <ChartBox title={`${title}${unit ? ` (${unit})` : ''}`}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
          <XAxis dataKey="d" tick={{ fontSize: 10 }} minTickGap={24} />
          <YAxis tick={{ fontSize: 10 }} width={34} domain={['auto', 'auto']} />
          <Tooltip />
          <Line dataKey={k as string} name={title} stroke={ORANGE} strokeWidth={2.2} dot={{ r: 3, fill: ORANGE }} connectNulls />
        </LineChart>
      </ChartBox>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {cards.map((c, i) => {
          const ch = c.k ? change(points, c.k) : null;
          return (
            <motion.div key={c.label} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className={`${CARD} p-4`}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">{c.label}</div>
              {c.k ? (
                ch == null ? (
                  <div className="mt-1.5 text-sm text-[#C7C7CC]">needs 4+ sessions</div>
                ) : (
                  <div className={`mt-1.5 flex items-center gap-1 text-2xl font-extrabold ${Math.abs(ch) < 5 ? '' : (ch > 0) === c.goodUp ? 'text-emerald-600' : 'text-[#FF4F21]'}`}>
                    {Math.abs(ch) < 5 ? <Minus size={20} /> : ch > 0 ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
                    {ch > 0 ? '+' : ''}{ch.toFixed(0)}%
                  </div>
                )
              ) : (
                <div className="mt-1.5 text-[28px] font-extrabold">{c.value}</div>
              )}
            </motion.div>
          );
        })}
      </div>

      {best && (
        <Link href={`${linkBase}/${best.id}`} className={`${CARD} p-4 flex items-center gap-3`}>
          <div className="h-10 w-10 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center"><Trophy size={20} /></div>
          <div className="flex-1 text-sm">
            <div className="font-bold">Most consistent session</div>
            <div className="text-[#8E8E93] capitalize">{best.activity} · {short(best.date)} · consistency {best.consistency}/100</div>
          </div>
          <span className="text-sm font-semibold text-[#FF4F21]">Open →</span>
        </Link>
      )}

      <div className="grid md:grid-cols-2 gap-3">
        <ChartBox title="Sessions per week">
          <BarChart data={weekly}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
            <XAxis dataKey="w" tick={{ fontSize: 10 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={28} />
            <Tooltip />
            <Bar dataKey="n" name="Sessions" fill={ORANGE} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ChartBox>
        {line('Cadence', 'cadence', 'spm')}
        {line('Movement consistency', 'consistency', '/100')}
        {line('Muscle activity', 'muscleActivity', 'a.u.')}
        {line('Median frequency', 'medianFreq', 'Hz')}
        {line('L/R muscle difference', 'lrMuscleDiff', '%')}
        {line('Peak impact', 'peakImpact', 'g')}
        {line('RPE (how hard it felt)', 'rpe', '1–10')}
      </div>
      <p className="text-[11px] text-[#8E8E93] px-1">Trend % compares your recent half of sessions with the earlier half. Muscle values are raw sensor units — compare only sessions with the same electrode placement.</p>
    </div>
  );
}
