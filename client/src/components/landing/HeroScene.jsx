import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { FiArrowRight, FiBell, FiCheckCircle, FiPlay, FiSmartphone, FiZap } from 'react-icons/fi';

const STATS = [
  { label: 'Faster Ordering', value: '3.2×', desc: 'Zero menu wait' },
  { label: 'Less Waiting Time', value: '42%', desc: 'Quicker table turns' },
  { label: 'Real-Time Kitchen Updates', value: '<150ms', desc: 'Instant Socket sync' },
  { label: 'Better Customer Experience', value: '4.9 ★', desc: 'Frictionless dining' },
];

export default function HeroScene() {
  const floatRef = useRef(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.to('.hero-float-slow', {
        y: -12,
        duration: 2.8,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
        stagger: 0.4,
      });
    }, floatRef);
    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={floatRef}
      className="relative min-h-[92vh] bg-[#722f37] text-[#e8dcc6] overflow-hidden flex items-center"
    >
      {/* Subtle Architectural Arch Backdrop */}
      <div className="absolute inset-0 pointer-events-none opacity-20">
        <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 1440 800">
          <defs>
            <radialGradient id="warmLamp" cx="50%" cy="20%" r="60%">
              <stop offset="0%" stopColor="#D5A64A" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#722f37" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="1440" height="800" fill="url(#warmLamp)" />
          <path
            d="M120 800 V320 C120 180 340 180 340 320 V800 M480 800 V260 C480 100 760 100 760 260 V800 M900 800 V320 C900 180 1120 180 1120 320 V800"
            stroke="#e8dcc6"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-8 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left Copy */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65 }}
          className="lg:col-span-6 space-y-6"
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#592128] border border-[#b7a89a]/40 text-xs font-semibold text-[#D5A64A] tracking-wide">
            <FiZap className="w-3.5 h-3.5" />
            Multi-Tenant Restaurant Automation SaaS
          </div>

          <h1 className="font-serif text-4xl sm:text-5xl xl:text-6xl font-bold text-[#FFF4DF] leading-[1.08] tracking-tight">
            Your Restaurant. Smarter. Faster.{' '}
            <span className="text-[#D5A64A] italic">Fully Digital.</span>
          </h1>

          <p className="text-base sm:text-lg text-[#e8dcc6]/90 max-w-xl leading-relaxed">
            Transform every table into a smart ordering experience. Let customers scan, order,
            request services, and pay without waiting for a waiter.
          </p>

          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <Link
              to="/register"
              className="px-6 py-3.5 rounded-2xl bg-[#e8dcc6] hover:bg-[#FFF4DF] text-[#722f37] font-bold text-sm inline-flex items-center gap-2 shadow-editorial transition"
            >
              <span>Start Free Trial</span>
              <FiArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#how-it-works"
              className="px-6 py-3.5 rounded-2xl bg-[#592128]/90 hover:bg-[#592128] border border-[#b7a89a]/50 text-[#e8dcc6] font-semibold text-sm inline-flex items-center gap-2 transition"
            >
              <FiPlay className="w-4 h-4 text-[#D5A64A]" />
              <span>Watch How It Works</span>
            </a>
            <Link
              to="/restaurant/royal-spice/table/1"
              className="px-4 py-3.5 rounded-2xl text-xs font-semibold text-[#D5A64A] hover:underline inline-flex items-center gap-1.5"
            >
              <FiSmartphone className="w-4 h-4" />
              Try Live Table 1 QR →
            </Link>
          </div>

          {/* 4 Animated Statistics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
            {STATS.map((stat, idx) => (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 + idx * 0.08 }}
                className="p-3 rounded-2xl bg-[#592128]/75 border border-[#b7a89a]/25"
              >
                <p className="font-serif text-xl sm:text-2xl font-bold text-[#D5A64A]">
                  {stat.value}
                </p>
                <p className="text-[11px] font-semibold text-[#FFF4DF] leading-tight mt-0.5">
                  {stat.label}
                </p>
                <p className="text-[10px] text-[#b7a89a] mt-0.5">{stat.desc}</p>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Right Cinematic Restaurant Illustration & Floating UI Cards */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.1 }}
          className="lg:col-span-6 relative"
        >
          <div className="relative rounded-3xl bg-[#592128] border border-[#b7a89a]/35 p-5 sm:p-6 shadow-editorial">
            {/* Illustrated Warm Restaurant Interior Scene */}
            <svg viewBox="0 0 640 420" className="w-full h-auto rounded-2xl bg-[#35251E]">
              <defs>
                <radialGradient id="lanternGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#D5A64A" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#35251E" stopOpacity="0" />
                </radialGradient>
              </defs>
              {/* Warm wall arches */}
              <rect width="640" height="420" fill="#35251E" />
              <path d="M50 380 V120 C50 40 200 40 200 120 V380" fill="#4a2628" opacity="0.7" />
              <path d="M245 380 V100 C245 20 395 20 395 100 V380" fill="#592128" opacity="0.85" />
              <path d="M440 380 V120 C440 40 590 40 590 120 V380" fill="#4a2628" opacity="0.7" />

              {/* Hanging Brass Lanterns */}
              {[125, 320, 515].map((cx) => (
                <g key={cx}>
                  <line x1={cx} y1="0" x2={cx} y2="62" stroke="#D5A64A" strokeWidth="2" />
                  <circle cx={cx} cy="82" r="55" fill="url(#lanternGlow)" />
                  <path
                    d={`M${cx - 12} 65 L${cx + 12} 65 L${cx + 16} 88 L${cx - 16} 88 Z`}
                    fill="#D5A64A"
                  />
                </g>
              ))}

              {/* Floor */}
              <rect y="330" width="640" height="90" fill="#2a1c16" />

              {/* Left Dining Table with Guests */}
              <ellipse cx="165" cy="308" rx="75" ry="14" fill="#e8dcc6" />
              <rect x="160" y="318" width="10" height="45" fill="#b7a89a" />
              {/* Guest 1 */}
              <circle cx="115" cy="242" r="17" fill="#e8dcc6" />
              <path d="M95 305 C95 268 135 268 135 305" fill="#722f37" />
              {/* Guest 2 scanning phone */}
              <circle cx="215" cy="245" r="16" fill="#D5A64A" />
              <path d="M196 305 C196 270 234 270 234 305" fill="#b7a89a" />
              <rect x="186" y="274" width="10" height="17" rx="2" fill="#FFF4DF" />
              {/* Table QR tent */}
              <polygon points="158,302 172,302 168,284 162,284" fill="#722f37" stroke="#D5A64A" strokeWidth="1.5" />

              {/* Waiter Serving Right Table */}
              <circle cx="365" cy="212" r="16" fill="#e8dcc6" />
              <path d="M346 310 L352 238 L378 238 L384 310 Z" fill="#722f37" />
              <rect x="357" y="238" width="16" height="24" fill="#e8dcc6" />
              {/* Tray */}
              <ellipse cx="408" cy="246" rx="26" ry="6" fill="#D5A64A" />
              <path d="M394 242 C394 226 422 226 422 242 Z" fill="#FFF4DF" />

              {/* Right Dining Table */}
              <ellipse cx="495" cy="312" rx="72" ry="14" fill="#e8dcc6" />
              <rect x="490" y="322" width="10" height="42" fill="#b7a89a" />
              <circle cx="535" cy="248" r="16" fill="#e8dcc6" />
              <path d="M515 308 C515 272 555 272 555 308" fill="#592128" />
            </svg>

            {/* Floating QR Code Card */}
            <div className="hero-float-slow hidden sm:block absolute -left-6 top-8 bg-[#fbf8f2] text-[#35251E] rounded-2xl p-3.5 shadow-editorial border border-[#b7a89a] w-44">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#722f37]">
                  Table 04 QR
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
              </div>
              <div className="bg-[#e8dcc6]/60 rounded-xl p-2 flex items-center justify-center">
                <svg viewBox="0 0 36 36" className="w-16 h-16 text-[#722f37]" fill="currentColor">
                  <path d="M2 2h12v12H2V2zm3 3v6h6V5H5zm17-3h12v12H22V2zm3 3v6h6V5h-6zM2 22h12v12H2V22zm3 3v6h6v-6H5zm15-3h4v4h-4v-4zm6 0h4v4h-4v-4zm-6 6h4v4h-4v-4zm6 4h4v2h-4v-2zm4-4h2v6h-2v-6z" />
                </svg>
              </div>
              <p className="text-[10px] text-[#5c4b43] mt-1.5 font-medium text-center">
                Scan • Order • Pay
              </p>
            </div>

            {/* Floating Live Notification Pill */}
            <div className="hero-float-slow hidden sm:flex items-center gap-2.5 absolute -right-4 top-12 bg-[#fbf8f2] text-[#35251E] rounded-2xl px-4 py-3 shadow-editorial border border-[#D5A64A]">
              <div className="w-8 h-8 rounded-xl bg-[#722f37] text-[#e8dcc6] flex items-center justify-center">
                <FiBell className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#722f37]">Kitchen Ready • Table 3</p>
                <p className="text-[11px] text-[#5c4b43]">Butter Chicken & Garlic Naan</p>
              </div>
            </div>

            {/* Floating Mobile Ordering Mini Card */}
            <div className="hero-float-slow hidden sm:flex items-center gap-3 absolute left-8 -bottom-5 bg-[#e8dcc6] text-[#35251E] rounded-2xl px-4 py-3 shadow-editorial border border-[#b7a89a]">
              <FiCheckCircle className="w-5 h-5 text-emerald-700 shrink-0" />
              <div>
                <p className="text-xs font-bold">Order #TF-0104 Paid via Razorpay</p>
                <p className="text-[11px] text-[#5c4b43]">₹1,240 • Instant GST Invoice</p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
