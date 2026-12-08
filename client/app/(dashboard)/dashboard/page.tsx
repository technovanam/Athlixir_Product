'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, useReducedMotion } from 'framer-motion';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import {
  Radio, TrendingUp, MessageCircle, Users, ChevronRight, Activity, AlertTriangle, Brain,
} from 'lucide-react';
import { api, useAuth } from '../../context/AuthContext';
import { unwrapApiData } from '../../utils/api';
import { CARD } from '../sleeve/components/SleeveResultView';
import type { TrendPoint } from '../sleeve/components/ProgressCharts';

const GearModel = dynamic(() => import('../../components/gear/GearModel'), { ssr: false });

type MlStatus = { realSessions: number; minSessions: number; model: { cvSessionAccuracy: number | null } | null };

const fade = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { delay: 0.05 * i, duration: 0.4, ease: 'easeOut' as const },
});

export default function HomeDashboard() {
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const [points, setPoints] = useState<TrendPoint[] | null>(null);
  const [ml, setMl] = useState<MlStatus | null>(null);

  useEffect(() => {
    api.get('/sensor-sessions/trends').then((r) => setPoints(unwrapApiData<TrendPoint[]>(r) || [])).catch(() => setPoints([]));
    api.get('/sensor-sessions/ml/status').then((r) => setMl(unwrapApiData<MlStatus>(r))).catch(() => setMl(null));
  }, []);

  const name = (user?.physicalProfile?.full_name || user?.name || user?.username || '').split(' ')[0];
  const last = points && points.length ? points[points.length - 1] : null;
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const thisWeek = points ? points.filter((p) => p.date >= weekAgo).length : null;
  const chart = (points || []).slice(-12).map((p) => ({ d: new Date(p.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), c: p.consistency, cad: p.cadence }));

  const stats: { label: string; value: string | number | null; unit?: string }[] = [
    { label: 'Sessions this week', value: thisWeek },
    { label: 'Last cadence', value: last?.cadence ?? null, unit: 'spm' },
    { label: 'Last consistency', value: last?.consistency ?? null, unit: '/100' },
    { label: 'Last L/R difference', value: last?.lrMuscleDiff ?? null, unit: '%' },
  ];

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28 space-y-5 text-[#1C1C1E]">
      {/* Hero */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FF4F21] via-[#FF6A2B] to-[#FF9A4D] text-white"
      >
        <div className="relative grid md:grid-cols-[1.1fr_1fr]">
          <div className="p-6 sm:p-8 flex flex-col justify-center gap-3">
            <p className="text-sm text-white/85">{name ? `Hi ${name},` : 'Welcome,'}</p>
            <h1 className="text-[26px] sm:text-4xl font-extrabold leading-tight tracking-tight">Ready for your next session?</h1>
            <p className="text-sm text-white/85 max-w-sm">Put on both sleeves, connect, and record. Results come back in seconds.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href="/sleeve" className="min-h-[46px] px-6 rounded-full bg-white text-[#FF4F21] font-bold text-sm flex items-center gap-2 active:scale-95 transition">
                <Radio size={16} /> Record now
              </Link>
              <Link href="/sleeve/progress" className="min-h-[46px] px-5 rounded-full bg-white/15 text-white font-semibold text-sm flex items-center gap-2 backdrop-blur">
                <TrendingUp size={16} /> My progress
              </Link>
            </div>
          </div>
          <div className="relative h-[200px] md:h-auto md:min-h-[260px] m-3 md:m-4 rounded-[22px] bg-[#16161A] overflow-hidden">
            <GearModel product="sleeve" exploded={false} />
          </div>
        </div>
      </motion.section>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <motion.div key={s.label} {...fade(i)} className={`${CARD} p-4`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">{s.label}</div>
            {points === null ? (
              <div className="mt-2 h-7 w-16 rounded-lg bg-[#F2F2F7] animate-pulse" />
            ) : (
              <div className={`mt-1.5 font-extrabold tracking-tight ${s.value != null ? 'text-[26px]' : 'text-xl text-[#C7C7CC]'}`}>
                {s.value ?? '—'}{s.value != null && s.unit && <span className="ml-1 text-sm font-medium text-[#8E8E93]">{s.unit}</span>}
              </div>
            )}
          </motion.div>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
        {/* Trend or empty state */}
        <motion.div {...fade(4)} className={`${CARD} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold">Movement consistency</h2>
            <Link href="/sleeve/progress" className="text-xs font-semibold text-[#FF4F21]">All charts →</Link>
          </div>
          {points && points.length >= 2 ? (
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart}>
                  <defs>
                    <linearGradient id="hc" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FF4F21" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#FF4F21" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="d" tick={{ fontSize: 10 }} minTickGap={20} />
                  <Tooltip />
                  <Area dataKey="c" name="Consistency" stroke="#FF4F21" strokeWidth={2.2} fill="url(#hc)" connectNulls />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex flex-col items-center justify-center text-center text-sm text-[#8E8E93] gap-2">
              <Activity className="text-[#FF4F21]" />
              {points === null ? 'Loading…' : 'Record 2 or more real sessions to see your trend.'}
            </div>
          )}
        </motion.div>

        {/* Last session + quick links */}
        <div className="space-y-3">
          {last && (
            <motion.div {...fade(5)}>
              <Link href={`/sleeve/${last.id}`} className={`${CARD} p-4 flex items-center gap-3`}>
                <div className="h-11 w-11 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center"><Radio size={20} /></div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">Last session</div>
                  <div className="font-bold text-sm capitalize truncate">{last.activity} · {new Date(last.date).toLocaleDateString()}</div>
                  {last.anomaly && <div className="text-xs text-orange-700 flex items-center gap-1"><AlertTriangle size={12} /> Unusual for you — take a look</div>}
                </div>
                <ChevronRight size={18} className="text-[#C7C7CC]" />
              </Link>
            </motion.div>
          )}
          {[
            { href: '/sleeve/assistant', icon: MessageCircle, title: 'Ask AI', text: 'Questions about your own data' },
            { href: '/sleeve/coach', icon: Users, title: 'Coach', text: 'Share sessions with your coach' },
          ].map((q, i) => (
            <motion.div key={q.href} {...fade(6 + i)}>
              <Link href={q.href} className={`${CARD} p-4 flex items-center gap-3`}>
                <div className="h-11 w-11 rounded-2xl bg-[#1C1C1E] text-white flex items-center justify-center"><q.icon size={20} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm">{q.title}</div>
                  <div className="text-xs text-[#8E8E93]">{q.text}</div>
                </div>
                <ChevronRight size={18} className="text-[#C7C7CC]" />
              </Link>
            </motion.div>
          ))}
          {ml && (
            <motion.div {...fade(8)} className={`${CARD} p-4 flex items-center gap-3`}>
              <div className="h-11 w-11 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center"><Brain size={20} /></div>
              <div className="flex-1 min-w-0 text-sm">
                <div className="font-bold">AI model</div>
                <div className="text-xs text-[#8E8E93]">
                  {ml.model ? `Trained · tested accuracy ${ml.model.cvSessionAccuracy != null ? Math.round(ml.model.cvSessionAccuracy * 100) + '%' : '—'}` : `Learning: ${ml.realSessions} of ${ml.minSessions} real sessions`}
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
