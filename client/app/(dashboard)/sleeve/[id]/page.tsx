'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Trash2 } from 'lucide-react';
import { api } from '../../../context/AuthContext';
import { unwrapApiData } from '../../../utils/api';
import SleeveResultView, { SimulatedBadge, SleeveResult } from '../components/SleeveResultView';

type SessionDetail = {
  id: string;
  activity: string;
  muscle: string;
  startedAt: string;
  durationSec: number;
  simulated: boolean;
  legsPresent: string[];
  status: string;
  error?: string | null;
  result: SleeveResult | null;
};

export default function SleeveSessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!params?.id) return;
    api
      .get(`/sensor-sessions/${params.id}`)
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
    <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 pt-6 pb-28 space-y-5 font-poppins text-[#1C1C1E]">
      <Link href="/sleeve" className="inline-flex items-center gap-1 text-sm font-semibold text-[#8E8E93]">
        <ArrowLeft size={16} /> Sleeve
      </Link>

      {error && <p className="text-sm text-red-800 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      {!session && !error && <Loader2 className="animate-spin text-[#8E8E93]" />}

      {session && (
        <>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black capitalize">{session.activity}</h1>
              {session.simulated && <SimulatedBadge />}
            </div>
            <p className="text-xs text-[#8E8E93]">
              {new Date(session.startedAt).toLocaleString()} · {Math.round(session.durationSec)} s ·{' '}
              {session.muscle.replace(/_/g, ' ')} · legs {session.legsPresent.join(' + ')}
            </p>
          </div>

          {session.result ? (
            <SleeveResultView result={session.result} />
          ) : (
            <p className="text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
              {session.error || `Analysis not available (${session.status}).`}
            </p>
          )}

          <div className="pt-2">
            {confirming ? (
              <div className="flex items-center gap-2 text-sm">
                <span>Delete this session for good?</span>
                <button onClick={remove} disabled={deleting} className="min-h-[40px] px-4 rounded-full bg-red-600 text-white font-semibold">
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
                <button onClick={() => setConfirming(false)} className="min-h-[40px] px-4 rounded-full bg-[#F2F2F7] font-semibold">
                  Cancel
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-red-600">
                <Trash2 size={14} /> Delete session
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
