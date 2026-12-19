import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react';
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
  GlobalFloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { computeCanonicalSelectionSignature } from '../../../domain/models/documentCancellation';
import {
  DisposalScannedEpc,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  computeSelectAllState,
  countSelectedVisibleIds,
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
import { InvalidEpcStatusContextRow } from '../../../components/shared/InvalidEpcStatusContextRow';
import { resolveInvalidEpcStatusMeta } from '../../../services/utils/invalidEpcStatusUtils';
import { P7_ROUTE_PATHS } from '../p7Routes';
import {
  getDisposalLifecycleLabel,
  revalidateDraftDisposalDocument,
} from '../services/disposalEpcValidator';
import {
  groupDisposalLinesBySku,
  groupRejectedDisposalEpcsBySku,
} from '../services/disposalSelectors';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 EPC Detail List by SKU Screen — Source 2885:754 (DRAFT editable) & COMPLETED read-only.
 * Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 * - Unified EPC Search Bar, #01 sequence numbers preserved during search, Copy EPC on every row.
 * - DRAFT: keeps single red Trash button on lines; when drifted invalid EPCs exist, adds
 *   3-state Checkbox / Select All & atomic Bulk Delete Confirmation backed by removeEpcsFromActiveDraft (AC-21).
 * - COMPLETED: strictly read-only — ZERO Checkboxes, ZERO Bulk Delete, ZERO Trash button.
 */
export const DisposalEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    activeDocument,
    selectedSkuId,
    selectedSkuMode,
    removeEpcFromActiveDraft,
    removeEpcsFromActiveDraft,
    removeRejectedEpcsFromActiveDraft,
  } = useEpcDisposal();

  const [removeError, setRemoveError] = useState<string | null>(null);
  const [selectedEpcIds, setSelectedEpcIds] = useState<Set<string>>(
    () => new Set()
  );
  const isDraft = activeDocument?.status === EpcDisposalStatus.DRAFT;
  const isCancelled = activeDocument?.status === EpcDisposalStatus.CANCELLED;
  const isInvalidSkuMode = isDraft && selectedSkuMode === 'INVALID';

  const scopeKey = buildPresentationScopeKey({
    moduleId: isInvalidSkuMode ? 'P7_INVALID' : 'P7',
    warehouseId: activeDocument?.warehouseId ?? null,
    documentId: activeDocument?.id ?? null,
    subScopeId: selectedSkuId ?? 'NONE',
  });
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
  } = useScopedEpcPresentation(scopeKey, () => setSelectedEpcIds(new Set()));
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [clearedInvalidBanner, setClearedInvalidBanner] = useState(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const { toast, showFeedback } = useEpcFeedbackToast();

  // Clear selection when SKU, mode, document, search, sort, or filters change
  useEffect(() => {
    setSelectedEpcIds(new Set());
  }, [
    selectedSkuId,
    selectedSkuMode,
    activeDocument?.id,
    searchQuery,
    sortKey,
    filters,
  ]);

  useEffect(() => {
    setClearedInvalidBanner(false);
    setRemoveError(null);
  }, [selectedSkuId, selectedSkuMode, activeDocument?.id]);

  const revalidation = useMemo(() => {
    if (!activeDocument || !isDraft) return undefined;
    return revalidateDraftDisposalDocument(dataset, activeDocument);
  }, [dataset, activeDocument, isDraft]);

  const skuGroup = useMemo(() => {
    if (!activeDocument || !selectedSkuId || isInvalidSkuMode) return null;
    const groups = groupDisposalLinesBySku(activeDocument, revalidation);
    return groups.find((g) => g.skuId === selectedSkuId) ?? null;
  }, [activeDocument, selectedSkuId, isInvalidSkuMode, revalidation]);

  const invalidSkuGroup = useMemo(() => {
    if (!activeDocument || !selectedSkuId || !isInvalidSkuMode) return null;
    const groups = groupRejectedDisposalEpcsBySku(
      activeDocument.rejectedScannedEpcs ?? []
    );
    return groups.find((g) => g.skuKey === selectedSkuId) ?? null;
  }, [activeDocument, selectedSkuId, isInvalidSkuMode]);

  const revalByEpcId = useMemo(
    () =>
      new Map((revalidation?.items ?? []).map((item) => [item.epcId, item])),
    [revalidation]
  );

  const evidenceByEpcId = useMemo(
    () =>
      new Map(
        (activeDocument?.finalDisposalEvidence ?? []).map((ev) => [
          ev.epcId,
          ev,
        ])
      ),
    [activeDocument]
  );

  const epcDescriptor = useMemo<
    EpcSortableDescriptor<NonNullable<typeof skuGroup>['lines'][number]>
  >(
    () => ({
      getId: (line) => line.epcId,
      getEpcCode: (line) => line.epcCode,
      getScannedAt: (line) => line.recordedAt,
      getLifecycleState: (line) => {
        const reval = revalByEpcId.get(line.epcId);
        const evidence = evidenceByEpcId.get(line.epcId);
        const lc = isDraft
          ? reval?.currentLifecycle ?? line.observedLifecycle
          : evidence?.previousLifecycle ?? line.observedLifecycle;
        return getDisposalLifecycleLabel(lc);
      },
      getInvalidReason: (line) => {
        if (!isDraft) return null;
        const reval = revalByEpcId.get(line.epcId);
        return reval && !reval.isStillValid
          ? reval.invalidReason ?? 'Không còn hợp lệ'
          : null;
      },
    }),
    [isDraft, revalByEpcId, evidenceByEpcId]
  );

  const epcPresentation = useMemo(
    () =>
      processEpcListPresentation({
        items: skuGroup?.lines ?? [],
        descriptor: epcDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }),
    [skuGroup?.lines, epcDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const invalidEpcDescriptor = useMemo<
    EpcSortableDescriptor<DisposalScannedEpc>
  >(
    () => ({
      getId: (item) => item.epcCode,
      getEpcCode: (item) => item.epcCode,
      getScannedAt: (item) => item.capturedAt,
      getLifecycleState: (item) =>
        item.observedLifecycle
          ? getDisposalLifecycleLabel(item.observedLifecycle)
          : 'Không xác định',
      getInvalidReason: (item) => item.validationReason ?? 'EPC không hợp lệ',
    }),
    []
  );

  const invalidEpcPresentation = useMemo(
    () =>
      processEpcListPresentation({
        items: invalidSkuGroup?.items ?? [],
        descriptor: invalidEpcDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }),
    [
      invalidSkuGroup?.items,
      invalidEpcDescriptor,
      searchQuery,
      searchMode,
      sortKey,
      filters,
    ]
  );

  const filteredLines = epcPresentation.visibleRows;
  const filteredInvalidRows = invalidEpcPresentation.visibleRows;

  const sortOptions = useMemo(
    () =>
      isInvalidSkuMode
        ? getAvailableEpcSortOptions(
            invalidSkuGroup?.items ?? [],
            invalidEpcDescriptor
          )
        : getAvailableEpcSortOptions(skuGroup?.lines ?? [], epcDescriptor),
    [
      isInvalidSkuMode,
      invalidSkuGroup?.items,
      invalidEpcDescriptor,
      skuGroup?.lines,
      epcDescriptor,
    ]
  );
  const filterGroups = useMemo(
    () =>
      isInvalidSkuMode
        ? getAvailableEpcFilterGroups(
            invalidSkuGroup?.items ?? [],
            invalidEpcDescriptor
          )
        : getAvailableEpcFilterGroups(skuGroup?.lines ?? [], epcDescriptor),
    [
      isInvalidSkuMode,
      invalidSkuGroup?.items,
      invalidEpcDescriptor,
      skuGroup?.lines,
      epcDescriptor,
    ]
  );

  const qrCandidates = useMemo(
    () =>
      isInvalidSkuMode
        ? (invalidSkuGroup?.items ?? []).map((item) => item.epcCode)
        : (skuGroup?.lines ?? []).map((line) => line.epcCode),
    [isInvalidSkuMode, invalidSkuGroup?.items, skuGroup?.lines]
  );

  const totalDriftedInvalidCount = useMemo(() => {
    if (!isDraft || !skuGroup) return 0;
    return skuGroup.lines.filter((line) => {
      const reval = revalByEpcId.get(line.epcId);
      return Boolean(reval && !reval.isStillValid);
    }).length;
  }, [isDraft, skuGroup, revalByEpcId]);

  // R2.5: In editable DRAFT mode, EVERY visible EPC row (valid or invalid) is eligible for bulk removal
  const visibleEditableIds = useMemo(() => {
    if (!isDraft) return [];
    if (isInvalidSkuMode) {
      return filteredInvalidRows.map(({ item }) => item.epcCode);
    }
    return filteredLines.map(({ item }) => item.epcId);
  }, [isDraft, isInvalidSkuMode, filteredInvalidRows, filteredLines]);

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleEditableIds, selectedEpcIds),
    [visibleEditableIds, selectedEpcIds]
  );

  const selectedVisibleIds = useMemo(
    () => visibleEditableIds.filter((id) => selectedEpcIds.has(id)),
    [visibleEditableIds, selectedEpcIds]
  );

  const selectedVisibleCount = useMemo(
    () => countSelectedVisibleIds(visibleEditableIds, selectedEpcIds),
    [visibleEditableIds, selectedEpcIds]
  );

  const selectedIncludesValid = useMemo(() => {
    if (isInvalidSkuMode) return false;
    return selectedVisibleIds.some((id) => {
      const reval = revalByEpcId.get(id);
      return !reval || reval.isStillValid;
    });
  }, [isInvalidSkuMode, selectedVisibleIds, revalByEpcId]);

  const handleSearchChange = (nextQuery: string) => {
    setManualSearchQuery(nextQuery);
    setSelectedEpcIds(new Set());
  };

  const handleQrSearchResult = (epcCode: string) => {
    applyQrSearchResult(epcCode);
    setSelectedEpcIds(new Set());
  };

  const handleClearSearch = () => {
    clearSearch();
    setSelectedEpcIds(new Set());
  };

  const handleRemoveEpc = (epcId: string, wasInvalid: boolean) => {
    setRemoveError(null);
    const res = removeEpcFromActiveDraft(epcId);
    if (!res.success) {
      if (res.errorMessage) setRemoveError(res.errorMessage);
      return;
    }
    setSelectedEpcIds((prev) => {
      const next = new Set(prev);
      next.delete(epcId);
      return next;
    });
    if (wasInvalid) {
      if (totalDriftedInvalidCount <= 1) {
        setClearedInvalidBanner(true);
      }
      showFeedback('Đã xóa 1 EPC lỗi.', true);
    } else {
      showFeedback('Đã xóa 1 EPC khỏi phiếu xuất hủy tạm.', true);
    }
  };

  const handleRemoveRejectedEpc = (epcCode: string) => {
    setRemoveError(null);
    const res = removeRejectedEpcsFromActiveDraft([epcCode]);
    if (!res.success) {
      if (res.errorMessage) setRemoveError(res.errorMessage);
      return;
    }
    setSelectedEpcIds((prev) => {
      const next = new Set(prev);
      next.delete(epcCode);
      return next;
    });
    showFeedback('Đã xóa 1 EPC không hợp lệ.', true);
  };

  const handleConfirmBulkDelete = () => {
    const targets = visibleEditableIds.filter((id) => selectedEpcIds.has(id));
    setBulkDeleteConfirmOpen(false);
    if (targets.length === 0) return;

    setRemoveError(null);

    if (isInvalidSkuMode) {
      const res = removeRejectedEpcsFromActiveDraft(targets);
      if (!res.success) {
        setRemoveError(
          res.errorMessage ??
            'Không thể xóa các EPC không hợp lệ đã chọn. Dữ liệu cũ vẫn được giữ nguyên.'
        );
        return;
      }
      setSelectedEpcIds(new Set());
      showFeedback(`Đã xóa ${res.removedCount} EPC không hợp lệ.`, true);
      return;
    }

    const removedInvalidCount = targets.filter((id) => {
      const reval = revalByEpcId.get(id);
      return Boolean(reval && !reval.isStillValid);
    }).length;

    const sig = computeCanonicalSelectionSignature(targets);
    const res = removeEpcsFromActiveDraft(targets, {
      expectedSelectionSignature: sig,
      strictSelectionValidation: true,
    });
    if (!res.success) {
      setRemoveError(
        res.errorMessage ??
          'Không thể xóa các EPC đã chọn. Dữ liệu cũ vẫn được giữ nguyên.'
      );
      return;
    }

    setSelectedEpcIds(new Set());
    if (
      removedInvalidCount > 0 &&
      totalDriftedInvalidCount - removedInvalidCount <= 0
    ) {
      setClearedInvalidBanner(true);
    }
    showFeedback(
      selectedIncludesValid
        ? `Đã xóa ${res.removedCount} EPC khỏi phiếu xuất hủy tạm.`
        : `Đã xóa ${res.removedCount} EPC lỗi.`,
      true
    );
  };

  const handleClose = () => {
    onNavigate(P7_ROUTE_PATHS.DETAIL);
  };

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isDraft,
      isPersistedDraft: isDraft,
      isDirty: false,
      isReadOnly: !isDraft,
    });
    if (decision.mode === 'DIRECT') {
      onNavigate(P7_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  const isSearchActive = searchQuery.trim().length > 0;

  if (!activeDocument) {
    return (
      <MobileAppShell screenId="P7-EPC-DETAIL-EMPTY" sourceNodeId="2885:754">
        <AppHeader
          title="Danh sách EPC"
          variant="submenu"
          onBack={() => onNavigate(P7_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#6A7282]">
            Không tìm thấy thông tin phiếu xuất hủy.
          </p>
        </main>
      </MobileAppShell>
    );
  }

  return (
    <MobileAppShell
      screenId={isInvalidSkuMode ? 'P7-INVALID-EPC-DETAIL' : 'P7-EPC-DETAIL'}
      sourceNodeId="2885:754"
    >
      <AppHeader
        title={isInvalidSkuMode ? 'Danh sách EPC không hợp lệ' : 'Danh sách EPC'}
        subtitle={
          isInvalidSkuMode ? invalidSkuGroup?.skuCode : skuGroup?.skuCode
        }
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Quay lại chi tiết phiếu xuất hủy"
        sourceReference="2885:754"
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[96px] space-y-[14px]">
        <EpcInlineFeedbackToast toast={toast} />

        {removeError && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[10px] text-[12px] text-[#C10007] flex items-start gap-[8px]"
          >
            <AlertTriangle size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span>{removeError}</span>
          </div>
        )}

        {isInvalidSkuMode ? (
          !invalidSkuGroup ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[14px] px-[16px] py-[32px] text-center">
              <p className="text-[15px] font-semibold text-[#008236]">
                Đã xóa hết EPC không hợp lệ cho SKU này
              </p>
              <p className="mt-[6px] text-[13px] text-[#6A7282]">
                Nhấn “Đóng” để quay lại chi tiết phiếu xuất hủy.
              </p>
            </div>
          ) : (
            <>
              {/* Invalid SKU Summary Card */}
              <section className="bg-white border border-[#FFC9C9] rounded-[14px] p-[16px]">
                <div className="flex items-center justify-between gap-[8px]">
                  <h2 className="text-[16px] font-bold text-[#101828] break-all">
                    {invalidSkuGroup.skuCode}
                  </h2>
                  <span className="inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold shrink-0 bg-[#FFE2E2] text-[#C10007]">
                    Không hợp lệ
                  </span>
                </div>
                <p className="mt-[6px] text-[13px] text-[#4A5565] leading-[18px]">
                  {invalidSkuGroup.productName}
                </p>
                <p className="mt-[8px] text-[14px] font-semibold text-[#C10007] tabular-nums">
                  {invalidSkuGroup.epcCount} EPC lỗi
                </p>
              </section>

              {/* Invalid EPCs of this SKU */}
              <section className="space-y-[10px]">
                <h3 className="text-[15px] font-semibold text-[#101828] tabular-nums">
                  Danh sách EPC không hợp lệ ({invalidSkuGroup.epcCount})
                </h3>

                {invalidSkuGroup.items.length > 0 && (
                  <EpcListSearchBar
                    value={searchQuery}
                    onChange={handleSearchChange}
                    searchMode={searchMode}
                    onQrScanResult={handleQrSearchResult}
                    qrCandidates={qrCandidates}
                    qrContextLabel={invalidSkuGroup.skuCode}
                    onQrScannerOpenChange={setQrModalOpen}
                    openQrTrigger={qrOpenToken}
                    visibleCount={filteredInvalidRows.length}
                    totalCount={invalidSkuGroup.items.length}
                    onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                    activeSortFilterCount={activeSortFilterCount}
                    sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                    onResetSortFilter={resetSortAndFilters}
                  />
                )}

                {visibleEditableIds.length > 0 && (
                  <EpcBulkSelectionBar
                    variant="invalid"
                    selectAllState={selectAllState}
                    selectedCount={selectedVisibleCount}
                    visibleCount={visibleEditableIds.length}
                    onToggleSelectAll={() =>
                      setSelectedEpcIds((prev) =>
                        toggleSelectAllVisibleIds(visibleEditableIds, prev)
                      )
                    }
                    onDeleteSelected={() => setBulkDeleteConfirmOpen(true)}
                    hideInlineDeleteButton
                  />
                )}

                {filteredInvalidRows.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      handleClearSearch();
                      resetSortAndFilters();
                    }}
                    onRescanQr={requestOpenQrScanner}
                  />
                ) : (
                  <div className="space-y-[10px]">
                    {filteredInvalidRows.map(({ item, sequenceLabel }) => {
                      const isSelected = selectedEpcIds.has(item.epcCode);
                      return (
                        <div
                          key={item.epcCode}
                          className={`bg-white rounded-[10px] p-[12px] border transition-colors ${
                            isSelected
                              ? 'border-[#155DFC] bg-[#F8FAFF]'
                              : 'border-[#FFC9C9]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-[8px]">
                            <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                              <div className="shrink-0 -ml-[6px] -mt-[6px]">
                                <EpcSelectionCheckbox
                                  checked={isSelected}
                                  onChange={() =>
                                    setSelectedEpcIds((prev) =>
                                      toggleSingleEpcSelection(
                                        item.epcCode,
                                        prev
                                      )
                                    )
                                  }
                                  ariaLabel={`Chọn EPC không hợp lệ ${item.epcCode}`}
                                />
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-[6px] min-w-0">
                                  <EpcSequenceBadge
                                    sequenceLabel={sequenceLabel}
                                    tone="danger"
                                  />
                                  <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                                    {item.epcCode}
                                  </p>
                                </div>

                                {(() => {
                                  const statusMeta = resolveInvalidEpcStatusMeta(
                                    dataset,
                                    item.epcCode,
                                    {
                                      observedLifecycle: item.observedLifecycle,
                                      observedWarehouseId:
                                        item.observedWarehouseId,
                                      observedWarehouseName:
                                        item.observedWarehouseName,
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
                                  <span>
                                    Lý do:{' '}
                                    {item.validationReason ?? 'EPC không hợp lệ'}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-[4px] shrink-0">
                              <EpcCopyButton
                                epcCode={item.epcCode}
                                onCopied={showFeedback}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveRejectedEpc(item.epcCode)
                                }
                                aria-label={`Xóa EPC không hợp lệ ${item.epcCode}`}
                                className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] shrink-0 transition-colors cursor-pointer"
                              >
                                <Trash2 size={17} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )
        ) : !skuGroup ? (
          <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[14px] px-[16px] py-[32px] text-center">
            <p className="text-[15px] font-semibold text-[#101828]">
              Không còn EPC nào cho SKU này
            </p>
            <p className="mt-[6px] text-[13px] text-[#6A7282]">
              Tất cả EPC của SKU này đã được xóa khỏi phiếu tạm. Nhấn “Đóng” để
              quay lại chi tiết phiếu.
            </p>
          </div>
        ) : (
          <>
            {/* Summary Card (Source 2885:754: white card, #B9F8CF border, 14px radius) */}
            <section className="bg-white border border-[#B9F8CF] rounded-[14px] p-[16px]">
              <div className="flex items-center justify-between gap-[8px]">
                <h2 className="text-[16px] font-bold text-[#101828] break-all">
                  {skuGroup.skuCode}
                </h2>
                <span
                  className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold shrink-0 ${
                    isCancelled
                      ? 'bg-[#FEF2F2] text-[#C10007]'
                      : 'bg-[#DCFCE7] text-[#008236]'
                  }`}
                >
                  {isDraft ? 'Hợp lệ' : isCancelled ? 'Đã hủy' : 'Đã xuất hủy'}
                </span>
              </div>
              <p className="mt-[6px] text-[13px] text-[#4A5565] leading-[18px]">
                {skuGroup.productName}
              </p>
              <p className="mt-[8px] text-[14px] font-semibold text-[#101828] tabular-nums">
                {skuGroup.epcCount} EPC
              </p>
            </section>

            {/* EPC Cards Section */}
            <section className="space-y-[10px]">
              <h3 className="text-[15px] font-semibold text-[#101828] tabular-nums">
                {isDraft
                  ? `Danh sách EPC (${skuGroup.epcCount})`
                  : isCancelled
                    ? `Danh sách EPC tại thời điểm hủy (${skuGroup.epcCount})`
                    : `Danh sách EPC đã xuất hủy (${skuGroup.epcCount})`}
              </h3>

              {/* Cleared drifted-invalid confirmation banner */}
              {isDraft &&
                clearedInvalidBanner &&
                totalDriftedInvalidCount === 0 &&
                !isSearchActive && (
                  <div className="rounded-[12px] bg-[#F0FDF4] border border-[#B9F8CF] px-[12px] py-[10px] flex items-center gap-[8px] text-[13px] font-medium text-[#008236]">
                    <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
                    <span>Đã xử lý hết EPC không hợp lệ.</span>
                  </div>
                )}

              {/* Unified Search Bar + QR Search + Sort/Filter (DRAFT, COMPLETED, and CANCELLED read-only) */}
              {skuGroup.lines.length > 0 && (
                <EpcListSearchBar
                  value={searchQuery}
                  onChange={handleSearchChange}
                  searchMode={searchMode}
                  onQrScanResult={handleQrSearchResult}
                  qrCandidates={qrCandidates}
                  qrContextLabel={skuGroup.skuCode}
                  onQrScannerOpenChange={setQrModalOpen}
                  openQrTrigger={qrOpenToken}
                  visibleCount={filteredLines.length}
                  totalCount={skuGroup.lines.length}
                  onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                  activeSortFilterCount={activeSortFilterCount}
                  sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                  onResetSortFilter={resetSortAndFilters}
                />
              )}

              {/* Bulk selection bar for editable DRAFT EPCs (valid & invalid; NEVER on COMPLETED or CANCELLED) */}
              {isDraft && visibleEditableIds.length > 0 && (
                <EpcBulkSelectionBar
                  variant="valid"
                  selectAllState={selectAllState}
                  selectedCount={selectedVisibleCount}
                  visibleCount={visibleEditableIds.length}
                  onToggleSelectAll={() =>
                    setSelectedEpcIds((prev) =>
                      toggleSelectAllVisibleIds(visibleEditableIds, prev)
                    )
                  }
                  onDeleteSelected={() => setBulkDeleteConfirmOpen(true)}
                  hideInlineDeleteButton
                />
              )}

              {filteredLines.length === 0 ? (
                <EpcSearchEmptyState
                  onClearSearch={() => {
                    handleClearSearch();
                    resetSortAndFilters();
                  }}
                  onRescanQr={requestOpenQrScanner}
                />
              ) : (
                <div className="space-y-[10px]">
                  {filteredLines.map(({ item: line, sequenceLabel }) => {
                    const reval = revalByEpcId.get(line.epcId);
                    const evidence = evidenceByEpcId.get(line.epcId);

                    const displayLifecycle = isDraft
                      ? reval?.currentLifecycle ?? line.observedLifecycle
                      : evidence?.previousLifecycle ?? line.observedLifecycle;
                    const displayWarehouse = isDraft
                      ? reval?.currentWarehouseName ?? line.observedWarehouseName
                      : evidence?.previousWarehouseName ??
                        line.observedWarehouseName;

                    const isInvalidNow = Boolean(
                      isDraft && reval && !reval.isStillValid
                    );
                    const hasMaterialDrift = Boolean(
                      isDraft &&
                        reval &&
                        reval.isStillValid &&
                        reval.hasMaterialChange
                    );
                    const isSelected = isDraft && selectedEpcIds.has(line.epcId);

                    const lifecycleBadgeClass = isInvalidNow
                      ? 'bg-[#FFE2E2] text-[#C10007]'
                      : displayLifecycle === 'LOST'
                        ? 'bg-[#FEF9C2] text-[#A65F00]'
                        : 'bg-[#DCFCE7] text-[#008236]';

                    return (
                      <div
                        key={line.epcId}
                        className={`bg-white rounded-[10px] p-[12px] border transition-colors ${
                          isSelected
                            ? 'border-[#155DFC] bg-[#F8FAFF]'
                            : isInvalidNow
                              ? 'border-[#FFC9C9]'
                              : hasMaterialDrift
                                ? 'border-[#FDE68A]'
                                : 'border-[#B9F8CF]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-[8px]">
                          <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                            {/* Checkbox on ALL editable DRAFT EPCs (NEVER on COMPLETED or CANCELLED) */}
                            {isDraft && (
                              <div className="shrink-0 -ml-[6px] -mt-[6px]">
                                <EpcSelectionCheckbox
                                  checked={isSelected}
                                  onChange={() =>
                                    setSelectedEpcIds((prev) =>
                                      toggleSingleEpcSelection(line.epcId, prev)
                                    )
                                  }
                                  ariaLabel={`Chọn EPC ${line.epcCode}`}
                                />
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-[6px] min-w-0">
                                <EpcSequenceBadge
                                  sequenceLabel={sequenceLabel}
                                  tone={isInvalidNow ? 'danger' : 'neutral'}
                                />
                                <p className="text-[14px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                                  {line.epcCode}
                                </p>
                              </div>

                              <div className="mt-[6px] flex items-center flex-wrap gap-[6px]">
                                <span
                                  className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold ${lifecycleBadgeClass}`}
                                >
                                  {getDisposalLifecycleLabel(displayLifecycle)}
                                </span>
                                <span className="text-[12px] text-[#4A5565]">
                                  {displayWarehouse}
                                </span>
                              </div>

                              {!isDraft && evidence && (
                                <p className="mt-[6px] text-[12px] text-[#6A7282]">
                                  Trạng thái lúc ghi nhận:{' '}
                                  <span className="font-medium text-[#364153]">
                                    {getDisposalLifecycleLabel(
                                      evidence.previousLifecycle
                                    )}
                                  </span>
                                  {' • '}
                                  {evidence.inventoryDeduction > 0
                                    ? `Đã trừ ${evidence.inventoryDeduction} tồn kho`
                                    : 'Trừ 0 tồn kho khả dụng (Mất)'}
                                </p>
                              )}

                              {isInvalidNow && reval?.invalidReason && (
                                <p className="mt-[6px] text-[12px] font-medium text-[#C10007] flex items-start gap-[4px]">
                                  <AlertTriangle
                                    size={14}
                                    className="shrink-0 mt-[1px]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    Không còn hợp lệ: {reval.invalidReason}
                                  </span>
                                </p>
                              )}

                              {hasMaterialDrift && reval?.changeDescription && (
                                <p className="mt-[6px] text-[12px] text-[#A65F00]">
                                  {reval.changeDescription}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-[4px] shrink-0">
                            <EpcCopyButton
                              epcCode={line.epcCode}
                              onCopied={showFeedback}
                            />

                            {/* Remove EPC from DRAFT ONLY — never shown on COMPLETED */}
                            {isDraft && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveEpc(line.epcId, isInvalidNow)
                                }
                                aria-label={`Xóa EPC ${line.epcCode} khỏi phiếu tạm`}
                                className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] shrink-0 transition-colors cursor-pointer"
                              >
                                <Trash2 size={17} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <GlobalFloatingActionMenu
        actions={[
          ...(isDraft && selectedVisibleCount > 0
            ? [
                {
                  id: 'delete-selected',
                  label: `Xóa đã chọn (${selectedVisibleCount})`,
                  tone: 'danger' as const,
                  icon: <Trash2 size={17} aria-hidden="true" />,
                  onClick: () => setBulkDeleteConfirmOpen(true),
                } satisfies GlobalFloatingActionItem,
              ]
            : []),
          {
            id: 'close',
            label: 'Đóng',
            tone: 'neutral',
            icon: <X size={17} aria-hidden="true" />,
            onClick: handleClose,
          },
          createReturnToListFabAction(handleRequestReturnToList, {
            id: 'p7-epc-detail-return-to-list',
          }),
        ]}
        selectionBadgeCount={isDraft ? selectedVisibleCount : 0}
        hidden={
          bulkDeleteConfirmOpen ||
          qrModalOpen ||
          sortFilterSheetOpen ||
          returnGuardMode !== null
        }
      />

      <EpcSortFilterSheet
        open={sortFilterSheetOpen}
        onClose={() => setSortFilterSheetOpen(false)}
        sortOptions={sortOptions}
        filterGroups={filterGroups}
        appliedSortKey={sortKey}
        appliedFilters={filters}
        onApply={applySortAndFilters}
      />

      {/* Bulk EPC Remove Confirmation Dialog (DRAFT ONLY) */}
      {isDraft &&
        (selectedIncludesValid ? (
          <EpcValidBulkRemoveConfirmationDialog
            open={bulkDeleteConfirmOpen}
            selectedCount={selectedVisibleCount}
            bodyText={`Bạn có chắc muốn xóa ${selectedVisibleCount} EPC đã chọn khỏi phiếu xuất hủy tạm không?`}
            subNote="Thao tác chỉ gỡ EPC khỏi phiếu xuất hủy tạm này. Không xóa dữ liệu gốc EPC, không chuyển sang Đã xuất hủy và không trừ tồn kho."
            onCancel={() => setBulkDeleteConfirmOpen(false)}
            onConfirm={handleConfirmBulkDelete}
          />
        ) : (
          <EpcBulkDeleteConfirmationDialog
            open={bulkDeleteConfirmOpen}
            selectedCount={selectedVisibleCount}
            onCancel={() => setBulkDeleteConfirmOpen(false)}
            onConfirm={handleConfirmBulkDelete}
          />
        ))}

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          onNavigate(P7_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
