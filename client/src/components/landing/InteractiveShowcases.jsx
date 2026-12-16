import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FiBell,
  FiCheck,
  FiCheckCircle,
  FiDroplet,
  FiExternalLink,
  FiPlus,
  FiSearch,
  FiUserCheck,
} from 'react-icons/fi';
import StatusBadge from '../common/StatusBadge';
import VegBadge from '../common/VegBadge';
import { formatINR } from '../../utils/format';

export default function InteractiveShowcases({ showcase }) {
  const tables = showcase?.tables || [];
  const categories = showcase?.categories || [];
  const menuItems = showcase?.menuItems || [];
  const orders = showcase?.orders || [];

  const [selectedTable, setSelectedTable] = useState(null);
  const activeTable = selectedTable || tables[0] || null;

  // Digital menu preview states
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCat, setMenuCat] = useState('all');
  const [previewCartCount, setPreviewCartCount] = useState(2);

  // Kitchen preview interactive state
  const [kdsStage, setKdsStage] = useState('new');

  // Service Request 4-step interactive demo
  const [waterStep, setWaterStep] = useState(1);

  const visibleMenu = menuItems
    .filter((m) => (menuCat === 'all' ? true : String(m.categoryId) === menuCat))
    .filter((m) =>
      menuSearch.trim() ? m.name.toLowerCase().includes(menuSearch.toLowerCase()) : true
    )
    .slice(0, 6);

  return (
    <div className="divide-y divide-[#b7a89a]/35">
      {/* 1. SMART TABLE MANAGEMENT SECTION */}
      <section id="tables-showcase" className="py-20 bg-[#e8dcc6]/35">
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
                Live Floor Intelligence
              </span>
              <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#35251E] mt-2">
                Smart Table Management & Dynamic QR Map
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#5c4b43] max-w-md">
              Click any table below to inspect live occupancy, active orders, and open its unique QR ordering page.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {tables.map((t) => {
                const isSelected = activeTable?._id === t._id;
                return (
                  <button
                    key={t._id}
                    onClick={() => setSelectedTable(t)}
                    className={`p-3.5 sm:p-4 rounded-2xl border text-left flex flex-col justify-between h-full transition-all ${
                      isSelected
                        ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37] shadow-wine scale-[1.02]'
                        : 'bg-[#fbf8f2] text-[#35251E] border-[#b7a89a]/60 hover:border-[#722f37]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-serif text-xl font-bold">T{t.tableNumber}</span>
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            t.status === 'occupied'
                              ? 'bg-[#D5A64A]'
                              : t.status === 'available'
                              ? 'bg-emerald-500'
                              : 'bg-[#b7a89a]'
                          }`}
                        />
                      </div>
                      <p
                        title={`${t.floorZone} • ${t.capacity} Seats`}
                        className={`text-[11px] mt-1 truncate ${
                          isSelected ? 'text-[#e8dcc6]/80' : 'text-[#5c4b43]'
                        }`}
                      >
                        {t.floorZone} • {t.capacity} Seats
                      </p>
                    </div>
                    <div
                      className={`mt-3 pt-2 border-t flex items-center justify-between gap-1.5 ${
                        isSelected ? 'border-white/15' : 'border-[#b7a89a]/25'
                      }`}
                    >
                      <span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-wider whitespace-nowrap">
                        {t.status}
                      </span>
                      <span className="text-[9px] sm:text-[10px] opacity-80 whitespace-nowrap shrink-0">
                        QR Ready
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Table Details Card */}
            <div className="lg:col-span-4 bg-[#fbf8f2] border border-[#b7a89a]/60 rounded-3xl p-6 shadow-editorial">
              {activeTable ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#8d7d6f]">
                        Selected Table
                      </p>
                      <h3 className="font-serif text-2xl font-bold text-[#722f37]">
                        Table {activeTable.tableNumber}
                      </h3>
                    </div>
                    <StatusBadge status={activeTable.status} />
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#e8dcc6]/60 border border-[#b7a89a]/40 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-[#5c4b43]">Zone:</span>
                      <span className="font-semibold">{activeTable.floorZone}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5c4b43]">Seating Capacity:</span>
                      <span className="font-semibold">{activeTable.capacity} Guests</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5c4b43]">QR Endpoint:</span>
                      <span className="font-mono text-[11px] text-[#722f37]">
                        /royal-spice/table/{activeTable.tableNumber}
                      </span>
                    </div>
                  </div>

                  <Link
                    to={`/restaurant/royal-spice/table/${activeTable.tableNumber}`}
                    className="w-full py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold flex items-center justify-center gap-2 shadow-wine transition"
                  >
                    <span>Open Table {activeTable.tableNumber} Live QR Menu</span>
                    <FiExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <p className="text-sm text-[#5c4b43]">Select a table to view live details.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. DIGITAL MENU MOBILE PREVIEW SECTION */}
      <section id="menu-showcase" className="py-20 bg-[#fbf8f2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
              Mobile-First Guest Menu
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#35251E]">
              An Editorial Menu Guests Love Browsing
            </h2>
            <p className="text-sm text-[#5c4b43] leading-relaxed">
              Showcase rich Indian culinary photography, dietary Veg/Non-Veg markers, portion variants, and instant add-ons in INR — all synchronized with your owner dashboard.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {['Category Filtering', 'Instant Search', 'Veg/Non-Veg Filter', 'Add-On Modifiers'].map(
                (tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-xs font-semibold"
                  >
                    {tag}
                  </span>
                )
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#e8dcc6]/45 border border-[#b7a89a]/60 rounded-3xl p-5 sm:p-6 shadow-editorial">
            <div className="flex flex-col sm:flex-row gap-2.5 mb-4">
              <div className="relative flex-1">
                <FiSearch className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Try searching 'Biryani' or 'Paneer'..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                />
              </div>
              <div className="px-3.5 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold flex items-center justify-center">
                Cart Preview: {previewCartCount} items
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 mb-4">
              <button
                onClick={() => setMenuCat('all')}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                  menuCat === 'all'
                    ? 'bg-[#722f37] text-[#e8dcc6]'
                    : 'bg-white border border-[#b7a89a]/50'
                }`}
              >
                All
              </button>
              {categories.slice(0, 4).map((c) => (
                <button
                  key={c._id}
                  onClick={() => setMenuCat(c._id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                    menuCat === c._id
                      ? 'bg-[#722f37] text-[#e8dcc6]'
                      : 'bg-white border border-[#b7a89a]/50'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleMenu.map((item) => (
                <div
                  key={item._id}
                  className="bg-white border border-[#b7a89a]/40 rounded-2xl p-3 flex gap-3 items-center"
                >
                  <img
                    src={item.image}
                    alt={item.name}
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegBadge isVeg={item.isVeg} />
                      {item.isPopular && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#D5A64A]/30 text-[#35251E]">
                          Popular
                        </span>
                      )}
                    </div>
                    <p className="font-serif font-bold text-sm truncate mt-0.5">{item.name}</p>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs font-bold text-[#722f37]">
                        {formatINR(item.priceINR)}
                      </span>
                      <button
                        onClick={() => setPreviewCartCount((c) => c + 1)}
                        className="px-2.5 py-1 rounded-lg bg-[#722f37] text-[#e8dcc6] text-[10px] font-semibold inline-flex items-center gap-1"
                      >
                        <FiPlus className="w-3 h-3" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. KITCHEN DISPLAY & SERVICE REQUEST INTERACTIVE SECTION */}
      <section className="py-20 bg-[#e8dcc6]/35">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 space-y-16">
          {/* Live KDS Preview */}
          <div>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.22em] text-[#722f37]">
                  Real-Time Kitchen Display (KDS)
                </span>
                <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#35251E] mt-2">
                  Zero Paper Tickets. Zero Missed Orders.
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {['new', 'accepted', 'preparing', 'ready', 'completed'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setKdsStage(st)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize transition ${
                      kdsStage === st
                        ? 'bg-[#722f37] text-[#e8dcc6]'
                        : 'bg-white border border-[#b7a89a]/50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              {[
                { key: 'new', label: 'New Orders' },
                { key: 'accepted', label: 'Accepted' },
                { key: 'preparing', label: 'Preparing' },
                { key: 'ready', label: 'Ready' },
                { key: 'completed', label: 'Completed' },
              ].map((col) => {
                const matched = orders.filter((o) =>
                  col.key === 'completed'
                    ? o.status === 'completed' || o.status === 'served'
                    : o.status === col.key
                );
                return (
                  <div
                    key={col.key}
                    className={`rounded-2xl p-3.5 border transition ${
                      kdsStage === col.key
                        ? 'bg-white border-[#722f37] shadow-editorial'
                        : 'bg-[#fbf8f2] border-[#b7a89a]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#b7a89a]/30">
                      <span className="font-serif font-bold text-sm text-[#722f37]">
                        {col.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6] text-[10px] font-bold">
                        {matched.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {matched.slice(0, 2).map((o) => (
                        <div
                          key={o._id}
                          className="p-2.5 rounded-xl bg-[#e8dcc6]/40 border border-[#b7a89a]/40 text-xs"
                        >
                          <div className="flex justify-between font-bold text-[#722f37]">
                            <span>Table {o.tableNumber}</span>
                            <span>{o.orderNumber}</span>
                          </div>
                          <p className="text-[11px] text-[#5c4b43] mt-1 truncate">
                            {o.items?.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>
                        </div>
                      ))}
                      {matched.length === 0 && (
                        <p className="text-[11px] text-[#8d7d6f] text-center py-4">Column ready</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. SERVICE REQUEST INTERACTIVE DEMO ("Request Water") */}
          <div className="bg-[#722f37] text-[#e8dcc6] rounded-3xl p-6 sm:p-10 shadow-wine grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="px-3 py-1 rounded-full bg-[#D5A64A] text-[#35251E] text-xs font-bold uppercase tracking-wider">
                60-Second Escalation SLA
              </span>
              <h2 className="font-serif text-3xl font-bold text-[#FFF4DF]">
                Instant Service Requests That Never Slip Through
              </h2>
              <p className="text-sm text-[#e8dcc6]/85 leading-relaxed">
                Click through the interactive workflow: if a waiter doesn’t accept a table’s water request within 60 seconds, our server timer automatically escalates it to the receptionist.
              </p>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  onClick={() => setWaterStep((s) => (s < 4 ? s + 1 : 1))}
                  className="px-5 py-3 rounded-xl bg-[#e8dcc6] text-[#722f37] text-xs font-bold inline-flex items-center gap-2"
                >
                  <FiDroplet className="w-4 h-4" />
                  {waterStep === 1
                    ? '1. Click "Request Water"'
                    : waterStep === 2
                    ? '2. Simulate Waiter Alert'
                    : waterStep === 3
                    ? '3. Waiter Accepts Request'
                    : '4. Replay Simulation'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  step: 1,
                  title: '1. Guest Taps "Request Water"',
                  desc: 'Customer on Table 2 taps Water from their mobile QR view.',
                  icon: FiDroplet,
                },
                {
                  step: 2,
                  title: '2. Waiter Chimes Immediately',
                  desc: 'Waiter Arjun receives instant sound + 60s countdown alert.',
                  icon: FiBell,
                },
                {
                  step: 3,
                  title: '3. Waiter Accepts (or Escalates)',
                  desc: 'Arjun accepts in 14s — or if missed, Receptionist is alerted!',
                  icon: FiUserCheck,
                },
                {
                  step: 4,
                  title: '4. Customer Sees Live Status',
                  desc: 'Guest screen updates: "Arjun is bringing chilled water."',
                  icon: FiCheckCircle,
                },
              ].map((card) => {
                const Icon = card.icon;
                const active = waterStep >= card.step;
                return (
                  <motion.div
                    key={card.step}
                    animate={{ scale: waterStep === card.step ? 1.02 : 1 }}
                    onClick={() => setWaterStep(card.step)}
                    className={`cursor-pointer p-4 rounded-2xl border transition ${
                      active
                        ? 'bg-[#fbf8f2] text-[#35251E] border-[#D5A64A]'
                        : 'bg-[#592128]/70 text-[#e8dcc6]/70 border-[#b7a89a]/25'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Icon
                        className={`w-5 h-5 ${active ? 'text-[#722f37]' : 'text-[#b7a89a]'}`}
                      />
                      {active && <FiCheck className="w-4 h-4 text-emerald-700" />}
                    </div>
                    <p className="font-bold text-sm">{card.title}</p>
                    <p className="text-xs opacity-85 mt-1">{card.desc}</p>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
