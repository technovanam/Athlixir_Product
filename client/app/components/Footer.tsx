'use client';

import React from 'react';
import Link from 'next/link';
import Logo from './Logo';

const FOOTER_NAV = [
  {
    title: 'App',
    links: [
      { label: 'Home', href: '/dashboard' },
      { label: 'Record session', href: '/sleeve' },
      { label: 'Progress', href: '/sleeve/progress' },
      { label: 'Ask AI', href: '/sleeve/assistant' },
    ],
  },
  {
    title: 'Athlete',
    links: [
      { label: 'Profile', href: '/identity' },
      { label: 'Coach sharing', href: '/sleeve/coach' },
      { label: 'Settings', href: '/settings' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { label: 'How it works', href: '/#how' },
      { label: 'Features', href: '/#features' },
      { label: 'Hardware', href: '/#hardware' },
      { label: 'FAQ', href: '/#faq' },
    ],
  },
];

const Footer: React.FC = () => (
  <footer className="bg-white border-t border-black/[0.05] font-poppins">
    <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-4 max-w-md">
          <Logo />
          <p className="text-sm text-[#636366]">
            The Athlixir sleeve measures muscle activity and impact on both legs and turns them into clear training insights on your phone.
          </p>
        </div>
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8">
          {FOOTER_NAV.map((col) => (
            <div key={col.title}>
              <h4 className="text-[11px] font-bold uppercase tracking-wider mb-3">{col.title}</h4>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-sm text-[#636366] hover:text-[#FF4F21] transition-colors">{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-10 pt-6 border-t border-black/[0.05] text-xs text-[#8E8E93] text-center sm:text-left">
        &copy; {new Date().getFullYear()} ATHLIXIR · A product of{' '}
        <a href="https://www.technovanam.in" target="_blank" rel="noopener noreferrer" className="font-semibold text-[#1C1C1E] hover:text-[#FF4F21] underline underline-offset-2">
          Techno Vanam Innovation Pvt. Ltd.
        </a>
      </div>
    </div>
  </footer>
);

export default Footer;
