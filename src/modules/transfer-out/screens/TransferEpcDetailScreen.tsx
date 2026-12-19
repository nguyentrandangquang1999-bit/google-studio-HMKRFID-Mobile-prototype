import { AlertTriangle, CheckCircle2, Trash2, X as CloseIcon } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcBulkDeleteConfirmationDialog,
  EpcBulkSelectionBar,
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
  EpcValidBulkRemoveConfirmationDialog,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import {
  EpcSortFilterSheet,
  formatActiveEpcSortLabel,
  useScopedEpcPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { InvalidEpcStatusContextRow } from '../../../components/shared/InvalidEpcStatusContextRow';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { P1EpcValidationOutcome, RecordedEpc } from '../../../domain/models/transfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import {
  computeSelectAllState,
  countSelectedVisibleIds,
  findSiblingTabEpcMatch,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  EpcSortableDescriptor,
  getAvailableEpcFilterGroups,
  getAvailableEpcSortOptions,
  processEpcListPresentation,
} from '../../../services/utils/epcSortFilterUtils';
import { resolveInvalidEpcStatusMeta } from '../../../services/utils/invalidEpcStatusUtils';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  flattenRfidLines,
  groupRecordedEpcsBySku,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Valid & Invalid EPC Detail Screen (192:2087, 192:277, 192:2053).
 * Enhanced per HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0:
 * - Unified Search Bar with "Hiển thị X/Y EPC" & distinct search empty state
 * - Sequence Number (#01..) preserving original index during search
 * - Copy raw EPC icon on every row (valid, invalid, and read-only)
 * - 3-state Checkbox + Search-scoped Select All + Bulk Delete Confirmation Dialog on editable Invalid list
 * - Read-only completed documents NEVER show checkboxes or delete actions
 */
export const TransferEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    workingDraft,
    readOnlyDocument,
    epcDetailContext,
    removeInvalidEpcs,
    removeValidEpcs,
    saveDraft,
    discardWorkingDraft,
    closeEpcDetail,
    isMutating,
  } = useTransferWorkflow();

  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P1',
    warehouseId: workingDraft?.sourceWarehouseId ?? readOnlyDocument?.sourceWarehouseId,
    documentId: workingDraft?.documentId ?? readOnlyDocument?.id ?? 'NEW_P1',
    subScopeId: epcDetailContext?.skuKey,
    tabId: epcDetailContext?.mode,
  });

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(() => new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [singleValidRemoveCode, setSingleValidRemoveCode] = useState<string | null>(null);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const {
    searchQuery,
    searchMode,
    sortKey,
    filters,
    activeSortFilterCount,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    applySortAndFilters,
    resetSortAndFilters,
    qrOpenToken,
    requestOpenQrScanner,
  } = useScopedEpcPresentation(scopeKey, () => setSelectedCodes(new Set()));

  // Clear selection whenever search query, sort/filter, or inspected SKU/mode changes
  useEffect(() => {
    setSelectedCodes(new Set());
  }, [searchQuery, sortKey, filters, epcDetailContext?.skuKey, epcDetailContext?.mode]);

  const returnPath =
    epcDetailContext?.origin === 'READONLY'
      ? P1_ROUTE_PATHS.READONLY_DETAIL
      : P1_ROUTE_PATHS.EDITOR;

  const sourceEpcs: RecordedEpc[] = useMemo(() => {
    if (!epcDetailContext) return [];
    if (epcDetailContext.origin === 'READONLY' && readOnlyDocument) {
      const lines =
        readOnlyDocument.cancellationSnapshot?.frozenData?.rfidLines ??
        readOnlyDocument.rfidLines;
      return flattenRfidLines(lines);
    }
    return workingDraft?.recordedEpcs ?? [];
  }, [epcDetailContext, workingDraft, readOnlyDocument]);

  const group = useMemo(() => {
    if (!epcDetailContext) return null;
    const summary = groupRecordedEpcsBySku(sourceEpcs);
    return (
      summary.allGroups.find((g) => g.skuKey === epcDetailContext.skuKey) ??
      null
    );
  }, [epcDetailContext, sourceEpcs]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(returnPath);
  };

  if (!epcDetailContext) {
    return (
      <MobileAppShell screenId="P1-EPC-DETAIL-FALLBACK">
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy thông tin chi tiết EPC
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isEditable = epcDetailContext.origin === 'EDITOR';
  const isInvalidMode = epcDetailContext.mode === 'INVALID';
  const isEditableInvalid = isEditable && isInvalidMode;
  const isEditableValid = isEditable && !isInvalidMode;

  const validList = group?.validEpcs ?? [];
  const invalidList = group?.invalidEpcs ?? [];
  const baseList = isInvalidMode ? invalidList : validList;

  const epcDescriptor = useMemo<EpcSortableDescriptor<RecordedEpc>>(
    () => ({
      getId: (e) => e.epcCode,
      getEpcCode: (e) => e.epcCode,
      getScannedAt: (e) => e.recordedAt,
      getInvalidReason: (e) =>
        isInvalidMode ? e.validationReason : null,
      getSourceCategory: (e) => {
        if (
          e.validationOutcome ===
          P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
        ) {
          return 'AUTO_FIXED';
        }
        if (
          e.validationOutcome ===
          P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
        ) {
          return 'FOUND_LOST';
        }
        return 'IN_DOCUMENT';
      },
    }),
    [isInvalidMode]
  );

  const sortOptions = useMemo(
    () => getAvailableEpcSortOptions(baseList, epcDescriptor),
    [baseList, epcDescriptor]
  );
  const filterGroups = useMemo(
    () => getAvailableEpcFilterGroups(baseList, epcDescriptor),
    [baseList, epcDescriptor]
  );

  const presentation = useMemo(
    () =>
      processEpcListPresentation({
        items: baseList,
        descriptor: epcDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }),
    [baseList, epcDescriptor, searchQuery, searchMode, sortKey, filters]
  );
  const indexedRows = presentation.visibleRows;

  const qrCandidates = useMemo(
    () => [
      ...baseList.slice(0, 4).map((e) => ({
        epcCode: e.epcCode,
        tabLabel: isInvalidMode ? 'Không hợp lệ' : 'Hợp lệ',
      })),
      ...(isInvalidMode ? validList : invalidList).slice(0, 2).map((e) => ({
        epcCode: e.epcCode,
        tabLabel: isInvalidMode ? 'Hợp lệ' : 'Không hợp lệ',
      })),
    ],
    [baseList, validList, invalidList, isInvalidMode]
  );

  const siblingTabMatch = useMemo(() => {
    if (!searchQuery.trim() || indexedRows.length > 0) return null;
    return findSiblingTabEpcMatch(
      searchQuery,
      isInvalidMode ? 'INVALID' : 'VALID',
      [
        { key: 'VALID', label: 'Hợp lệ', epcCodes: validList.map((e) => e.epcCode) },
        { key: 'INVALID', label: 'Không hợp lệ', epcCodes: invalidList.map((e) => e.epcCode) },
      ],
      searchMode
    );
  }, [searchQuery, indexedRows.length, isInvalidMode, validList, invalidList, searchMode]);

  const visibleIds = useMemo(
    () => indexedRows.map((row) => row.item.epcCode),
    [indexedRows]
  );

  const selectAllState = computeSelectAllState(visibleIds, selectedCodes);
  const selectedVisibleCount = countSelectedVisibleIds(visibleIds, selectedCodes);

  const handleToggleSelectAll = () => {
    setSelectedCodes((prev) => toggleSelectAllVisibleIds(visibleIds, prev));
  };

  const handleToggleSingle = (epcCode: string) => {
    setSelectedCodes((prev) => toggleSingleEpcSelection(epcCode, prev));
  };

  const handleConfirmBulkDelete = () => {
    const toRemove = visibleIds.filter((id) => selectedCodes.has(id));
    if (toRemove.length === 0) {
      setBulkConfirmOpen(false);
      return;
    }
    if (isEditableInvalid) {
      removeInvalidEpcs(toRemove);
      setSelectedCodes(new Set());
      setBulkConfirmOpen(false);
      showFeedback('success', `Đã xóa ${toRemove.length} EPC lỗi.`);
    } else if (isEditableValid) {
      const removed = removeValidEpcs(toRemove);
      setSelectedCodes(new Set());
      setBulkConfirmOpen(false);
      if (removed > 0) {
        showFeedback('success', `Đã xóa ${removed} EPC hợp lệ khỏi phiếu chuyển.`);
      }
    }
  };

  const handleDeleteSingle = (epcCode: string) => {
    removeInvalidEpcs([epcCode]);
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      next.delete(epcCode);
      return next;
    });
    showFeedback('success', 'Đã xóa 1 EPC lỗi.');
  };

  const handleConfirmSingleValidRemove = () => {
    if (!singleValidRemoveCode) return;
    const removed = removeValidEpcs([singleValidRemoveCode]);
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      next.delete(singleValidRemoveCode);
      return next;
    });
    setSingleValidRemoveCode(null);
    if (removed > 0) {
      showFeedback('success', 'Đã xóa 1 EPC hợp lệ khỏi phiếu chuyển.');
    }
  };

  const p1ListPath = resolveModuleReturnDestination('P1');

  const handleRequestReturnToList = () => {
    setReturnSaveError(null);
    if (epcDetailContext.origin === 'READONLY' || !workingDraft) {
      closeEpcDetail();
      onNavigate(p1ListPath);
      return;
    }
    const decision = evaluateReturnToListGuard({
      lifecycle: 'DRAFT',
      isPersistedDraft: Boolean(workingDraft.documentId),
      isDirty: workingDraft.isDirty,
      canSaveDraft: true,
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      discardWorkingDraft();
      closeEpcDetail();
      onNavigate(p1ListPath);
      return;
    }
    setReturnGuardKind(decision.kind);
  };

  const handleSaveDraftAndReturnToList = () => {
    setReturnSaveError(null);
    const res = saveDraft();
    if (!res.success) {
      setReturnSaveError(
        res.errorMessage ?? 'Không thể lưu tạm phiếu chuyển. Vui lòng thử lại.'
      );
      return;
    }
    setReturnGuardKind(null);
    closeEpcDetail();
    onNavigate(p1ListPath);
  };

  const handleDiscardAndReturnToList = () => {
    setReturnSaveError(null);
    setReturnGuardKind(null);
    discardWorkingDraft();
    closeEpcDetail();
    onNavigate(p1ListPath);
  };

  const renderValidBadge = (epc: RecordedEpc) => {
    if (
      epc.validationOutcome ===
      P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
    ) {
      return (
        <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#FFEDD4] text-[#9F2D00] text-[11px] font-semibold shrink-0">
          Auto-fix sai kho
        </span>
      );
    }
    if (
      epc.validationOutcome === P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
    ) {
      return (
        <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#193CB8] text-[11px] font-semibold shrink-0">
          Đã tìm thấy
        </span>
      );
    }
    // REQ-05: Suppress redundant generic "Hợp lệ" status pill when screen/tab context is already Valid EPCs
    return null;
  };

  const sourceNodeId = isInvalidMode
    ? invalidList.length === 0
      ? '192:2053'
      : '192:277'
    : '192:2087';

  return (
    <MobileAppShell
      screenId={
        isInvalidMode ? 'P1-INVALID-EPC-DETAIL' : 'P1-VALID-EPC-DETAIL'
      }
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={isInvalidMode ? 'Xử lý EPC không hợp lệ' : 'Chi tiết EPC'}
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Đóng chi tiết EPC"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 px-[16px] pt-[14px] pb-[96px] space-y-[12px]">
        <EpcInlineFeedbackToast feedback={feedback} />

        {/* SKU Summary Card */}
        {isInvalidMode ? (
          <div className="bg-[#FEF2F2] border border-[#FFC9C9] rounded-[14px] p-[14px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-bold text-[#101828] break-words">
                  {group?.skuCode ?? 'SKU đã xử lý'}
                </p>
                {group?.skuName && (
                  <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center px-[10px] py-[4px] rounded-full bg-[#FEE2E2] text-[#C10007] text-[12px] font-semibold shrink-0 tabular-nums">
                {invalidList.length} EPC lỗi
              </span>
            </div>
            {group && group.validCount > 0 && (
              <p className="mt-[8px] text-[12px] text-[#008236] font-medium">
                SKU này có {group.validCount} EPC hợp lệ sẽ được giữ lại sau khi
                xóa EPC lỗi.
              </p>
            )}
          </div>
        ) : (
          <div className="bg-[#F0FDF4] border border-[#B9F8CF] rounded-[14px] p-[14px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-bold text-[#101828] break-words">
                  {group?.skuCode ?? ''}
                </p>
                {group?.skuName && (
                  <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center px-[10px] py-[4px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0 tabular-nums">
                {validList.length} EPC hợp lệ
              </span>
            </div>
          </div>
        )}

        {/* Warning Banner — Hidden immediately when invalidCount === 0 */}
        {isInvalidMode && invalidList.length > 0 && (
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-[12px] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#92400E]">
            <AlertTriangle size={18} className="shrink-0 mt-[1px]" />
            <span>
              Vui lòng xóa các EPC không hợp lệ để có thể hoàn thành phiếu
              chuyển hàng.
            </span>
          </div>
        )}

        {/* Standardized EPC Search Bar + R2.4 QR Search + R2.6 Sort/Filter */}
        {baseList.length > 0 && (
          <EpcListSearchBar
            value={searchQuery}
            onChange={setManualSearchQuery}
            searchMode={searchMode}
            onQrScanResult={applyQrSearchResult}
            qrCandidates={qrCandidates}
            qrContextLabel={group?.skuCode}
            onQrScannerOpenChange={setQrModalOpen}
            openQrTrigger={qrOpenToken}
            totalCount={baseList.length}
            filteredCount={indexedRows.length}
            onOpenSortFilter={() => setSortFilterSheetOpen(true)}
            activeSortFilterCount={activeSortFilterCount}
            sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
            onResetSortFilter={resetSortAndFilters}
          />
        )}

        <EpcSortFilterSheet
          open={sortFilterSheetOpen}
          onClose={() => setSortFilterSheetOpen(false)}
          sortOptions={sortOptions}
          filterGroups={filterGroups}
          appliedSortKey={sortKey}
          appliedFilters={filters}
          onApply={applySortAndFilters}
        />

        {/* Standardized 3-State Bulk Selection Bar (Editable Invalid OR Editable Valid; Bulk Delete in Global FAB) */}
        {(isEditableInvalid || isEditableValid) && indexedRows.length > 0 && (
          <EpcBulkSelectionBar
            visibleCount={indexedRows.length}
            selectedCount={selectedVisibleCount}
            selectAllState={selectAllState}
            onToggleSelectAll={handleToggleSelectAll}
            onRequestBulkDelete={() => setBulkConfirmOpen(true)}
            variant={isEditableValid ? 'valid' : 'invalid'}
            hideInlineDeleteButton
          />
        )}

        {/* EPC List Body */}
        {isInvalidMode && invalidList.length === 0 ? (
          <div
            data-source-node-id="192:2053"
            className="bg-white border border-[#B9F8CF] rounded-[14px] py-[32px] px-[20px] text-center space-y-[8px]"
          >
            <CheckCircle2 size={36} className="text-[#008236] mx-auto" />
            <p className="text-[16px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ
            </p>
            <p className="text-[13px] text-[#4A5565]">
              {group && group.validCount > 0
                ? `${group.validCount} EPC hợp lệ của ${group.skuCode} đã được chuyển sang tab Hợp lệ.`
                : 'Bạn có thể đóng màn hình này để quay lại phiếu chuyển hàng.'}
            </p>
          </div>
        ) : baseList.length > 0 && indexedRows.length === 0 ? (
          <EpcSearchEmptyState
            onClearSearch={clearSearch}
            onRescanQr={requestOpenQrScanner}
            activeTabLabel={isInvalidMode ? 'Không hợp lệ' : 'Hợp lệ'}
            siblingTabHint={
              siblingTabMatch
                ? {
                    tabLabel: siblingTabMatch.tabLabel,
                    onSwitchTab: handleClose,
                  }
                : null
            }
          />
        ) : indexedRows.length === 0 ? (
          <div className="py-[28px] text-center text-[13px] text-[#6A7282]">
            Chưa có EPC nào trong danh sách.
          </div>
        ) : (
          <div className="space-y-[8px]">
            {indexedRows.map(({ item: epc, sequenceLabel }) =>
              isInvalidMode ? (
                <div
                  key={epc.epcCode}
                  className="bg-white border border-[#FFC9C9] rounded-[12px] p-[12px] flex items-start gap-[8px]"
                >
                  {isEditableInvalid && (
                    <EpcSelectionCheckbox
                      checked={selectedCodes.has(epc.epcCode)}
                      onChange={() => handleToggleSingle(epc.epcCode)}
                      ariaLabel={`Chọn ${epc.epcCode}`}
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-[4px]">
                    <div className="flex items-start justify-between gap-[6px]">
                      <div className="flex items-center gap-[6px] flex-wrap min-w-0">
                        <EpcSequenceBadge label={sequenceLabel} />
                        <span className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                          {epc.epcCode}
                        </span>
                      </div>
                      <div className="flex items-center gap-[6px] shrink-0">
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                        {isEditableInvalid && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSingle(epc.epcCode)}
                            aria-label={`Xóa EPC ${epc.epcCode}`}
                            className="w-[36px] h-[36px] rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] flex items-center justify-center text-[#E7000B] active:bg-[#FEE2E2] cursor-pointer shrink-0"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                    {(() => {
                      const statusMeta = resolveInvalidEpcStatusMeta(
                        dataset,
                        epc.epcCode,
                        {
                          observedLifecycle: epc.observedLifecycle,
                          observedWarehouseId: epc.observedWarehouseId,
                        }
                      );
                      return (
                        <InvalidEpcStatusContextRow
                          statusLabel={statusMeta.statusLabel}
                          contextLabel={statusMeta.contextLabel}
                        />
                      );
                    })()}
                    {epc.validationReason && (
                      <p className="text-[12px] font-medium text-[#C10007] flex items-start gap-[4px] break-words">
                        <AlertTriangle
                          size={14}
                          className="shrink-0 mt-[1px]"
                          aria-hidden="true"
                        />
                        <span>Lý do: {epc.validationReason}</span>
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  key={epc.epcCode}
                  className="bg-white border border-[#E5E7EB] rounded-[12px] p-[12px] flex items-start gap-[8px]"
                >
                  {isEditableValid && (
                    <EpcSelectionCheckbox
                      checked={selectedCodes.has(epc.epcCode)}
                      onChange={() => handleToggleSingle(epc.epcCode)}
                      ariaLabel={`Chọn ${epc.epcCode}`}
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-[4px]">
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="flex items-center gap-[6px] flex-wrap min-w-0">
                        <EpcSequenceBadge label={sequenceLabel} />
                        <span className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                          {epc.epcCode}
                        </span>
                      </div>
                      <div className="flex items-center gap-[4px] shrink-0">
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                        {isEditableValid && (
                          <button
                            type="button"
                            onClick={() => setSingleValidRemoveCode(epc.epcCode)}
                            aria-label={`Xóa ${epc.epcCode}`}
                            className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                    {(() => {
                      const differentiatedBadge = renderValidBadge(epc);
                      if (!epc.validationReason && !differentiatedBadge) {
                        return null;
                      }
                      return (
                        <div className="flex items-center justify-between gap-[8px] flex-wrap">
                          {epc.validationReason ? (
                            <span className="text-[12px] text-[#9F2D00]">
                              {epc.validationReason}
                            </span>
                          ) : (
                            <span />
                          )}
                          {differentiatedBadge}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </main>

      {/* R2.4 & R2.5 + Refinement #09 Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          [
            ...((isEditableInvalid && invalidList.length > 0) ||
            (isEditableValid && validList.length > 0)
              ? [
                  {
                    id: isEditableValid
                      ? 'p1-epc-bulk-remove-valid'
                      : 'p1-epc-bulk-delete',
                    label: `Xóa đã chọn (${selectedVisibleCount})`,
                    icon: <Trash2 className="w-[17px] h-[17px]" />,
                    onClick: () => setBulkConfirmOpen(true),
                    variant: 'destructive' as const,
                    disabled: selectedVisibleCount === 0,
                    disabledReason:
                      selectedVisibleCount === 0
                        ? isEditableValid
                          ? 'Chọn ít nhất 1 EPC hợp lệ để xóa'
                          : 'Chọn ít nhất 1 EPC không hợp lệ để xóa'
                        : undefined,
                  },
                ]
              : []),
            {
              id: 'p1-epc-close',
              label: 'Đóng',
              icon: <CloseIcon className="w-[17px] h-[17px]" />,
              onClick: handleClose,
              variant: 'dark' as const,
            },
            createReturnToListFabAction(handleRequestReturnToList, {
              id: 'p1-epc-return-to-list',
            }),
          ] as FloatingActionItem[]
        }
        selectionBadgeCount={
          isEditableInvalid || isEditableValid ? selectedVisibleCount : 0
        }
        hidden={
          bulkConfirmOpen ||
          Boolean(singleValidRemoveCode) ||
          Boolean(returnGuardKind) ||
          qrModalOpen
        }
        sourceNodeId={sourceNodeId}
      />

      {isEditableValid ? (
        <>
          <EpcValidBulkRemoveConfirmationDialog
            open={bulkConfirmOpen}
            selectedCount={selectedVisibleCount}
            subNote="Các EPC đã chọn sẽ bị loại khỏi phiếu chuyển hàng đang soạn và tự động cập nhật lại số lượng SKU, tổng EPC và giá trị. Dữ liệu EPC gốc trong hệ thống không bị xóa."
            onCancel={() => setBulkConfirmOpen(false)}
            onConfirm={handleConfirmBulkDelete}
          />
          <EpcValidBulkRemoveConfirmationDialog
            open={Boolean(singleValidRemoveCode)}
            selectedCount={1}
            subNote={
              singleValidRemoveCode
                ? `EPC ${singleValidRemoveCode} sẽ bị loại khỏi phiếu chuyển hàng đang soạn và có thể quét lại nếu cần. Dữ liệu EPC gốc trong hệ thống không bị xóa.`
                : undefined
            }
            onCancel={() => setSingleValidRemoveCode(null)}
            onConfirm={handleConfirmSingleValidRemove}
          />
        </>
      ) : (
        <EpcBulkDeleteConfirmationDialog
          open={bulkConfirmOpen}
          selectedCount={selectedVisibleCount}
          onCancel={() => setBulkConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      )}

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft
        documentCode={workingDraft?.documentCode}
        saveError={returnSaveError}
        isSaving={isMutating}
        onStay={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
        }}
        onSaveAndReturn={handleSaveDraftAndReturnToList}
        onDiscardAndReturn={handleDiscardAndReturnToList}
        onConfirmCleanDraftReturn={handleDiscardAndReturnToList}
      />
    </MobileAppShell>
  );
};
