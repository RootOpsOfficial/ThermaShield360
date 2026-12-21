import React from 'react';
import { useMunicipal } from '../../context/MunicipalContext.js';
import { NoValidatedFeed } from '../../components/disaster/NoValidatedFeed.js';
import { fmtInt } from '../../lib/fmt.js';

/**
 * Protection gap = protection demand minus protection capacity. No validated demand model and no municipal
 * inventory of cooling/water/shade capacity is integrated, so the gap cannot be computed. The previous page
 * showed demand/capacity/gap figures produced from invented ratios and default capacities; those are removed.
 * Only registered-asset capacity (when entered in the database) and calculated ward heat stress are shown.
 */
export const ProtectionGapPage: React.FC = () => {
  const { summary, wards } = useMunicipal();

  if (!summary) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] text-slate-500 text-sm gap-3">
        <NoValidatedFeed title="Protection gap" note="Not available — no live weather observation or validated protection data." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white/80 border border-black/5 rounded-3xl p-5 shadow-xs">
        <h1 className="text-2xl font-extrabold text-slate-900">Protection Gap</h1>
        <p className="text-xs text-slate-500 font-medium mt-1">
          Demand, capacity and gap require validated municipal inventory and a validated demand model.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <NoValidatedFeed title="Protection demand" note="Not available — no validated demand model" />
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">Registered capacity</div>
          <div className="text-xl font-black text-slate-900">{fmtInt(summary.totalCapacity)}</div>
          <div className="text-[10px] text-slate-500">Sum of daily capacities stated on active registered assets</div>
        </div>
        <NoValidatedFeed title="Protection gap" note="Not available — demand unknown" />
      </div>

      <div className="overflow-x-auto bg-white rounded-2xl border border-slate-200">
        <table className="w-full text-xs">
          <caption className="text-left p-3 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Ward heat stress (calculated WBGT; ward profile is an unverified project estimate)
          </caption>
          <thead>
            <tr className="text-slate-500 text-[10px] uppercase">
              <th className="p-2 text-left">Ward</th>
              <th className="p-2 text-right">WBGT</th>
              <th className="p-2 text-right">Risk</th>
              <th className="p-2 text-right">Registered capacity</th>
            </tr>
          </thead>
          <tbody>
            {wards.map((w) => (
              <tr key={w.id} className="border-t border-slate-100">
                <td className="p-2 font-semibold">{w.name}</td>
                <td className="p-2 text-right">{w.wbgt}°C</td>
                <td className="p-2 text-right">{w.riskLevel}</td>
                <td className="p-2 text-right">{fmtInt(w.capacity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
