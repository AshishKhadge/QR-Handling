import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FiArrowRight,
  FiBarChart2,
  FiBell,
  FiBookOpen,
  FiCheck,
  FiClipboard,
  FiCreditCard,
  FiFileText,
  FiGitBranch,
  FiGrid,
  FiMonitor,
  FiSmartphone,
  FiStar,
  FiUsers,
} from 'react-icons/fi';
import { formatINR } from '../../utils/format';

const FEATURES = [
  { title: 'QR Code Ordering', desc: 'Unique dynamic QR tokens per table with PNG, PDF cards, and ZIP export.', icon: FiSmartphone },
  { title: 'Digital Menu Management', desc: 'Instant dish updates, Veg/Non-Veg tags, variants, and add-on pricing.', icon: FiBookOpen },
  { title: 'Real-Time Order Tracking', desc: 'Guests watch their meal move from kitchen acceptance to table delivery.', icon: FiClipboard },
  { title: 'Smart Kitchen Display', desc: '5-column live KDS board with instant sound alerts and special chef notes.', icon: FiMonitor },
  { title: 'Waiter Management', desc: 'Table assignments, availability toggles, and ready-to-serve pickup alerts.', icon: FiUsers },
  { title: 'Table Management', desc: 'Interactive floor occupancy status across dining zones and terraces.', icon: FiGrid },
  { title: 'Service Requests', desc: 'One-tap water, bill, cleaning, and waiter calls with 60s SLA escalation.', icon: FiBell },
  { title: 'Digital Billing', desc: 'Automated CGST/SGST tax invoices and itemized session settlement.', icon: FiFileText },
  { title: 'Online Payments', desc: 'Seamless Razorpay UPI/Card checkout plus cash settlement tracking.', icon: FiCreditCard },
  { title: 'Restaurant Analytics', desc: 'Peak hours, best-selling dishes, daily revenue, and staff performance.', icon: FiBarChart2 },
  { title: 'Multi-Branch Management', desc: 'Manage flagship and satellite locations from one isolated tenant account.', icon: FiGitBranch },
  { title: 'Customer Feedback', desc: 'Post-meal star ratings across food, hospitality, and dining ambiance.', icon: FiStar },
];

export default function FeaturesAndPricing({ plans = [] }) {
  const [annual, setAnnual] = useState(false);

  return (
    <>
      {/* 12 Feature Cards */}
      <section id="features" className="py-20 bg-[#fbf8f2] border-t border-[#b7a89a]/35">
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
              Complete Hospitality Suite
            </span>
            <h2 className="font-serif text-3xl sm:text-5xl font-bold text-[#35251E] mt-2">
              Everything Required to Run a Modern Restaurant
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <motion.div
                  key={feat.title}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ delay: (idx % 4) * 0.05 }}
                  whileHover={{ y: -4 }}
                  className="bg-white border border-[#b7a89a]/45 hover:border-[#722f37] rounded-2xl p-5 shadow-sm transition-all"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-serif text-lg font-bold text-[#35251E]">{feat.title}</h3>
                  <p className="text-xs text-[#5c4b43] mt-1.5 leading-relaxed">{feat.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing Section (INR & Configurable from Super Admin) */}
      <section id="pricing" className="py-20 bg-[#e8dcc6]/45 border-t border-[#b7a89a]/35">
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
              Transparent INR Pricing
            </span>
            <h2 className="font-serif text-3xl sm:text-5xl font-bold text-[#35251E] mt-2">
              Plans That Scale With Every Table
            </h2>

            <div className="inline-flex items-center gap-2 p-1.5 rounded-full bg-white border border-[#b7a89a]/60 mt-6">
              <button
                onClick={() => setAnnual(false)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition ${
                  !annual ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
                }`}
              >
                Monthly
              </button>
              <button
                onClick={() => setAnnual(true)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition ${
                  annual ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
                }`}
              >
                Annual (2 Months Free)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {plans.map((plan) => {
              const price = annual ? plan.annualPriceINR : plan.monthlyPriceINR;
              return (
                <div
                  key={plan._id || plan.name}
                  className={`rounded-3xl p-7 flex flex-col justify-between border transition ${
                    plan.isPopular
                      ? 'bg-[#722f37] text-[#e8dcc6] border-[#592128] shadow-wine scale-[1.01]'
                      : 'bg-[#fbf8f2] text-[#35251E] border-[#b7a89a]/60 shadow-sm'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-serif text-2xl font-bold">{plan.name}</h3>
                      {plan.isPopular && (
                        <span className="px-3 py-1 rounded-full bg-[#D5A64A] text-[#35251E] text-[10px] font-bold uppercase">
                          Most Popular
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs mt-1.5 ${
                        plan.isPopular ? 'text-[#e8dcc6]/80' : 'text-[#5c4b43]'
                      }`}
                    >
                      {plan.tagline}
                    </p>

                    <div className="my-6">
                      <span className="font-serif text-4xl font-bold">{formatINR(price)}</span>
                      <span className="text-xs opacity-75">/{annual ? 'year' : 'month'}</span>
                    </div>

                    <ul className="space-y-2.5 text-xs">
                      {(plan.features || []).map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <FiCheck
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              plan.isPopular ? 'text-[#D5A64A]' : 'text-[#722f37]'
                            }`}
                          />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to="/register"
                    className={`mt-8 w-full py-3 rounded-xl text-center text-xs font-bold transition ${
                      plan.isPopular
                        ? 'bg-[#e8dcc6] text-[#722f37] hover:bg-[#FFF4DF]'
                        : 'bg-[#722f37] text-[#e8dcc6] hover:bg-[#592128]'
                    }`}
                  >
                    Start 14-Day Free Trial
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-20 bg-[#722f37] text-[#e8dcc6] text-center px-4">
        <div className="max-w-3xl mx-auto space-y-6">
          <h2 className="font-serif text-3xl sm:text-5xl font-bold text-[#FFF4DF] leading-tight">
            Stop Managing Orders Manually. Start Running a Smarter Restaurant.
          </h2>
          <p className="text-sm sm:text-base text-[#e8dcc6]/85">
            Launch your digital QR tables, live kitchen display, and 60-second waiter escalation desk in under 5 minutes.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/register"
              className="px-7 py-4 rounded-2xl bg-[#e8dcc6] hover:bg-[#FFF4DF] text-[#722f37] font-bold text-sm inline-flex items-center gap-2 shadow-editorial"
            >
              <span>Get Started Today</span>
              <FiArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/login"
              className="px-7 py-4 rounded-2xl border border-[#b7a89a]/50 hover:bg-white/10 text-[#e8dcc6] font-semibold text-sm"
            >
              Explore Demo Dashboards
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
