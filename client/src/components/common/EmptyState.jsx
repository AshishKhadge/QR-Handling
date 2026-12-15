import React from 'react';

export default function EmptyState({ icon: Icon, title, description, action = null }) {
  return (
    <div className="bg-[#fbf8f2] border border-dashed border-[#b7a89a] rounded-2xl p-10 text-center flex flex-col items-center justify-center">
      {Icon && (
        <div className="w-12 h-12 rounded-2xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center mb-3">
          <Icon className="w-6 h-6" />
        </div>
      )}
      <h4 className="font-serif text-lg font-semibold text-[#35251E]">{title}</h4>
      <p className="text-sm text-[#5c4b43] max-w-md mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
