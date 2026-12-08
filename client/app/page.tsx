'use client';

import React from 'react';
import Navbar from './components/Navbar';
import LegAnatomy from './components/LegAnatomy';
import HardwareShowcase from './components/HardwareShowcase';
import Footer from './components/Footer';
import {
  LandingHero, LandingHow, LandingMetrics, LandingHonest, LandingFAQ, LandingCTA,
} from './components/landing/SleeveLanding';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F2F2F7] text-[#1C1C1E] selection:bg-[#FF4F21]/20 selection:text-[#FF4F21] font-poppins overflow-x-hidden">
      <Navbar />
      <LandingHero />
      <LandingHow />
      <LandingMetrics />
      <HardwareShowcase />
      <LegAnatomy />
      <LandingHonest />
      <LandingFAQ />
      <LandingCTA />
      <Footer />
    </div>
  );
}
