/**
 * Phase 07 R2.6 (GÓP Ý #8) — Compact Save Indicator & Explicit Draft Recovery UI Controls
 * Source Authority: HUMAN_BA_DRAFT_RECOVERY_V1.0 (AC-26 .. AC-38)
 *
 * Layout Constraints:
 * - Compact inline strip positioned inside top metadata / under header.
 * - NEVER creates a sticky footer or Sticky Summary Bar (Góp ý #4 is excluded).
 * - Explicit Restore / Discard dialog with second-step discard confirmation so
 *   backing out or closing NEVER silently deletes recovery data (AC-28).
 */

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  DraftRecoveryCheckpoint,
  DraftSaveIndicatorStatus,
  formatClockTimeHHmmss,
  RecoveryCompatibilityResult,
} from '../../services/recovery/draftRecoveryService';

export interface CompactSaveIndicatorProps {
  status: DraftSaveIndicatorStatus;
  lastBusinessSavedAt?: string | null;
  recoverySavedAt?: string | null;
  errorMessage?: string | null;
  onRetryRecoverySave?: () => void;
  className?: string;
}

export const CompactSaveIndicator: React.FC<CompactSaveIndicatorProps> = ({
  status,
  lastBusinessSavedAt,
  recoverySavedAt,
  errorMessage,
  onRetryRecoverySave,
  className = '',
}) => {
  const businessTime = formatClockTimeHHmmss(lastBusinessSavedAt);
  const recoveryTime = formatClockTimeHHmmss(recoverySavedAt);

  if (status === 'SAVED_DRAFT') {
    return (
      <div
        role="status"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="SAVED_DRAFT"
        className={`rounded-[8px] border border-[#B9F8CF] bg-[#F0FDF4] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#008236] ${className}`}
      >
        <CheckCircle2 className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
        <span className="truncate">
          ✓ Đã lưu tạm lúc <span className="tabular-nums">{businessTime}</span>
        </span>
      </div>
    );
  }

  if (status === 'OFFICIAL_COMMITTED') {
    return (
      <div
        role="status"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="OFFICIAL_COMMITTED"
        className={`rounded-[8px] border border-[#BEDBFF] bg-[#EFF6FF] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#1447E6] ${className}`}
      >
        <CheckCircle2 className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
        <span className="truncate">
          ✓ Đã ghi nhận hệ thống lúc{' '}
          <span className="tabular-nums">{businessTime}</span>
        </span>
      </div>
    );
  }

  if (status === 'SAVING_RECOVERY') {
    return (
      <div
        role="status"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="SAVING_RECOVERY"
        className={`rounded-[8px] border border-[#E5E7EB] bg-[#F9FAFB] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#4A5565] ${className}`}
      >
        <Loader2
          className="w-[14px] h-[14px] shrink-0 animate-spin"
          aria-hidden="true"
        />
        <span className="truncate">Đang lưu khôi phục trên thiết bị...</span>
      </div>
    );
  }

  if (status === 'RECOVERY_FAILED') {
    return (
      <div
        role="alert"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="RECOVERY_FAILED"
        className={`rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] px-[10px] py-[6px] flex items-center justify-between gap-[8px] text-[12px] font-medium text-[#C10007] ${className}`}
      >
        <div className="flex items-center gap-[6px] min-w-0">
          <AlertTriangle
            className="w-[14px] h-[14px] shrink-0"
            aria-hidden="true"
          />
          <span className="truncate">
            {errorMessage ?? 'Không thể lưu dữ liệu khôi phục'}
          </span>
        </div>
        {onRetryRecoverySave && (
          <button
            type="button"
            onClick={onRetryRecoverySave}
            className="shrink-0 px-[8px] py-[3px] rounded-[6px] border border-[#FCA5A5] bg-white text-[#C10007] text-[11px] font-semibold inline-flex items-center gap-[4px] hover:bg-[#FEE2E2] cursor-pointer"
          >
            <RefreshCw className="w-[11px] h-[11px]" />
            Thử lại
          </button>
        )}
      </div>
    );
  }

  if (status === 'LOCAL_RECOVERY_SAVED') {
    return (
      <div
        role="status"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="LOCAL_RECOVERY_SAVED"
        className={`rounded-[8px] border border-[#BEDBFF] bg-[#EFF6FF] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#1447E6] ${className}`}
      >
        <HardDrive className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
        <span className="truncate">
          Đã lưu khôi phục trên thiết bị (
          <span className="tabular-nums">{recoveryTime}</span>)
        </span>
      </div>
    );
  }

  if (status === 'UNSAVED_WITH_RECOVERY') {
    return (
      <div
        role="status"
        data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
        data-save-indicator-state="UNSAVED_WITH_RECOVERY"
        className={`rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#92400E] ${className}`}
      >
        <Clock className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
        <span className="truncate">
          Có thay đổi chưa lưu tạm · Đã lưu khôi phục lúc{' '}
          <span className="tabular-nums">{recoveryTime}</span>
        </span>
      </div>
    );
  }

  // Default: UNSAVED
  return (
    <div
      role="status"
      data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
      data-save-indicator-state="UNSAVED"
      className={`rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] px-[10px] py-[6px] flex items-center gap-[6px] text-[12px] font-medium text-[#92400E] ${className}`}
    >
      <Clock className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
      <span className="truncate">Có thay đổi chưa được lưu</span>
    </div>
  );
};

// ============================================================================
// EXPLICIT RESTORE / DISCARD RECOVERY DIALOG (AC-28, AC-32, AC-33, AC-35, AC-37)
// ============================================================================

export interface DraftRecoveryDialogProps {
  open: boolean;
  checkpoint: DraftRecoveryCheckpoint | null;
  compatibility: RecoveryCompatibilityResult | null;
  summaryText?: string;
  onRestore: () => void;
  onConfirmDiscard: () => void;
  /** Closing without discarding preserves recovery checkpoint safely (AC-28) */
  onCloseKeepRecovery: () => void;
}

export const DraftRecoveryDialog: React.FC<DraftRecoveryDialogProps> = ({
  open,
  checkpoint,
  compatibility,
  summaryText,
  onRestore,
  onConfirmDiscard,
  onCloseKeepRecovery,
}) => {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  if (!open || !checkpoint) return null;

  const isCompatible = Boolean(compatibility?.compatible);
  const savedTime = formatClockTimeHHmmss(checkpoint.recoverySavedAt);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Khôi phục dữ liệu chưa lưu"
      data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
    >
      <div className="w-full max-w-[380px] rounded-[16px] bg-white shadow-[0_16px_40px_rgba(16,24,40,0.28)] overflow-hidden">
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between gap-[8px]">
          <div className="flex items-center gap-[8px] min-w-0">
            <RotateCcw
              className={`w-[18px] h-[18px] shrink-0 ${
                isCompatible ? 'text-[#155DFC]' : 'text-[#D97706]'
              }`}
            />
            <h2 className="text-[16px] font-semibold text-[#101828] truncate">
              {confirmingDiscard
                ? 'Xác nhận bỏ dữ liệu khôi phục?'
                : isCompatible
                  ? 'Khôi phục dữ liệu chưa lưu?'
                  : 'Không thể áp dụng bản khôi phục'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmingDiscard(false);
              onCloseKeepRecovery();
            }}
            aria-label="Đóng thông báo (giữ bản khôi phục)"
            className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
          >
            <X className="w-[16px] h-[16px]" />
          </button>
        </div>

        <div className="px-[16px] py-[14px] space-y-[10px] text-[13px] text-[#364153]">
          {confirmingDiscard ? (
            <div className="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] p-[12px] text-[#9F1239] space-y-[4px]">
              <p className="font-semibold">
                Xóa vĩnh viễn dữ liệu khôi phục trên thiết bị?
              </p>
              <p className="text-[12px] leading-[18px]">
                Hành động này chỉ xóa bản lưu khôi phục cục bộ chưa lưu tạm. Phiếu tạm chính thức đã lưu trước đó trên hệ thống không bị ảnh hưởng.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-[10px] space-y-[4px] text-[12px]">
                {checkpoint.documentCode && (
                  <p>
                    Chứng từ:{' '}
                    <strong className="text-[#101828]">
                      {checkpoint.documentCode}
                    </strong>
                  </p>
                )}
                <p>
                  Lưu khôi phục trên thiết bị lúc:{' '}
                  <strong className="text-[#101828] tabular-nums">
                    {savedTime}
                  </strong>
                </p>
                {summaryText && (
                  <p className="text-[#4A5565]">{summaryText}</p>
                )}
              </div>

              {!isCompatible && compatibility && (
                <div className="rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] p-[10px] flex items-start gap-[8px] text-[12px] text-[#92400E]">
                  <AlertTriangle className="w-[15px] h-[15px] shrink-0 mt-[1px]" />
                  <span>{compatibility.message}</span>
                </div>
              )}

              {isCompatible &&
                compatibility &&
                compatibility.alreadyCommittedOperationIds.length > 0 && (
                  <p className="text-[11px] text-[#4A5565] bg-[#EFF6FF] border border-[#BEDBFF] rounded-[8px] px-[10px] py-[7px]">
                    Lưu ý: {compatibility.alreadyCommittedOperationIds.length} thao tác Auto-Fix đã ghi nhận trước đó trên hệ thống sẽ được giữ nguyên và không chạy lại.
                  </p>
                )}

              {isCompatible && compatibility?.hasUnrecordedScannerPayload && (
                <p className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[8px] px-[10px] py-[7px]">
                  Lưu ý: Các EPC quét chưa bấm Ghi nhận vẫn ở trạng thái chưa ghi nhận để tránh tự động chốt sai.
                </p>
              )}
            </>
          )}
        </div>

        <div className="px-[16px] py-[12px] border-t border-[#E5E7EB] bg-[#F9FAFB] flex flex-col gap-[8px]">
          {confirmingDiscard ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setConfirmingDiscard(false);
                  onConfirmDiscard();
                }}
                className="w-full min-h-[42px] rounded-[10px] bg-[#E7000B] hover:bg-[#C10007] text-white text-[14px] font-semibold flex items-center justify-center gap-[6px] cursor-pointer"
              >
                <Trash2 className="w-[15px] h-[15px]" />
                Xác nhận bỏ bản khôi phục
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDiscard(false)}
                className="w-full min-h-[40px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[13px] font-semibold cursor-pointer"
              >
                Quay lại
              </button>
            </>
          ) : (
            <>
              {isCompatible && (
                <button
                  type="button"
                  onClick={onRestore}
                  className="w-full min-h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[6px] cursor-pointer"
                >
                  <RotateCcw className="w-[15px] h-[15px]" />
                  Khôi phục
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmingDiscard(true)}
                className="w-full min-h-[42px] rounded-[10px] border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#C10007] text-[13px] font-semibold cursor-pointer"
              >
                {isCompatible ? 'Không khôi phục' : 'Bỏ dữ liệu khôi phục cũ'}
              </button>
              <button
                type="button"
                onClick={onCloseKeepRecovery}
                className="w-full min-h-[38px] rounded-[10px] text-[#4A5565] hover:bg-[#F3F4F6] text-[13px] font-medium cursor-pointer"
              >
                Để sau (giữ bản khôi phục)
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// UNSAVED NEW WORKFLOW RECOVERY BANNER (AC-29 — Module List / Entry Screens)
// ============================================================================

export interface UnsavedWorkflowRecoveryBannerProps {
  checkpoint: DraftRecoveryCheckpoint;
  title?: string;
  subtitle?: string;
  onResume: () => void;
  onDiscard: () => void;
}

export const UnsavedWorkflowRecoveryBanner: React.FC<
  UnsavedWorkflowRecoveryBannerProps
> = ({
  checkpoint,
  title = 'Có dữ liệu thao tác chưa lưu',
  subtitle,
  onResume,
  onDiscard,
}) => {
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  return (
    <section
      role="region"
      aria-label="Khôi phục thao tác chưa lưu"
      data-ux-authority="HUMAN_BA_DRAFT_RECOVERY_V1.0"
      className="rounded-[12px] border border-[#93C5FD] bg-[#EFF6FF] p-[12px] space-y-[8px]"
    >
      <div className="flex items-start gap-[8px]">
        <HardDrive className="w-[16px] h-[16px] text-[#155DFC] shrink-0 mt-[2px]" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-[#1E3A8A]">{title}</p>
          <p className="text-[12px] text-[#1D4ED8] leading-[17px]">
            {subtitle ??
              `Đã lưu khôi phục trên thiết bị lúc ${formatClockTimeHHmmss(checkpoint.recoverySavedAt)} (chưa tạo phiếu tạm chính thức).`}
          </p>
        </div>
      </div>

      {confirmDiscard ? (
        <div className="flex items-center gap-[8px] pt-[2px]">
          <button
            type="button"
            onClick={() => {
              setConfirmDiscard(false);
              onDiscard();
            }}
            className="flex-1 min-h-[36px] px-[10px] rounded-[8px] bg-[#E7000B] text-white text-[12px] font-semibold cursor-pointer"
          >
            Xác nhận bỏ
          </button>
          <button
            type="button"
            onClick={() => setConfirmDiscard(false)}
            className="flex-1 min-h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[#364153] text-[12px] font-semibold cursor-pointer"
          >
            Giữ lại
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-[8px] pt-[2px]">
          <button
            type="button"
            onClick={onResume}
            className="flex-1 min-h-[36px] px-[10px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-[5px] cursor-pointer"
          >
            <RotateCcw className="w-[13px] h-[13px]" />
            Tiếp tục
          </button>
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            className="min-h-[36px] px-[10px] rounded-[8px] border border-[#BFDBFE] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#C10007] text-[#1E40AF] text-[12px] font-semibold cursor-pointer"
          >
            Bỏ dữ liệu khôi phục
          </button>
        </div>
      )}
    </section>
  );
};
