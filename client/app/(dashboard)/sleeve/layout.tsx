'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { Radio, TrendingUp, MessageCircle, Users } from 'lucide-react';

const TABS = [
  { href: '/sleeve', label: 'Record', icon: Radio, match: (p: string) => p === '/sleeve' || /^\/sleeve\/(?!progress|assistant|coach)[^/]+/.test(p) },
  { href: '/sleeve/progress', label: 'Progress', icon: TrendingUp, match: (p: string) => p.startsWith('/sleeve/progress') },
  { href: '/sleeve/assistant', label: 'Ask AI', icon: MessageCircle, match: (p: string) => p.startsWith('/sleeve/assistant') },
  { href: '/sleeve/coach', label: 'Coach', icon: Users, match: (p: string) => p.startsWith('/sleeve/coach') },
];

export default function SleeveLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '';
  if (pathname.endsWith('/report')) return <>{children}</>; // printable page: no chrome
  return (
    <div className="font-poppins">
      <div className="sticky top-0 z-30 bg-[#F2F2F7]/90 backdrop-blur-xl">
        <nav className="max-w-[1100px] mx-auto px-4 sm:px-6 pt-3 pb-2" aria-label="Sleeve">
          <div className="flex gap-1 bg-white rounded-full p-1 border border-black/[0.05] overflow-x-auto">
            {TABS.map((t) => {
              const active = t.match(pathname);
              const Icon = t.icon;
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex-1 min-w-[78px] min-h-[40px] rounded-full flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors ${active ? 'text-white' : 'text-[#8E8E93]'}`}
                >
                  {active && (
                    <motion.span layoutId="sleeve-tab" className="absolute inset-0 rounded-full bg-[#FF4F21]" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
                  )}
                  <Icon size={15} className="relative z-10" />
                  <span className="relative z-10">{t.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
      {children}
    </div>
  );
}
