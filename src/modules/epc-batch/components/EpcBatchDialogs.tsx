import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  QrCode,
  Radio,
  X,
  XCircle,
} from 'lucide-react';
import React from 'react';

/**
 * 1. Scan Method Selection Dialog — Source 1251:220
 */
interface EpcBatchScanMethodDialogProps {
  open: boolean;
  onSelectRfid: () => void;
  onSelectQr: () => void;
  onCancel: () => void;
}

export const EpcBatchScanMethodDialog: React.FC<
  EpcBatchScanMethodDialogProps
> = ({ open, onSelectRfid, onSelectQr, onCancel }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p8-scan-method-title"
      data-source-node="1251:220"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[300px] bg-white rounded-[14px] shadow-xl p-[20px] text-center">
        <h2
          id="p8-scan-method-title"
          className="text-[17px] font-bold text-[#101828]"
        >
          Phương thức quét EPC
        </h2>
        <p className="mt-[6px] text-[13px] text-[#6A7282] leading-[18px]">
          Vui lòng chọn cách bạn muốn quét EPC
        </p>

        <div className="mt-[18px] space-y-[10px]">
          <button
            type="button"
            onClick={onSelectRfid}
            className="w-full h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <Radio size={17} aria-hidden="true" />
            <span>Quét RFID</span>
          </button>

          <button
            type="button"
            onClick={onSelectQr}
            className="w-full h-[44px] rounded-[10px] bg-[#00BA98] hover:bg-[#009E81] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <QrCode size={17} aria-hidden="true" />
            <span>Quét QR Code</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="w-full h-[42px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * 2. Record Scan Confirmation Dialog — Source 1251:882
 * Displays actual frozen total, valid (green), and invalid (red) counts.
 */
interface EpcBatchRecordDialogProps {
  open: boolean;
  totalCount: number;
  validCount: number;
  invalidCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export const EpcBatchRecordDialog: React.FC<EpcBatchRecordDialogProps> = ({
  open,
  totalCount,
  validCount,
  invalidCount,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p8-record-confirm-title"
      data-source-node="1251:882"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[10px] shadow-xl p-[20px]">
        <h2
          id="p8-record-confirm-title"
          className="text-[18px] font-semibold text-[#101828] text-center"
        >
          Ghi nhận EPC đã quét?
        </h2>
        <p className="mt-[10px] text-[14px] text-[#4A5565] text-center tabular-nums">
          Bạn đã quét <span className="font-semibold text-[#101828]">{totalCount}</span> EPC
        </p>

        <div className="mt-[12px] rounded-[10px] bg-[#F9FAFB] border border-[#E5E7EB] px-[14px] py-[10px] space-y-[4px] text-[14px] tabular-nums">
          <p className="font-medium text-[#008236]">
            • Hợp lệ: <span className="font-bold">{validCount}</span>
          </p>
          <p className="font-medium text-[#C10007]">
            • Lỗi: <span className="font-bold">{invalidCount}</span>
          </p>
        </div>

        <div className="mt-[18px] space-y-[8px]">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full h-[46px] rounded-[10px] bg-[#030213] hover:bg-[#1E2939] text-white text-[15px] font-semibold transition-colors cursor-pointer"
          >
            Ghi nhận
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

/**
 * 3. Partial Batch Completion Confirmation Dialog — Source 1251:1530
 * Uses actual cancellable CREATED tag count (never blindly uses total unscanned count).
 */
interface EpcBatchCompletionDialogProps {
  open: boolean;
  batchCode: string;
  unscannedCount: number;
  actualCancellationCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export const EpcBatchCompletionDialog: React.FC<
  EpcBatchCompletionDialogProps
> = ({
  open,
  batchCode,
  unscannedCount,
  actualCancellationCount,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p8-partial-complete-title"
      data-source-node="1251:1530"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[10px] shadow-xl p-[20px]">
        <div className="flex items-start gap-[12px]">
          <div className="w-[38px] h-[38px] rounded-full bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0 mt-[2px]">
            <AlertTriangle size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="p8-partial-complete-title"
              className="text-[18px] leading-[24px] font-bold text-[#101828]"
            >
              Xác nhận Hoàn thành Lô
            </h2>
            <p className="mt-[8px] text-[14px] leading-[20px] text-[#364153]">
              Bạn có chắc muốn Hoàn thành{' '}
              <span className="font-semibold text-[#101828]">{batchCode}</span>?
            </p>
            {actualCancellationCount > 0 ? (
              <p className="mt-[6px] text-[13px] leading-[19px] text-[#4A5565] tabular-nums">
                Mọi EPC ({actualCancellationCount}) còn ở trạng thái &apos;Đã
                tạo&apos; (chưa được quét) trong Lô này sẽ bị Hủy.
              </p>
            ) : unscannedCount > 0 ? (
              <p className="mt-[6px] text-[13px] leading-[19px] text-[#4A5565] tabular-nums">
                Còn {unscannedCount} EPC chưa xác nhận nhận. Không có EPC ở
                trạng thái Đã tạo cần hủy thêm.
              </p>
            ) : (
              <p className="mt-[6px] text-[13px] leading-[19px] text-[#008236] tabular-nums">
                Tất cả EPC dự kiến trong lô đã được xác nhận nhận đầy đủ. Không
                có EPC nào bị hủy.
              </p>
            )}
          </div>
        </div>

        <div className="mt-[20px] grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[52px] rounded-[10px] bg-[#E5E7EB] hover:bg-[#D1D5DC] text-[#101828] text-[15px] font-semibold transition-colors cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[52px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[15px] font-semibold transition-colors cursor-pointer"
          >
            Xác nhận
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * 4. Shared P8/P9 Loading Dialog — Sources 1251:114, 1251:1395 & P9 452:1945
 */
interface EpcBatchLoadingDialogProps {
  open: boolean;
  title: string;
  subtitle: string;
  sourceNodeId: string;
  largeSpinner?: boolean;
}

export const EpcBatchLoadingDialog: React.FC<EpcBatchLoadingDialogProps> = ({
  open,
  title,
  subtitle,
  sourceNodeId,
  largeSpinner = false,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-source-node={sourceNodeId}
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div
        className={`w-full max-w-[384px] bg-white shadow-xl px-[24px] py-[28px] text-center ${
          largeSpinner ? 'rounded-[16px]' : 'rounded-[12px]'
        }`}
      >
        {largeSpinner ? (
          <div className="mx-auto w-[84px] h-[84px] flex items-center justify-center">
            <Loader2
              size={64}
              strokeWidth={2.2}
              className="text-[#155DFC] animate-spin"
              aria-hidden="true"
            />
          </div>
        ) : (
          <div className="mx-auto w-[48px] h-[48px] rounded-full bg-[#EFF6FF] flex items-center justify-center">
            <Loader2
              size={26}
              className="text-[#155DFC] animate-spin"
              aria-hidden="true"
            />
          </div>
        )}
        <h2
          className={
            largeSpinner
              ? 'mt-[16px] text-[20px] leading-[28px] font-semibold text-[#0A0A0A]'
              : 'mt-[16px] text-[17px] font-bold text-[#101828]'
          }
        >
          {title}
        </h2>
        <p
          className={
            largeSpinner
              ? 'mt-[6px] text-[16px] leading-[22px] text-[#4A5565]'
              : 'mt-[6px] text-[13px] text-[#6A7282]'
          }
        >
          {subtitle}
        </p>
      </div>
    </div>
  );
};

/**
 * 5. Completion Failure Dialog — Source 1251:1557
 */
interface EpcBatchFailureDialogProps {
  open: boolean;
  errorMessage: string;
  onRetry: () => void;
}

export const EpcBatchFailureDialog: React.FC<EpcBatchFailureDialogProps> = ({
  open,
  errorMessage,
  onRetry,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p8-failure-dialog-title"
      data-source-node="1251:1557"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[16px] shadow-xl p-[24px] text-center">
        <div className="mx-auto w-[56px] h-[56px] rounded-full bg-[#FFE2E2] text-[#D4183D] flex items-center justify-center">
          <XCircle size={30} aria-hidden="true" />
        </div>
        <h2
          id="p8-failure-dialog-title"
          className="mt-[16px] text-[20px] font-semibold text-[#101828]"
        >
          Hoàn thành thất bại!
        </h2>
        <p className="mt-[8px] text-[14px] leading-[20px] text-[#4A5565]">
          {errorMessage}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-[22px] w-full h-[50px] rounded-[10px] bg-[#000000] hover:bg-[#1E2939] text-white text-[15px] font-bold transition-colors cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    </div>
  );
};

/**
 * 6. Completion Success Toast — Sources 1251:1401 (full) & 1251:1545 (partial with newly cancelled count)
 */
interface EpcBatchSuccessToastProps {
  batchCode: string;
  newlyCancelledCount: number;
  onDismiss: () => void;
}

export const EpcBatchSuccessToast: React.FC<EpcBatchSuccessToastProps> = ({
  batchCode,
  newlyCancelledCount,
  onDismiss,
}) => {
  const sourceNodeId = newlyCancelledCount > 0 ? '1251:1545' : '1251:1401';

  return (
    <div
      role="status"
      aria-live="polite"
      data-source-node={sourceNodeId}
      className="mx-auto w-full max-w-[360px] rounded-[10px] bg-[#DCFCE7] border border-[#86EFAC] px-[14px] py-[12px] shadow-md flex items-start justify-between gap-[10px]"
    >
      <div className="flex items-start gap-[10px] min-w-0 flex-1">
        <CheckCircle2
          size={18}
          className="text-[#008236] shrink-0 mt-[1px]"
          aria-hidden="true"
        />
        <div className="min-w-0 text-[13px] leading-[18px] text-[#008236]">
          <p className="font-semibold">
            Hoàn thành {batchCode} thành công!
          </p>
          {newlyCancelledCount > 0 && (
            <p className="mt-[2px] font-medium tabular-nums">
              (Đã hủy {newlyCancelledCount} EPC không nhận được).
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Đóng thông báo"
        className="w-[28px] h-[28px] rounded-[6px] flex items-center justify-center text-[#008236] hover:bg-[#BBF7D0] shrink-0 cursor-pointer"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};

/**
 * 7. P9 Reopen Confirmation Dialog — Source 452:1925 (384 x 211)
 */
interface EpcBatchReopenConfirmDialogProps {
  open: boolean;
  batchCode: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const EpcBatchReopenConfirmDialog: React.FC<
  EpcBatchReopenConfirmDialogProps
> = ({ open, batchCode, onCancel, onConfirm }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p9-reopen-confirm-title"
      data-source-node="452:1925"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[10px] shadow-xl p-[24px]">
        <div className="flex items-start gap-[12px]">
          <div className="text-[#D97706] shrink-0 mt-[2px]">
            <AlertTriangle size={24} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="p9-reopen-confirm-title"
              className="text-[18px] leading-[24px] font-bold text-[#101828]"
            >
              Xác nhận Mở lại Lô
            </h2>
            <p className="mt-[8px] text-[14px] leading-[22px] text-[#364153]">
              Bạn có chắc muốn Gỡ lỗi và Mở lại{' '}
              <span className="font-semibold text-[#101828]">{batchCode}</span>?
              Lô sẽ chuyển về &ldquo;Đang đối soát&rdquo; để quét bổ sung.
            </p>
          </div>
        </div>

        <div className="mt-[20px] grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[44px] rounded-[10px] bg-[#E5E7EB] hover:bg-[#D1D5DC] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Xác nhận Mở lại
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * 8. P9 Reopen Transaction Failure Dialog — Source 452:1555 (384 x 243)
 */
interface EpcBatchReopenFailureDialogProps {
  open: boolean;
  errorMessage?: string | null;
  onRetry: () => void;
}

export const EpcBatchReopenFailureDialog: React.FC<
  EpcBatchReopenFailureDialogProps
> = ({ open, errorMessage, onRetry }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p9-reopen-failure-title"
      data-source-node="452:1555"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[10px] shadow-xl p-[24px] text-center">
        <div className="mx-auto w-[64px] h-[64px] flex items-center justify-center text-[#DC2626]">
          <XCircle size={64} strokeWidth={1.75} aria-hidden="true" />
        </div>
        <h2
          id="p9-reopen-failure-title"
          className="mt-[16px] text-[18px] leading-[24px] font-bold text-[#101828]"
        >
          Lỗi giao dịch
        </h2>
        {errorMessage && (
          <p className="mt-[6px] text-[13px] leading-[19px] text-[#4A5565]">
            {errorMessage}
          </p>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="mt-[20px] w-full h-[44px] rounded-[10px] bg-[#0A0A0A] hover:bg-[#1E2939] text-white text-[15px] font-semibold transition-colors cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    </div>
  );
};

/**
 * 9. P9 Reopen Success Toast — Source 452:1566 (351 x 52, green #00A63E, white text, right close X)
 */
interface EpcBatchReopenSuccessToastProps {
  batchCode: string;
  onDismiss: () => void;
}

export const EpcBatchReopenSuccessToast: React.FC<
  EpcBatchReopenSuccessToastProps
> = ({ batchCode, onDismiss }) => {
  // Minor duplicate-word normalization (Section XXI):
  // If batchCode already begins with "Lô ", display "Mở lại Lô 001 thành công!";
  // otherwise display "Mở lại lô {batchCode} thành công!".
  const toastMessage = /^lô\s+/i.test(batchCode.trim())
    ? `Mở lại ${batchCode} thành công!`
    : `Mở lại lô ${batchCode} thành công!`;

  return (
    <div
      role="status"
      aria-live="polite"
      data-source-node="452:1566"
      className="mx-auto w-full max-w-[360px] rounded-[10px] bg-[#00A63E] text-white px-[16px] py-[12px] shadow-md flex items-center justify-between gap-[10px]"
    >
      <div className="flex items-center gap-[10px] min-w-0 flex-1">
        <CheckCircle2
          size={20}
          className="text-white shrink-0"
          aria-hidden="true"
        />
        <p className="text-[14px] leading-[20px] font-semibold break-words">
          {toastMessage}
        </p>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Đóng thông báo mở lại lô"
        className="w-[28px] h-[28px] rounded-[6px] flex items-center justify-center text-white hover:bg-white/15 shrink-0 cursor-pointer"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};
