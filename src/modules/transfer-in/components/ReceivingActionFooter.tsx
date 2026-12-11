import React from 'react';

export interface ReceivingActionFooterProps {
  canComplete: boolean;
  isBusy?: boolean;
  blockingHelperText?: string | null;
  onSaveDraft: () => void;
  onComplete: () => void;
}

/**
 * Updated 29/04 RFID Receiving Editor Sticky Action Footer (Nodes 2682:2, 2682:134, 2682:355).
 * Two equal-width 48px actions:
 * - Left: Lưu tạm (Black #000000, white text)
 * - Right: Hoàn thành (Blue #155DFC when enabled, #D1D5DC / #6A7282 when disabled)
 */
export const ReceivingActionFooter: React.FC<ReceivingActionFooterProps> = ({
  canComplete,
  isBusy = false,
  blockingHelperText,
  onSaveDraft,
  onComplete,
}) => {
  return (
    <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] pt-[12px] pb-[max(16px,env(safe-area-inset-bottom))]">
      {!canComplete && blockingHelperText && (
        <p className="mb-[10px] text-[12px] leading-[17px] text-[#C10007] text-center">
          {blockingHelperText}
        </p>
      )}
      <div className="grid grid-cols-2 gap-[12px]">
        <button
          type="button"
          onClick={onSaveDraft}
          disabled={isBusy}
          className="h-[48px] rounded-[14px] bg-[#000000] text-white text-[15px] font-semibold hover:bg-[#1F2937] active:bg-[#111827] disabled:opacity-50 transition-colors cursor-pointer"
        >
          Lưu tạm
        </button>

        <button
          type="button"
          onClick={onComplete}
          disabled={!canComplete || isBusy}
          className={
            canComplete && !isBusy
              ? 'h-[48px] rounded-[14px] bg-[#155DFC] text-white text-[15px] font-semibold hover:bg-[#1447E6] active:bg-[#193CB8] transition-colors cursor-pointer'
              : 'h-[48px] rounded-[14px] bg-[#D1D5DC] text-[#6A7282] text-[15px] font-semibold cursor-not-allowed'
          }
        >
          Hoàn thành
        </button>
      </div>
    </div>
  );
};
