import { ArrowRight } from 'lucide-react';
import React from 'react';

export interface WarehouseRouteInlineProps {
  sourceWarehouseName: string;
  destinationWarehouseName: string;
  className?: string;
}

/**
 * Shared inline Warehouse Route display (`Kho đi -> Kho đến`) for P1/P2 Document Cards
 * (Phase 08 Refinement #10 — REQ-01).
 */
export const WarehouseRouteInline: React.FC<WarehouseRouteInlineProps> = ({
  sourceWarehouseName,
  destinationWarehouseName,
  className = '',
}) => {
  return (
    <div
      data-warehouse-route="inline"
      className={`flex items-center gap-[6px] text-[13px] font-medium text-[#364153] flex-wrap ${className}`}
    >
      <span className="break-words [overflow-wrap:anywhere]">
        {sourceWarehouseName}
      </span>
      <ArrowRight
        size={14}
        className="text-[#6A7282] shrink-0"
        aria-hidden="true"
      />
      <span className="break-words [overflow-wrap:anywhere]">
        {destinationWarehouseName}
      </span>
    </div>
  );
};

export interface WarehouseRouteSummaryBoxProps {
  sourceWarehouseName: string;
  destinationWarehouseName: string;
  sourceLabel?: string;
  destinationLabel?: string;
  className?: string;
}

/**
 * Shared Warehouse Route summary container for Transfer/Receiving Completion Dialogs
 * (Phase 08 Refinement #10 — REQ-03).
 * Displays clear directional flow `Kho đi -> Kho đến` while supporting long warehouse names
 * cleanly on narrow 320px–440px mobile viewports without overflow.
 */
export const WarehouseRouteSummaryBox: React.FC<
  WarehouseRouteSummaryBoxProps
> = ({
  sourceWarehouseName,
  destinationWarehouseName,
  sourceLabel = 'Kho đi',
  destinationLabel = 'Kho đến',
  className = '',
}) => {
  return (
    <div
      data-warehouse-route="dialog-summary"
      className={`rounded-[12px] bg-[#F9FAFB] border border-[#E5E7EB] px-[12px] py-[10px] ${className}`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-[10px]">
        <div className="min-w-0 text-left">
          <p className="text-[11px] font-medium uppercase tracking-[0.3px] text-[#6A7282]">
            {sourceLabel}
          </p>
          <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#101828] break-words [overflow-wrap:anywhere]">
            {sourceWarehouseName}
          </p>
        </div>

        <div
          className="w-[26px] h-[26px] rounded-full bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <ArrowRight size={14} strokeWidth={2.2} />
        </div>

        <div className="min-w-0 text-right">
          <p className="text-[11px] font-medium uppercase tracking-[0.3px] text-[#6A7282]">
            {destinationLabel}
          </p>
          <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#101828] break-words [overflow-wrap:anywhere]">
            {destinationWarehouseName}
          </p>
        </div>
      </div>
    </div>
  );
};
