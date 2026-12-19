import { X } from 'lucide-react';
import React from 'react';

export interface GlobalFilterBottomSheetProps {
  open: boolean;
  title?: string;
  activeCount?: number;
  onClose: () => void;
  onReset: () => void;
  onApply: () => void;
  applyDisabled?: boolean;
  children: React.ReactNode;
}

/**
 * Standardized Filter Bottom Sheet — Phase 08 Refinement #11 (REQ-03).
 * Layout:
 * - Header: "Bộ lọc" + close X button
 * - Scrollable content body with authoritative module-specific filter fields
 * - Sticky footer: [ Đặt lại ] (neutral outlined) + [ Áp dụng ] (HMK Primary Blue)
 */
export const GlobalFilterBottomSheet: React.FC<
  GlobalFilterBottomSheetProps
> = ({
  open,
  title = 'Bộ lọc',
  activeCount = 0,
  onClose,
  onReset,
  onApply,
  applyDisabled = false,
  children,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-global-filter-sheet="true"
      className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] bg-white rounded-t-[18px] shadow-2xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between gap-[8px] shrink-0">
          <div className="flex items-center gap-[8px] min-w-0">
            <h2 className="text-[16px] font-bold text-[#101828] truncate">
              {title}
            </h2>
            {activeCount > 0 && (
              <span className="min-w-[20px] h-[20px] px-[6px] rounded-full bg-[#EFF6FF] text-[#155DFC] text-[11px] font-semibold inline-flex items-center justify-center tabular-nums">
                {activeCount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="w-[32px] h-[32px] rounded-full flex items-center justify-center text-[#4A5565] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Filter Fields */}
        <div className="flex-1 overflow-y-auto px-[16px] py-[14px] space-y-[14px]">
          {children}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-[16px] pt-[12px] pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-[#E5E7EB] bg-white grid grid-cols-2 gap-[10px] shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Đặt lại
          </button>
          <button
            type="button"
            disabled={applyDisabled}
            onClick={onApply}
            className="h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] disabled:bg-[#93C5FD] text-white text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};
