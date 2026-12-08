'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Bell, AlertTriangle, CheckCircle2, XCircle, ChevronRight, Loader2 } from 'lucide-react';
import { api } from '../../context/AuthContext';
import { unwrapApiData } from '../../utils/api';
import { CARD } from '../sleeve/components/SleeveResultView';

type Row = {
  id: string; activity: string; startedAt: string; simulated: boolean; status: string;
  summary: { alertCount: number; anomaly?: boolean; quality: number | null } | null;
};

type Note = { id: string; href: string; kind: 'warn' | 'ok' | 'fail'; title: string; text: string; date: string };

function toNotes(rows: Row[]): Note[] {
  return rows.slice(0, 30).map((r) => {
    const date = r.startedAt;
    const what = `${r.activity}${r.simulated ? ' (demo)' : ''}`;
    if (r.status !== 'COMPLETED') {
      return { id: r.id, href: `/sleeve/${r.id}`, kind: 'fail', title: 'Analysis failed', text: `Your ${what} session was saved but could not be analysed.`, date };
    }
    if (r.summary?.anomaly) {
      return { id: r.id, href: `/sleeve/${r.id}`, kind: 'warn', title: 'Unusual session', text: `Your ${what} session was different from your usual. Take a look.`, date };
    }
    if ((r.summary?.quality ?? 1) < 0.5) {
      return { id: r.id, href: `/sleeve/${r.id}`, kind: 'warn', title: 'Check the sensor', text: `Signal quality was low in your ${what} session.`, date };
    }
    if ((r.summary?.alertCount ?? 0) > 0) {
      return { id: r.id, href: `/sleeve/${r.id}`, kind: 'warn', title: `${r.summary!.alertCount} note${r.summary!.alertCount > 1 ? 's' : ''} to review`, text: `From your ${what} session.`, date };
    }
    return { id: r.id, href: `/sleeve/${r.id}`, kind: 'ok', title: 'Session analysed', text: `Your ${what} results are ready.`, date };
  });
}

const ICON = { warn: AlertTriangle, ok: CheckCircle2, fail: XCircle };
const COLOR = { warn: 'bg-orange-50 text-orange-600', ok: 'bg-emerald-50 text-emerald-600', fail: 'bg-red-50 text-red-600' };

export default function NotificationsPage() {
  const [notes, setNotes] = useState<Note[] | null>(null);

  useEffect(() => {
    api.get('/sensor-sessions')
      .then((r) => setNotes(toNotes(unwrapApiData<Row[]>(r) || [])))
      .catch(() => setNotes([]));
  }, []);

  return (
    <div className="w-full max-w-[760px] mx-auto px-4 sm:px-6 pt-5 pb-28 space-y-3 text-[#1C1C1E]">
      <h1 className="text-2xl font-extrabold hidden md:block">Notifications</h1>
      {notes === null ? (
        <Loader2 className="animate-spin text-[#8E8E93]" />
      ) : notes.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-sm text-[#8E8E93]`}>
          <Bell className="mx-auto mb-2 text-[#FF4F21]" /> No notifications yet. They appear after you record sessions.
        </div>
      ) : (
        notes.map((n, i) => {
          const Icon = ICON[n.kind];
          return (
            <motion.div key={n.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
              <Link href={n.href} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
                <div className={`h-10 w-10 shrink-0 rounded-2xl flex items-center justify-center ${COLOR[n.kind]}`}><Icon size={18} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm">{n.title}</div>
                  <div className="text-xs text-[#8E8E93] truncate capitalize-first">{n.text}</div>
                  <div className="text-[11px] text-[#AEAEB2]">{new Date(n.date).toLocaleString()}</div>
                </div>
                <ChevronRight size={16} className="text-[#C7C7CC]" />
              </Link>
            </motion.div>
          );
        })
      )}
    </div>
  );
}
