import React from 'react';

export interface StocktakeQuantitySummaryCardProps {
  /** Authoritative count of unique eligible EPCs in the frozen Expected Snapshot */
  expectedCount: number;
  /** Authoritative count of unique valid recorded EPCs (acceptedEpcIds) */
  recordedCount: number;
  /** Whether scan observation has been recorded (highlights Đã ghi nhận in HMK green when true) */
  isScanned?: boolean;
  className?: string;
}

/**
 * Unified Stocktake Quantity Summary Block (Phase 08 Refinement #12 — REQ-06).
 * Shared across:
 * 1. StocktakeResultScreen (Kết quả quét)
 * 2. StocktakeDetailScreen (Chi tiết Phiếu Kiểm Tạm & Đã hủy)
 * 3. StocktakeSummaryScreen (Tổng hợp Chênh lệch)
 */
export const StocktakeQuantitySummaryCard: React.FC<
  StocktakeQuantitySummaryCardProps
> = ({ expectedCount, recordedCount, isScanned = true, className = '' }) => {
  const highlightRecorded = isScanned || recordedCount > 0;

  return (
    <section
      aria-label="Tổng hợp số lượng kiểm kê"
      data-component="stocktake-quantity-summary"
      className={`rounded-[14px] border border-[#E5E7EB] bg-white p-[12px] grid grid-cols-2 gap-[10px] ${className}`}
    >
      {/* Column 1: Snapshot dự kiến */}
      <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] px-[12px] py-[10px] min-w-0">
        <p className="text-[12px] font-medium leading-[16px] text-[#4A5565]">
          Snapshot dự kiến
        </p>
        <p className="mt-[4px] text-[18px] font-bold leading-[24px] text-[#101828] tabular-nums">
          {expectedCount} EPC
        </p>
      </div>

      {/* Column 2: Đã ghi nhận */}
      <div
        className={`rounded-[10px] border px-[12px] py-[10px] min-w-0 ${
          highlightRecorded
            ? 'border-[#BBF7D0] bg-[#F0FDF4]'
            : 'border-[#E5E7EB] bg-[#F9FAFB]'
        }`}
      >
        <p
          className={`text-[12px] font-medium leading-[16px] ${
            highlightRecorded ? 'text-[#016630]' : 'text-[#4A5565]'
          }`}
        >
          Đã ghi nhận
        </p>
        <p
          className={`mt-[4px] text-[18px] font-bold leading-[24px] tabular-nums ${
            highlightRecorded ? 'text-[#008236]' : 'text-[#6A7282]'
          }`}
        >
          {recordedCount} EPC
        </p>
      </div>
    </section>
  );
};
