import { AlertTriangle, CheckCircle2, Lock, Trash2 } from 'lucide-react';
import React from 'react';
import {
  EpcCopyButton,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import { InvalidEpcStatusContextRow } from '../../../components/shared/InvalidEpcStatusContextRow';
import {
  BatchTagReceiptState,
  formatReceiptTransitionLabel,
  getBatchTagReceiptStateLabel,
} from '../../../domain/models/epcBatch';

interface EpcBatchCardCommonUxProps {
  sequenceLabel: string;
  onCopyFeedback?: (message: string, ok: boolean) => void;
}

export type EpcBatchTagCardProps =
  | (EpcBatchCardCommonUxProps & {
      variant: 'UNSCANNED';
      epcCode: string;
      receiptState: BatchTagReceiptState;
    })
  | (EpcBatchCardCommonUxProps & {
      variant: 'VALID_SCANNING';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
      selectable?: boolean;
      selected?: boolean;
      selectionDisabled?: boolean;
      lockedReason?: string;
      onToggleSelect?: () => void;
    })
  | (EpcBatchCardCommonUxProps & {
      variant: 'VALID_RECORDED';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
      selectable?: boolean;
      selected?: boolean;
      selectionDisabled?: boolean;
      lockedReason?: string;
      onToggleSelect?: () => void;
      onDelete?: () => void;
    })
  | (EpcBatchCardCommonUxProps & {
      variant: 'INVALID_SCANNING';
      epcCode: string;
      reason: string;
      currentStatusLabel?: string;
      currentContextLabel?: string | null;
      selectable?: boolean;
      selected?: boolean;
      onToggleSelect?: () => void;
      onDelete?: () => void;
    })
  | (EpcBatchCardCommonUxProps & {
      variant: 'INVALID_RECORDED';
      epcCode: string;
      reason: string;
      currentStatusLabel?: string;
      currentContextLabel?: string | null;
      selectable?: boolean;
      selected?: boolean;
      onToggleSelect?: () => void;
      onDelete: () => void;
    })
  | (EpcBatchCardCommonUxProps & {
      variant: 'COMPLETED_VALID';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
    });

/**
 * Individual EPC tag row cards matching Section XVI & XXXIX (14px radius, ~60-65px height).
 * Enhanced with:
 * - HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0: Sequence badge (#01, #02, ...) and Copy EPC icon on EVERY row.
 * - Phase 07 R2.5 (BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0): Optional selection checkboxes
 *   on eligible current-cycle VALID_SCANNING / VALID_RECORDED rows, disabled checkbox + lock reason
 *   for locked rows (historical cycle / P10-mapped / downstream consumed).
 * - COMPLETED_VALID remains strictly read-only with zero selection or delete controls.
 */
export const EpcBatchTagCard: React.FC<EpcBatchTagCardProps> = (props) => {
  if (props.variant === 'UNSCANNED') {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[12px] py-[12px] min-h-[62px] flex items-center justify-between gap-[8px]">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-[6px] min-w-0">
            <EpcSequenceBadge sequenceLabel={props.sequenceLabel} />
            <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
              {props.epcCode}
            </p>
          </div>
          <p className="mt-[2px] text-[12px] text-[#6A7282]">
            {getBatchTagReceiptStateLabel(props.receiptState)}
          </p>
        </div>
        <div className="flex items-center gap-[4px] shrink-0">
          <EpcCopyButton
            epcCode={props.epcCode}
            onCopied={props.onCopyFeedback}
          />
        </div>
      </div>
    );
  }

  if (props.variant === 'VALID_SCANNING') {
    const isLocked = Boolean(props.selectionDisabled);
    return (
      <div
        className={`bg-white border rounded-[14px] px-[12px] py-[12px] min-h-[62px] flex items-center justify-between gap-[8px] transition-colors ${
          props.selected
            ? 'border-[#155DFC] bg-[#F8FAFF]'
            : isLocked
              ? 'border-[#E5E7EB] bg-[#FAFAFA]'
              : 'border-[#E5E7EB]'
        }`}
      >
        <div className="min-w-0 flex-1 flex items-start gap-[6px]">
          {props.selectable && (
            <div className="shrink-0 -ml-[6px] -mt-[6px]">
              <EpcSelectionCheckbox
                checked={Boolean(props.selected) && !isLocked}
                disabled={isLocked}
                onChange={() => {
                  if (!isLocked && props.onToggleSelect) {
                    props.onToggleSelect();
                  }
                }}
                ariaLabel={
                  isLocked
                    ? `EPC ${props.epcCode} đã khóa, không thể chọn`
                    : `Chọn EPC hợp lệ ${props.epcCode}`
                }
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[6px] min-w-0">
              <EpcSequenceBadge
                sequenceLabel={props.sequenceLabel}
                tone="valid"
              />
              <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                {props.epcCode}
              </p>
            </div>
            <p className="mt-[2px] text-[12px] text-[#4A5565]">
              {getBatchTagReceiptStateLabel(props.previousReceiptState)}
            </p>
            {isLocked && props.lockedReason && (
              <p className="mt-[4px] inline-flex items-start gap-[4px] text-[11px] font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[6px] px-[6px] py-[3px] leading-[15px]">
                <Lock size={11} className="shrink-0 mt-[2px]" aria-hidden="true" />
                <span>{props.lockedReason}</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-[4px] shrink-0">
          <EpcCopyButton
            epcCode={props.epcCode}
            onCopied={props.onCopyFeedback}
          />
        </div>
      </div>
    );
  }

  if (props.variant === 'VALID_RECORDED') {
    const isLocked = Boolean(props.selectionDisabled);
    return (
      <div
        className={`bg-white border rounded-[14px] px-[12px] py-[12px] min-h-[64px] flex items-center justify-between gap-[8px] transition-colors ${
          props.selected
            ? 'border-[#155DFC] bg-[#F8FAFF]'
            : isLocked
              ? 'border-[#E5E7EB] bg-[#FAFAFA]'
              : 'border-[#E5E7EB]'
        }`}
      >
        <div className="min-w-0 flex-1 flex items-start gap-[6px]">
          {props.selectable && (
            <div className="shrink-0 -ml-[6px] -mt-[6px]">
              <EpcSelectionCheckbox
                checked={Boolean(props.selected) && !isLocked}
                disabled={isLocked}
                onChange={() => {
                  if (!isLocked && props.onToggleSelect) {
                    props.onToggleSelect();
                  }
                }}
                ariaLabel={
                  isLocked
                    ? `EPC ${props.epcCode} đã khóa, không thể chọn`
                    : `Chọn EPC hợp lệ ${props.epcCode}`
                }
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[6px] min-w-0">
              <EpcSequenceBadge
                sequenceLabel={props.sequenceLabel}
                tone="valid"
              />
              <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                {props.epcCode}
              </p>
            </div>
            <p className="mt-[2px] text-[12px] text-[#008236] font-medium">
              {formatReceiptTransitionLabel(props.previousReceiptState)}
            </p>
            {isLocked && props.lockedReason && (
              <p className="mt-[4px] inline-flex items-start gap-[4px] text-[11px] font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[6px] px-[6px] py-[3px] leading-[15px]">
                <Lock size={11} className="shrink-0 mt-[2px]" aria-hidden="true" />
                <span>{props.lockedReason}</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-[4px] shrink-0">
          <EpcCopyButton
            epcCode={props.epcCode}
            onCopied={props.onCopyFeedback}
          />
          {!isLocked && props.onDelete && (
            <button
              type="button"
              onClick={props.onDelete}
              aria-label={`Hủy xác nhận EPC hợp lệ ${props.epcCode}`}
              className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#D4183D] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] transition-colors cursor-pointer"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (props.variant === 'INVALID_SCANNING') {
    return (
      <div
        className={`bg-white border rounded-[14px] px-[12px] py-[12px] min-h-[64px] flex items-center justify-between gap-[8px] transition-colors ${
          props.selected
            ? 'border-[#155DFC] bg-[#F8FAFF]'
            : 'border-[#FECACA]'
        }`}
      >
        <div className="min-w-0 flex-1 flex items-start gap-[6px]">
          {props.selectable && props.onToggleSelect && (
            <div className="shrink-0 -ml-[6px] -mt-[6px]">
              <EpcSelectionCheckbox
                checked={Boolean(props.selected)}
                onChange={props.onToggleSelect}
                ariaLabel={`Chọn EPC lỗi ${props.epcCode}`}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[6px] min-w-0">
              <EpcSequenceBadge
                sequenceLabel={props.sequenceLabel}
                tone="danger"
              />
              <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                {props.epcCode}
              </p>
            </div>
            {props.currentStatusLabel && (
              <InvalidEpcStatusContextRow
                statusLabel={props.currentStatusLabel}
                contextLabel={props.currentContextLabel}
              />
            )}
            <p className="mt-[6px] text-[12px] font-medium text-[#C10007] flex items-start gap-[4px] break-words">
              <AlertTriangle
                size={14}
                className="shrink-0 mt-[1px]"
                aria-hidden="true"
              />
              <span>Lý do: {props.reason}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-[4px] shrink-0">
          <EpcCopyButton
            epcCode={props.epcCode}
            onCopied={props.onCopyFeedback}
          />
          {props.onDelete && (
            <button
              type="button"
              onClick={props.onDelete}
              aria-label={`Xóa kết quả lỗi của EPC ${props.epcCode}`}
              className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#D4183D] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] transition-colors cursor-pointer"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (props.variant === 'INVALID_RECORDED') {
    return (
      <div
        className={`bg-white border rounded-[14px] px-[12px] py-[12px] min-h-[64px] flex items-center justify-between gap-[8px] transition-colors ${
          props.selected
            ? 'border-[#155DFC] bg-[#F8FAFF]'
            : 'border-[#FECACA]'
        }`}
      >
        <div className="min-w-0 flex-1 flex items-start gap-[6px]">
          {props.selectable && props.onToggleSelect && (
            <div className="shrink-0 -ml-[6px] -mt-[6px]">
              <EpcSelectionCheckbox
                checked={Boolean(props.selected)}
                onChange={props.onToggleSelect}
                ariaLabel={`Chọn EPC lỗi ${props.epcCode}`}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[6px] min-w-0">
              <EpcSequenceBadge
                sequenceLabel={props.sequenceLabel}
                tone="danger"
              />
              <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                {props.epcCode}
              </p>
            </div>
            {props.currentStatusLabel && (
              <InvalidEpcStatusContextRow
                statusLabel={props.currentStatusLabel}
                contextLabel={props.currentContextLabel}
              />
            )}
            <p className="mt-[6px] text-[12px] font-medium text-[#C10007] flex items-start gap-[4px] break-words">
              <AlertTriangle
                size={14}
                className="shrink-0 mt-[1px]"
                aria-hidden="true"
              />
              <span>Lý do: {props.reason}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-[4px] shrink-0">
          <EpcCopyButton
            epcCode={props.epcCode}
            onCopied={props.onCopyFeedback}
          />
          <button
            type="button"
            onClick={props.onDelete}
            aria-label={`Xóa kết quả lỗi của EPC ${props.epcCode}`}
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#D4183D] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] transition-colors cursor-pointer"
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  // COMPLETED_VALID (Source 452:1625 / 1251:1411 — strictly read-only, no checkboxes or delete)
  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[12px] py-[12px] min-h-[64px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex items-center justify-between gap-[8px]">
      <div className="flex items-start gap-[8px] min-w-0 flex-1">
        <CheckCircle2
          size={18}
          className="text-[#00A63E] shrink-0 mt-[2px]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-[6px] min-w-0">
            <EpcSequenceBadge sequenceLabel={props.sequenceLabel} />
            <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
              {props.epcCode}
            </p>
          </div>
          <p className="mt-[2px] text-[12px] text-[#4A5565]">
            {formatReceiptTransitionLabel(props.previousReceiptState)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-[4px] shrink-0">
        <EpcCopyButton
          epcCode={props.epcCode}
          onCopied={props.onCopyFeedback}
        />
      </div>
    </div>
  );
};
