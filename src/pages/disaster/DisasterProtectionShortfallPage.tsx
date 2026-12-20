import React from 'react';
import { useDisaster } from '../../context/DisasterContext.js';
import { DisasterRegionSelector } from '../../components/disaster/DisasterRegionSelector.js';
import { ActiveLocationSpotlightBar } from '../../components/disaster/ActiveLocationSpotlightBar.js';
import { LiveAreaThermalTable } from '../../components/disaster/LiveAreaThermalTable.js';
import { NoValidatedFeed } from '../../components/disaster/NoValidatedFeed.js';

export const DisasterProtectionShortfallPage: React.FC = () => {
  const { selectedRegion } = useDisaster();
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <DisasterRegionSelector />
      <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">Protection Shortfall — {selectedRegion.name}</h1>
      <ActiveLocationSpotlightBar />
      <NoValidatedFeed title="COOLING SHELTERS AND HYDRATION CAPACITY" note="Not available — no validated source. Previously shown figures were an illustrative scenario and have been removed. Real values require an authorized municipal shelter and water-supply data feed." className="max-w-2xl" />
      <LiveAreaThermalTable />
    </div>
  );
};
