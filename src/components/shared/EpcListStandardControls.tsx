/**
 * Phase 07 R2.2 & R2.4 — Standardized Reusable EPC List UX Components
 * Source Authorities:
 * - HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 (R2.2)
 * - HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0 (R2.4)
 * - HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0 (R2.4)
 *
 * Components:
 * - useEpcSearchState: Shared hook managing PARTIAL manual search vs EXACT QR-assisted search.
 * - EpcListSearchBar: Unified EPC search bar with leading Search icon, trailing Clear (X),
 *   adjacent right-side QR Search button (Quét QR tìm EPC), and "Hiển thị X/Y EPC" caption.
 * - EpcSearchEmptyState: Distinct search empty state ("Không tìm thấy EPC phù hợp." + "Xóa tìm kiếm" +
 *   optional "Quét lại" + optional non-intrusive cross-tab hint).
 * - EpcSequenceBadge: Monospace tabular sequence label (#01, #02, ..., #100).
 * - EpcCopyButton: Accessible Copy button copying strictly raw EPC code with visual Check feedback.
 * - EpcSelectionCheckbox: 3-state (UNCHECKED / INDETERMINATE / CHECKED) mobile-friendly touch checkbox.
 * - EpcBulkSelectionBar: Contextual Select All + selected count (+ optional inline delete button when not hosted in GlobalFloatingActionMenu).
 * - EpcBulkDeleteConfirmationDialog: Standard confirmation dialog for bulk deleting invalid scan observations.
 * - EpcInlineFeedbackToast: Compact feedback toast for copy / bulk delete success or error.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  QrCode,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  copyRawEpcToClipboard,
  EpcSearchMatchMode,
  SelectAllCheckboxState,
} from '../../services/utils/epcListUtils';
import {
  EpcQrSearchCandidateInput,
  EpcQrSearchModal,
} from './EpcQrSearchModal';

export interface EpcFeedbackMessage {
  kind: 'success' | 'error';
  text: string;
}

export interface ShowEpcFeedbackFn {
  (kind: 'success' | 'error', text: string): void;
  (message: string, ok?: boolean): void;
}

export function useEpcFeedbackToast(durationMs = 2400) {
  const [feedback, setFeedback] = useState<EpcFeedbackMessage | null>(null);
  const timerRef = useRef<number | null>(null);

  const showFeedback = useCallback(
    ((arg1: string, arg2?: string | boolean) => {
      let kind: 'success' | 'error';
      let text: string;
      if (
        (arg1 === 'success' || arg1 === 'error') &&
        typeof arg2 === 'string'
      ) {
        kind = arg1;
        text = arg2;
      } else {
        text = arg1;
        kind = arg2 === false ? 'error' : 'success';
      }
      setFeedback({ kind, text });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setFeedback(null);
        timerRef.current = null;
      }, durationMs);
    }) as ShowEpcFeedbackFn,
    [durationMs]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    feedback,
    toast: feedback,
    showFeedback,
    clearFeedback: () => setFeedback(null),
  };
}

/**
 * Shared search hook supporting R2.2 PARTIAL manual typing and R2.4 EXACT QR-assisted search.
 * Manual edits always revert searchMode back to PARTIAL; QR scans switch to EXACT.
 */
export function useEpcSearchState(initialQuery = '') {
  const [searchQuery, setRawSearchQuery] = useState(initialQuery);
  const [searchMode, setSearchMode] = useState<EpcSearchMatchMode>('PARTIAL');
  const [qrOpenToken, setQrOpenToken] = useState(0);

  const setManualSearchQuery = useCallback((nextValue: string) => {
    setRawSearchQuery(nextValue);
    setSearchMode('PARTIAL');
  }, []);

  const applyQrSearchResult = useCallback((epcCode: string) => {
    setRawSearchQuery(epcCode);
    setSearchMode('EXACT');
  }, []);

  const clearSearch = useCallback(() => {
    setRawSearchQuery('');
    setSearchMode('PARTIAL');
  }, []);

  const requestOpenQrScanner = useCallback(() => {
    setQrOpenToken((t) => t + 1);
  }, []);

  return {
    searchQuery,
    searchMode,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    qrOpenToken,
    requestOpenQrScanner,
  };
}

export const EpcInlineFeedbackToast: React.FC<{
  feedback?: EpcFeedbackMessage | null;
  toast?: EpcFeedbackMessage | null;
}> = ({ feedback, toast }) => {
  const active = feedback ?? toast ?? null;
  if (!active) return null;
  const isError = active.kind === 'error';
  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[10px] border px-[12px] py-[8px] text-[12px] font-medium flex items-center gap-[8px] ${
        isError
          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
      }`}
    >
      <span>{active.text}</span>
    </div>
  );
};

export interface EpcListSearchBarProps {
  value: string;
  onChange: (nextValue: string) => void;
  totalCount: number;
  filteredCount?: number;
  visibleCount?: number;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** R2.4: Show right-side QR Search button (default true across all EPC lists). */
  enableQrSearch?: boolean;
  /** R2.4: Active match mode (PARTIAL for typing, EXACT for QR scan). */
  searchMode?: EpcSearchMatchMode;
  /** R2.4: Callback when a valid EPC QR is scanned (defaults to onChange if omitted). */
  onQrScanResult?: (epcCode: string) => void;
  /** R2.4: Optional current-list + sibling-tab EPCs for prototype QR simulation. */
  qrCandidates?: readonly EpcQrSearchCandidateInput[];
  /** R2.4: Context label displayed inside the QR search modal header. */
  qrContextLabel?: string;
  /** R2.4: Notify parent when QR modal opens/closes (e.g. to collapse/hide FAB). */
  onQrScannerOpenChange?: (open: boolean) => void;
  /** R2.4: Incrementing token to open QR scanner programmatically (e.g. from "Quét lại"). */
  openQrTrigger?: number;
  /** R2.6 (Góp ý #5): Compact Sort & Filter trigger button rendered right next to QR Search. */
  onOpenSortFilter?: () => void;
  /** R2.6: Number of active sort/filter criteria (shows compact badge on Filter button). */
  activeSortFilterCount?: number;
  /** R2.6: Short summary label of active sort/filter (e.g. "Quét gần nhất"). */
  sortFilterActiveLabel?: string | null;
  /** R2.6: Quick reset callback for active sort/filter (leaves search intact). */
  onResetSortFilter?: () => void;
}

export const EpcListSearchBar: React.FC<EpcListSearchBarProps> = ({
  value,
  onChange,
  totalCount,
  filteredCount,
  visibleCount,
  placeholder = 'Tìm kiếm EPC...',
  ariaLabel = 'Tìm kiếm EPC',
  className = '',
  enableQrSearch = true,
  searchMode = 'PARTIAL',
  onQrScanResult,
  qrCandidates,
  qrContextLabel,
  onQrScannerOpenChange,
  openQrTrigger = 0,
  onOpenSortFilter,
  activeSortFilterCount = 0,
  sortFilterActiveLabel = null,
  onResetSortFilter,
}) => {
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const lastTriggerRef = useRef(openQrTrigger);

  useEffect(() => {
    if (openQrTrigger > lastTriggerRef.current && enableQrSearch) {
      setQrModalOpen(true);
      onQrScannerOpenChange?.(true);
    }
    lastTriggerRef.current = openQrTrigger;
  }, [openQrTrigger, enableQrSearch, onQrScannerOpenChange]);

  const openQrModal = () => {
    setQrModalOpen(true);
    onQrScannerOpenChange?.(true);
  };

  const closeQrModal = () => {
    setQrModalOpen(false);
    onQrScannerOpenChange?.(false);
  };

  const handleValidQrScanned = (epcCode: string) => {
    if (onQrScanResult) {
      onQrScanResult(epcCode);
    } else {
      onChange(epcCode);
    }
  };

  const hasQuery = value.trim().length > 0;
  const shownCount = filteredCount ?? visibleCount ?? totalCount;

  return (
    <div
      className={`space-y-[4px] w-full min-w-0 ${className}`}
      data-ux-authority="HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0"
    >
      <div className="flex items-center gap-[8px] w-full min-w-0">
        <div className="relative flex items-center flex-1 min-w-0">
          <Search
            className="w-[16px] h-[16px] text-[#6B7280] absolute left-[12px] pointer-events-none shrink-0"
            aria-hidden="true"
          />
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className="w-full min-w-0 h-[40px] pl-[36px] pr-[38px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] text-[#101828] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#004AAD] focus:ring-2 focus:ring-[#004AAD]/15 transition-colors"
          />
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Xóa từ khóa tìm kiếm EPC"
              className="absolute right-[2px] w-[36px] h-[36px] flex items-center justify-center rounded-[8px] text-[#6B7280] hover:text-[#101828] active:bg-[#F3F4F6] cursor-pointer"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          )}
        </div>

        {enableQrSearch && (
          <button
            type="button"
            onClick={openQrModal}
            aria-label="Quét QR tìm EPC"
            title="Quét QR tìm EPC"
            className="w-[40px] h-[40px] rounded-[10px] border border-[#155DFC] bg-[#EFF6FF] hover:bg-[#DBEAFE] active:bg-[#BFDBFE] text-[#155DFC] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <QrCode className="w-[19px] h-[19px]" strokeWidth={2} />
          </button>
        )}

        {onOpenSortFilter && (
          <button
            type="button"
            onClick={onOpenSortFilter}
            aria-label="Sắp xếp và lọc EPC"
            title="Sắp xếp & Bộ lọc"
            className={`relative w-[40px] h-[40px] rounded-[10px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              activeSortFilterCount > 0
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DB] bg-white text-[#4A5565] hover:bg-[#F9FAFB]'
            }`}
          >
            <SlidersHorizontal className="w-[17px] h-[17px]" />
            {activeSortFilterCount > 0 && (
              <span className="absolute -top-[5px] -right-[5px] min-w-[18px] h-[18px] px-[4px] rounded-full bg-[#155DFC] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {activeSortFilterCount}
              </span>
            )}
          </button>
        )}
      </div>

      {(hasQuery || activeSortFilterCount > 0) && (
        <div className="flex items-center justify-between gap-[8px] px-[2px] flex-wrap">
          <p className="text-[11px] font-medium text-[#4A5565] tabular-nums">
            Hiển thị {shownCount}/{totalCount} EPC
            {sortFilterActiveLabel ? ` · ${sortFilterActiveLabel}` : ''}
          </p>
          <div className="flex items-center gap-[8px]">
            {hasQuery && searchMode === 'EXACT' && (
              <span className="inline-flex items-center gap-[4px] px-[6px] py-[1px] rounded-[6px] bg-[#EFF6FF] border border-[#BFDBFE] text-[#155DFC] text-[10px] font-semibold">
                <QrCode className="w-[10px] h-[10px]" />
                Khớp chính xác QR
              </span>
            )}
            {activeSortFilterCount > 0 && onResetSortFilter && (
              <button
                type="button"
                onClick={onResetSortFilter}
                className="text-[11px] font-semibold text-[#155DFC] hover:underline cursor-pointer"
              >
                Đặt lại lọc
              </button>
            )}
          </div>
        </div>
      )}

      {enableQrSearch && (
        <EpcQrSearchModal
          open={qrModalOpen}
          onClose={closeQrModal}
          onValidEpcScanned={handleValidQrScanned}
          candidates={qrCandidates}
          contextLabel={qrContextLabel}
        />
      )}
    </div>
  );
};

export interface EpcSearchEmptyStateProps {
  onClearSearch: () => void;
  /** R2.4: Optional button to immediately re-open QR search scanner. */
  onRescanQr?: () => void;
  /** R2.4: Optional active tab label for cross-tab hint messaging. */
  activeTabLabel?: string;
  /** R2.4: Non-intrusive sibling-tab hint (switches ONLY when user taps button). */
  siblingTabHint?: {
    tabLabel: string;
    matchCount?: number;
    onSwitchTab: () => void;
  } | null;
  className?: string;
}

export const EpcSearchEmptyState: React.FC<EpcSearchEmptyStateProps> = ({
  onClearSearch,
  onRescanQr,
  activeTabLabel,
  siblingTabHint,
  className = '',
}) => (
  <div
    className={`rounded-[12px] border border-[#E5E7EB] bg-white px-[16px] py-[20px] text-center space-y-[10px] ${className}`}
  >
    <p className="text-[13px] font-semibold text-[#101828]">
      Không tìm thấy EPC phù hợp.
    </p>
    {siblingTabHint && (
      <p className="text-[12px] text-[#4A5565] leading-[17px]">
        Không tìm thấy EPC trong danh sách{' '}
        <span className="font-semibold text-[#101828]">
          {activeTabLabel ?? 'hiện tại'}
        </span>
        . EPC này có trong danh sách{' '}
        <span className="font-semibold text-[#155DFC]">
          {siblingTabHint.tabLabel}
        </span>
        .
      </p>
    )}
    <div className="flex flex-wrap items-center justify-center gap-[8px]">
      <button
        type="button"
        onClick={onClearSearch}
        className="inline-flex items-center justify-center h-[36px] px-[14px] rounded-[8px] border border-[#D1D5DB] bg-[#F9FAFB] text-[12px] font-semibold text-[#004AAD] active:bg-[#EFF6FF] cursor-pointer"
      >
        Xóa tìm kiếm
      </button>
      {onRescanQr && (
        <button
          type="button"
          onClick={onRescanQr}
          className="inline-flex items-center justify-center gap-[6px] h-[36px] px-[14px] rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] text-[12px] font-semibold text-[#155DFC] active:bg-[#DBEAFE] cursor-pointer"
        >
          <QrCode className="w-[14px] h-[14px]" />
          <span>Quét lại</span>
        </button>
      )}
      {siblingTabHint && (
        <button
          type="button"
          onClick={siblingTabHint.onSwitchTab}
          className="inline-flex items-center justify-center h-[36px] px-[14px] rounded-[8px] bg-[#155DFC] text-[12px] font-semibold text-white active:bg-[#1447E6] cursor-pointer"
        >
          Xem tab {siblingTabHint.tabLabel}
        </button>
      )}
    </div>
  </div>
);

export const EpcSequenceBadge: React.FC<{
  label?: string;
  sequenceLabel?: string;
  tone?: 'neutral' | 'valid' | 'invalid' | string;
  className?: string;
}> = ({ label, sequenceLabel, tone = 'neutral', className = '' }) => {
  const display = label ?? sequenceLabel ?? '';
  const toneClasses =
    tone === 'invalid'
      ? 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
      : tone === 'valid'
        ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
        : 'text-[#4A5565] bg-[#F3F4F6] border-[#E5E7EB]';

  return (
    <span
      className={`inline-flex items-center justify-center font-mono tabular-nums text-[11px] font-semibold border rounded-[6px] px-[6px] py-[2px] leading-none shrink-0 select-none ${toneClasses} ${className}`}
    >
      {display}
    </span>
  );
};

export interface EpcCopyButtonProps {
  epcCode: string;
  onCopyFeedback?: (kind: 'success' | 'error', message: string) => void;
  onCopied?: ShowEpcFeedbackFn | ((message: string, ok: boolean) => void);
  className?: string;
}

export const EpcCopyButton: React.FC<EpcCopyButtonProps> = ({
  epcCode,
  onCopyFeedback,
  onCopied,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const res = await copyRawEpcToClipboard(epcCode);
    if (res.success) {
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
      onCopyFeedback?.('success', res.message);
      if (onCopied) {
        (onCopied as (message: string, ok: boolean) => void)(res.message, true);
      }
    } else {
      setCopied(false);
      onCopyFeedback?.('error', res.message);
      if (onCopied) {
        (onCopied as (message: string, ok: boolean) => void)(
          res.message,
          false
        );
      }
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Sao chép mã EPC"
      title="Sao chép mã EPC"
      className={`w-[36px] h-[36px] flex items-center justify-center rounded-[8px] border transition-colors shrink-0 cursor-pointer ${
        copied
          ? 'border-[#86EFAC] bg-[#F0FDF4] text-[#15803D]'
          : 'border-[#E5E7EB] bg-white text-[#4A5565] hover:bg-[#F3F4F6] active:bg-[#E5E7EB]'
      } ${className}`}
    >
      {copied ? (
        <Check className="w-[15px] h-[15px]" />
      ) : (
        <Copy className="w-[15px] h-[15px]" />
      )}
    </button>
  );
};

export interface EpcSelectionCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

export const EpcSelectionCheckbox: React.FC<EpcSelectionCheckboxProps> = ({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel,
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <label
      onClick={(e) => e.stopPropagation()}
      className={`w-[36px] h-[36px] -ml-[6px] flex items-center justify-center rounded-[8px] shrink-0 ${
        disabled
          ? 'opacity-50 cursor-not-allowed'
          : 'cursor-pointer active:bg-[#F3F4F6]'
      }`}
    >
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={ariaLabel}
        className="w-[18px] h-[18px] rounded-[4px] border-[#9CA3AF] accent-[#004AAD] cursor-pointer"
      />
    </label>
  );
};

export interface EpcBulkSelectionBarProps {
  visibleCount: number;
  selectedCount: number;
  selectAllState: SelectAllCheckboxState;
  onToggleSelectAll: () => void;
  onRequestBulkDelete?: () => void;
  onDeleteSelected?: () => void;
  /** R2.4: Hide inline delete button when Bulk Delete is consolidated into GlobalFloatingActionMenu. */
  hideInlineDeleteButton?: boolean;
  /** R2.5: Distinguishes invalid EPC deletion from valid EPC bulk removal wording. */
  variant?: 'invalid' | 'valid';
  /** R2.5: Optional count of locked/ineligible visible items (e.g., P8/P9 historical or mapped EPCs). */
  lockedCount?: number;
  disabled?: boolean;
  className?: string;
}

export const EpcBulkSelectionBar: React.FC<EpcBulkSelectionBarProps> = ({
  visibleCount,
  selectedCount,
  selectAllState,
  onToggleSelectAll,
  onRequestBulkDelete,
  onDeleteSelected,
  hideInlineDeleteButton = false,
  variant = 'invalid',
  lockedCount = 0,
  disabled = false,
  className = '',
}) => {
  if (visibleCount === 0 && lockedCount === 0) return null;
  const handleDeleteClick = onRequestBulkDelete ?? onDeleteSelected;
  const isSelectAllDisabled = disabled || visibleCount === 0;

  return (
    <div
      className={`rounded-[10px] border border-[#E5E7EB] bg-white px-[12px] py-[8px] flex flex-wrap items-center justify-between gap-[8px] ${className}`}
    >
      <div className="flex items-center gap-[6px] min-w-0">
        <EpcSelectionCheckbox
          checked={selectAllState === 'CHECKED'}
          indeterminate={selectAllState === 'INDETERMINATE'}
          onChange={onToggleSelectAll}
          disabled={isSelectAllDisabled}
          ariaLabel={`Chọn tất cả (${visibleCount})`}
        />
        <div className="min-w-0">
          <button
            type="button"
            onClick={onToggleSelectAll}
            disabled={isSelectAllDisabled}
            className="text-[12px] font-semibold text-[#101828] leading-[16px] text-left cursor-pointer disabled:opacity-50"
          >
            Chọn tất cả ({visibleCount})
          </button>
          <p className="text-[11px] font-medium text-[#4A5565] tabular-nums leading-[14px]">
            Đã chọn: {selectedCount} EPC
            {lockedCount > 0 ? ` · ${lockedCount} bị khóa` : ''}
          </p>
        </div>
      </div>

      {!hideInlineDeleteButton ? (
        <button
          type="button"
          disabled={disabled || selectedCount === 0}
          onClick={handleDeleteClick}
          className={`h-[36px] px-[12px] rounded-[8px] text-[12px] font-semibold inline-flex items-center gap-[6px] shrink-0 whitespace-nowrap transition-colors ${
            disabled || selectedCount === 0
              ? 'bg-[#F3F4F6] text-[#9CA3AF] border border-[#E5E7EB] cursor-not-allowed'
              : 'bg-[#DC2626] text-white active:bg-[#B91C1C] cursor-pointer shadow-xs'
          }`}
        >
          <Trash2 className="w-[14px] h-[14px] shrink-0" />
          <span>Xóa đã chọn ({selectedCount})</span>
        </button>
      ) : (
        <span className="text-[11px] font-medium text-[#6B7280] shrink-0">
          {selectedCount > 0
            ? 'Mở nút Thao tác (⋯) để xóa'
            : variant === 'valid'
              ? 'Chọn EPC hợp lệ để xóa hàng loạt'
              : 'Chọn EPC để xóa hàng loạt'}
        </span>
      )}
    </div>
  );
};

export interface EpcBulkDeleteConfirmationDialogProps {
  open: boolean;
  selectedCount: number;
  onCancel: () => void;
  onConfirm: () => void;
  isSubmitting?: boolean;
}

export const EpcBulkDeleteConfirmationDialog: React.FC<
  EpcBulkDeleteConfirmationDialogProps
> = ({ open, selectedCount, onCancel, onConfirm, isSubmitting = false }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="epc-bulk-delete-title"
    >
      <div className="w-full max-w-[340px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        <h3
          id="epc-bulk-delete-title"
          className="text-[16px] font-bold text-[#101828] leading-[22px]"
        >
          Xác nhận xóa EPC lỗi
        </h3>
        <div className="space-y-[8px] text-[13px] text-[#364153] leading-[19px]">
          <p>
            Bạn có chắc muốn xóa{' '}
            <strong className="font-bold text-[#101828] tabular-nums">
              {selectedCount}
            </strong>{' '}
            EPC không hợp lệ khỏi danh sách hiện tại?
          </p>
          <p className="text-[12px] text-[#6B7280]">
            Việc này chỉ loại bỏ kết quả quét lỗi, không xóa mã EPC khỏi hệ
            thống.
          </p>
        </div>
        <div className="flex items-center gap-[10px] pt-[4px]">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="flex-1 h-[42px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#364153] active:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="flex-1 h-[42px] rounded-[10px] bg-[#DC2626] text-white text-[13px] font-semibold active:bg-[#B91C1C] cursor-pointer disabled:opacity-50"
          >
            Xác nhận xóa
          </button>
        </div>
      </div>
    </div>
  );
};

export interface EpcValidBulkRemoveConfirmationDialogProps {
  open: boolean;
  selectedCount: number;
  title?: string;
  bodyText?: string;
  subNote?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  isSubmitting?: boolean;
}

export const EpcValidBulkRemoveConfirmationDialog: React.FC<
  EpcValidBulkRemoveConfirmationDialogProps
> = ({
  open,
  selectedCount,
  title = 'Xác nhận xóa EPC hợp lệ',
  bodyText,
  subNote = 'Chỉ loại bỏ EPC khỏi danh sách kết quả làm việc hiện tại. Không xóa dữ liệu gốc EPC Master, chứng từ nguồn hay lịch sử hệ thống.',
  confirmLabel = 'Xác nhận xóa',
  onCancel,
  onConfirm,
  isSubmitting = false,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="epc-valid-bulk-remove-title"
      data-ux-authority="HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0"
    >
      <div className="w-full max-w-[350px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        <h3
          id="epc-valid-bulk-remove-title"
          className="text-[16px] font-bold text-[#101828] leading-[22px]"
        >
          {title}
        </h3>
        <div className="space-y-[8px] text-[13px] text-[#364153] leading-[19px]">
          <p>
            {bodyText ?? (
              <>
                Bạn có chắc muốn xóa{' '}
                <strong className="font-bold text-[#101828] tabular-nums">
                  {selectedCount}
                </strong>{' '}
                EPC hợp lệ khỏi danh sách hiện tại?
              </>
            )}
          </p>
          <p className="text-[12px] text-[#6B7280]">{subNote}</p>
        </div>
        <div className="flex items-center gap-[10px] pt-[4px]">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="flex-1 h-[42px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#364153] active:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="flex-1 h-[42px] rounded-[10px] bg-[#DC2626] text-white text-[13px] font-semibold active:bg-[#B91C1C] cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface DraftCancellationConfirmationDialogProps {
  open: boolean;
  documentCode: string;
  documentLabel: string;
  impactDescription: string;
  onCancel: () => void;
  onConfirm: () => void;
  isSubmitting?: boolean;
}

export const DraftCancellationConfirmationDialog: React.FC<
  DraftCancellationConfirmationDialogProps
> = ({
  open,
  documentCode,
  documentLabel,
  impactDescription,
  onCancel,
  onConfirm,
  isSubmitting = false,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="draft-cancel-dialog-title"
      data-ux-authority="HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0"
    >
      <div className="w-full max-w-[350px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        <h3
          id="draft-cancel-dialog-title"
          className="text-[16px] font-bold text-[#DC2626] leading-[22px]"
        >
          Xác nhận hủy phiếu
        </h3>
        <div className="space-y-[8px] text-[13px] text-[#364153] leading-[19px]">
          <p>
            Bạn có chắc muốn hủy {documentLabel}{' '}
            <strong className="font-bold text-[#101828]">{documentCode}</strong>
            ?
          </p>
          <p className="text-[12px] text-[#4A5565]">{impactDescription}</p>
          <p className="text-[12px] text-[#6B7280]">
            Phiếu sẽ chuyển sang trạng thái <strong>Đã hủy</strong> (chỉ đọc),
            đóng băng toàn bộ dữ liệu hiện có để tra cứu lịch sử và không thể mở
            lại.
          </p>
        </div>
        <div className="flex items-center gap-[10px] pt-[4px]">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="flex-1 h-[42px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#364153] active:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
          >
            Quay lại
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="flex-1 h-[42px] rounded-[10px] bg-[#DC2626] text-white text-[13px] font-semibold active:bg-[#B91C1C] cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? 'Đang hủy...' : 'Xác nhận hủy phiếu'}
          </button>
        </div>
      </div>
    </div>
  );
};
