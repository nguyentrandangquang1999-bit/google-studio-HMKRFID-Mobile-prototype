/**
 * Phase 07 R2.7 — Unified Raw Scanning UI & Single/Bulk Removal Component
 * Source Authorities:
 * - HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0 (Góp ý #9.1)
 * - HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0 (Góp ý #9.2)
 * - PROTOTYPE_INTEGRITY_POLICY (Active-scan pause, Removed EPC suppression, Deliberate re-scan)
 *
 * Master Visual Reference: P3 — LocationRfidScannerScreen
 * - Single unified Raw EPC List (NO Result Tabs on Scanning Screens).
 * - Standardized Scanner Status Indicator (`Sẵn sàng quét` / `Đang quét` / `Đã tạm dừng`).
 * - Large live counter (`{N} EPC đã quét`) + Direct scanner trigger CTA.
 * - Search + Read-Only QR Search + Sort & Filter + Select All + Copy + Single Trash.
 * - Active scanner auto-pauses when opening Single or Bulk Remove confirmation and
 *   stays PAUSED after Confirm or Cancel so user explicitly resumes.
 * - Deliberate Re-Scan button ("Cho phép quét lại EPC đã loại bỏ") whenever EPCs are suppressed.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  Radio,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { ScanSessionState } from '../../services/scanner/scannerContracts';
import {
  freezeSelectionForRemoval,
  getCanonicalScannerStatusMeta,
  RAW_SCAN_DEFAULT_SKU_FALLBACK,
  RawScanObservation,
} from '../../services/scanner/rawScanSessionUtils';
import {
  computeSelectAllState,
  EpcSearchMatchMode,
  toggleSelectAllVisibleIds,
} from '../../services/utils/epcListUtils';
import {
  countActiveEpcSortAndFilters,
  EMPTY_EPC_FILTERS,
  EpcFilterCriteria,
  EpcSortableDescriptor,
  EpcSortKey,
  getAvailableEpcFilterGroups,
  getAvailableEpcSortOptions,
  processEpcListPresentation,
} from '../../services/utils/epcSortFilterUtils';
import {
  EpcBulkSelectionBar,
  EpcCopyButton,
  EpcFeedbackMessage,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
  EpcValidBulkRemoveConfirmationDialog,
  ShowEpcFeedbackFn,
} from './EpcListStandardControls';
import {
  EpcSortFilterSheet,
  formatActiveEpcSortLabel,
} from './EpcSortFilterControls';

// ============================================================================
// 1. CANONICAL SCANNER STATUS & COUNTER CARD (P3 MASTER REFERENCE)
// ============================================================================

export interface RawScannerStatusCardProps {
  scanState: ScanSessionState;
  scannedCount: number;
  counterLabel?: string;
  onPrimaryScanToggle: () => void;
  primaryButtonDisabled?: boolean;
  /** Optional secondary line (e.g. P8/P9 cumulative batch progress vs session count) */
  secondaryCaption?: string | null;
  /** Optional extra badge/metric shown right below counter */
  extraStatusPill?: React.ReactNode;
  /** Optional helper text inside card (e.g. pause error banner) */
  alertBanner?: React.ReactNode;
  /** Optional hide primary button (e.g. QR camera viewfinder has its own trigger) */
  hidePrimaryButton?: boolean;
}

export const RawScannerStatusCard: React.FC<RawScannerStatusCardProps> = ({
  scanState,
  scannedCount,
  counterLabel = 'EPC đã quét',
  onPrimaryScanToggle,
  primaryButtonDisabled = false,
  secondaryCaption,
  extraStatusPill,
  alertBanner,
  hidePrimaryButton = false,
}) => {
  const statusMeta = getCanonicalScannerStatusMeta(scanState);

  return (
    <div
      className="bg-white border border-[#E5E7EB] rounded-[12px] p-[16px] shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-[12px]"
      data-ux-authority="HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0"
    >
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] font-medium text-[#4A5565]">
          Trạng thái quét
        </span>
        <span
          className={`inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-full text-[12px] font-medium shrink-0 ${statusMeta.badgeClass}`}
        >
          <span className={`w-[8px] h-[8px] rounded-full ${statusMeta.dotColorClass}`} />
          {statusMeta.statusLabel}
        </span>
      </div>

      <div className="text-center py-[6px]">
        <div className="text-[36px] font-bold text-[#101828] leading-[40px] tabular-nums">
          {scannedCount}
        </div>
        <div className="text-[13px] text-[#6A7282] mt-[4px]">{counterLabel}</div>
        {secondaryCaption && (
          <p className="text-[11px] font-medium text-[#4A5565] mt-[4px]">
            {secondaryCaption}
          </p>
        )}
        {extraStatusPill && <div className="mt-[6px]">{extraStatusPill}</div>}
      </div>

      {alertBanner}

      {!hidePrimaryButton && (
        <button
          type="button"
          onClick={onPrimaryScanToggle}
          disabled={primaryButtonDisabled}
          className={`w-full h-[48px] rounded-[10px] font-medium text-[15px] flex items-center justify-center gap-[8px] transition-colors cursor-pointer disabled:opacity-50 ${
            statusMeta.isScanning
              ? 'bg-[#E7000B] hover:bg-[#C10007] text-white'
              : 'bg-[#004AAD] hover:bg-[#003A8C] text-white'
          }`}
        >
          {statusMeta.isScanning ? (
            <>
              <Square className="w-[16px] h-[16px] fill-current" />
              {statusMeta.buttonLabel}
            </>
          ) : (
            <>
              <Radio className="w-[18px] h-[18px]" />
              {statusMeta.buttonLabel}
            </>
          )}
        </button>
      )}
    </div>
  );
};

// ============================================================================
// 2. SINGLE REMOVE CONFIRMATION DIALOG (R2.7 GÓP Ý #9.2)
// ============================================================================

export interface RawScanSingleRemoveDialogProps {
  open: boolean;
  title: string;
  body: string;
  subNote?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  isSubmitting?: boolean;
}

export const RawScanSingleRemoveDialog: React.FC<
  RawScanSingleRemoveDialogProps
> = ({
  open,
  title,
  body,
  subNote,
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
      aria-labelledby="raw-scan-single-remove-title"
      data-ux-authority="HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0"
    >
      <div className="w-full max-w-[350px] rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        <h3
          id="raw-scan-single-remove-title"
          className="text-[16px] font-bold text-[#101828] leading-[22px]"
        >
          {title}
        </h3>
        <div className="space-y-[8px] text-[13px] text-[#364153] leading-[19px]">
          <p className="break-words">{body}</p>
          {subNote && <p className="text-[12px] text-[#6B7280]">{subNote}</p>}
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

// ============================================================================
// 3. UNIFIED RAW SCANNING EPC LIST SECTION
// ============================================================================

export interface RemovalConfirmCopy {
  title: string;
  body: string;
  subNote?: string;
  confirmLabel?: string;
}

export interface RemovalExecutionResult {
  ok: boolean;
  message?: string;
}

export interface RawScanningEpcListSectionProps {
  observations: RawScanObservation[];
  listTitle?: string;
  isScanning: boolean;
  /** Called automatically when opening single/bulk delete confirmation while scanning (AC-08) */
  onPauseScannerForRemoval?: () => void;
  /** Canonical EPC codes suppressed from passive re-capture in this session */
  suppressedEpcCodes?: string[];
  /** Deliberate re-scan handler ("Cho phép quét lại EPC đã loại bỏ") — AC-11 */
  onAllowRescanSuppressed?: () => void;
  /** Search & QR Search state (owned by parent screen for R2.4 compatibility) */
  searchQuery: string;
  searchMode: EpcSearchMatchMode;
  onManualSearchChange: (val: string) => void;
  onQrScanResult: (epcCode: string) => void;
  onClearSearch: () => void;
  qrOpenToken?: number;
  onRequestOpenQrScanner?: () => void;
  qrContextLabel?: string;
  onQrScannerOpenChange?: (open: boolean) => void;
  /** Controlled Sort & Filter state (optional — defaults to internal state) */
  sortKey?: EpcSortKey;
  filters?: EpcFilterCriteria;
  onApplySortAndFilters?: (sortKey: EpcSortKey, filters: EpcFilterCriteria) => void;
  onResetSortAndFilters?: () => void;
  /** Controlled bulk selection state (shared with screen's GlobalFloatingActionMenu) */
  selectedIds: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  /** Controlled bulk confirmation modal trigger from GlobalFloatingActionMenu */
  bulkDeleteOpen?: boolean;
  onBulkDeleteOpenChange?: (open: boolean) => void;
  /** Single & Bulk remove execution handlers */
  onConfirmRemoveSingle: (
    observation: RawScanObservation
  ) => RemovalExecutionResult | Promise<RemovalExecutionResult>;
  onConfirmRemoveBulk: (
    observations: RawScanObservation[]
  ) => RemovalExecutionResult | Promise<RemovalExecutionResult>;
  /** Optional custom confirmation copy (e.g. P8/P9 revocation wording) */
  singleConfirmCopyResolver?: (obs: RawScanObservation) => RemovalConfirmCopy;
  bulkConfirmCopyResolver?: (items: RawScanObservation[]) => RemovalConfirmCopy;
  /** Feedback toast integration */
  feedback?: EpcFeedbackMessage | null;
  showFeedback?: ShowEpcFeedbackFn;
  /** Empty state message when 0 EPCs scanned */
  emptyStateText?: string;
  /** Disable removal controls while finalizing */
  disabled?: boolean;
  /** Optional callback whenever Sort/Filter sheet opens or closes (to hide FAB) */
  onModalVisibilityChange?: (modalOpen: boolean) => void;
  /** Optional: let parent render its own EpcValidBulkRemoveConfirmationDialog */
  suppressInternalBulkDialog?: boolean;
  /** Optional: hide secondary SKU metadata line so scanning rows show strictly pure raw EPC codes (no unknown SKU text) */
  hideSkuMetadataLine?: boolean;
}

function defaultSingleCopy(obs: RawScanObservation): RemovalConfirmCopy {
  return {
    title: 'Xóa EPC khỏi phiên quét?',
    body: `Bạn có muốn loại bỏ EPC ${obs.epcCode} khỏi kết quả quét hiện tại không? Việc này không xóa mã EPC khỏi hệ thống.`,
    confirmLabel: 'Xác nhận xóa',
  };
}

function defaultBulkCopy(items: RawScanObservation[]): RemovalConfirmCopy {
  return {
    title: 'Xác nhận xóa EPC',
    body: `Bạn có chắc muốn loại bỏ ${items.length} EPC đã chọn khỏi phiên quét hiện tại?`,
    subNote:
      'Việc này chỉ loại bỏ EPC khỏi kết quả quét hiện tại, không xóa mã EPC khỏi hệ thống.',
    confirmLabel: 'Xác nhận xóa',
  };
}

export const RawScanningEpcListSection: React.FC<
  RawScanningEpcListSectionProps
> = ({
  observations,
  listTitle = 'Danh sách EPC',
  isScanning,
  onPauseScannerForRemoval,
  suppressedEpcCodes = [],
  onAllowRescanSuppressed,
  searchQuery,
  searchMode,
  onManualSearchChange,
  onQrScanResult,
  onClearSearch,
  qrOpenToken,
  onRequestOpenQrScanner,
  qrContextLabel = 'Quét QR tìm EPC trong phiên quét',
  onQrScannerOpenChange,
  sortKey: controlledSortKey,
  filters: controlledFilters,
  onApplySortAndFilters,
  onResetSortAndFilters,
  selectedIds,
  onSelectionChange,
  bulkDeleteOpen = false,
  onBulkDeleteOpenChange,
  onConfirmRemoveSingle,
  onConfirmRemoveBulk,
  singleConfirmCopyResolver,
  bulkConfirmCopyResolver,
  feedback,
  showFeedback,
  emptyStateText = 'Chưa có EPC nào được quét. Nhấn "Bắt đầu Quét" hoặc chọn dữ liệu mô phỏng.',
  disabled = false,
  onModalVisibilityChange,
  suppressInternalBulkDialog = false,
  hideSkuMetadataLine = false,
}) => {
  const [internalSortKey, setInternalSortKey] = useState<EpcSortKey>('DEFAULT');
  const [internalFilters, setInternalFilters] = useState<EpcFilterCriteria>({
    ...EMPTY_EPC_FILTERS,
  });
  const [sortFilterOpen, setSortFilterOpen] = useState(false);

  const activeSortKey = controlledSortKey ?? internalSortKey;
  const activeFilters = controlledFilters ?? internalFilters;

  const [pendingSingleTarget, setPendingSingleTarget] =
    useState<RawScanObservation | null>(null);
  const [frozenBulkTargets, setFrozenBulkTargets] = useState<
    RawScanObservation[]
  >([]);
  const [isSubmittingRemoval, setIsSubmittingRemoval] = useState(false);

  // Sync modal visibility up to screen (so FAB hides cleanly while modals are open)
  useEffect(() => {
    onModalVisibilityChange?.(
      sortFilterOpen || pendingSingleTarget !== null || bulkDeleteOpen
    );
  }, [sortFilterOpen, pendingSingleTarget, bulkDeleteOpen, onModalVisibilityChange]);

  // Pure Raw EPC Sort & Filter pipeline (R2.7.1 Section XIV):
  // Exposes ONLY raw EPC sort/filter dimensions (scan order, timestamp, EPC A-Z/Z-A);
  // NEVER exposes validation-specific filter groups (invalidReasons / actionability) on Scanning Screens.
  const epcDescriptor = useMemo<EpcSortableDescriptor<RawScanObservation>>(
    () => ({
      getId: (obs) => obs.observationId,
      getEpcCode: (obs) => obs.epcCode,
      getScannedAt: (obs) => obs.capturedAt,
    }),
    []
  );

  const sortOptions = useMemo(
    () => getAvailableEpcSortOptions(observations, epcDescriptor),
    [observations, epcDescriptor]
  );

  const filterGroups = useMemo(
    () => getAvailableEpcFilterGroups(observations, epcDescriptor),
    [observations, epcDescriptor]
  );

  const presentation = useMemo(
    () =>
      processEpcListPresentation({
        items: observations,
        descriptor: epcDescriptor,
        searchQuery,
        searchMode,
        sortKey: activeSortKey,
        filters: activeFilters,
      }),
    [
      observations,
      epcDescriptor,
      searchQuery,
      searchMode,
      activeSortKey,
      activeFilters,
    ]
  );

  const visibleRows = presentation.visibleRows;
  const visibleObservations = useMemo(
    () => visibleRows.map((row) => row.item),
    [visibleRows]
  );

  const activeSortFilterCount = useMemo(
    () =>
      countActiveEpcSortAndFilters({
        sortKey: activeSortKey,
        filters: activeFilters,
      }),
    [activeSortKey, activeFilters]
  );

  // Clear selection whenever search, QR search, sort, or filter changes (AC-07)
  const viewSignature = `${searchQuery}||${searchMode}||${activeSortKey}||${JSON.stringify(activeFilters)}`;
  const prevViewSignatureRef = useRef(viewSignature);
  useEffect(() => {
    if (prevViewSignatureRef.current !== viewSignature) {
      prevViewSignatureRef.current = viewSignature;
      if (selectedIds.size > 0) {
        onSelectionChange(new Set());
      }
    }
  }, [viewSignature, selectedIds.size, onSelectionChange]);

  // Prune any selectedIds that are no longer in observations (e.g. removed elsewhere)
  useEffect(() => {
    if (selectedIds.size === 0) return;
    const validEligibleSet = new Set(
      observations
        .filter((o) => o.removable !== false)
        .map((o) => o.observationId)
    );
    let changed = false;
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (validEligibleSet.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    }
    if (changed) {
      onSelectionChange(next);
    }
  }, [observations, selectedIds, onSelectionChange]);

  // Freeze exact eligible selected items & auto-pause scanner when bulk confirmation opens (AC-04, AC-08, AC-09)
  const prevBulkOpenRef = useRef(false);
  useEffect(() => {
    if (bulkDeleteOpen && !prevBulkOpenRef.current) {
      if (isScanning) {
        onPauseScannerForRemoval?.();
      }
      const { frozenItems } = freezeSelectionForRemoval(
        visibleObservations,
        selectedIds
      );
      if (frozenItems.length === 0) {
        onBulkDeleteOpenChange?.(false);
      } else {
        setFrozenBulkTargets(frozenItems);
      }
    }
    if (!bulkDeleteOpen && prevBulkOpenRef.current) {
      setFrozenBulkTargets([]);
    }
    prevBulkOpenRef.current = bulkDeleteOpen;
  }, [
    bulkDeleteOpen,
    isScanning,
    onPauseScannerForRemoval,
    visibleObservations,
    selectedIds,
    onBulkDeleteOpenChange,
  ]);

  const visibleEligibleIds = useMemo(
    () =>
      visibleObservations
        .filter((obs) => obs.removable !== false)
        .map((obs) => obs.observationId),
    [visibleObservations]
  );

  const visibleLockedCount = visibleObservations.length - visibleEligibleIds.length;

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleEligibleIds, selectedIds),
    [visibleEligibleIds, selectedIds]
  );

  const visibleSelectedCount = useMemo(
    () => visibleEligibleIds.filter((id) => selectedIds.has(id)).length,
    [visibleEligibleIds, selectedIds]
  );

  const qrCandidates = useMemo(
    () =>
      observations.slice(0, 12).map((obs) => ({
        epcCode: obs.epcCode,
        skuCode: obs.skuCode ?? undefined,
      })),
    [observations]
  );

  const handleToggleRow = (observationId: string) => {
    const next = new Set(selectedIds);
    if (next.has(observationId)) {
      next.delete(observationId);
    } else {
      next.add(observationId);
    }
    onSelectionChange(next);
  };

  const handleToggleSelectAll = () => {
    onSelectionChange(toggleSelectAllVisibleIds(visibleEligibleIds, selectedIds));
  };

  const handleRequestSingleRemove = (obs: RawScanObservation) => {
    if (disabled || obs.removable === false) return;
    // AC-08: Pause active scanning before opening confirmation dialog
    if (isScanning) {
      onPauseScannerForRemoval?.();
    }
    setPendingSingleTarget(obs);
  };

  const handleConfirmSingle = async () => {
    if (!pendingSingleTarget || isSubmittingRemoval) return;
    const target = pendingSingleTarget;
    setIsSubmittingRemoval(true);
    try {
      const res = await onConfirmRemoveSingle(target);
      if (res.ok) {
        if (selectedIds.has(target.observationId)) {
          const next = new Set(selectedIds);
          next.delete(target.observationId);
          onSelectionChange(next);
        }
        showFeedback?.(
          'success',
          res.message ?? 'Đã xóa EPC khỏi phiên quét.'
        );
      } else {
        showFeedback?.(
          'error',
          res.message ?? 'Không thể xóa EPC khỏi phiên quét.'
        );
      }
    } finally {
      setIsSubmittingRemoval(false);
      setPendingSingleTarget(null);
    }
  };

  const handleConfirmBulk = async () => {
    if (frozenBulkTargets.length === 0 || isSubmittingRemoval) return;
    const targets = [...frozenBulkTargets];
    setIsSubmittingRemoval(true);
    try {
      const res = await onConfirmRemoveBulk(targets);
      if (res.ok) {
        const removedSet = new Set(targets.map((t) => t.observationId));
        const next = new Set<string>();
        for (const id of selectedIds) {
          if (!removedSet.has(id)) next.add(id);
        }
        onSelectionChange(next);
        showFeedback?.(
          'success',
          res.message ?? `Đã loại bỏ ${targets.length} EPC khỏi phiên quét.`
        );
      } else {
        showFeedback?.(
          'error',
          res.message ?? 'Không thể xóa danh sách EPC đã chọn.'
        );
      }
    } finally {
      setIsSubmittingRemoval(false);
      onBulkDeleteOpenChange?.(false);
      setFrozenBulkTargets([]);
    }
  };

  const handleApplySortFilter = (
    nextSort: EpcSortKey,
    nextFilters: EpcFilterCriteria
  ) => {
    if (onApplySortAndFilters) {
      onApplySortAndFilters(nextSort, nextFilters);
    } else {
      setInternalSortKey(nextSort);
      setInternalFilters(nextFilters);
    }
    if (selectedIds.size > 0) {
      onSelectionChange(new Set());
    }
  };

  const handleResetSortFilter = () => {
    if (onResetSortAndFilters) {
      onResetSortAndFilters();
    } else {
      setInternalSortKey('DEFAULT');
      setInternalFilters({ ...EMPTY_EPC_FILTERS });
    }
    if (selectedIds.size > 0) {
      onSelectionChange(new Set());
    }
  };

  const singleCopy = pendingSingleTarget
    ? (singleConfirmCopyResolver ?? defaultSingleCopy)(pendingSingleTarget)
    : null;

  const bulkCopy =
    frozenBulkTargets.length > 0
      ? (bulkConfirmCopyResolver ?? defaultBulkCopy)(frozenBulkTargets)
      : defaultBulkCopy([]);

  const hasActiveSearchOrFilter =
    searchQuery.trim().length > 0 || activeSortFilterCount > 0;

  return (
    <div
      className="flex-1 flex flex-col min-h-0 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
      data-ux-authority="HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0"
      data-raw-scan-unified-list="true"
      data-raw-scan-full-height="true"
      data-raw-scan-pure-presentation="true"
    >
      {/* Header */}
      <div className="px-[14px] py-[10px] border-b border-[#F3F4F6] flex flex-wrap items-center justify-between gap-[8px] shrink-0">
        <span className="text-[13px] font-semibold text-[#101828]">
          {listTitle} ({observations.length})
        </span>
        {suppressedEpcCodes.length > 0 && onAllowRescanSuppressed && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onAllowRescanSuppressed();
              showFeedback?.(
                'success',
                `Đã cho phép quét lại ${suppressedEpcCodes.length} EPC đã loại bỏ.`
              );
            }}
            className="inline-flex items-center gap-[5px] px-[9px] py-[4px] rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#155DFC] text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-[12px] h-[12px] shrink-0" />
            <span>Cho phép quét lại EPC đã loại bỏ ({suppressedEpcCodes.length})</span>
          </button>
        )}
      </div>

      {/* Feedback Toast */}
      {feedback && (
        <div className="px-[12px] pt-[10px] shrink-0">
          <EpcInlineFeedbackToast feedback={feedback} />
        </div>
      )}

      {/* Search + QR Search (Read-Only) + Raw Sort */}
      {observations.length > 0 && (
        <div className="px-[12px] pt-[10px] pb-[8px] border-b border-[#F3F4F6] space-y-[8px] bg-[#F9FAFB] shrink-0">
          <EpcListSearchBar
            value={searchQuery}
            onChange={onManualSearchChange}
            totalCount={observations.length}
            visibleCount={visibleObservations.length}
            searchMode={searchMode}
            onQrScanResult={onQrScanResult}
            qrCandidates={qrCandidates}
            qrContextLabel={qrContextLabel}
            onQrScannerOpenChange={onQrScannerOpenChange}
            openQrTrigger={qrOpenToken}
            onOpenSortFilter={() => setSortFilterOpen(true)}
            activeSortFilterCount={activeSortFilterCount}
            sortFilterActiveLabel={formatActiveEpcSortLabel(activeSortKey)}
            onResetSortFilter={handleResetSortFilter}
          />

          <EpcBulkSelectionBar
            visibleCount={visibleEligibleIds.length}
            selectedCount={visibleSelectedCount}
            selectAllState={selectAllState}
            onToggleSelectAll={handleToggleSelectAll}
            hideInlineDeleteButton
            lockedCount={visibleLockedCount}
            disabled={disabled}
          />
        </div>
      )}

      {/* Full-Height Pure Raw EPC Rows (NO max-h cap, NO nested scroll, NO validation UI — R2.7.1) */}
      {observations.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-[16px] py-[28px] text-center text-[13px] text-[#6A7282]">
          {emptyStateText}
        </div>
      ) : visibleObservations.length === 0 ? (
        <div className="flex-1 p-[12px]">
          <EpcSearchEmptyState
            onClearSearch={() => {
              onClearSearch();
              if (activeSortFilterCount > 0) {
                handleResetSortFilter();
              }
            }}
            onRescanQr={
              searchQuery.trim().length > 0 ? onRequestOpenQrScanner : undefined
            }
          />
        </div>
      ) : (
        <div className="flex-1 divide-y divide-[#F3F4F6] pb-[calc(76px+env(safe-area-inset-bottom,0px))]">
          {visibleRows.map((row) => {
            const obs = row.item;
            const isRemovable = obs.removable !== false;
            const isSelected = isRemovable && selectedIds.has(obs.observationId);
            const skuLabel =
              obs.skuCode && obs.skuCode.trim().length > 0
                ? obs.skuCode.trim()
                : RAW_SCAN_DEFAULT_SKU_FALLBACK;

            return (
              <div
                key={obs.observationId}
                data-raw-epc-row="true"
                className={`px-[12px] py-[8px] flex items-center gap-[8px] transition-colors ${
                  isSelected ? 'bg-[#EFF6FF]/60' : 'bg-white'
                }`}
              >
                {/* 1. Checkbox */}
                <EpcSelectionCheckbox
                  checked={isSelected}
                  disabled={disabled || !isRemovable}
                  onChange={() => handleToggleRow(obs.observationId)}
                  ariaLabel={
                    isRemovable
                      ? `Chọn EPC ${obs.epcCode}`
                      : `EPC ${obs.epcCode} bị khóa không thể xóa`
                  }
                />

                {/* 2, 3, 4. Neutral Sequence Number + Raw EPC Code + SKU Code */}
                <div className="flex-1 min-w-0 space-y-[2px]">
                  <div className="flex items-center gap-[6px] min-w-0">
                    <EpcSequenceBadge
                      label={row.sequenceLabel}
                      tone="neutral"
                    />
                    <span className="text-[12.5px] font-mono font-semibold text-[#101828] break-all leading-[17px]">
                      {obs.epcCode}
                    </span>
                  </div>

                  {!hideSkuMetadataLine && (
                    <p
                      className={`text-[11px] leading-[15px] truncate ${
                        obs.skuCode && obs.skuCode.trim().length > 0
                          ? 'font-medium text-[#4A5565]'
                          : 'text-[#6A7282]'
                      }`}
                    >
                      {skuLabel}
                    </p>
                  )}
                </div>

                {/* 5 & 6. Copy Icon + Single Trash Icon (or contextual Lock button) */}
                <div className="flex items-center gap-[4px] shrink-0">
                  <EpcCopyButton
                    epcCode={obs.epcCode}
                    onCopyFeedback={(kind, msg) => showFeedback?.(kind, msg)}
                  />
                  {isRemovable ? (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRequestSingleRemove(obs)}
                      aria-label={`Xóa EPC ${obs.epcCode} khỏi phiên quét`}
                      title="Xóa EPC khỏi phiên quét"
                      className="w-[36px] h-[36px] flex items-center justify-center rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] active:bg-[#FECACA] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-[15px] h-[15px]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        showFeedback?.(
                          'error',
                          obs.lockedReason ??
                            'EPC đã được sử dụng trong nghiệp vụ khác, không thể loại bỏ khỏi phiên quét.'
                        )
                      }
                      aria-label={`EPC ${obs.epcCode} đang bị khóa`}
                      title={
                        obs.lockedReason ?? 'EPC đã khóa, không thể loại bỏ'
                      }
                      className="w-[36px] h-[36px] flex items-center justify-center rounded-[8px] border border-[#E5E7EB] bg-[#F9FAFB] text-[#9CA3AF] hover:bg-[#F3F4F6] transition-colors shrink-0 cursor-pointer"
                    >
                      <Lock className="w-[14px] h-[14px]" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hasActiveSearchOrFilter && visibleObservations.length > 0 && (
        <div className="px-[12px] py-[6px] border-t border-[#F3F4F6] bg-[#F9FAFB] text-[11px] text-[#6A7282] tabular-nums shrink-0">
          Đang hiển thị {visibleObservations.length}/{observations.length} EPC trong phiên quét
        </div>
      )}

      {/* Sort & Filter Sheet */}
      <EpcSortFilterSheet
        open={sortFilterOpen}
        onClose={() => setSortFilterOpen(false)}
        sortOptions={sortOptions}
        filterGroups={filterGroups}
        appliedSortKey={activeSortKey}
        appliedFilters={activeFilters}
        onApply={handleApplySortFilter}
      />

      {/* Single Remove Confirmation Dialog */}
      {singleCopy && (
        <RawScanSingleRemoveDialog
          open={pendingSingleTarget !== null}
          title={singleCopy.title}
          body={singleCopy.body}
          subNote={singleCopy.subNote}
          confirmLabel={singleCopy.confirmLabel}
          onCancel={() => {
            if (!isSubmittingRemoval) setPendingSingleTarget(null);
          }}
          onConfirm={handleConfirmSingle}
          isSubmitting={isSubmittingRemoval}
        />
      )}

      {/* Bulk Remove Confirmation Dialog (Freezes exact selected items on open) */}
      {!suppressInternalBulkDialog && (
        <EpcValidBulkRemoveConfirmationDialog
          open={bulkDeleteOpen && frozenBulkTargets.length > 0}
          selectedCount={frozenBulkTargets.length}
          title={bulkCopy.title}
          bodyText={bulkCopy.body}
          subNote={bulkCopy.subNote}
          confirmLabel={bulkCopy.confirmLabel}
          onCancel={() => {
            if (!isSubmittingRemoval) {
              onBulkDeleteOpenChange?.(false);
              setFrozenBulkTargets([]);
            }
          }}
          onConfirm={handleConfirmBulk}
          isSubmitting={isSubmittingRemoval}
        />
      )}
    </div>
  );
};
