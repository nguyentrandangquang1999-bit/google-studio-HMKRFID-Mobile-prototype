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
 * Stocktake List Document Card (Sections XII & XLII — Sources 2459:84, 2459:1537, 2459:1643).
 * Displays canonical documentCode, DRAFT/COMPLETED/CANCELLED badge, createdAt/cancelledAt,
 * location progress, and SKU-group counts (SKU Đủ & SKU Chênh lệch Dư/Thiếu).
 */
export const StocktakeDocumentCard: React.FC<StocktakeDocumentCardProps> = ({
  document,
  dataset,
  onSelect,
}) => {
  const metrics = getStocktakeListCardMetrics(dataset, document);
  const isCompleted = isStocktakeFinalized(document.status);
  const isCancelled = document.status === StocktakeStatus.CANCELLED;
  const hasDiscrepancySku =
    metrics.excessSkuCount > 0 || metrics.shortageSkuCount > 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(document)}
      data-source-node-id={isCompleted ? '2459:1643' : '2459:1537'}
      className="w-full text-left rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.03)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] transition-colors cursor-pointer"
    >
      {/* Top Row: PKK Code + Status Badge */}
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

      {/* Created At / Cancelled At & Location Progress */}
      <div className="mt-[8px] flex items-center justify-between gap-[8px] text-[13px] text-[#6A7282]">
        <span>
          {isCancelled && document.cancelledAt ? (
            <>
              Ngày hủy:{' '}
              <span className="text-[#C10007] font-medium tabular-nums">
                {formatStocktakeDateTime(document.cancelledAt)}
              </span>
            </>
          ) : (
            <>
              Ngày tạo:{' '}
              <span className="text-[#364153] font-medium tabular-nums">
                {formatStocktakeDateTime(document.createdAt)}
              </span>
            </>
          )}
        </span>
        <span className="shrink-0 text-[12px] text-[#4A5565] tabular-nums">
          Vị trí:{' '}
          <strong className="font-semibold text-[#101828]">
            {formatTwoDigits(metrics.totalLocationCount)}/
            {formatTwoDigits(metrics.confirmedLocationCount)}
          </strong>
        </span>
      </div>

      {/* Divider */}
      <div className="my-[12px] border-t border-[#F3F4F6]" />

      {/* Lower Two-Column SKU Metrics */}
      <div className="grid grid-cols-2 gap-[12px]">
        <div className="min-w-0">
          <p className="text-[12px] leading-[16px] text-[#6A7282]">SKU Đủ</p>
          {!metrics.hasAnyConfirmedLocation ? (
            <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          ) : (
            <p className="mt-[2px] text-[15px] font-semibold text-[#008236] tabular-nums">
              {formatTwoDigits(metrics.matchedSkuCount)}
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[12px] leading-[16px] text-[#6A7282]">
            SKU Chênh lệch (Dư/Thiếu)
          </p>
          {!metrics.hasAnyConfirmedLocation ? (
            <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          ) : !hasDiscrepancySku ? (
            <p className="mt-[2px] text-[15px] font-semibold text-[#364153]">
              Không
            </p>
          ) : (
            <p className="mt-[2px] text-[15px] font-semibold text-[#CA3500] tabular-nums">
              {formatTwoDigits(metrics.excessSkuCount)}/
              {formatTwoDigits(metrics.shortageSkuCount)}
            </p>
          )}
        </div>
      </div>
    </button>
  );
};
