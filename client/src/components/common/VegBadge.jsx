import React from 'react';

export default function VegBadge({ isVeg = true, showLabel = false }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`w-4 h-4 rounded-[4px] border-2 flex items-center justify-center shrink-0 ${
          isVeg ? 'border-emerald-700' : 'border-red-700'
        }`}
        title={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
      >
        <span
          className={`w-2 h-2 rounded-full ${isVeg ? 'bg-emerald-700' : 'bg-red-700'}`}
        />
      </span>
      {showLabel && (
        <span className="text-xs font-medium text-[#5c4b43]">
          {isVeg ? 'Veg' : 'Non-Veg'}
        </span>
      )}
    </span>
  );
}
