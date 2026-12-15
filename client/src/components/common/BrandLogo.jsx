import React from 'react';
import { Link } from 'react-router-dom';

export default function BrandLogo({ dark = false, to = '/', size = 'md' }) {
  const sizes = {
    sm: 'text-lg',
    md: 'text-2xl',
    lg: 'text-3xl',
  };

  return (
    <Link to={to} className="inline-flex items-center gap-2.5 group">
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-transform duration-300 group-hover:scale-105 ${
          dark
            ? 'bg-[#e8dcc6] border-[#b7a89a] text-[#722f37]'
            : 'bg-[#722f37] border-[#592128] text-[#e8dcc6] shadow-wine'
        }`}
      >
        <svg viewBox="0 0 28 28" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="4" y="4" width="7" height="7" rx="1.5" />
          <rect x="17" y="4" width="7" height="7" rx="1.5" />
          <rect x="4" y="17" width="7" height="7" rx="1.5" />
          <path d="M17 17h3v3h-3zM22 22h2v2h-2zM17 23h2M22 17h2v3" strokeLinecap="round" />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span
          className={`font-serif font-bold tracking-tight ${sizes[size]} ${
            dark ? 'text-[#e8dcc6]' : 'text-[#722f37]'
          }`}
        >
          TABLEFLOW
        </span>
        <span
          className={`text-[9px] uppercase tracking-[0.22em] font-semibold mt-0.5 ${
            dark ? 'text-[#b7a89a]' : 'text-[#8d7d6f]'
          }`}
        >
          Smart Dining OS
        </span>
      </div>
    </Link>
  );
}
