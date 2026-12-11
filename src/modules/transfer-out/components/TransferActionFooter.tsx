import React from 'react';

export interface TransferActionFooterProps {
  isEmpty: boolean;
  canComplete: boolean;
  hasInvalidEpcs: boolean;
  onSaveDraft: () => void;
  onComplete: () => void;
  /** Updated 29/04 geometry (48px height, 14px radius) for RFID states */
  updatedGeometry?: boolean;
  isBusy?: boolean;
}

/**
 * Sticky bottom action footer for P1 Create / Edit Transfer screens.
 * - Empty state: single full-width disabled "Hoàn thành" + helper "Vui lòng thêm ít nhất 1 hàng hóa".
 * - Populated state: "Lưu tạm" (#000000) + "Hoàn thành" (#155DFC enabled / #D1D5DC disabled).
 * - Shows "Vui lòng xử lý EPC không hợp lệ để hoàn thành" strictly while invalid EPCs exist.
 */
export const TransferActionFooter: React.FC<TransferActionFooterProps> = ({
  isEmpty,
  canComplete,
  hasInvalidEpcs,
  onSaveDraft,
  onComplete,
  updatedGeometry = true,
  isBusy = false,
}) => {
  const btnHeight = updatedGeometry ? 'h-[48px]' : 'h-[44px]';
  const btnRadius = updatedGeometry ? 'rounded-[14px]' : 'rounded-[10px]';

  return (
    <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[14px]">
      {isEmpty ? (
        <div className="space-y-[8px]">
          <button
            type="button"
            disabled
            className={`w-full ${btnHeight} ${btnRadius} bg-[#D1D5DC] text-[#6A7282] text-[15px] font-semibold flex items-center justify-center cursor-not-allowed`}
          >
            Hoàn thành
          </button>
          <p className="text-center text-[12px] leading-[16px] text-[#6A7282]">
            Vui lòng thêm ít nhất 1 hàng hóa
          </p>
        </div>
      ) : (
        <div className="space-y-[8px]">
          <div className="grid grid-cols-2 gap-[12px]">
            <button
              type="button"
              disabled={isBusy}
              onClick={onSaveDraft}
              className={`${btnHeight} ${btnRadius} bg-[#000000] text-white text-[15px] font-semibold flex items-center justify-center hover:bg-[#1E2939] active:bg-[#101828] disabled:opacity-50 transition-colors cursor-pointer`}
            >
              Lưu tạm
            </button>
            <button
              type="button"
              disabled={!canComplete || isBusy}
              onClick={onComplete}
              className={`${btnHeight} ${btnRadius} text-[15px] font-semibold flex items-center justify-center transition-colors ${
                canComplete && !isBusy
                  ? 'bg-[#155DFC] text-white hover:bg-[#1447E6] active:bg-[#193CB8] cursor-pointer'
                  : 'bg-[#D1D5DC] text-[#6A7282] cursor-not-allowed'
              }`}
            >
              Hoàn thành
            </button>
          </div>
          {hasInvalidEpcs && (
            <p className="text-center text-[12px] font-medium leading-[16px] text-[#C10007]">
              Vui lòng xử lý EPC không hợp lệ để hoàn thành
            </p>
          )}
        </div>
      )}
    </div>
  );
};
