import { ArrowRight, MapPin } from 'lucide-react';
import React from 'react';
import { formatStocktakeDateTime } from '../../stocktake/services/stocktakeSelectors';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { NormalizedLocationTransferSummary } from '../services/locationTransferListSelectors';

export interface LocationTransferDocumentCardProps {
  item: NormalizedLocationTransferSummary;
  onSelect: (item: NormalizedLocationTransferSummary) => void;
}

/**
 * Phase 08 Refinement #13 (REQ-07):
 * Unified HMK Document Card for Completed Location Transfer History.
 * - Top Row: Document Code (CVT-xxx) + Completed Badge.
 * - Label-above-Value metadata (Thời gian, Người thực hiện).
 * - Dedicated Location Path Block (Destination scope + truthful source summary).
 * - Two-column bottom metrics: Số SKU & Số EPC đã chuyển.
 */
export const LocationTransferDocumentCard: React.FC<
  LocationTransferDocumentCardProps
> = ({ item, onSelect }) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="w-full text-left rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.03)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] transition-colors cursor-pointer space-y-[12px]"
    >
      {/* 1. Header Row: Code + Status Badge */}
      <div className="flex items-center justify-between gap-[10px]">
        <span className="text-[18px] font-bold leading-[24px] text-[#101828] truncate">
          {item.documentCode}
        </span>
        <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] text-[12px] font-semibold text-[#1447E6] whitespace-nowrap">
          Đã hoàn thành
        </span>
      </div>

      {/* 2. Metadata: Label above Value */}
      <div className="grid grid-cols-2 gap-[12px]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            Thời gian
          </p>
          <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#101828] tabular-nums truncate">
            {formatStocktakeDateTime(item.completedAt)}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            Người thực hiện
          </p>
          <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#101828] truncate">
            {item.actorName}
          </p>
        </div>
      </div>

      {/* 3. Destination & Truthful Source Location Block */}
      <div className="rounded-[10px] border border-[#DBEAFE] bg-[#EFF6FF]/75 px-[12px] py-[9px] space-y-[5px]">
        <div className="flex items-center gap-[5px] text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
          <MapPin
            size={13}
            className="shrink-0 text-[#155DFC]"
            aria-hidden="true"
          />
          <span>Vị trí đích · Cấp {item.destinationScopeLabel}</span>
        </div>
        <p className="text-[13px] font-semibold leading-[18px] text-[#101828] break-words">
          {item.destinationLocationPath}
        </p>
        <div className="flex items-start gap-[5px] text-[12px] leading-[17px] text-[#4A5565]">
          <ArrowRight
            size={13}
            className="shrink-0 mt-[2px] text-[#6A7282]"
            aria-hidden="true"
          />
          <span className="break-words">
            Nguồn: {item.sourceLocationSummary}
          </span>
        </div>
      </div>

      {/* 4. Divider & Metrics */}
      <div className="pt-[10px] border-t border-[#F3F4F6] grid grid-cols-2 gap-[12px]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            Số SKU
          </p>
          <p className="mt-[3px] text-[16px] font-bold leading-[20px] text-[#101828] tabular-nums">
            {formatCountTwoDigits(item.distinctSkuCount)}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            EPC đã chuyển
          </p>
          <p className="mt-[3px] text-[16px] font-bold leading-[20px] text-[#008236] tabular-nums">
            {formatCountTwoDigits(item.movedCount)}
          </p>
        </div>
      </div>
    </button>
  );
};
