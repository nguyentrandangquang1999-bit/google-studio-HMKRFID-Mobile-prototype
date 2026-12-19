import { ChevronRight } from 'lucide-react';
import React from 'react';
import { TraceableEpcSummary } from '../models/epcTraceabilityTypes';
import { EpcLifecycleStatusBadge } from './EpcLifecycleStatusBadge';

export interface EpcTraceabilityCardProps {
  summary: TraceableEpcSummary;
  onSelect: (epcCode: string) => void;
}

/**
 * Read-only EPC Traceability Result Card (SCREEN 01 — Left Frame of Design Reference):
 * - Row 1: Bold Canonical EPC Code + Canonical Lifecycle Status Badge
 * - Row 2: Actual current warehouse/branch & location / lifecycle placement
 * - Row 3: Latest recorded business activity timestamp (`dd/MM/yyyy HH:mm` or truthful fallback)
 * - Right chevron navigation affordance (`>`), full-card tap target, zero mutation controls.
 */
export const EpcTraceabilityCard: React.FC<EpcTraceabilityCardProps> = ({
  summary,
  onSelect,
}) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(summary.canonicalEpcCode)}
      aria-label={`Xem chi tiết lịch sử ${summary.canonicalEpcCode}`}
      className="w-full min-h-[88px] text-left bg-white border border-[#E5E7EB] hover:border-[#BFDBFE] active:bg-[#F9FAFB] rounded-[14px] p-[16px] flex items-center justify-between gap-[12px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B7FFF] cursor-pointer"
    >
      <div className="min-w-0 flex-1">
        {/* Row 1: EPC Code + Status Badge */}
        <div className="flex items-center flex-wrap gap-[8px]">
          <span className="text-[16px] font-bold leading-[22px] text-[#101828] break-all">
            {summary.canonicalEpcCode}
          </span>
          <EpcLifecycleStatusBadge
            label={summary.statusLabel}
            tone={summary.statusTone}
          />
        </div>

        {/* Row 2: Current Warehouse & Location / Lifecycle Context */}
        <p className="mt-[6px] text-[14px] font-normal leading-[20px] text-[#4A5565] break-words">
          {summary.cardLocationDisplay}
        </p>

        {/* Row 3: Latest Authoritative Activity Timestamp */}
        <p className="mt-[4px] text-[13px] font-normal leading-[18px] text-[#99A1AF] tabular-nums">
          {summary.latestActivityDisplay}
        </p>
      </div>

      <ChevronRight
        className="w-[18px] h-[18px] text-[#9CA3AF] shrink-0"
        aria-hidden="true"
      />
    </button>
  );
};
