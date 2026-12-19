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
import {
  P2RecordedEpc,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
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
import { P2_ROUTE_PATHS } from '../p2Routes';
import { computeReceivingSkuGroups } from '../services/receivingSelectors';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

/**
 * P2 Valid & Invalid EPC Detail Screen (Sections XXIV & XXV — Nodes 2458:1754, 2458:1690, 2458:1798).
 * Phase 07 R2.2 (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 / HUMAN_BA_UX_OVERRIDE):
 * - VALID mode: read-only inspection with standardized Search Bar, Sequence Number (#01), Copy EPC icon.
 * - INVALID mode: Search Bar, Sequence Number (#01), Copy EPC icon, 3-state Search-Scoped Select All,
 *   Bulk Delete Confirmation Dialog, and single-row Trash button (disabled/hidden on Completed Read-only).
 */
export const ReceivingEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    selectedTransfer,
    workingReceipt,
    epcDetailSelection,
    closeEpcDetail,
    removeInvalidEpcs,
    removeValidEpcs,
    saveProgress,
    discardWorkingReceipt,
    isMutating,
  } = useReceivingWorkflow();

  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P2',
    warehouseId: selectedTransfer?.destinationWarehouseId,
    documentId: selectedTransfer?.id,
    subScopeId: epcDetailSelection?.skuKey,
    tabId: epcDetailSelection?.mode,
  });

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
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
  } = useScopedEpcPresentation(scopeKey, () => setSelectedIds(new Set()));

  // Clear selection when search query, sort/filter, SKU context, or mode changes
  useEffect(() => {
    setSelectedIds(new Set());
  }, [searchQuery, sortKey, filters, epcDetailSelection?.skuKey, epcDetailSelection?.mode]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(P2_ROUTE_PATHS.DETAIL);
  };

  const validSourceEpcs = useMemo(() => {
    if (!selectedTransfer) return [];
    if (selectedTransfer.status === TransferStatus.COMPLETED) {
      return selectedTransfer.receipt?.recordedValidEpcs ?? [];
    }
    return workingReceipt?.recordedValidEpcs ?? [];
  }, [selectedTransfer, workingReceipt?.recordedValidEpcs]);

  const invalidSourceEpcs = useMemo(() => {
    if (
      !selectedTransfer ||
      selectedTransfer.status === TransferStatus.COMPLETED
    ) {
      return [];
    }
    return workingReceipt?.recordedInvalidEpcs ?? [];
  }, [selectedTransfer, workingReceipt?.recordedInvalidEpcs]);

  const grouped = useMemo(() => {
    if (!selectedTransfer?.handoff) return null;
    return computeReceivingSkuGroups(
      selectedTransfer.handoff.dispatchedEpcs,
      validSourceEpcs,
      invalidSourceEpcs
    );
  }, [selectedTransfer?.handoff, validSourceEpcs, invalidSourceEpcs]);

  const targetGroup = useMemo(() => {
    if (!grouped || !epcDetailSelection) return null;
    return (
      grouped.allGroups.find((g) => g.skuKey === epcDetailSelection.skuKey) ??
      null
    );
  }, [grouped, epcDetailSelection]);

  if (!selectedTransfer || !epcDetailSelection) {
    return (
      <MobileAppShell
        screenId="P2-EPC-DETAIL-FALLBACK"
        sourceNodeId="2458:1754"
      >
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={handleClose}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#4A5565]">
            Không có thông tin nhóm SKU cần xem.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] font-semibold text-[#101828] cursor-pointer"
          >
            Đóng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isInvalidMode = epcDetailSelection.mode === 'INVALID';
  const isExpectedMode = epcDetailSelection.mode === 'EXPECTED';
  const isCompletedReadOnly =
    selectedTransfer.status === TransferStatus.COMPLETED;
  const skuCode = targetGroup?.skuCode ?? epcDetailSelection.skuKey;
  const skuName = targetGroup?.skuName ?? '';

  // VALID / EXPECTED EPC DETAIL (Node 2458:1754) — VALID editable in active receiving draft; EXPECTED & COMPLETED strictly read-only
  if (!isInvalidMode) {
    const canEditValid =
      !isExpectedMode && !isCompletedReadOnly && !epcDetailSelection.readOnly;
    const validList: Array<{ epcCode: string; recordedAt?: string }> =
      isExpectedMode
        ? (targetGroup?.expectedEpcs ?? []).map((e) => ({
            epcCode: e.epcCode,
          }))
        : (targetGroup?.validReceivedEpcs ?? []);
    const invalidSiblingList = targetGroup?.invalidRecordedEpcs ?? [];
    const validDescriptor: EpcSortableDescriptor<{
      epcCode: string;
      recordedAt?: string;
    }> = {
      getId: (epc) => epc.epcCode,
      getEpcCode: (epc) => epc.epcCode,
      getScannedAt: (epc) => epc.recordedAt,
      getSourceCategory: () => 'IN_DOCUMENT',
    };
    const validSortOptions = getAvailableEpcSortOptions(validList, validDescriptor);
    const validFilterGroups = getAvailableEpcFilterGroups(validList, validDescriptor);
    const filteredValid = processEpcListPresentation({
      items: validList,
      descriptor: validDescriptor,
      searchQuery,
      searchMode,
      sortKey,
      filters,
    }).visibleRows;
    const visibleValidCodes = filteredValid.map((row) => row.item.epcCode);
    const validSelectAllState = computeSelectAllState(
      visibleValidCodes,
      selectedIds
    );
    const selectedValidCount = countSelectedVisibleIds(
      visibleValidCodes,
      selectedIds
    );
    const hasSearch = searchQuery.trim().length > 0;
    const activeTabKey = isExpectedMode ? 'EXPECTED' : 'VALID';
    const activeTabLabelText = isExpectedMode ? 'Chưa quét' : 'Hợp lệ';
    const validSiblingHint =
      hasSearch && filteredValid.length === 0
        ? findSiblingTabEpcMatch(
            searchQuery,
            activeTabKey,
            [
              {
                key: activeTabKey,
                label: activeTabLabelText,
                epcCodes: validList.map((e) => e.epcCode),
              },
              {
                key: 'INVALID',
                label: 'Không hợp lệ',
                epcCodes: invalidSiblingList.map((e) => e.epcCode),
              },
            ],
            searchMode
          )
        : null;
    const validQrCandidates = [
      ...validList
        .slice(0, 4)
        .map((e) => ({ epcCode: e.epcCode, tabLabel: activeTabLabelText })),
      ...invalidSiblingList
        .slice(0, 2)
        .map((e) => ({ epcCode: e.epcCode, tabLabel: 'Không hợp lệ' })),
    ];

    const handleConfirmBulkRemoveValid = () => {
      if (!canEditValid) return;
      const toRemove = visibleValidCodes.filter((code) =>
        selectedIds.has(code)
      );
      if (toRemove.length === 0) {
        setBulkDeleteConfirmOpen(false);
        return;
      }
      const removed = removeValidEpcs(toRemove);
      setSelectedIds(new Set());
      setBulkDeleteConfirmOpen(false);
      if (removed > 0) {
        showFeedback(
          'success',
          `Đã xóa ${removed} EPC hợp lệ (đã chuyển về Chưa nhận).`
        );
      }
    };

    const handleConfirmSingleRemoveValid = () => {
      if (!canEditValid || !singleValidRemoveCode) return;
      const removed = removeValidEpcs([singleValidRemoveCode]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(singleValidRemoveCode);
        return next;
      });
      setSingleValidRemoveCode(null);
      if (removed > 0) {
        showFeedback(
          'success',
          'Đã xóa 1 EPC hợp lệ (đã chuyển về Chưa nhận).'
        );
      }
    };

    const isReadOnly =
      selectedTransfer.status === TransferStatus.COMPLETED ||
      selectedTransfer.status === TransferStatus.CANCELLED;
    const hasPersistedReceivingDraft =
      selectedTransfer.receipt?.progressStatus ===
      TransferReceivingProgressStatus.SAVED;
    const p2ListPath = resolveModuleReturnDestination('P2');

    const handleRequestReturnToList = () => {
      setReturnSaveError(null);
      if (isReadOnly || !workingReceipt) {
        closeEpcDetail();
        onNavigate(p2ListPath);
        return;
      }
      const decision = evaluateReturnToListGuard({
        lifecycle: 'DRAFT',
        isPersistedDraft: hasPersistedReceivingDraft,
        isDirty: Boolean(workingReceipt.isDirty),
        canSaveDraft: true,
      });
      if (decision.kind === 'DIRECT_NAVIGATE') {
        discardWorkingReceipt();
        closeEpcDetail();
        onNavigate(p2ListPath);
        return;
      }
      setReturnGuardKind(decision.kind);
    };

    const handleReturnSaveAndExit = () => {
      setReturnSaveError(null);
      const res = saveProgress();
      if (!res.success) {
        setReturnSaveError(
          res.errorMessage ?? 'Không thể lưu tạm phiếu nhận. Vui lòng thử lại.'
        );
        return;
      }
      setReturnGuardKind(null);
      closeEpcDetail();
      onNavigate(p2ListPath);
    };

    const handleReturnDiscardOrConfirm = () => {
      setReturnSaveError(null);
      setReturnGuardKind(null);
      discardWorkingReceipt();
      closeEpcDetail();
      onNavigate(p2ListPath);
    };

    return (
      <MobileAppShell
        screenId="P2-VALID-EPC-DETAIL"
        sourceNodeId="2458:1754"
      >
        <AppHeader
          title={isExpectedMode ? 'Danh sách EPC dự kiến' : 'Danh sách EPC hợp lệ'}
          subtitle={skuCode}
          variant="submenu"
          onBack={handleClose}
          backAriaLabel="Quay lại chi tiết phiếu nhận"
          sourceReference="2458:1754"
        />

        <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
          <EpcInlineFeedbackToast feedback={feedback} />

          {/* Summary Card */}
          <div
            className={`bg-white border rounded-[14px] p-[16px] flex items-start justify-between gap-[10px] ${
              isExpectedMode ? 'border-[#E5E7EB]' : 'border-[#B9F8CF]'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-[#101828] break-words">
                {skuCode}
              </p>
              {skuName && (
                <p className="mt-[2px] text-[13px] text-[#6A7282] break-words">
                  {skuName}
                </p>
              )}
            </div>
            <span
              className={`inline-flex items-center px-[10px] py-[3px] rounded-full text-[12px] font-semibold shrink-0 ${
                isExpectedMode
                  ? 'bg-[#F3F4F6] text-[#364153]'
                  : 'bg-[#DCFCE7] text-[#008236]'
              }`}
            >
              {isExpectedMode ? 'Chưa quét' : 'Hợp lệ'}
            </span>
          </div>

          {/* Section Title & Unified Search Bar + R2.4 QR Search */}
          <div className="space-y-[10px]">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              {isExpectedMode
                ? `Danh sách EPC dự kiến (${validList.length})`
                : `Danh sách EPC hợp lệ (${validList.length})`}
            </h2>

            <EpcListSearchBar
              value={searchQuery}
              onChange={setManualSearchQuery}
              searchMode={searchMode}
              onQrScanResult={applyQrSearchResult}
              qrCandidates={validQrCandidates}
              qrContextLabel={`${skuCode} · ${activeTabLabelText}`}
              onQrScannerOpenChange={setQrModalOpen}
              openQrTrigger={qrOpenToken}
              totalCount={validList.length}
              filteredCount={filteredValid.length}
              onOpenSortFilter={() => setSortFilterSheetOpen(true)}
              activeSortFilterCount={activeSortFilterCount}
              sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
              onResetSortFilter={resetSortAndFilters}
            />

            <EpcSortFilterSheet
              open={sortFilterSheetOpen}
              onClose={() => setSortFilterSheetOpen(false)}
              sortOptions={validSortOptions}
              filterGroups={validFilterGroups}
              appliedSortKey={sortKey}
              appliedFilters={filters}
              onApply={applySortAndFilters}
            />

            {canEditValid && visibleValidCodes.length > 0 && (
              <EpcBulkSelectionBar
                visibleCount={visibleValidCodes.length}
                selectedCount={selectedValidCount}
                selectAllState={validSelectAllState}
                onToggleSelectAll={() =>
                  setSelectedIds((prev) =>
                    toggleSelectAllVisibleIds(visibleValidCodes, prev)
                  )
                }
                onRequestBulkDelete={() => setBulkDeleteConfirmOpen(true)}
                variant="valid"
                hideInlineDeleteButton
              />
            )}
          </div>

          {/* Valid EPC Rows */}
          <div className="space-y-[8px]">
            {validList.length === 0 ? (
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-[24px] text-center text-[13px] text-[#6A7282]">
                {isExpectedMode
                  ? 'Không có EPC dự kiến cho SKU này.'
                  : 'Chưa có EPC hợp lệ cho SKU này.'}
              </div>
            ) : filteredValid.length === 0 && hasSearch ? (
              isExpectedMode ? (
                <EpcSearchEmptyState
                  onClearSearch={clearSearch}
                  onRescanQr={requestOpenQrScanner}
                  activeTabLabel="Chưa quét"
                  siblingTabHint={
                    validSiblingHint
                      ? {
                          tabLabel: validSiblingHint.tabLabel,
                          onSwitchTab: handleClose,
                        }
                      : null
                  }
                />
              ) : (
                <EpcSearchEmptyState
                  onClearSearch={clearSearch}
                  onRescanQr={requestOpenQrScanner}
                  activeTabLabel="Hợp lệ"
                  siblingTabHint={
                    validSiblingHint
                      ? {
                          tabLabel: validSiblingHint.tabLabel,
                          onSwitchTab: handleClose,
                        }
                      : null
                  }
                />
              )
            ) : (
              filteredValid.map(({ item: epc, sequenceLabel }) => (
                <div
                  key={epc.epcCode}
                  data-valid-epc-item={epc.epcCode}
                  className={`bg-white border rounded-[12px] px-[14px] py-[12px] flex items-center gap-[8px] ${
                    isExpectedMode ? 'border-[#E5E7EB]' : 'border-[#B9F8CF]'
                  }`}
                >
                  {canEditValid && (
                    <EpcSelectionCheckbox
                      checked={selectedIds.has(epc.epcCode)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          toggleSingleEpcSelection(epc.epcCode, prev)
                        )
                      }
                      ariaLabel={`Chọn EPC hợp lệ ${epc.epcCode}`}
                    />
                  )}
                  <EpcSequenceBadge label={sequenceLabel} />
                  <p className="flex-1 min-w-0 text-[13px] font-semibold font-mono text-[#101828] break-all">
                    {epc.epcCode}
                  </p>
                  <div className="flex items-center gap-[4px] shrink-0">
                    <EpcCopyButton
                      epcCode={epc.epcCode}
                      onCopyFeedback={showFeedback}
                    />
                    {canEditValid && (
                      <button
                        type="button"
                        onClick={() => setSingleValidRemoveCode(epc.epcCode)}
                        aria-label={`Xóa EPC hợp lệ ${epc.epcCode}`}
                        className="w-[34px] h-[34px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FEE2E2] shrink-0 cursor-pointer"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </main>

        {/* R2.4 & R2.5 + Refinement #09 Global Floating Action Menu */}
        <GlobalFloatingActionMenu
          actions={
            [
              ...(canEditValid && validList.length > 0
                ? [
                    {
                      id: 'p2-valid-bulk-remove',
                      label: `Xóa đã chọn (${selectedValidCount})`,
                      icon: <Trash2 className="w-[17px] h-[17px]" />,
                      onClick: () => setBulkDeleteConfirmOpen(true),
                      variant: 'destructive' as const,
                      disabled: selectedValidCount === 0,
                      disabledReason:
                        selectedValidCount === 0
                          ? 'Chọn ít nhất 1 EPC hợp lệ để xóa'
                          : undefined,
                    },
                  ]
                : []),
              {
                id: 'p2-valid-close',
                label: 'Đóng',
                icon: <CloseIcon className="w-[17px] h-[17px]" />,
                onClick: handleClose,
                variant: 'dark' as const,
              },
              createReturnToListFabAction(handleRequestReturnToList, {
                id: 'p2-valid-return-to-list',
              }),
            ] as FloatingActionItem[]
          }
          selectionBadgeCount={canEditValid ? selectedValidCount : 0}
          hidden={
            bulkDeleteConfirmOpen ||
            Boolean(singleValidRemoveCode) ||
            Boolean(returnGuardKind) ||
            qrModalOpen
          }
          sourceNodeId="2458:1754"
        />

        <EpcValidBulkRemoveConfirmationDialog
          open={bulkDeleteConfirmOpen}
          selectedCount={selectedValidCount}
          subNote="Các EPC hợp lệ đã chọn sẽ được gỡ khỏi danh sách đã nhận và quay về trạng thái Chưa nhận (không đánh dấu Mất / LOST và không thay đổi danh sách EPC dự kiến từ phiếu chuyển)."
          onCancel={() => setBulkDeleteConfirmOpen(false)}
          onConfirm={handleConfirmBulkRemoveValid}
        />

        <EpcValidBulkRemoveConfirmationDialog
          open={Boolean(singleValidRemoveCode)}
          selectedCount={1}
          subNote={
            singleValidRemoveCode
              ? `EPC ${singleValidRemoveCode} sẽ được gỡ khỏi danh sách đã nhận và quay về trạng thái Chưa nhận để có thể quét lại nếu cần.`
              : undefined
          }
          onCancel={() => setSingleValidRemoveCode(null)}
          onConfirm={handleConfirmSingleRemoveValid}
        />

        <ReturnToListGuardDialog
          open={Boolean(returnGuardKind)}
          kind={returnGuardKind}
          canSaveDraft
          documentCode={selectedTransfer.documentCode}
          saveError={returnSaveError}
          isSaving={isMutating}
          onStay={() => {
            setReturnSaveError(null);
            setReturnGuardKind(null);
          }}
          onSaveAndReturn={handleReturnSaveAndExit}
          onDiscardAndReturn={handleReturnDiscardOrConfirm}
          onConfirmCleanDraftReturn={handleReturnDiscardOrConfirm}
        />
      </MobileAppShell>
    );
  }

  // INVALID EPC DETAIL & REMOVAL (Nodes 2458:1690 & 2458:1798)
  const invalidList = targetGroup?.invalidRecordedEpcs ?? [];
  const validSiblingList = targetGroup?.validReceivedEpcs ?? [];
  const invalidDescriptor: EpcSortableDescriptor<P2RecordedEpc> = {
    getId: (epc) => epc.epcCode,
    getEpcCode: (epc) => epc.epcCode,
    getScannedAt: (epc) => epc.recordedAt,
    getInvalidReason: (epc) => epc.validationReason,
  };
  const invalidSortOptions = getAvailableEpcSortOptions(invalidList, invalidDescriptor);
  const invalidFilterGroups = getAvailableEpcFilterGroups(invalidList, invalidDescriptor);
  const filteredInvalid = processEpcListPresentation({
    items: invalidList,
    descriptor: invalidDescriptor,
    searchQuery,
    searchMode,
    sortKey,
    filters,
  }).visibleRows;
  const visibleInvalidCodes = filteredInvalid.map((row) => row.item.epcCode);
  const selectAllState = computeSelectAllState(
    visibleInvalidCodes,
    selectedIds
  );
  const selectedVisibleCount = countSelectedVisibleIds(
    visibleInvalidCodes,
    selectedIds
  );
  const hasSearch = searchQuery.trim().length > 0;
  const canEditInvalid = !isCompletedReadOnly;
  const invalidSiblingHint =
    hasSearch && filteredInvalid.length === 0
      ? findSiblingTabEpcMatch(
          searchQuery,
          'INVALID',
          [
            { key: 'INVALID', label: 'Không hợp lệ', epcCodes: invalidList.map((e) => e.epcCode) },
            { key: 'VALID', label: 'Hợp lệ', epcCodes: validSiblingList.map((e) => e.epcCode) },
          ],
          searchMode
        )
      : null;
  const invalidQrCandidates = [
    ...invalidList.slice(0, 4).map((e) => ({ epcCode: e.epcCode, tabLabel: 'Không hợp lệ' })),
    ...validSiblingList.slice(0, 2).map((e) => ({ epcCode: e.epcCode, tabLabel: 'Hợp lệ' })),
  ];

  const handleToggleSelectAll = () => {
    if (!canEditInvalid) return;
    setSelectedIds((prev) =>
      toggleSelectAllVisibleIds(visibleInvalidCodes, prev)
    );
  };

  const handleToggleOne = (code: string) => {
    if (!canEditInvalid) return;
    setSelectedIds((prev) => toggleSingleEpcSelection(code, prev));
  };

  const handleDeleteSingle = (code: string) => {
    if (!canEditInvalid) return;
    removeInvalidEpcs([code]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(code);
      return next;
    });
    showFeedback('success', 'Đã xóa 1 EPC lỗi.');
  };

  const handleConfirmBulkDelete = () => {
    if (!canEditInvalid) return;
    const toDelete = visibleInvalidCodes.filter((code) =>
      selectedIds.has(code)
    );
    if (toDelete.length === 0) {
      setBulkDeleteConfirmOpen(false);
      return;
    }
    removeInvalidEpcs(toDelete);
    setSelectedIds(new Set());
    setBulkDeleteConfirmOpen(false);
    showFeedback('success', `Đã xóa ${toDelete.length} EPC lỗi.`);
  };

  const invalidSourceNodeId =
    invalidList.length === 0 ? '2458:1798' : '2458:1690';

  return (
    <MobileAppShell
      screenId="P2-INVALID-EPC-DETAIL"
      sourceNodeId={invalidSourceNodeId}
    >
      <AppHeader
        title="Danh sách EPC lỗi"
        subtitle={skuCode}
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Quay lại chi tiết phiếu nhận"
        sourceReference={invalidSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
        <EpcInlineFeedbackToast feedback={feedback} />

        {/* Summary Card */}
        <div className="bg-white border border-[#FFC9C9] rounded-[14px] p-[16px] flex items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-[#101828] break-words">
              {skuCode}
            </p>
            {skuName && (
              <p className="mt-[2px] text-[13px] text-[#6A7282] break-words">
                {skuName}
              </p>
            )}
          </div>
          <span className="inline-flex items-center px-[10px] py-[3px] rounded-full bg-[#FFE2E2] text-[#C10007] text-[12px] font-semibold tabular-nums shrink-0">
            {invalidList.length} EPC lỗi
          </span>
        </div>

        {/* Warning Banner (hidden once all invalid EPCs are cleared) */}
        {invalidList.length > 0 && canEditInvalid && (
          <div className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]">
            <AlertTriangle
              size={18}
              className="text-[#E7000B] shrink-0 mt-[1px]"
            />
            <p className="text-[13px] font-medium leading-[18px] text-[#C10007]">
              Phải xử lý tất cả EPC lỗi trước khi hoàn thành phiếu nhận
            </p>
          </div>
        )}

        {/* Search + Bulk Selection + Rows */}
        {invalidList.length > 0 ? (
          <>
            <div className="space-y-[10px]">
              <h2 className="text-[14px] font-semibold text-[#101828]">
                Danh sách EPC lỗi ({invalidList.length})
              </h2>

              <EpcListSearchBar
                value={searchQuery}
                onChange={setManualSearchQuery}
                searchMode={searchMode}
                onQrScanResult={applyQrSearchResult}
                qrCandidates={invalidQrCandidates}
                qrContextLabel={`${skuCode} · Không hợp lệ`}
                onQrScannerOpenChange={setQrModalOpen}
                openQrTrigger={qrOpenToken}
                totalCount={invalidList.length}
                filteredCount={filteredInvalid.length}
                onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                activeSortFilterCount={activeSortFilterCount}
                sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                onResetSortFilter={resetSortAndFilters}
              />

              <EpcSortFilterSheet
                open={sortFilterSheetOpen}
                onClose={() => setSortFilterSheetOpen(false)}
                sortOptions={invalidSortOptions}
                filterGroups={invalidFilterGroups}
                appliedSortKey={sortKey}
                appliedFilters={filters}
                onApply={applySortAndFilters}
              />

              {canEditInvalid && (
                <EpcBulkSelectionBar
                  visibleCount={visibleInvalidCodes.length}
                  selectedCount={selectedVisibleCount}
                  selectAllState={selectAllState}
                  onToggleSelectAll={handleToggleSelectAll}
                  onRequestBulkDelete={() => setBulkDeleteConfirmOpen(true)}
                  hideInlineDeleteButton
                />
              )}
            </div>

            {filteredInvalid.length === 0 && hasSearch ? (
              <EpcSearchEmptyState
                onClearSearch={clearSearch}
                onRescanQr={requestOpenQrScanner}
                activeTabLabel="Không hợp lệ"
                siblingTabHint={
                  invalidSiblingHint
                    ? {
                        tabLabel: invalidSiblingHint.tabLabel,
                        onSwitchTab: handleClose,
                      }
                    : null
                }
              />
            ) : (
              <div className="space-y-[10px]">
                {filteredInvalid.map(({ item: epc, sequenceLabel }) => {
                  const isChecked = selectedIds.has(epc.epcCode);
                  return (
                    <div
                      key={epc.epcCode}
                      data-invalid-epc-item={epc.epcCode}
                      className="bg-white border border-[#FFC9C9] rounded-[12px] p-[12px] flex items-start gap-[8px]"
                    >
                      {canEditInvalid && (
                        <EpcSelectionCheckbox
                          checked={isChecked}
                          onChange={() => handleToggleOne(epc.epcCode)}
                          ariaLabel={`Chọn EPC lỗi ${epc.epcCode}`}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-[6px] min-w-0">
                          <EpcSequenceBadge label={sequenceLabel} />
                          <p className="text-[13px] font-semibold font-mono text-[#101828] break-all min-w-0">
                            {epc.epcCode}
                          </p>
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
                        <p className="mt-[6px] text-[12px] font-medium text-[#C10007] flex items-start gap-[4px] break-words">
                          <AlertTriangle
                            size={14}
                            className="shrink-0 mt-[1px]"
                            aria-hidden="true"
                          />
                          <span>Lý do: {epc.validationReason}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-[4px] shrink-0">
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                        {canEditInvalid && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSingle(epc.epcCode)}
                            aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FEE2E2] shrink-0 cursor-pointer"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Cleared Empty State (Node 2458:1798) */
          <div className="bg-white border border-[#B9F8CF] rounded-[14px] py-[36px] px-[20px] flex flex-col items-center text-center">
            <CheckCircle2 size={36} className="text-[#00A63E]" />
            <p className="mt-[12px] text-[15px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ.
            </p>
          </div>
        )}
      </main>

      {/* R2.4 + Refinement #09 Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          [
            ...(canEditInvalid && invalidList.length > 0
              ? [
                  {
                    id: 'p2-invalid-bulk-delete',
                    label: `Xóa đã chọn (${selectedVisibleCount})`,
                    icon: <Trash2 className="w-[17px] h-[17px]" />,
                    onClick: () => setBulkDeleteConfirmOpen(true),
                    variant: 'destructive' as const,
                    disabled: selectedVisibleCount === 0,
                    disabledReason:
                      selectedVisibleCount === 0
                        ? 'Chọn ít nhất 1 EPC không hợp lệ để xóa'
                        : undefined,
                  },
                ]
              : []),
            {
              id: 'p2-invalid-close',
              label: 'Đóng',
              icon: <CloseIcon className="w-[17px] h-[17px]" />,
              onClick: handleClose,
              variant: 'dark' as const,
            },
            createReturnToListFabAction(
              () => {
                setReturnSaveError(null);
                const p2ListPath = resolveModuleReturnDestination('P2');
                const isReadOnlyView =
                  selectedTransfer.status === TransferStatus.COMPLETED ||
                  selectedTransfer.status === TransferStatus.CANCELLED;
                if (isReadOnlyView || !workingReceipt) {
                  closeEpcDetail();
                  onNavigate(p2ListPath);
                  return;
                }
                const hasPersisted =
                  selectedTransfer.receipt?.progressStatus ===
                  TransferReceivingProgressStatus.SAVED;
                const decision = evaluateReturnToListGuard({
                  lifecycle: 'DRAFT',
                  isPersistedDraft: hasPersisted,
                  isDirty: Boolean(workingReceipt.isDirty),
                  canSaveDraft: true,
                });
                if (decision.kind === 'DIRECT_NAVIGATE') {
                  discardWorkingReceipt();
                  closeEpcDetail();
                  onNavigate(p2ListPath);
                  return;
                }
                setReturnGuardKind(decision.kind);
              },
              { id: 'p2-invalid-return-to-list' }
            ),
          ] as FloatingActionItem[]
        }
        selectionBadgeCount={canEditInvalid ? selectedVisibleCount : 0}
        hidden={bulkDeleteConfirmOpen || Boolean(returnGuardKind) || qrModalOpen}
        sourceNodeId={invalidSourceNodeId}
      />

      {/* Bulk Delete Confirmation Dialog (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0) */}
      <EpcBulkDeleteConfirmationDialog
        open={bulkDeleteConfirmOpen}
        selectedCount={selectedVisibleCount}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft
        documentCode={selectedTransfer.documentCode}
        saveError={returnSaveError}
        isSaving={isMutating}
        onStay={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
        }}
        onSaveAndReturn={() => {
          setReturnSaveError(null);
          const res = saveProgress();
          if (!res.success) {
            setReturnSaveError(
              res.errorMessage ?? 'Không thể lưu tạm phiếu nhận. Vui lòng thử lại.'
            );
            return;
          }
          setReturnGuardKind(null);
          closeEpcDetail();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
        onDiscardAndReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          discardWorkingReceipt();
          closeEpcDetail();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
        onConfirmCleanDraftReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          discardWorkingReceipt();
          closeEpcDetail();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
      />
    </MobileAppShell>
  );
};
