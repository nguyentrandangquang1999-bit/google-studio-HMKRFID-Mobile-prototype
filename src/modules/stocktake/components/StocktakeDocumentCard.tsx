import { MapPin } from 'lucide-react';
import React from 'react';
import {
  isStocktakeFinalized,
  StocktakeDocument,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  formatStocktakeDateTime,
  formatTwoDigits,
  getStocktakeListCardMetrics,
} from '../services/stocktakeSelectors';

interface StocktakeDocumentCardProps {
  document: StocktakeDocument;
  dataset: SharedDomainDataset;
  onSelect: (doc: StocktakeDocument) => void;
}

/**
 * Stocktake List Document Card (Phase 08 Refinement #12 — REQ-03 & REQ-07).
 * - Top Row: Document Code (PKK-xxx) + Status Badge.
 * - General Info: Label above Value (Ngày tạo / Ngày hủy). No redundant "Vị trí: 01/01" counter.
 * - Dedicated Location Scope Block: Full selected path up to actual checked level, wrapping cleanly.
 * - Three-field SKU Summary: SKU Đủ | SKU Thiếu | SKU Dư (canonical unique SKU counters).
 */
export const StocktakeDocumentCard: React.FC<StocktakeDocumentCardProps> = ({
  document,
  dataset,
  onSelect,
}) => {
  const metrics = getStocktakeListCardMetrics(dataset, document);
  const isCompleted = isStocktakeFinalized(document.status);
  const isCancelled = document.status === StocktakeStatus.CANCELLED;

  const displayLocations =
    isCancelled && document.cancellationSnapshot?.frozenData?.selectedLocations
      ? document.cancellationSnapshot.frozenData.selectedLocations
      : document.selectedLocations;

  const fullLocationScopeText =
    displayLocations.length === 0
      ? 'Chưa xác định vị trí'
      : displayLocations.map((loc) => loc.locationPathSnapshot).join(' • ');

  return (
    <button
      type="button"
      onClick={() => onSelect(document)}
      data-source-node-id={isCompleted ? '2459:1643' : '2459:1537'}
      className="w-full text-left rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.03)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] transition-colors cursor-pointer space-y-[12px]"
    >
      {/* 1. Header Row: PKK Code + Status Badge */}
      <div className="flex items-center justify-between gap-[10px]">
        <span className="text-[18px] font-bold leading-[24px] text-[#101828] truncate">
          {document.documentCode}
        </span>
        {isCancelled ? (
          <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#FEF2F2] border border-[#FFC9C9] text-[12px] font-semibold text-[#C10007] whitespace-nowrap">
            Đã hủy
          </span>
        ) : isCompleted ? (
          <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] text-[12px] font-semibold text-[#1447E6] whitespace-nowrap">
            Đã hoàn thành
          </span>
        ) : (
          <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#FEFCE8] border border-[#FFF085] text-[12px] font-semibold text-[#A65F00] whitespace-nowrap">
            Tạm
          </span>
        )}
      </div>

      {/* 2. General Info: Label above Value (no redundant Vị trí: 01/01 count) */}
      <div>
        {isCancelled && document.cancelledAt ? (
          <>
            <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
              Ngày hủy
            </p>
            <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#C10007] tabular-nums">
              {formatStocktakeDateTime(document.cancelledAt)}
            </p>
          </>
        ) : (
          <>
            <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
              Ngày tạo
            </p>
            <p className="mt-[2px] text-[13px] font-semibold leading-[18px] text-[#101828] tabular-nums">
              {formatStocktakeDateTime(document.createdAt)}
            </p>
          </>
        )}
      </div>

      {/* 3. Dedicated Location Scope Section (Full Path up to Checked Level) */}
      <div className="rounded-[10px] border border-[#DBEAFE] bg-[#EFF6FF]/75 px-[12px] py-[9px]">
        <div className="flex items-center gap-[5px] text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
          <MapPin size={13} className="shrink-0 text-[#155DFC]" aria-hidden="true" />
          <span>Vị trí kiểm kê</span>
        </div>
        <p className="mt-[4px] text-[13px] font-semibold leading-[18px] text-[#101828] break-words">
          {fullLocationScopeText}
        </p>
      </div>

      {/* 4. Divider & Three-Field SKU Summary: SKU Đủ | SKU Thiếu | SKU Dư */}
      <div className="pt-[10px] border-t border-[#F3F4F6] grid grid-cols-3 gap-[8px]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            SKU Đủ
          </p>
          {!metrics.hasAnyConfirmedLocation ? (
            <p className="mt-[3px] text-[12px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          ) : (
            <p className="mt-[3px] text-[16px] font-bold leading-[20px] text-[#008236] tabular-nums">
              {formatTwoDigits(metrics.matchedSkuCount)}
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            SKU Thiếu
          </p>
          {!metrics.hasAnyConfirmedLocation ? (
            <p className="mt-[3px] text-[12px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          ) : (
            <p
              className={`mt-[3px] text-[16px] font-bold leading-[20px] tabular-nums ${
                metrics.shortageSkuCount > 0 ? 'text-[#C10007]' : 'text-[#4A5565]'
              }`}
            >
              {formatTwoDigits(metrics.shortageSkuCount)}
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-[15px] text-[#6A7282]">
            SKU Dư
          </p>
          {!metrics.hasAnyConfirmedLocation ? (
            <p className="mt-[3px] text-[12px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          ) : (
            <p
              className={`mt-[3px] text-[16px] font-bold leading-[20px] tabular-nums ${
                metrics.excessSkuCount > 0 ? 'text-[#1447E6]' : 'text-[#4A5565]'
              }`}
            >
              {formatTwoDigits(metrics.excessSkuCount)}
            </p>
          )}
        </div>
      </div>
    </button>
  );
};
