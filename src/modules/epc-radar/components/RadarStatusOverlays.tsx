import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import React from 'react';
import { formatNotActiveAtWarehouseWarning } from '../services/radarEligibilityPolicy';

/**
 * TH2 — Unsupported Device Warning Banner (Section XIV — Node 438:186).
 */
export const RadarUnsupportedDeviceBanner: React.FC = () => {
  return (
    <div
      role="alert"
      data-source-node="438:186"
      className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] text-[#9F0712]"
    >
      <p className="text-[14px] leading-[20px] font-medium">
        ⚠ Thiết bị này không hỗ trợ tìm kiếm bằng Radar
      </p>
      <p className="text-[14px] leading-[20px] font-semibold mt-[2px]">
        =&gt; Tính năng bị vô hiệu hóa
      </p>
    </div>
  );
};

/**
 * QR Target Selection Success Toast (Section XII — Node 477:98).
 * Green #00A63E transient toast showing "Đã chọn {actualEpcCode}".
 */
interface RadarTargetSelectionToastProps {
  epcCode: string | null;
  onDismiss: () => void;
}

export const RadarTargetSelectionToast: React.FC<
  RadarTargetSelectionToastProps
> = ({ epcCode, onDismiss }) => {
  if (!epcCode) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-source-node="477:98"
      className="fixed left-1/2 -translate-x-1/2 top-[76px] z-50 w-[calc(100%-24px)] max-w-[396px]"
    >
      <button
        type="button"
        onClick={onDismiss}
        className="w-full min-h-[50px] px-[16px] py-[10px] rounded-[8px] bg-[#00A63E] text-white shadow-md flex items-center gap-[10px] text-left cursor-pointer"
      >
        <CheckCircle2
          size={20}
          strokeWidth={2.2}
          className="text-white shrink-0"
          aria-hidden="true"
        />
        <span className="text-[14px] leading-[20px] font-medium truncate">
          Đã chọn {epcCode}
        </span>
      </button>
    </div>
  );
};

/**
 * TH3 — Known EPC Not Active at Current Warehouse Warning Dialog (Section XV — Node 438:621).
 * Non-blocking warning with Hủy (#E5E7EB) and Vẫn tìm (#155DFC).
 */
interface RadarTargetWarningDialogProps {
  open: boolean;
  epcCode: string;
  onCancel: () => void;
  onContinueSearch: () => void;
}

export const RadarTargetWarningDialog: React.FC<
  RadarTargetWarningDialogProps
> = ({ open, epcCode, onCancel, onContinueSearch }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p4-warning-dialog-title"
      data-source-node="438:621"
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-[16px]"
    >
      <div className="w-full max-w-[351px] rounded-[10px] bg-white px-[20px] pt-[24px] pb-[20px] shadow-xl flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#FEF9C2] flex items-center justify-center mb-[14px]">
          <AlertTriangle
            size={28}
            strokeWidth={2}
            className="text-[#D08700]"
            aria-hidden="true"
          />
        </div>

        <h2
          id="p4-warning-dialog-title"
          className="text-[20px] leading-[28px] font-medium text-[#101828]"
        >
          Cảnh báo
        </h2>

        <p className="mt-[12px] text-[16px] leading-[24px] text-[#364153] break-words">
          {formatNotActiveAtWarehouseWarning(epcCode)}
        </p>

        <div className="mt-[24px] w-full grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[48px] px-[14px] rounded-[10px] bg-[#E5E7EB] hover:bg-[#D1D5DC] text-[#1E2939] text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onContinueSearch}
            className="h-[48px] px-[14px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Vẫn tìm
          </button>
        </div>
      </div>
    </div>
  );
};
