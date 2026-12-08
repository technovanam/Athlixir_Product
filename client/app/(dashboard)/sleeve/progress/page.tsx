'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Activity } from 'lucide-react';
import { api } from '../../../context/AuthContext';
import { unwrapApiData } from '../../../utils/api';
import { CARD } from '../components/SleeveResultView';
import { TrendPoint, ProgressCharts } from '../components/ProgressCharts';

export default function SleeveProgressPage() {
  const [points, setPoints] = useState<TrendPoint[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [activity, setActivity] = useState('all');

  useEffect(() => {
    setPoints(null);
    api.get(`/sensor-sessions/trends?includeSimulated=${demo}`)
      .then((r) => setPoints(unwrapApiData<TrendPoint[]>(r) || []))
      .catch(() => setPoints([]));
  }, [demo]);

  const activities = useMemo(() => Array.from(new Set((points || []).map((p) => p.activity))), [points]);
  const pts = (points || []).filter((p) => activity === 'all' || p.activity === activity);

  return (
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-3 pb-28 space-y-4 text-[#1C1C1E]">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-extrabold mr-auto">My progress</h1>
        <select value={activity} onChange={(e) => setActivity(e.target.value)} className="min-h-[40px] rounded-full bg-white border border-black/[0.06] px-4 text-sm font-semibold capitalize">
          <option value="all">All activities</option>
          {activities.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs font-semibold text-[#8E8E93]">
          <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} className="accent-[#FF4F21]" /> include demo
        </label>
      </div>

      {points === null ? (
        <Loader2 className="animate-spin text-[#8E8E93]" />
      ) : pts.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-sm text-[#8E8E93]`}>
          <Activity className="mx-auto mb-2 text-[#FF4F21]" />
          No {demo ? '' : 'real '}sessions yet. {demo ? '' : 'Demo sessions are hidden — tick “include demo” to see them.'}
        </div>
      ) : (
        <ProgressCharts points={pts} />
      )}
    </div>
  );
}

