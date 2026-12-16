import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { FiCheck, FiClock, FiCoffee, FiShoppingCart, FiSmartphone, FiUserCheck } from 'react-icons/fi';
import VegBadge from '../common/VegBadge';

gsap.registerPlugin(ScrollTrigger);

const STEPS = [
  {
    num: '01',
    title: 'Scan QR Code',
    desc: 'Guests sit at any table and scan the unique table QR card with their phone camera — no app download needed.',
    icon: FiSmartphone,
    visualTitle: 'Table 04 Detected',
    visualSub: 'Royal Spice Pavilion • Courtyard Window',
    badge: 'Auto-Identified',
  },
  {
    num: '02',
    title: 'Explore Digital Menu',
    desc: 'Browse vivid food photography, categories, INR pricing, Veg/Non-Veg badges, and chef customizations.',
    icon: FiCoffee,
    visualTitle: '24-Hour Dal Makhani Royale',
    visualSub: '₹425 • Vegetarian • + Extra Truffle Butter',
    badge: 'Interactive Menu',
  },
  {
    num: '03',
    title: 'Place Order',
    desc: 'Diners adjust quantities, add cooking notes like "less spicy", and dispatch the order straight to the kitchen.',
    icon: FiShoppingCart,
    visualTitle: 'Cart Dispatched • ₹1,180',
    visualSub: '2 Dishes • Sent directly to Kitchen Display',
    badge: '1-Tap Checkout',
  },
  {
    num: '04',
    title: 'Kitchen Receives Order',
    desc: 'The Kitchen Display System chimes instantly with Table 04 items, modifiers, and special chef instructions.',
    icon: FiClock,
    visualTitle: 'KDS Ticket #TF-0109',
    visualSub: 'Column: New Orders • Table 04',
    badge: 'Socket.IO <150ms',
  },
  {
    num: '05',
    title: 'Food Preparation',
    desc: 'The chef accepts the ticket and updates status from Preparing to Ready, updating the customer’s screen live.',
    icon: FiCheck,
    visualTitle: 'Status: Preparing → Ready',
    visualSub: 'Customer sees live timeline progress bar',
    badge: 'Live Sync',
  },
  {
    num: '06',
    title: 'Serve and Enjoy',
    desc: 'The assigned waiter receives a pickup alert and serves fresh dishes straight to Table 04 without delays.',
    icon: FiUserCheck,
    visualTitle: 'Served to Table 04',
    visualSub: 'Waiter Arjun delivered • Ready for Razorpay Pay',
    badge: '5-Star Hospitality',
  },
];

export default function HowItWorksStory() {
  const containerRef = useRef(null);
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray('.story-step-card').forEach((card, idx) => {
        gsap.fromTo(
          card,
          { opacity: 0.45, y: 24 },
          {
            opacity: 1,
            y: 0,
            duration: 0.5,
            scrollTrigger: {
              trigger: card,
              start: 'top 78%',
              end: 'bottom 45%',
              onEnter: () => setActiveStep(idx),
              onEnterBack: () => setActiveStep(idx),
            },
          }
        );
      });
    }, containerRef);

    return () => ctx.revert();
  }, []);

  const current = STEPS[activeStep];

  return (
    <section id="how-it-works" ref={containerRef} className="py-20 bg-[#fbf8f2] border-b border-[#b7a89a]/35">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
            From Scan to Serve
          </span>
          <h2 className="font-serif text-3xl sm:text-5xl font-bold text-[#35251E] mt-2">
            How TABLEFLOW Orchestrates Every Meal
          </h2>
          <p className="text-sm sm:text-base text-[#5c4b43] mt-3">
            Scroll through or click any stage to watch a dining order flow seamlessly from table QR to kitchen pass and waiter delivery.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left 6 Storytelling Steps */}
          <div className="lg:col-span-7 space-y-4">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isActive = idx === activeStep;
              return (
                <div
                  key={step.num}
                  onClick={() => setActiveStep(idx)}
                  className={`story-step-card cursor-pointer rounded-2xl p-5 border transition-all ${
                    isActive
                      ? 'bg-[#e8dcc6]/70 border-[#722f37] shadow-editorial'
                      : 'bg-white border-[#b7a89a]/40 hover:border-[#722f37]/40'
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center font-serif font-bold text-base shrink-0 transition ${
                        isActive ? 'bg-[#722f37] text-[#e8dcc6]' : 'bg-[#e8dcc6] text-[#722f37]'
                      }`}
                    >
                      {step.num}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-serif text-xl font-bold text-[#35251E]">{step.title}</h3>
                        <Icon className={`w-4 h-4 ${isActive ? 'text-[#722f37]' : 'text-[#8d7d6f]'}`} />
                      </div>
                      <p className="text-xs sm:text-sm text-[#5c4b43] mt-1 leading-relaxed">
                        {step.desc}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Sticky Visual Stage */}
          <div className="lg:col-span-5 lg:sticky lg:top-24">
            <motion.div
              key={current.num}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="rounded-3xl bg-[#722f37] text-[#e8dcc6] p-4 sm:p-7 shadow-wine border border-[#592128]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 sm:mb-6">
                <span className="px-3 py-1 rounded-full bg-[#D5A64A] text-[#35251E] text-[11px] sm:text-xs font-bold whitespace-nowrap">
                  Step {current.num} • {current.badge}
                </span>
                <span className="text-[11px] sm:text-xs text-[#b7a89a] whitespace-nowrap">
                  Interactive Preview
                </span>
              </div>

              {/* Dynamic Scene Box */}
              <div className="rounded-2xl bg-[#fbf8f2] text-[#35251E] p-4 sm:p-5 space-y-3.5 sm:space-y-4 overflow-hidden">
                <div className="flex items-start justify-between gap-3 border-b border-[#b7a89a]/35 pb-3">
                  <div className="min-w-0">
                    <p className="text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-[#722f37]">
                      {current.title}
                    </p>
                    <h4 className="font-serif text-lg sm:text-xl font-bold mt-0.5 leading-snug">
                      {current.visualTitle}
                    </h4>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center shrink-0">
                    <current.icon className="w-5 h-5" />
                  </div>
                </div>

                <p className="text-xs text-[#5c4b43] leading-relaxed">{current.visualSub}</p>

                {/* Step-specific realistic UI snippet */}
                {activeStep === 1 && (
                  <div className="p-3 rounded-xl bg-[#e8dcc6]/50 border border-[#b7a89a]/50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <VegBadge isVeg />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">Dal Makhani Royale</p>
                        <p className="text-[11px] text-[#5c4b43]">₹425 • Popular</p>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-lg bg-[#722f37] text-[#e8dcc6] text-[11px] font-semibold shrink-0">
                      + Add
                    </span>
                  </div>
                )}

                {activeStep >= 3 && (
                  <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2 pt-1">
                    {['New', 'Accepted', 'Preparing', 'Ready'].map((st, idx) => (
                      <div
                        key={st}
                        className={`text-center py-2 px-2 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                          idx <= activeStep - 3
                            ? 'bg-[#722f37] text-[#e8dcc6]'
                            : 'bg-[#e8dcc6]/60 text-[#8d7d6f]'
                        }`}
                      >
                        {st}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Step dots */}
              <div className="flex items-center justify-center gap-2 mt-6">
                {STEPS.map((s, idx) => (
                  <button
                    key={s.num}
                    onClick={() => setActiveStep(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === activeStep ? 'w-8 bg-[#D5A64A]' : 'w-2 bg-[#b7a89a]/50'
                    }`}
                    aria-label={`View step ${idx + 1}`}
                  />
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
