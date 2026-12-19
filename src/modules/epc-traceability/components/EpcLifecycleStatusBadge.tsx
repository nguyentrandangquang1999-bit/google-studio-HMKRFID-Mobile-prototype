import React from 'react';
import { EpcStatusBadgeTone } from '../models/epcTraceabilityTypes';

export interface EpcLifecycleStatusBadgeProps {
  label: string;
  tone: EpcStatusBadgeTone;
}

const TONE_CLASSES: Readonly<Record<EpcStatusBadgeTone, string>> = {
  GREEN: 'bg-[#DCFCE7] text-[#15803D]',
  BLUE: 'bg-[#DBEAFE] text-[#1D4ED8]',
  AMBER: 'bg-[#FEF3C7] text-[#B45309]',
  RED: 'bg-[#FEE2E2] text-[#B91C1C]',
  PURPLE: 'bg-[#F3E8FF] text-[#7E22CE]',
  NEUTRAL: 'bg-[#F3F4F6] text-[#364153]',
};

/**
 * Semantic EPC Lifecycle Status Badge aligned with HMK Design Language & Refinement #15 Design Reference.
 */
export const EpcLifecycleStatusBadge: React.FC<
  EpcLifecycleStatusBadgeProps
> = ({ label, tone }) => {
  return (
    <span
      className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold leading-[18px] whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
};
