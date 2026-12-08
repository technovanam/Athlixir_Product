'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, ChevronRight } from 'lucide-react';
import { api } from '../../../../context/AuthContext';
import { unwrapApiData } from '../../../../utils/api';
import { CARD } from '../../components/SleeveResultView';
import { ProgressCharts, TrendPoint } from '../../components/ProgressCharts';

type Row = { id: string; activity: string; startedAt: string; durationSec: number; simulated: boolean; status: string; summary: { anomaly?: boolean; rmsSymmetryPct: number | null } | null };

export default function CoachAthletePage() {
  const { athleteUid } = useParams<{ athleteUid: string }>();
  const router = useRouter();
  const [points, setPoints] = useState<TrendPoint[] | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!athleteUid) return;
    Promise.all([
      api.get(`/sensor-sessions/coach/athletes/${athleteUid}/trends`),
      api.get(`/sensor-sessions/coach/athletes/${athleteUid}/sessions`),
    ])
      .then(([t, s]) => { setPoints(unwrapApiData<TrendPoint[]>(t) || []); setRows(unwrapApiData<Row[]>(s) || []); })
      .catch(() => setErr('Athlete not found or no longer shared with you.'));
  }, [athleteUid]);

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-3 pb-28 space-y-4 text-[#1C1C1E]">
      <button onClick={() => router.push('/sleeve/coach')} className="inline-flex items-center gap-1 text-sm font-semibold text-[#8E8E93]"><ArrowLeft size={16} /> My athletes</button>
      {err && <p className="text-sm text-red-800 bg-red-50 rounded-2xl px-4 py-3">{err}</p>}
      {!err && (points === null || rows === null) && <Loader2 className="animate-spin text-[#8E8E93]" />}
      {points && points.length > 0 && <ProgressCharts points={points} />}
      {points && points.length === 0 && <div className={`${CARD} p-6 text-sm text-[#8E8E93]`}>No real sessions yet.</div>}
      {rows && rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Sessions</h2>
          {rows.map((s) => (
            <Link key={s.id} href={`/sleeve/${s.id}`} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm capitalize flex items-center gap-2">
                  {s.activity}
                  {s.simulated && <span className="text-[10px] font-bold uppercase px-1.5 rounded bg-amber-100 text-amber-800">demo</span>}
                  {s.summary?.anomaly && <span className="text-[10px] font-bold uppercase px-1.5 rounded bg-orange-100 text-orange-800">unusual</span>}
                </div>
                <div className="text-xs text-[#8E8E93]">{new Date(s.startedAt).toLocaleString()} · {Math.round(s.durationSec)} s</div>
              </div>
              {s.summary?.rmsSymmetryPct != null && <div className="text-xs text-[#8E8E93]">L/R {s.summary.rmsSymmetryPct}%</div>}
              <ChevronRight size={16} className="text-[#C7C7CC]" />
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
