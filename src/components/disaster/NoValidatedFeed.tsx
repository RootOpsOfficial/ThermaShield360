import React from 'react';

export const NOT_AVAILABLE_TEXT = 'Not available — no validated source';

/** Placeholder for any Disaster-module metric that has no live, validated data feed. */
export const NoValidatedFeed: React.FC<{ title?: string; className?: string; note?: string }> = ({ title, className = '', note }) => (
  <div className={`bg-slate-50 p-3.5 rounded-2xl border border-dashed border-slate-300 ${className}`}>
    {title && <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">{title}</div>}
    <div className="text-xs font-semibold text-slate-500">{note ?? NOT_AVAILABLE_TEXT}</div>
  </div>
);

export default NoValidatedFeed;

/** Format a possibly-null number with a unit; never renders a blank or a placeholder number. */
export const fmtNum = (v: number | null | undefined, unit = '', digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}${unit}`;
