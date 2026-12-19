/**
 * Phase 08 — Refinement #09 (REQ-01): Shared "Về danh sách" FAB Item & Exit Guard Dialog
 *
 * Provides:
 * - `createReturnToListFabAction`: standardized neutral/secondary List-icon FAB item placed
 *   at the bottom navigation group of `GlobalFloatingActionMenu`.
 * - `ReturnToListGuardDialog`: handles Case A/C (unsaved changes with Intent B "Lưu tạm & Về danh sách"
 *   or discard), Case B (clean persisted draft reminder — never falsely claiming unsaved changes),
 *   and Case G (active scanner unrecorded EPC exit guard).
 */

import { AlertTriangle, Info, List, Save } from 'lucide-react';
import React from 'react';
import { GlobalFloatingActionItem } from './GlobalFloatingActionMenu';
import {
  ReturnToListDecisionMode,
  ReturnToListGuardDecisionKind,
} from '../../services/navigation/returnToListPolicy';

export interface ReturnToListFabActionOptions {
  id?: string;
  label?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function createReturnToListFabAction(
  onClick: () => void,
  options?: ReturnToListFabActionOptions
): GlobalFloatingActionItem {
  return {
    id: options?.id ?? 'global-return-to-list',
    label: options?.label ?? 'Về danh sách',
    tone: 'neutral',
    icon: <List size={17} aria-hidden="true" />,
    disabled: options?.disabled,
    disabledReason: options?.disabledReason,
    onClick,
  };
}

export interface ReturnToListGuardDialogProps {
  open?: boolean;
  kind?: Exclude<ReturnToListGuardDecisionKind, 'DIRECT_NAVIGATE'> | null;
  mode?: ReturnToListDecisionMode | null;
  canSaveDraft?: boolean;
  documentCode?: string | null;
  customTitle?: string;
  titleOverride?: string;
  customDescription?: string;
  descriptionOverride?: string;
  saveAndReturnLabel?: string;
  discardAndReturnLabel?: string;
  stayLabel?: string;
  confirmCleanDraftLabel?: string;
  saveError?: string | null;
  isSaving?: boolean;
  onStay: () => void;
  onSaveAndReturn?: () => void;
  onDiscardAndReturn?: () => void;
  onConfirmReturn?: () => void;
  onConfirmCleanDraftReturn?: () => void;
}

export const ReturnToListGuardDialog: React.FC<ReturnToListGuardDialogProps> = ({
  open,
  kind,
  mode,
  canSaveDraft = false,
  documentCode,
  customTitle,
  titleOverride,
  customDescription,
  descriptionOverride,
  saveAndReturnLabel = 'Lưu tạm & Về danh sách',
  discardAndReturnLabel,
  stayLabel = 'Ở lại',
  confirmCleanDraftLabel = 'Về danh sách',
  saveError,
  isSaving = false,
  onStay,
  onSaveAndReturn,
  onDiscardAndReturn,
  onConfirmReturn,
  onConfirmCleanDraftReturn,
}) => {
  const resolvedKind: Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null = kind ?? (mode && mode !== 'DIRECT' ? mode : null);
  const isOpen = open !== undefined ? open : Boolean(resolvedKind);
  const resolvedTitleOverride = customTitle ?? titleOverride;
  const resolvedDescOverride = customDescription ?? descriptionOverride;
  const handleDiscard = onDiscardAndReturn ?? onConfirmReturn ?? onStay;
  const handleCleanConfirm =
    onConfirmCleanDraftReturn ?? onConfirmReturn ?? onDiscardAndReturn ?? onStay;

  if (!isOpen || !resolvedKind) return null;

  // Case B — Clean Persisted Draft (NEVER falsely claim unsaved changes)
  if (resolvedKind === 'PROMPT_CLEAN_DRAFT') {
    const title = resolvedTitleOverride ?? 'Về danh sách?';
    const description =
      resolvedDescOverride ??
      'Phiếu này đang ở trạng thái Tạm và chưa được hoàn thành. Bạn có thể tiếp tục thao tác sau từ danh sách.';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="r09-clean-draft-title"
        className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-[20px]"
      >
        <div className="w-full max-w-[360px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
          <div className="flex items-start gap-[10px]">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center shrink-0">
              <Info size={19} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="r09-clean-draft-title"
                className="text-[16px] font-semibold leading-[22px] text-[#101828]"
              >
                {title}
              </h2>
              {documentCode && (
                <p className="text-[12px] font-medium text-[#6A7282] mt-[2px]">
                  {documentCode}
                </p>
              )}
            </div>
          </div>

          <p className="text-[13.5px] leading-[20px] text-[#4A5565]">
            {description}
          </p>

          <div className="flex flex-col gap-[8px] pt-[4px]">
            <button
              type="button"
              onClick={handleCleanConfirm}
              className="w-full min-h-[44px] px-[14px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
            >
              {confirmCleanDraftLabel}
            </button>
            <button
              type="button"
              onClick={onStay}
              className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-medium transition-colors cursor-pointer"
            >
              {stayLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case G — Active Scanner Exit Guard
  if (resolvedKind === 'PROMPT_SCANNER_EXIT') {
    const title = resolvedTitleOverride ?? 'Hủy quét?';
    const description =
      resolvedDescOverride ??
      'Tất cả EPC vừa quét chưa được ghi nhận sẽ bị bỏ qua. Bạn có chắc muốn về danh sách không?';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="r09-scanner-exit-title"
        className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-[20px]"
      >
        <div className="w-full max-w-[360px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
          <div className="flex items-start gap-[10px]">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#FEF2F2] text-[#E7000B] flex items-center justify-center shrink-0">
              <AlertTriangle size={19} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="r09-scanner-exit-title"
                className="text-[16px] font-semibold leading-[22px] text-[#101828]"
              >
                {title}
              </h2>
            </div>
          </div>

          <p className="text-[13.5px] leading-[20px] text-[#4A5565]">
            {description}
          </p>

          <div className="flex flex-col gap-[8px] pt-[4px]">
            <button
              type="button"
              onClick={handleDiscard}
              className="w-full min-h-[44px] px-[14px] rounded-[10px] bg-[#E7000B] hover:bg-[#C10007] text-white text-[14px] font-semibold transition-colors cursor-pointer"
            >
              {discardAndReturnLabel ?? 'Hủy quét & Về danh sách'}
            </button>
            <button
              type="button"
              onClick={onStay}
              className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-medium transition-colors cursor-pointer"
            >
              {stayLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case A / Case C — Unsaved Working Changes
  const showSaveAction = Boolean(canSaveDraft && onSaveAndReturn);
  const title =
    resolvedTitleOverride ??
    (showSaveAction ? 'Lưu thay đổi?' : 'Rời khỏi phiên làm việc?');
  const description =
    resolvedDescOverride ??
    (showSaveAction
      ? 'Bạn có thay đổi chưa được lưu. Bạn muốn lưu tạm trước khi về danh sách hay bỏ qua các thay đổi này?'
      : 'Phiên làm việc hiện tại chưa được hoàn thành. Nếu về danh sách ngay bây giờ, dữ liệu tạm chưa xác nhận sẽ bị bỏ qua.');
  const resolvedDiscardLabel =
    discardAndReturnLabel ??
    (showSaveAction ? 'Bỏ thay đổi & Về danh sách' : 'Rời đi & Về danh sách');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="r09-unsaved-return-title"
      className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-[20px]"
    >
      <div className="w-full max-w-[360px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        <div className="flex items-start gap-[10px]">
          <div className="w-[36px] h-[36px] rounded-[10px] bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
            <AlertTriangle size={19} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="r09-unsaved-return-title"
              className="text-[16px] font-semibold leading-[22px] text-[#101828]"
            >
              {title}
            </h2>
            {documentCode && (
              <p className="text-[12px] font-medium text-[#6A7282] mt-[2px]">
                {documentCode}
              </p>
            )}
          </div>
        </div>

        <p className="text-[13.5px] leading-[20px] text-[#4A5565]">
          {description}
        </p>

        {saveError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[9px] text-[12.5px] leading-[18px] text-[#C10007]"
          >
            {saveError}
          </div>
        )}

        <div className="flex flex-col gap-[8px] pt-[4px]">
          {showSaveAction && (
            <button
              type="button"
              disabled={isSaving}
              onClick={onSaveAndReturn}
              className="w-full min-h-[44px] px-[14px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] disabled:opacity-60 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Save size={16} aria-hidden="true" />
              <span>{isSaving ? 'Đang lưu tạm...' : saveAndReturnLabel}</span>
            </button>
          )}
          <button
            type="button"
            disabled={isSaving}
            onClick={onStay}
            className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] disabled:opacity-60 text-[#364153] text-[14px] font-medium transition-colors cursor-pointer"
          >
            {stayLabel}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleDiscard}
            className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] hover:bg-[#FEE2E2] disabled:opacity-60 text-[#E7000B] text-[14px] font-semibold transition-colors cursor-pointer"
          >
            {resolvedDiscardLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
