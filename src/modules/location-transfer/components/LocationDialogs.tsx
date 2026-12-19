import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import React from 'react';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { LocationDestinationPanel } from './LocationDestinationPanel';

/**
 * Node 2458:3221 — Popup confirm Scan Vị Trí Success (Section XV).
 */
export const LocationQrSuccessDialog: React.FC<{
  open: boolean;
  fullPath: string;
  onConfirm: () => void;
}> = ({ open, fullPath, onConfirm }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-qr-success-title"
      data-source-node-id="2458:3221"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[10px] p-[24px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#DCFCE7] flex items-center justify-center text-[#00A63E]">
          <CheckCircle2 size={32} strokeWidth={2} aria-hidden="true" />
        </div>

        <h2
          id="p3-qr-success-title"
          className="mt-[16px] text-[18px] font-semibold leading-[26px] text-[#00A63E]"
        >
          Quét vị trí đích thành công!
        </h2>

        <div className="mt-[16px] w-full rounded-[10px] bg-[#F0FDF4] border border-[#B9F8CF] px-[14px] py-[12px] text-center">
          <p className="text-[14px] font-semibold leading-[21px] text-[#016630] break-words">
            {fullPath}
          </p>
        </div>

        <button
          type="button"
          onClick={onConfirm}
          className="mt-[20px] w-full min-h-[44px] px-[16px] py-[10px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
        >
          Đồng ý &amp; Chuyển hướng
        </button>
      </div>
    </div>
  );
};

/**
 * Node 2458:3233 — Popup confirm Scan Vị Trí thất bại (Section XVI).
 */
export const LocationQrFailureDialog: React.FC<{
  open: boolean;
  reason: string;
  onBack: () => void;
}> = ({ open, reason, onBack }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-qr-failure-title"
      data-source-node-id="2458:3233"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[10px] p-[24px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#FEE2E2] flex items-center justify-center text-[#E7000B]">
          <XCircle size={32} strokeWidth={2} aria-hidden="true" />
        </div>

        <h2
          id="p3-qr-failure-title"
          className="mt-[16px] text-[18px] font-semibold leading-[26px] text-[#E7000B]"
        >
          Quét vị trí đích thất bại!
        </h2>

        <p className="mt-[8px] text-[14px] leading-[20px] text-[#4A5565] break-words">
          Lỗi: {reason}
        </p>

        <button
          type="button"
          onClick={onBack}
          className="mt-[20px] w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#030213] hover:bg-[#1E2939] text-white text-[14px] font-semibold transition-colors cursor-pointer"
        >
          Quay lại
        </button>
      </div>
    </div>
  );
};

/**
 * Node 2458:3975 — Popup loading khi nhấn Ghi Nhận (Section XXII).
 */
export const EpcValidationLoadingDialog: React.FC<{ open: boolean }> = ({
  open,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Đang kiểm tra EPC"
      data-source-node-id="2458:3975"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[360px] bg-white rounded-[16px] px-[24px] py-[28px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <Loader2
          size={40}
          strokeWidth={2.25}
          className="text-[#155DFC] animate-spin"
          aria-hidden="true"
        />
        <p className="mt-[16px] text-[18px] font-semibold leading-[26px] text-[#101828]">
          Đang kiểm tra EPC
        </p>
        <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282]">
          Đang xác thực và tự động xử lý EPC
        </p>
      </div>
    </div>
  );
};

/**
 * Node 2458:4075 — Popup confirm Hoàn thành chuyển (Section XXXIV).
 * Normalizes copied "nhận hàng" copy to P3-specific "chuyển vị trí".
 */
export const LocationTransferConfirmationDialog: React.FC<{
  open: boolean;
  validEpcCount: number;
  destinationPath: string;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, validEpcCount, destinationPath, onCancel, onConfirm }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-confirm-title"
      data-source-node-id="2458:4075"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[408px] bg-white rounded-[16px] p-[20px] shadow-xl border border-[#E5E7EB]">
        <div className="flex items-start justify-between gap-[12px]">
          <h2
            id="p3-confirm-title"
            className="text-[20px] font-bold leading-[28px] text-[#101828]"
          >
            Hoàn thành &amp; Chuyển vị trí?
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng hộp thoại xác nhận"
            className="w-[32px] h-[32px] -mr-[6px] -mt-[4px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p className="mt-[8px] text-[14px] leading-[20px] text-[#4A5565]">
          Xác nhận hoàn thành chuyển vị trí với thông tin sau:
        </p>

        {/* RFID Summary Panel */}
        <div className="mt-[14px] rounded-[10px] bg-[#EFF6FF] border border-[#BEDBFF] p-[12px]">
          <p className="text-[13px] font-semibold text-[#1447E6]">RFID</p>
          <div className="mt-[6px] flex items-center justify-between gap-[8px]">
            <span className="text-[14px] text-[#364153]">EPC hợp lệ:</span>
            <span className="text-[16px] font-bold tabular-nums text-[#00A63E]">
              {formatCountTwoDigits(validEpcCount)}
            </span>
          </div>
        </div>

        {/* Destination Panel */}
        <div className="mt-[10px]">
          <LocationDestinationPanel
            path={destinationPath}
            variant="dialog"
            label="Vị trí đích"
          />
        </div>

        <div className="mt-[20px] grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[50px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[15px] font-semibold hover:bg-[#F9FAFB] transition-colors cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[50px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[15px] font-semibold transition-colors cursor-pointer"
          >
            Hoàn thành
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Node 2458:4157 — Popup loading khi nhấn Hoàn thành chuyển (Section XXXVII).
 */
export const LocationTransferLoadingDialog: React.FC<{ open: boolean }> = ({
  open,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Đang chuyển vị trí"
      data-source-node-id="2458:4157"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[360px] bg-white rounded-[16px] px-[24px] py-[28px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <Loader2
          size={40}
          strokeWidth={2.25}
          className="text-[#155DFC] animate-spin"
          aria-hidden="true"
        />
        <p className="mt-[16px] text-[18px] font-semibold leading-[26px] text-[#101828]">
          Đang chuyển vị trí...
        </p>
        <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282]">
          Vui lòng đợi trong giây lát
        </p>
      </div>
    </div>
  );
};

/**
 * Node 2458:4163 — Popup confirm Chuyển EPC thành công (Section XXXVIII + Refinement #13 REQ-06).
 * Uses HMK Primary Blue CTA ("Về danh sách") and preserves non-blank underlying screen.
 */
export const LocationTransferSuccessDialog: React.FC<{
  open: boolean;
  movedCount: number;
  destinationPath: string;
  documentCode?: string;
  ctaLabel?: string;
  onConfirm: () => void;
}> = ({
  open,
  movedCount,
  destinationPath,
  documentCode,
  ctaLabel = 'Về danh sách',
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-transfer-success-title"
      data-source-node-id="2458:4163"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[16px] p-[24px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#DCFCE7] flex items-center justify-center text-[#00A63E]">
          <CheckCircle2 size={32} strokeWidth={2} aria-hidden="true" />
        </div>

        <h2
          id="p3-transfer-success-title"
          className="mt-[16px] text-[18px] font-semibold leading-[26px] text-[#00A63E]"
        >
          Chuyển {formatCountTwoDigits(movedCount)} EPC thành công!
        </h2>

        {documentCode && (
          <p className="mt-[4px] text-[13px] font-semibold text-[#4A5565]">
            Mã phiếu: {documentCode}
          </p>
        )}

        <div className="mt-[14px] w-full rounded-[10px] bg-[#F0FDF4] border border-[#B9F8CF] px-[14px] py-[12px] text-center">
          <p className="text-[14px] font-semibold leading-[21px] text-[#016630] break-words">
            {destinationPath}
          </p>
        </div>

        <button
          type="button"
          onClick={onConfirm}
          className="mt-[20px] w-full min-h-[44px] px-[16px] py-[10px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
        >
          {ctaLabel}
        </button>
      </div>
    </div>
  );
};

/**
 * Prototype extension: Movement completion failure dialog (Section XXXVII).
 * Strictly distinct from QR scan failure dialog; preserves Result Screen for review/retry.
 */
export const LocationTransferFailureDialog: React.FC<{
  open: boolean;
  reason: string;
  onDismiss: () => void;
}> = ({ open, reason, onDismiss }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-transfer-failure-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[16px] p-[24px] shadow-xl border border-[#E5E7EB] flex flex-col items-center text-center">
        <div className="w-[52px] h-[52px] rounded-full bg-[#FEE2E2] flex items-center justify-center text-[#E7000B]">
          <AlertCircle size={28} strokeWidth={2} aria-hidden="true" />
        </div>
        <h2
          id="p3-transfer-failure-title"
          className="mt-[14px] text-[18px] font-semibold leading-[26px] text-[#E7000B]"
        >
          Chuyển vị trí thất bại!
        </h2>
        <p className="mt-[8px] text-[14px] leading-[20px] text-[#4A5565] break-words">
          {reason}
        </p>
        <p className="mt-[6px] text-[12px] leading-[18px] text-[#6A7282]">
          Không có EPC hoặc tồn kho nào bị thay đổi. Vui lòng kiểm tra lại và thử lại.
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="mt-[18px] w-full h-[44px] rounded-[10px] bg-[#030213] hover:bg-[#1E2939] text-white text-[14px] font-semibold transition-colors cursor-pointer"
        >
          Quay lại kiểm tra
        </button>
      </div>
    </div>
  );
};
