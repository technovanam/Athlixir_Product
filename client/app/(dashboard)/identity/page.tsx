'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Pencil, Check, X, Plus, Trash2, Loader2, Trophy, Ruler, Radio, Settings } from 'lucide-react';
import { api, useAuth } from '../../context/AuthContext';
import { getOnboardingProfile, unwrapApiData } from '../../utils/api';
import { CARD } from '../sleeve/components/SleeveResultView';
import type { TrendPoint } from '../sleeve/components/ProgressCharts';

type Profile = {
  full_name?: string; email?: string; dob?: string; gender?: string; primary_event?: string; secondary_event?: string;
  competition_level?: string; height_cm?: number; weight_kg?: number; training_days?: number;
  training_duration?: number; experience_years?: number; personal_best?: string; achievements?: string;
};
type Achievement = { title: string; desc: string };

function parsePbs(raw?: string): Record<string, string> {
  if (!raw) return {};
  try {
    const t = raw.trim();
    if (t.startsWith('{')) return JSON.parse(t) as Record<string, string>;
    const [ev, time] = t.split('->');
    return time ? { [ev.trim()]: time.trim() } : { PB: t };
  } catch { return { PB: raw }; }
}
function parseAch(raw?: string): Achievement[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as Achievement[]) : [{ title: 'Achievement', desc: raw }];
  } catch { return [{ title: 'Achievement', desc: raw }]; }
}
function age(dob?: string) {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / (365.25 * 864e5));
}

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [points, setPoints] = useState<TrendPoint[] | null>(null);
  const [edit, setEdit] = useState<'body' | 'pb' | 'ach' | null>(null);
  const [h, setH] = useState('');
  const [w, setW] = useState('');
  const [pbs, setPbs] = useState<Record<string, string>>({});
  const [ach, setAch] = useState<Achievement[]>([]);
  const [newPb, setNewPb] = useState({ ev: '', t: '' });
  const [newAch, setNewAch] = useState({ title: '', desc: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const prof = getOnboardingProfile(await api.get('/onboarding/status')) as Profile;
      setP(prof);
      setH(prof.height_cm ? String(prof.height_cm) : '');
      setW(prof.weight_kg ? String(prof.weight_kg) : '');
      setPbs(parsePbs(prof.personal_best));
      setAch(parseAch(prof.achievements));
    } catch { setP({}); }
    try { setPoints(unwrapApiData<TrendPoint[]>(await api.get('/sensor-sessions/trends')) || []); } catch { setPoints([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const canSaveTraining = !!(p?.training_days && p?.training_duration && p?.experience_years !== undefined);
  const saveTraining = async (nextPbs: Record<string, string>, nextAch: Achievement[]) => {
    if (!p || !canSaveTraining) { setErr('Finish the training step in onboarding first.'); return; }
    setSaving(true); setErr(null);
    try {
      await api.post('/onboarding/training-profile', {
        trainingDays: Number(p.training_days),
        trainingDuration: Number(p.training_duration),
        experienceYears: Number(p.experience_years),
        personalBest: JSON.stringify(nextPbs),
        achievements: JSON.stringify(nextAch),
      });
      await refreshUser();
      await load();
      setEdit(null);
    } catch { setErr('Could not save. Try again.'); } finally { setSaving(false); }
  };
  const saveBody = async () => {
    const hh = Number(h); const ww = Number(w);
    if (!(hh >= 100 && hh <= 250) || !(ww >= 25 && ww <= 250)) { setErr('Enter height 100–250 cm and weight 25–250 kg.'); return; }
    setSaving(true); setErr(null);
    try {
      await api.post('/onboarding/body-metrics', { heightCm: hh, weightKg: ww });
      await refreshUser(); await load(); setEdit(null);
    } catch { setErr('Could not save. Try again.'); } finally { setSaving(false); }
  };

  const name = p?.full_name || user?.name || user?.username || 'Athlete';
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const cons = (points || []).map((x) => x.consistency).filter((x): x is number => typeof x === 'number');
  const info = [
    ['Age', age(p?.dob)], ['Gender', p?.gender], ['Main event', p?.primary_event], ['Second event', p?.secondary_event],
    ['Level', p?.competition_level], ['Training', p?.training_days ? `${p.training_days} days/week · ${p.training_duration} min` : null],
    ['Experience', p?.experience_years != null ? `${p.experience_years} years` : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');

  if (!p) return <div className="p-6"><Loader2 className="animate-spin text-[#8E8E93]" /></div>;

  return (
    <div className="w-full max-w-[960px] mx-auto px-4 sm:px-6 pt-5 pb-28 space-y-4 text-[#1C1C1E]">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-[28px] bg-gradient-to-br from-[#FF4F21] to-[#FF9A4D] text-white p-6 flex items-center gap-4">
        <div className="h-16 w-16 shrink-0 rounded-full bg-white text-[#FF4F21] flex items-center justify-center text-2xl font-extrabold">{name.charAt(0).toUpperCase()}</div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold truncate">{name}</h1>
          <p className="text-sm text-white/85 truncate">{[p.primary_event, p.competition_level].filter(Boolean).join(' · ') || user?.email}</p>
        </div>
        <Link href="/settings" aria-label="Settings" className="h-11 w-11 shrink-0 rounded-full bg-white/20 flex items-center justify-center"><Settings size={18} /></Link>
      </motion.div>

      {err && <p className="text-sm text-red-700 bg-red-50 rounded-2xl px-4 py-3">{err}</p>}

      <div className="grid md:grid-cols-2 gap-4">
        {/* Sleeve summary */}
        <Link href="/sleeve/progress" className={`${CARD} p-5 block`}>
          <div className="flex items-center gap-2 font-bold mb-3"><Radio size={16} className="text-[#FF4F21]" /> Sleeve summary</div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Sessions', points?.length ?? '—'],
              ['This week', points ? points.filter((x) => x.date >= weekAgo).length : '—'],
              ['Avg consistency', cons.length ? Math.round(cons.reduce((a, b) => a + b, 0) / cons.length) : '—'],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-2xl bg-[#F7F7F8] py-3">
                <div className="text-xl font-extrabold">{v}</div>
                <div className="text-[10px] uppercase font-semibold text-[#8E8E93]">{k}</div>
              </div>
            ))}
          </div>
        </Link>

        {/* Details */}
        <div className={`${CARD} p-5`}>
          <div className="font-bold mb-2">About me</div>
          {info.length ? (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              {info.map(([k, v]) => (<React.Fragment key={k as string}><dt className="text-[#8E8E93]">{k}</dt><dd className="font-semibold capitalize text-right truncate">{v}</dd></React.Fragment>))}
            </dl>
          ) : <p className="text-sm text-[#8E8E93]">Complete onboarding to add your details.</p>}
        </div>

        {/* Body */}
        <div className={`${CARD} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold flex items-center gap-2"><Ruler size={16} className="text-[#FF4F21]" /> Body</div>
            {edit === 'body' ? (
              <div className="flex gap-1">
                <IconBtn label="Save" onClick={saveBody} busy={saving}><Check size={16} /></IconBtn>
                <IconBtn label="Cancel" onClick={() => setEdit(null)}><X size={16} /></IconBtn>
              </div>
            ) : <IconBtn label="Edit body" onClick={() => setEdit('body')}><Pencil size={15} /></IconBtn>}
          </div>
          {edit === 'body' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[#8E8E93]">Height (cm)<input inputMode="decimal" value={h} onChange={(e) => setH(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base text-[#1C1C1E] border-0" /></label>
              <label className="text-xs text-[#8E8E93]">Weight (kg)<input inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base text-[#1C1C1E] border-0" /></label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-2xl bg-[#F7F7F8] py-3"><div className="text-xl font-extrabold">{p.height_cm ?? '—'}</div><div className="text-[10px] uppercase font-semibold text-[#8E8E93]">cm</div></div>
              <div className="rounded-2xl bg-[#F7F7F8] py-3"><div className="text-xl font-extrabold">{p.weight_kg ?? '—'}</div><div className="text-[10px] uppercase font-semibold text-[#8E8E93]">kg</div></div>
            </div>
          )}
        </div>

        {/* PBs */}
        <div className={`${CARD} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold flex items-center gap-2"><Trophy size={16} className="text-[#FF4F21]" /> Personal bests</div>
            {edit === 'pb' ? <IconBtn label="Done" onClick={() => setEdit(null)}><Check size={16} /></IconBtn> : <IconBtn label="Edit personal bests" onClick={() => setEdit('pb')}><Pencil size={15} /></IconBtn>}
          </div>
          {Object.keys(pbs).length === 0 && edit !== 'pb' && <p className="text-sm text-[#8E8E93]">No personal bests yet.</p>}
          <div className="space-y-1.5">
            {Object.entries(pbs).map(([ev, t]) => (
              <div key={ev} className="flex items-center gap-2 rounded-2xl bg-[#F7F7F8] px-3 py-2 text-sm">
                <span className="flex-1 font-semibold">{ev}</span><span className="tabular-nums">{t}</span>
                {edit === 'pb' && <IconBtn label={`Remove ${ev}`} onClick={() => { const n = { ...pbs }; delete n[ev]; void saveTraining(n, ach); }}><Trash2 size={14} /></IconBtn>}
              </div>
            ))}
          </div>
          {edit === 'pb' && (
            <div className="flex gap-2 mt-2">
              <input placeholder="Event, e.g. 100m" value={newPb.ev} onChange={(e) => setNewPb({ ...newPb, ev: e.target.value })} className="flex-1 min-w-0 min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base border-0" />
              <input placeholder="Time" value={newPb.t} onChange={(e) => setNewPb({ ...newPb, t: e.target.value })} className="w-24 min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base border-0" />
              <IconBtn label="Add personal best" busy={saving} onClick={() => { if (newPb.ev.trim() && newPb.t.trim()) { void saveTraining({ ...pbs, [newPb.ev.trim()]: newPb.t.trim() }, ach); setNewPb({ ev: '', t: '' }); } else setErr('Enter an event and a time.'); }}><Plus size={16} /></IconBtn>
            </div>
          )}
        </div>

        {/* Achievements */}
        <div className={`${CARD} p-5 md:col-span-2`}>
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold">Achievements</div>
            {edit === 'ach' ? <IconBtn label="Done" onClick={() => setEdit(null)}><Check size={16} /></IconBtn> : <IconBtn label="Edit achievements" onClick={() => setEdit('ach')}><Pencil size={15} /></IconBtn>}
          </div>
          {ach.length === 0 && edit !== 'ach' && <p className="text-sm text-[#8E8E93]">No achievements added yet.</p>}
          <div className="grid sm:grid-cols-2 gap-2">
            {ach.map((a, i) => (
              <div key={a.title + i} className="flex items-start gap-2 rounded-2xl bg-[#F7F7F8] px-3 py-2">
                <div className="flex-1 min-w-0"><div className="font-semibold text-sm">{a.title}</div><div className="text-xs text-[#8E8E93]">{a.desc}</div></div>
                {edit === 'ach' && <IconBtn label={`Remove ${a.title}`} onClick={() => void saveTraining(pbs, ach.filter((_, j) => j !== i))}><Trash2 size={14} /></IconBtn>}
              </div>
            ))}
          </div>
          {edit === 'ach' && (
            <div className="flex flex-col sm:flex-row gap-2 mt-2">
              <input placeholder="Title, e.g. District 100m gold" value={newAch.title} onChange={(e) => setNewAch({ ...newAch, title: e.target.value })} className="flex-1 min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base border-0" />
              <input placeholder="Year or details" value={newAch.desc} onChange={(e) => setNewAch({ ...newAch, desc: e.target.value })} className="flex-1 min-h-[44px] rounded-2xl bg-[#F2F2F7] px-3 text-base border-0" />
              <button disabled={saving} onClick={() => { if (newAch.title.trim()) { void saveTraining(pbs, [...ach, { title: newAch.title.trim(), desc: newAch.desc.trim() }]); setNewAch({ title: '', desc: '' }); } else setErr('Enter a title.'); }} className="min-h-[44px] px-5 rounded-full bg-[#FF4F21] text-white text-sm font-bold disabled:opacity-60">Add</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function IconBtn({ children, label, onClick, busy }: { children: React.ReactNode; label: string; onClick: () => void; busy?: boolean }) {
  return (
    <button aria-label={label} onClick={onClick} disabled={busy} className="h-10 w-10 shrink-0 rounded-full bg-[#F2F2F7] text-[#3A3A3C] flex items-center justify-center active:scale-95 transition disabled:opacity-50">
      {busy ? <Loader2 size={15} className="animate-spin" /> : children}
    </button>
  );
}
