import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiArrowRight, FiKey, FiLock, FiMail, FiUser } from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import BrandLogo from '../components/common/BrandLogo';
import api from '../services/api';
import { getRoleRoute } from '../utils/format';

const DEMO_ACCOUNTS = [
  { role: 'Restaurant Owner', email: 'owner@royalspice.in', password: 'Password@123', badge: 'Full Admin' },
  { role: 'Kitchen Chef (KDS)', email: 'kitchen@royalspice.in', password: 'Password@123', badge: 'Live KDS' },
  { role: 'Waiter (Arjun)', email: 'waiter@royalspice.in', password: 'Password@123', badge: '60s SLA' },
  { role: 'Receptionist', email: 'reception@royalspice.in', password: 'Password@123', badge: 'Escalations' },
  { role: 'SaaS Super Admin', email: 'superadmin@tableflow.in', password: 'Password@123', badge: 'Platform' },
];

export function LoginPage() {
  const { user, loading: authLoading, login } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('owner@royalspice.in');
  const [password, setPassword] = useState('Password@123');
  const [loading, setLoading] = useState(false);

  if (!authLoading && user) {
    return <Navigate to={getRoleRoute(user.role)} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      const data = await login(email, password);
      addToast({ title: `Welcome back, ${data.user.name}`, type: 'success' });
      navigate(getRoleRoute(data.user.role));
    } catch (err) {
      addToast({
        title: 'Sign in failed',
        message: err.response?.data?.message || 'Check your credentials.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (acct) => {
    setEmail(acct.email);
    setPassword(acct.password);
    try {
      setLoading(true);
      const data = await login(acct.email, acct.password);
      addToast({ title: `Signed in as ${acct.role}`, type: 'success' });
      navigate(getRoleRoute(data.user.role));
    } catch (err) {
      addToast({ title: 'Demo sign in failed', message: err.response?.data?.message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#e8dcc6]/45 flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-1/2 bg-[#722f37] text-[#e8dcc6] p-8 sm:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="relative z-10">
          <BrandLogo dark />
          <h1 className="font-serif text-3xl sm:text-5xl font-bold text-[#FFF4DF] mt-10 leading-tight">
            Hospitality Intelligence, Crafted for Fine Dining.
          </h1>
          <p className="text-sm sm:text-base text-[#e8dcc6]/85 mt-4 max-w-md leading-relaxed">
            Sign in to coordinate your kitchen display, waiter table alerts, receptionist escalations, and multi-branch revenue in real time.
          </p>
        </div>

        <div className="relative z-10 mt-10">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#D5A64A] font-semibold mb-3">
            One-Click Demo Role Access
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                onClick={() => quickLogin(acct)}
                className="p-3 rounded-xl bg-[#592128]/90 hover:bg-[#592128] border border-[#b7a89a]/25 text-left transition flex items-center justify-between"
              >
                <div>
                  <p className="text-xs font-bold text-[#FFF4DF]">{acct.role}</p>
                  <p className="text-[11px] text-[#b7a89a]">{acct.email}</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#D5A64A] text-[#35251E] text-[10px] font-bold">
                  {acct.badge}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Login Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-3xl p-8 shadow-editorial"
        >
          <h2 className="font-serif text-2xl font-bold text-[#722f37]">Sign in to TABLEFLOW</h2>
          <p className="text-xs text-[#5c4b43] mt-1">
            Enter your staff or owner credentials below.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4 mt-6">
            <div>
              <label className="text-xs font-semibold text-[#35251E] block mb-1.5">Email Address</label>
              <div className="relative">
                <FiMail className="w-4 h-4 text-[#8d7d6f] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm focus:outline-none focus:border-[#722f37]"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-[#35251E]">Password</label>
                <Link to="/forgot-password" className="text-xs text-[#722f37] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <FiLock className="w-4 h-4 text-[#8d7d6f] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm focus:outline-none focus:border-[#722f37]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm flex items-center justify-center gap-2 shadow-wine transition"
            >
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              <FiArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#b7a89a]/35 text-center space-y-2">
            <p className="text-xs text-[#5c4b43]">
              Own a restaurant?{' '}
              <Link to="/register" className="text-[#722f37] font-semibold hover:underline">
                Start 14-Day Free Trial
              </Link>
            </p>
            <p className="text-xs text-[#5c4b43]">
              Want to preview the guest view?{' '}
              <Link
                to="/restaurant/royal-spice/table/1"
                className="text-[#722f37] font-semibold hover:underline"
              >
                Open Table 1 QR Menu →
              </Link>
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { user, loading: authLoading, registerRestaurant } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    ownerName: '',
    restaurantName: '',
    email: '',
    phone: '',
    city: 'Mumbai',
    password: '',
    planName: 'Professional',
  });
  const [loading, setLoading] = useState(false);

  if (!authLoading && user) {
    return <Navigate to={getRoleRoute(user.role)} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      await registerRestaurant(form);
      addToast({
        title: 'Restaurant Workspace Provisioned!',
        message: '4 starter tables and QR codes were generated for you.',
        type: 'success',
      });
      navigate('/dashboard/owner');
    } catch (err) {
      addToast({
        title: 'Registration failed',
        message: err.response?.data?.message || 'Please check your details.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#e8dcc6]/45 flex items-center justify-center p-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-xl bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-3xl p-8 shadow-editorial"
      >
        <div className="flex items-center justify-between mb-6">
          <BrandLogo />
          <Link to="/login" className="text-xs font-semibold text-[#722f37] hover:underline">
            Already registered? Sign In
          </Link>
        </div>

        <h2 className="font-serif text-3xl font-bold text-[#722f37]">
          Launch Your Smart Restaurant
        </h2>
        <p className="text-xs text-[#5c4b43] mt-1">
          Includes 14-day free trial, instant table QR codes, KDS, and waiter console.
        </p>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
          <div>
            <label className="text-xs font-semibold block mb-1">Owner Full Name</label>
            <div className="relative">
              <FiUser className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                required
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                placeholder="e.g., Vikramaditya Rao"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Restaurant Name</label>
            <input
              required
              value={form.restaurantName}
              onChange={(e) => setForm({ ...form, restaurantName: e.target.value })}
              placeholder="e.g., Amber Courtyard"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Business Email</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="owner@yourrestaurant.in"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Phone Number</label>
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+91 98200 12345"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">City</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Plan</label>
            <select
              value={form.planName}
              onChange={(e) => setForm({ ...form, planName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            >
              <option value="Starter">Starter (₹1,999/mo)</option>
              <option value="Professional">Professional (₹4,999/mo)</option>
              <option value="Enterprise">Enterprise (₹11,999/mo)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold block mb-1">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Minimum 6 characters"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="sm:col-span-2 py-3.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm shadow-wine mt-2"
          >
            {loading ? 'Provisioning Restaurant...' : 'Create Restaurant & Generate QR Tables'}
          </button>
        </form>
      </motion.div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { addToast } = useToast();
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [generatedToken, setGeneratedToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState(1);

  const requestReset = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      if (data.resetToken) {
        setGeneratedToken(data.resetToken);
        setResetToken(data.resetToken);
      }
      setStep(2);
      addToast({ title: 'Reset Token Generated', message: data.message, type: 'info' });
    } catch (err) {
      addToast({ title: 'Error', message: err.response?.data?.message, type: 'error' });
    }
  };

  const confirmReset = async (e) => {
    e.preventDefault();
    try {
      await api.post('/auth/reset-password', { token: resetToken, newPassword });
      addToast({ title: 'Password Updated', message: 'You may now sign in.', type: 'success' });
      setStep(3);
    } catch (err) {
      addToast({ title: 'Reset failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  return (
    <div className="min-h-screen bg-[#e8dcc6]/45 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-3xl p-8 shadow-editorial">
        <BrandLogo />
        <h2 className="font-serif text-2xl font-bold text-[#722f37] mt-6">Reset Password</h2>

        {step === 1 && (
          <form onSubmit={requestReset} className="space-y-4 mt-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter account email"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
            <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold">
              Generate Reset Token
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={confirmReset} className="space-y-4 mt-4">
            {generatedToken && (
              <div className="p-3 rounded-xl bg-[#e8dcc6]/70 text-xs text-[#35251E] break-all">
                <span className="font-bold">Demo Reset Token:</span> {generatedToken}
              </div>
            )}
            <div className="relative">
              <FiKey className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Reset token"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
              />
            </div>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
            <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold">
              Set New Password
            </button>
          </form>
        )}

        {step === 3 && (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-emerald-700 font-semibold">Your password has been reset.</p>
            <Link
              to="/login"
              className="block w-full py-3 text-center rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold"
            >
              Go to Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
