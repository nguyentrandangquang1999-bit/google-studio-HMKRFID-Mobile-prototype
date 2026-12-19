import React from 'react';

export interface ValidOnlyRecordingDialogProps {
  open: boolean;
  totalCount?: number;
  validCount?: number;
  invalidCount?: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Raw Scanning Recording Confirmation Dialog — Global Raw Scanning Standard.
 * Centered title "Ghi nhận EPC đã quét?", neutral total scanned count (zero valid/invalid
 * breakdown leak), supporting notice explaining post-record classification, HMK Primary Blue CTA.
 */
export const ValidOnlyRecordingDialog: React.FC<
  ValidOnlyRecordingDialogProps
> = ({ open, totalCount, validCount, invalidCount, onConfirm, onCancel }) => {
  if (!open) return null;

  const resolvedTotal =
    totalCount ??
    (validCount !== undefined || invalidCount !== undefined
      ? (validCount ?? 0) + (invalidCount ?? 0)
      : null);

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
          className="text-center text-[18px] font-bold leading-[24px] text-[#101828]"
        >
          Ghi nhận EPC đã quét?
        </h2>
        {resolvedTotal !== null && (
          <p className="mt-[8px] text-center text-[14px] leading-[20px] text-[#4A5565] tabular-nums">
            Bạn đã quét{' '}
            <span className="font-semibold text-[#101828]">{resolvedTotal}</span>{' '}
            EPC.
          </p>
        )}
        <p className="mt-[6px] text-center text-[13px] leading-[19px] text-[#6A7282]">
          Hệ thống sẽ ghi nhận và phân loại EPC hợp lệ / không hợp lệ sau khi xác nhận.
        </p>

        <div className="mt-[20px] flex flex-col gap-[8px]">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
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
