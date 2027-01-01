import React from 'react';
import { ThermalRiskMap, ThermalRiskMapProps } from './maps/ThermalRiskMap.js';

export interface LocalHeatRiskMapProps {
  initialLat?: number;
  initialLon?: number;
  onSelectWardId?: (wardId: string) => void;
  heightClass?: string;
  hideEngineToggle?: boolean;
}

/**
 * Thin citizen-scoped wrapper around the shared free `ThermalRiskMap`.
 */
export const LocalHeatRiskMap: React.FC<LocalHeatRiskMapProps> = ({
  initialLat,
  initialLon,
  onSelectWardId,
  heightClass,
  hideEngineToggle,
}) => {
  const props: ThermalRiskMapProps = {
    role: 'citizen',
    initialLat,
    initialLon,
    onSelectWardId,
    heightClass,
    hideEngineToggle,
    showWards: true,
  };
  return <ThermalRiskMap {...props} />;
};
