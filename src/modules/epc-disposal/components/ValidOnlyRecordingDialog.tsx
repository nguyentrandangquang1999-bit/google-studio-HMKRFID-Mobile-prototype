import React from 'react';

export interface ValidOnlyRecordingDialogProps {
  open: boolean;
  validCount: number;
  invalidCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Valid-Only Recording Warning Dialog — Source 2885:376 (361 x 222px).
 * Centered title "Lưu ý!", supporting text "Hệ thống chỉ ghi nhận EPC hợp lệ",
 * stacked actions: top "Đồng ý" (#030213), bottom "Hủy" (white outlined).
 */
export const ValidOnlyRecordingDialog: React.FC<
  ValidOnlyRecordingDialogProps
> = ({ open, validCount, invalidCount, onConfirm, onCancel }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p7-valid-only-title"
      data-source-node-id="2885:376"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[14px] p-[22px] shadow-xl border border-[#E5E7EB]">
        <h2
          id="p7-valid-only-title"
          className="text-center text-[18px] font-bold leading-[24px] text-[#0A0A0A]"
        >
          Lưu ý!
        </h2>
        <p className="mt-[8px] text-center text-[14px] leading-[20px] text-[#717182]">
          Hệ thống chỉ ghi nhận EPC hợp lệ
        </p>
        <p className="mt-[4px] text-center text-[12px] leading-[17px] text-[#6A7282] tabular-nums">
          Sẽ ghi nhận {validCount} EPC hợp lệ và bỏ qua {invalidCount} EPC lỗi.
        </p>

        <div className="mt-[20px] flex flex-col gap-[8px]">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full h-[44px] rounded-[10px] bg-[#030213] hover:bg-[#1E2939] text-white text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Đồng ý
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full h-[44px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
};
