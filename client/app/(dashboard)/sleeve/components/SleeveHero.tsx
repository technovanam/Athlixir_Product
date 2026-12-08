'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion, useReducedMotion } from 'framer-motion';
import { Radio } from 'lucide-react';

// Same three.js sleeve model used on the landing page's hardware showcase.
const GearModel = dynamic(() => import('../../../components/gear/GearModel'), { ssr: false });

export default function SleeveHero({ legs, recording }: { legs: { L: boolean; R: boolean }; recording: boolean }) {
  const reduce = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [show3d, setShow3d] = useState(false);

  // Only start WebGL once the hero is on screen (saves battery on phones).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShow3d(true), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FF4F21] via-[#FF6A2B] to-[#FF9A4D] text-white shadow-[0_20px_50px_-20px_rgba(255,79,33,0.6)]"
    >
      {/* soft glow blobs */}
      <motion.div
        aria-hidden
        className="absolute -top-20 -left-16 h-64 w-64 rounded-full bg-white/20 blur-3xl"
        animate={reduce ? undefined : { x: [0, 30, 0], y: [0, 20, 0] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="relative grid md:grid-cols-[1fr_1.1fr] items-stretch">
        <div className="p-6 sm:p-8 flex flex-col justify-center gap-3">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider backdrop-blur">
            <Radio size={12} /> Muscle + impact
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">ATHLIXIR Sleeve</h1>
          <p className="text-sm text-white/85 max-w-sm">
            Connect both legs, record your run or drill, and see muscle activity, impact and left vs right balance.
          </p>
          <div className="flex gap-2 pt-1">
            {(['L', 'R'] as const).map((l) => (
              <span
                key={l}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${legs[l] ? 'bg-white text-[#FF4F21]' : 'bg-white/15 text-white/80'}`}
              >
                <span className="relative flex h-2 w-2">
                  {legs[l] && !reduce && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FF4F21] opacity-60" />
                  )}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${legs[l] ? 'bg-[#FF4F21]' : 'bg-white/60'}`} />
                </span>
                {l === 'L' ? 'Left' : 'Right'} {legs[l] ? 'on' : 'off'}
              </span>
            ))}
            {recording && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1C1E] px-3 py-1 text-xs font-semibold">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" /> REC
              </span>
            )}
          </div>
        </div>
        <div ref={stageRef} className="relative h-[230px] md:h-[300px] m-3 md:m-4 rounded-[22px] bg-[#16161A] overflow-hidden">
          {show3d && <GearModel product="sleeve" exploded={false} />}
          <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-white/40">drag to rotate</span>
        </div>
      </div>
    </motion.div>
  );
}
