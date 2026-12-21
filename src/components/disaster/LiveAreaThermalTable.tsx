import React from 'react';
import { useDisaster } from '../../context/DisasterContext.js';
import { fmtNum } from './NoValidatedFeed.js';

/** The only per-area figures with a real source: Open-Meteo model analysis + calculated thermal indices. */
export const LiveAreaThermalTable: React.FC = () => {
  const { affectedAreas, dataStatus, error, summary } = useDisaster();
  return (
    <div className="bg-white rounded-3xl p-5 border border-black/5 shadow-xs">
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <span className="text-xs font-black uppercase tracking-wider text-slate-800">Live thermal load by monitored area</span>
        <span className="text-[10px] font-bold text-slate-500">{dataStatus} • {summary.lastUpdated}</span>
      </div>
      {error && <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 mb-3">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-400">
              <th className="py-1.5 pr-3">Area</th><th className="pr-3">District</th><th className="pr-3">Temp</th><th className="pr-3">WBGT (calc.)</th><th className="pr-3">Heat index (calc.)</th><th>Thermal stress</th>
            </tr>
          </thead>
          <tbody>
            {affectedAreas.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="py-1.5 pr-3 font-bold text-slate-800">{a.name}</td>
                <td className="pr-3 text-slate-500">{a.district}</td>
                <td className="pr-3">{fmtNum(a.temperatureC, '°C')}</td>
                <td className="pr-3">{fmtNum(a.wbgtC, '°C')}</td>
                <td className="pr-3">{fmtNum(a.heatIndexC, '°C')}</td>
                <td className="font-semibold">{a.heatRisk ?? 'No data'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-slate-400 mt-2">Source: Open-Meteo model analysis at each area's coordinates. Not an official observation or an IMD product.</p>
    </div>
  );
};
export default LiveAreaThermalTable;
