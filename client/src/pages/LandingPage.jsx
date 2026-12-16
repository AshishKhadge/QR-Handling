import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiLogOut, FiMenu, FiX } from 'react-icons/fi';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getRoleRoute } from '../utils/format';
import BrandLogo from '../components/common/BrandLogo';
import HeroScene from '../components/landing/HeroScene';
import HowItWorksStory from '../components/landing/HowItWorksStory';
import InteractiveShowcases from '../components/landing/InteractiveShowcases';
import FeaturesAndPricing from '../components/landing/FeaturesAndPricing';

export default function LandingPage() {
  const { user, logout } = useAuth();
  const [plans, setPlans] = useState([]);
  const [showcase, setShowcase] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const loadLandingData = async () => {
      try {
        const [plansRes, demoRes] = await Promise.all([
          api.get('/public/plans'),
          api.get('/public/demo-showcase'),
        ]);
        setPlans(plansRes.data.plans || []);
        setShowcase(demoRes.data);
      } catch {
        // graceful fallback if offline
      }
    };
    loadLandingData();
  }, []);

  return (
    <div className="min-h-screen bg-[#fbf8f2] text-[#35251E] overflow-x-hidden">
      {/* Sticky Editorial Navigation */}
      <header className="sticky top-0 z-40 bg-[#fbf8f2]/92 backdrop-blur-md border-b border-[#b7a89a]/40">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-8 h-16 flex items-center justify-between gap-2">
          <BrandLogo size="sm" />
          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-[#35251E]">
            <a href="#how-it-works" className="hover:text-[#722f37] transition">
              How It Works
            </a>
            <a href="#tables-showcase" className="hover:text-[#722f37] transition">
              Smart Tables
            </a>
            <a href="#menu-showcase" className="hover:text-[#722f37] transition">
              Digital Menu
            </a>
            <a href="#features" className="hover:text-[#722f37] transition">
              Features
            </a>
            <a href="#pricing" className="hover:text-[#722f37] transition">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <Link
              to="/restaurant/royal-spice/table/1"
              className="hidden sm:inline-flex px-3.5 py-2 rounded-xl bg-[#e8dcc6] text-[#722f37] text-xs font-semibold hover:bg-[#b7a89a]/40 transition"
            >
              Live QR Demo
            </Link>
            {user ? (
              <>
                <Link
                  to={getRoleRoute(user.role)}
                  className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-[11px] sm:text-xs font-semibold shadow-wine transition"
                >
                  Go to Dashboard →
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  title="Logout"
                  className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-[#b7a89a] text-[11px] sm:text-xs font-semibold text-[#722f37] hover:bg-[#e8dcc6]/50 inline-flex items-center gap-1 transition"
                >
                  <FiLogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-[#b7a89a] text-[11px] sm:text-xs font-semibold text-[#35251E] hover:border-[#722f37] transition"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="hidden md:inline-flex px-4 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold shadow-wine transition"
                >
                  Start Trial
                </Link>
              </>
            )}
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-xl border border-[#b7a89a]/60 bg-white text-[#722f37]"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <FiX className="w-4 h-4" /> : <FiMenu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#fbf8f2] border-t border-[#b7a89a]/40 px-4 py-3 space-y-2 text-xs font-semibold">
            {[
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#tables-showcase', label: 'Smart Tables' },
              { href: '#menu-showcase', label: 'Digital Menu' },
              { href: '#features', label: 'Features' },
              { href: '#pricing', label: 'Pricing' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block py-2 px-3 rounded-xl hover:bg-[#e8dcc6]/60 text-[#35251E]"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/restaurant/royal-spice/table/1"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 px-3 rounded-xl bg-[#e8dcc6] text-[#722f37] text-center font-bold"
            >
              Open Live Table 1 QR Menu →
            </Link>
            {!user && (
              <Link
                to="/register"
                onClick={() => setMobileMenuOpen(false)}
                className="block py-2.5 px-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-center font-bold shadow-wine"
              >
                Start Trial
              </Link>
            )}
          </div>
        )}
      </header>

      <main>
        <HeroScene />
        <HowItWorksStory />
        <InteractiveShowcases showcase={showcase} />
        <FeaturesAndPricing plans={plans} />
      </main>

      <footer className="bg-[#35251E] text-[#e8dcc6]/80 py-10 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-center sm:text-left">
          <BrandLogo dark size="sm" />
          <p>© {new Date().getFullYear()} TABLEFLOW Hospitality Technologies. Built for Indian Restaurants.</p>
          <div className="flex gap-4">
            <Link to="/login" className="hover:text-[#D5A64A]">
              Staff Portal
            </Link>
            <Link to="/restaurant/royal-spice/table/1" className="hover:text-[#D5A64A]">
              Table 1 Demo
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
