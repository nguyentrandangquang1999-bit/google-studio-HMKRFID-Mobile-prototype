import React from 'react';
import {
  RadarSearchState,
  RadarSignalBand,
} from '../../../domain/models/epcRadar';
import { getRadarSignalPresentation } from '../services/radarSignalPolicy';

interface RadarVisualizationProps {
  signalBand: RadarSignalBand;
  searchState: RadarSearchState;
}

/**
 * Custom Inline SVG Circular Radar Visualization (Sections XVII–XXI).
 * - Three concentric neutral rings (outer ~3.5px stroke, inner ~1px stroke).
 * - Dynamic semantic halo: none at 0%, soft yellow at Weak, large soft orange at Strong, full soft green at Found.
 * - Center blue dot + rotating blue sweep line (compositor transform, stops cleanly on FOUND).
 * - Decorative searching indicator only — does not imply real bearing or physical distance.
 */
export const RadarVisualization: React.FC<RadarVisualizationProps> = ({
  signalBand,
  searchState,
}) => {
  const presentation = getRadarSignalPresentation(signalBand);
  const isActivelySweeping = searchState === RadarSearchState.SEARCHING;

  // Center at (128, 128), max radius 122 inside 256x256 viewBox
  const haloRadius = (120 * presentation.haloRadiusPercent) / 100;

  return (
    <div className="flex items-center justify-center py-[6px]">
      <div className="w-full max-w-[256px] aspect-square flex items-center justify-center">
        <svg
          viewBox="0 0 256 256"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label={`Radar tín hiệu: ${presentation.label}`}
        >
          {/* Base white radar disc */}
          <circle cx="128" cy="128" r="122" fill="#FFFFFF" />

          {/* Dynamic Semantic Signal Halo */}
          {presentation.haloColor && haloRadius > 0 && (
            <circle
              cx="128"
              cy="128"
              r={haloRadius}
              fill={presentation.haloColor}
              className="transition-all duration-300"
            />
          )}

          {/* Concentric Rings (always visible) */}
          <circle
            cx="128"
            cy="128"
            r="122"
            fill="none"
            stroke="#D1D5DC"
            strokeWidth="3.5"
          />
          <circle
            cx="128"
            cy="128"
            r="82"
            fill="none"
            stroke="#D1D5DC"
            strokeWidth="1.25"
          />
          <circle
            cx="128"
            cy="128"
            r="42"
            fill="none"
            stroke="#D1D5DC"
            strokeWidth="1.25"
          />

          {/* Rotating Blue Sweep Line (compositor-only transform around center) */}
          <g
            style={{ transformOrigin: '128px 128px' }}
            className={isActivelySweeping ? 'radar-sweep-active' : ''}
          >
            <line
              x1="128"
              y1="128"
              x2="128"
              y2="8"
              stroke="#155DFC"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>

          {/* Center Blue Dot */}
          <circle cx="128" cy="128" r="6" fill="#155DFC" />
        </svg>
      </div>
    </div>
  );
};
