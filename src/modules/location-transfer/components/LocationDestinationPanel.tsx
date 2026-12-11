import React from 'react';

export interface LocationDestinationPanelProps {
  path: string;
  variant?: 'scanner' | 'result' | 'dialog';
  label?: string;
}

/**
 * Reusable P3 Destination Information Panel (Sections X, XVIII, XXIV, XXXIV).
 * Uses #EFF6FF background, #BEDBFF border, #1447E6 label, and #1C398E value.
 */
export const LocationDestinationPanel: React.FC<
  LocationDestinationPanelProps
> = ({ path, variant = 'scanner', label = 'Vị trí đích:' }) => {
  const radiusClass =
    variant === 'result' ? 'rounded-[16px] p-[16px]' : 'rounded-[10px] p-[12px]';

  return (
    <div
      className={`w-full bg-[#EFF6FF] border border-[#BEDBFF] ${radiusClass}`}
    >
      <p className="text-[13px] font-medium leading-[18px] text-[#1447E6]">
        {label}
      </p>
      <p className="mt-[4px] text-[15px] font-semibold leading-[22px] text-[#1C398E] break-words">
        {path}
      </p>
    </div>
  );
};
