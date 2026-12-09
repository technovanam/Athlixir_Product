'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  Radio, Usb, BarChart3, Activity, Zap, Scale, Gauge, Brain, Users, FileDown,
  ShieldCheck, ChevronDown, ArrowRight, Laptop,
} from 'lucide-react';

const GearModel = dynamic(() => import('../gear/GearModel'), { ssr: false });

const up = (d = 0) => ({
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-60px' },
  transition: { duration: 0.5, delay: d, ease: 'easeOut' as const },
});

const WRAP = 'w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8';
const KICKER = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-black/[0.06] text-[11px] font-bold uppercase tracking-[0.18em] text-[#FF4F21]';

export function LandingHero() {
  const reduce = useReducedMotion();
  return (
    <section id="home" className="pt-24 sm:pt-28 pb-12 sm:pb-16">
      <div className={`${WRAP} grid lg:grid-cols-2 gap-8 lg:gap-12 items-center`}>
        <div className="space-y-5 text-center lg:text-left">
          <motion.span {...up()} className={KICKER}><Radio size={12} /> Muscle + movement sleeve</motion.span>
          <motion.h1 {...up(0.05)} className="text-[34px] leading-[1.1] sm:text-5xl lg:text-6xl font-extrabold tracking-tight">
            See how your muscles{' '}
            <span className="bg-gradient-to-r from-[#FF4F21] via-[#FF6A3D] to-[#FFA233] bg-clip-text text-transparent">really work.</span>
          </motion.h1>
          <motion.p {...up(0.1)} className="text-base sm:text-lg text-[#636366] max-w-xl mx-auto lg:mx-0">
            The Athlixir sleeve reads muscle activity and impact on both legs while you train. Your laptop shows the results:
            left vs right balance, fatigue signs, cadence and consistency.
          </motion.p>
          <motion.div {...up(0.15)} className="flex flex-col sm:flex-row gap-3 justify-center lg:justify-start">
            <Link href="/signup" className="min-h-[50px] px-7 rounded-full bg-[#FF4F21] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-[0_12px_28px_-12px_rgba(255,79,33,0.9)] active:scale-95 transition">
              Get started <ArrowRight size={16} />
            </Link>
            <Link href="/login" className="min-h-[50px] px-7 rounded-full bg-white border border-black/[0.08] font-bold text-sm flex items-center justify-center">
              Log in
            </Link>
          </motion.div>
          <motion.p {...up(0.2)} className="text-xs text-[#8E8E93] flex items-center gap-1.5 justify-center lg:justify-start">
            <Laptop size={13} /> Plug the pods into a laptop by USB. Works in Chrome or Edge. No app to install.
          </motion.p>
        </div>
        <motion.div
          initial={reduce ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6 }}
          className="relative h-[300px] sm:h-[400px] lg:h-[480px] rounded-[32px] bg-[#16161A] overflow-hidden shadow-[0_30px_60px_-30px_rgba(0,0,0,0.5)]"
        >
          <GearModel product="sleeve" exploded={false} />
          <span className="pointer-events-none absolute bottom-3 right-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">Drag to rotate</span>
        </motion.div>
      </div>
    </section>
  );
}

const STEPS = [
  { icon: Usb, title: 'Connect', text: 'Plug both pods into your laptop by USB and click USB L and USB R.' },
  { icon: Radio, title: 'Record', text: 'Run, walk, jump or do drills. Watch the live signal. Up to 2 minutes per session.' },
  { icon: BarChart3, title: 'See results', text: 'Save, and the results come back in seconds, with charts and notes you can share with your coach.' },
];

export function LandingHow() {
  return (
    <section id="how" className="py-14 sm:py-20 bg-white border-y border-black/[0.04]">
      <div className={WRAP}>
        <div className="text-center mb-10 space-y-3">
          <motion.span {...up()} className={KICKER}>How it works</motion.span>
          <motion.h2 {...up(0.05)} className="text-3xl sm:text-4xl font-extrabold tracking-tight">Three steps. One minute.</motion.h2>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {STEPS.map((s, i) => (
            <motion.div key={s.title} {...up(0.08 * i)} className="rounded-[24px] bg-[#F7F7F8] p-6">
              <div className="flex items-center gap-3 mb-3">
                <div className="h-11 w-11 rounded-2xl bg-[#FF4F21] text-white flex items-center justify-center"><s.icon size={20} /></div>
                <span className="text-xs font-bold text-[#FF4F21]">STEP {i + 1}</span>
              </div>
              <h3 className="text-lg font-bold mb-1">{s.title}</h3>
              <p className="text-sm text-[#636366]">{s.text}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

const METRICS = [
  { icon: Activity, title: 'Muscle activity', text: 'How hard the muscle worked, its peak, bursts and active time.' },
  { icon: Zap, title: 'Fatigue signs', text: 'Changes in the muscle signal during a session that often come with fatigue.' },
  { icon: Scale, title: 'Left vs right', text: 'Muscle, impact and step differences between your legs.' },
  { icon: Gauge, title: 'Cadence & impact', text: 'Steps per minute, stride time and how hard each foot lands.' },
  { icon: BarChart3, title: 'Consistency', text: 'How even your strides are, and whether that changes late in the session.' },
  { icon: Brain, title: 'Your own baseline', text: 'Each session compared with your usual. Unusual sessions are flagged.' },
  { icon: Users, title: 'Coach sharing', text: 'Share with a coach using a one-time code. Stop sharing anytime.' },
  { icon: FileDown, title: 'PDF report', text: 'A clean one-page session report to save or send.' },
];

export function LandingMetrics() {
  return (
    <section id="features" className="py-14 sm:py-20">
      <div className={WRAP}>
        <div className="text-center mb-10 space-y-3">
          <motion.span {...up()} className={KICKER}>What you get</motion.span>
          <motion.h2 {...up(0.05)} className="text-3xl sm:text-4xl font-extrabold tracking-tight">Clear numbers, simple words.</motion.h2>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {METRICS.map((m, i) => (
            <motion.div key={m.title} {...up(0.04 * i)} whileHover={{ y: -4 }} className="rounded-[24px] bg-white border border-black/[0.05] p-5">
              <div className="h-10 w-10 rounded-2xl bg-[#FFF1EC] text-[#FF4F21] flex items-center justify-center mb-3"><m.icon size={19} /></div>
              <h3 className="font-bold mb-1">{m.title}</h3>
              <p className="text-sm text-[#636366]">{m.text}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingHonest() {
  return (
    <section className="py-14 sm:py-16">
      <div className={WRAP}>
        <motion.div {...up()} className="rounded-[28px] bg-[#1C1C1E] text-white p-6 sm:p-10 grid md:grid-cols-[auto_1fr] gap-5 items-start">
          <div className="h-12 w-12 rounded-2xl bg-[#FF4F21] flex items-center justify-center"><ShieldCheck size={22} /></div>
          <div className="space-y-3">
            <h2 className="text-2xl sm:text-3xl font-extrabold">Honest by design</h2>
            <ul className="text-sm text-white/75 space-y-2 list-disc pl-5">
              <li>Training data only. No medical advice, no injury diagnosis.</li>
              <li>One muscle sensor per leg, so muscle coordination and joint angles are not measured.</li>
              <li>Muscle values are raw sensor units. Compare sessions with the same electrode placement.</li>
              <li>The AI model learns from real sessions. Demo data is always marked and never used for training.</li>
              <li>Your data is yours. You choose which coach can see it.</li>
            </ul>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

const FAQS = [
  ['What do I need?', 'Two Athlixir sleeves with pods, two USB-C data cables, a laptop/PC with Chrome or Edge, and an Athlixir account.'],
  ['Can I record from a phone?', 'Not yet. Recording uses a USB cable to a laptop (Web Serial in Chrome or Edge). You can view your results on any device, including phones.'],
  ['Where do I put the electrodes?', 'On the muscle you choose in the app, for example the inner calf. Use the same spot every time so sessions compare fairly.'],
  ['How long can I record?', 'Up to 2 minutes per session. Sessions of 30 seconds or more also show the fatigue trend.'],
  ['Can my coach see my data?', 'Only if you share it. Create a one-time code on the Coach page and give it to your coach. You can stop sharing anytime.'],
  ['Is this medical advice?', 'No. Athlixir gives training data and notes to discuss with your coach. For pain or injury, see a doctor or physiotherapist.'],
];

export function LandingFAQ() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="py-14 sm:py-20 bg-white border-y border-black/[0.04]">
      <div className="w-full max-w-[820px] mx-auto px-4 sm:px-6">
        <div className="text-center mb-8 space-y-3">
          <motion.span {...up()} className={KICKER}>FAQ</motion.span>
          <motion.h2 {...up(0.05)} className="text-3xl sm:text-4xl font-extrabold tracking-tight">Questions</motion.h2>
        </div>
        <div className="space-y-2">
          {FAQS.map(([q, a], i) => (
            <div key={q} className="rounded-2xl bg-[#F7F7F8]">
              <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="w-full min-h-[56px] px-5 flex items-center justify-between gap-3 text-left font-semibold text-sm sm:text-base">
                {q}
                <ChevronDown size={18} className={`shrink-0 transition-transform ${open === i ? 'rotate-180 text-[#FF4F21]' : ''}`} />
              </button>
              <AnimatePresence initial={false}>
                {open === i && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <p className="px-5 pb-4 text-sm text-[#636366]">{a}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingCTA() {
  return (
    <section id="contact" className="py-14 sm:py-20">
      <div className={WRAP}>
        <motion.div {...up()} className="rounded-[32px] bg-gradient-to-br from-[#FF4F21] via-[#FF6A2B] to-[#FF9A4D] text-white p-8 sm:p-14 text-center space-y-4">
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight">Ready to train smarter?</h2>
          <p className="text-white/85 max-w-xl mx-auto">Create your account, put on the sleeves and record your first session.</p>
          <Link href="/signup" className="inline-flex min-h-[52px] px-8 rounded-full bg-white text-[#FF4F21] font-bold text-sm items-center gap-2 active:scale-95 transition">
            Create account <ArrowRight size={16} />
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
