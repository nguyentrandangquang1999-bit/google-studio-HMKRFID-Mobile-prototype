/**
 * Phase 06, Phase 07 R2.0 & R2.2 — P10: Danh sách EPC (SKU-Scoped EPC Detail & Error Resolution)
 * Covers Figma V2 Nodes: 1710:1029, 1710:1152, 1710:1198, 1710:1270, 1710:1425, 1710:1670, 1710:2223.
 *
 * Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 * - Canonical tab labels: "Hợp lệ" & "Không hợp lệ".
 * - Unified EpcListSearchBar & EpcSearchEmptyState preserving search/tab across P4 Radar round-trips.
 * - Sequence badge (#01, #02, ...) preserved during search & Copy EPC icon on every row.
 * - 3-state Search-Scoped Checkbox / Select All & Bulk Delete Confirmation on editable INVALID tab ONLY.
 * - Completed read-only (1710:2223): ZERO Checkboxes, ZERO Bulk Delete, ZERO Trash.
 */

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Radar,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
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
import { InvalidEpcStatusContextRow } from '../../../components/shared/InvalidEpcStatusContextRow';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  isPackingListDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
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
import { P4_ROUTE_PATHS } from '../../epc-radar/p4Routes';
import { useEpcRadar } from '../../epc-radar/state/EpcRadarContext';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  buildCommittedReceiptLineViews,
  computePackingListSummary,
} from '../services/packingListReadModel';
import { RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE } from '../services/supplierReceivingCompletionService';
import { revalidateDraftAgainstLiveDataset } from '../services/supplierReceivingDraftService';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const ReceivingEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    receivingDocuments,
    workingReceipt,
    workingReceiptDirty,
    isWorkingReceiptPersistedDraft,
    receiptEntryOrigin,
    activeReceiptLineId,
    unassignEpcCandidate,
    unassignEpcCandidates,
    resolveInvalidObservation,
    resolveInvalidObservations,
    restoreWorkingReceiptSnapshot,
    saveCurrentDraft,
    discardWorkingEdits,
    showToast,
    epcDetailStrictEditMode,
    epcDetailUiState,
    setEpcDetailUiState,
  } = usePackingReceiving();

  const { openContextualRadar } = useEpcRadar();

  const [selectedInvalidObsIds, setSelectedInvalidObsIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [selectedValidCandidateIds, setSelectedValidCandidateIds] = useState<
    Set<string>
  >(() => new Set());
  const [validBulkRemoveConfirmOpen, setValidBulkRemoveConfirmOpen] =
    useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [returnGuardOpen, setReturnGuardOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnCanSaveDraft, setReturnCanSaveDraft] = useState(false);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;
  const isCancelled =
    workingReceipt?.status === SupplierReceivingStatus.CANCELLED;
  const isReadOnly = isCompleted || isCancelled;

  const activeTab = epcDetailUiState.activeTab;
  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P10',
    warehouseId: activeWarehouse.id,
    documentId: workingReceipt?.id ?? null,
    subScopeId: activeReceiptLineId ?? 'NONE',
    tabId: isCompleted ? 'COMPLETED_VALID' : activeTab,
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
  } = useScopedEpcPresentation(scopeKey, () => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
  });

  // Capture initial strict-edit snapshot once per line editing session (preserved across Radar round-trip)
  useEffect(() => {
    if (!workingReceipt || isReadOnly || !activeReceiptLineId) return;
    setEpcDetailUiState((prev) => {
      if (prev.lineId === activeReceiptLineId && prev.strictEditSnapshot) {
        return prev;
      }
      return {
        lineId: activeReceiptLineId,
        activeTab: prev.lineId === activeReceiptLineId ? prev.activeTab : 'VALID',
        searchQuery: prev.lineId === activeReceiptLineId ? prev.searchQuery : '',
        strictEditSnapshot: workingReceipt,
      };
    });
  }, [activeReceiptLineId, isReadOnly, setEpcDetailUiState, workingReceipt]);

  // Clear selection when switching SKU lines, search, sort, or filters (AC-20)
  useEffect(() => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
  }, [activeReceiptLineId, activeTab, searchQuery, sortKey, filters]);

  const sourcePl = useMemo(() => {
    if (!workingReceipt) return null;
    const found = dataset.packingLists.find(
      (doc) =>
        isPackingListDocument(doc) && doc.id === workingReceipt.packingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, workingReceipt]);

  const plSummary = useMemo(
    () =>
      sourcePl ? computePackingListSummary(sourcePl, receivingDocuments) : null,
    [sourcePl, receivingDocuments]
  );

  const frozenSkuLine = useMemo(() => {
    if (!workingReceipt || !isCancelled) return null;
    const lines =
      workingReceipt.cancellationSnapshot?.frozenData?.frozenSkuLines;
    if (!lines) return null;
    return (
      lines.find((l) => l.packingListLineId === activeReceiptLineId) ?? null
    );
  }, [workingReceipt, isCancelled, activeReceiptLineId]);

  const line = useMemo(() => {
    if (!workingReceipt) return null;
    const sourceLines =
      isCancelled && workingReceipt.cancellationSnapshot?.frozenData
        ? workingReceipt.cancellationSnapshot.frozenData.receiptLines
        : workingReceipt.receiptLines;
    return (
      sourceLines.find((l) => l.packingListLineId === activeReceiptLineId) ??
      null
    );
  }, [workingReceipt, activeReceiptLineId, isCancelled]);

  const committedLine = useMemo(() => {
    if (!workingReceipt || !isCompleted) return null;
    const views = buildCommittedReceiptLineViews(
      workingReceipt,
      plSummary,
      receivingDocuments
    );
    return views.find((cl) => cl.packingListLineId === activeReceiptLineId) ?? null;
  }, [workingReceipt, isCompleted, plSummary, receivingDocuments, activeReceiptLineId]);

  const staleMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!workingReceipt || isReadOnly) return map;
    const report = revalidateDraftAgainstLiveDataset(
      dataset,
      workingReceipt,
      activeWarehouse.id
    );
    for (const c of report.staleConflicts) {
      map.set(c.candidateId, c.reason);
    }
    return map;
  }, [dataset, workingReceipt, activeWarehouse.id, isReadOnly]);

  const allValidItems = useMemo(
    () =>
      isCompleted
        ? (committedLine?.committedEpcs ?? []).map((e) => ({
            id: e.epcId,
            code: e.canonicalEpcCode,
            batchCode: e.sourceBatchCode,
            scannedAt: undefined as string | undefined,
            staleReason: undefined as string | undefined,
          }))
        : (
            (isCancelled && frozenSkuLine
              ? frozenSkuLine.pendingAcceptedEpcs
              : line?.pendingAcceptedEpcs) ?? []
          ).map((c) => ({
            id: c.candidateId,
            code: c.canonicalEpcCode,
            batchCode: c.sourceBatchCode,
            scannedAt: c.capturedAt,
            staleReason: isCancelled ? undefined : staleMap.get(c.candidateId),
          })),
    [isCompleted, isCancelled, committedLine, frozenSkuLine, line, staleMap]
  );

  const unresolvedInvalids = useMemo(
    () =>
      isCompleted
        ? []
        : (
            (isCancelled && frozenSkuLine
              ? frozenSkuLine.pendingInvalidObservations
              : line?.pendingInvalidObservations) ?? []
          ).filter((o) => !o.resolved),
    [isCompleted, isCancelled, frozenSkuLine, line]
  );

  const prevLineUnresolvedRef = React.useRef<number>(unresolvedInvalids.length);
  const trackedLineIdRef = React.useRef<string | null>(activeReceiptLineId);

  useEffect(() => {
    if (trackedLineIdRef.current !== activeReceiptLineId) {
      trackedLineIdRef.current = activeReceiptLineId;
      prevLineUnresolvedRef.current = unresolvedInvalids.length;
      return;
    }
    if (
      !isReadOnly &&
      prevLineUnresolvedRef.current > 0 &&
      unresolvedInvalids.length === 0 &&
      activeTab === 'INVALID'
    ) {
      setEpcDetailUiState((prev) => ({ ...prev, activeTab: 'VALID' }));
    }
    prevLineUnresolvedRef.current = unresolvedInvalids.length;
  }, [
    activeReceiptLineId,
    unresolvedInvalids.length,
    activeTab,
    isReadOnly,
    setEpcDetailUiState,
  ]);

  const validDescriptor = useMemo<
    EpcSortableDescriptor<(typeof allValidItems)[number]>
  >(
    () => ({
      getId: (item) => item.id,
      getEpcCode: (item) => item.code,
      getScannedAt: (item) => item.scannedAt,
      getInvalidReason: (item) => item.staleReason,
    }),
    []
  );

  const invalidDescriptor = useMemo<
    EpcSortableDescriptor<(typeof unresolvedInvalids)[number]>
  >(
    () => ({
      getId: (obs) => obs.observationId,
      getEpcCode: (obs) => obs.canonicalEpcCode,
      getScannedAt: (obs) => obs.capturedAt,
      getInvalidReason: (obs) => obs.reason,
    }),
    []
  );

  const filteredValidRows = useMemo(
    () =>
      processEpcListPresentation({
        items: allValidItems,
        descriptor: validDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [allValidItems, validDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const filteredInvalidRows = useMemo(
    () =>
      processEpcListPresentation({
        items: unresolvedInvalids,
        descriptor: invalidDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [unresolvedInvalids, invalidDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const activeSortOptions = useMemo(() => {
    if (isCompleted || activeTab === 'VALID') {
      return getAvailableEpcSortOptions(allValidItems, validDescriptor);
    }
    return getAvailableEpcSortOptions(unresolvedInvalids, invalidDescriptor);
  }, [isCompleted, activeTab, allValidItems, unresolvedInvalids, validDescriptor, invalidDescriptor]);

  const activeFilterGroups = useMemo(() => {
    if (isCompleted || activeTab === 'VALID') {
      return getAvailableEpcFilterGroups(allValidItems, validDescriptor);
    }
    return getAvailableEpcFilterGroups(unresolvedInvalids, invalidDescriptor);
  }, [isCompleted, activeTab, allValidItems, unresolvedInvalids, validDescriptor, invalidDescriptor]);

  const qrCandidates = useMemo(
    () =>
      Array.from(
        new Set([
          ...allValidItems.map((i) => i.code),
          ...unresolvedInvalids.map((o) => o.canonicalEpcCode),
        ])
      ),
    [allValidItems, unresolvedInvalids]
  );

  const siblingTabMatch = useMemo(() => {
    if (isCompleted || !searchQuery.trim()) return null;
    const otherTabs =
      activeTab === 'VALID'
        ? [
            {
              tabId: 'INVALID',
              tabLabel: 'Không hợp lệ',
              epcCodes: unresolvedInvalids.map((o) => o.canonicalEpcCode),
            },
          ]
        : [
            {
              tabId: 'VALID',
              tabLabel: 'Hợp lệ',
              epcCodes: allValidItems.map((i) => i.code),
            },
          ];
    return findSiblingTabEpcMatch(searchQuery, otherTabs);
  }, [isCompleted, searchQuery, activeTab, allValidItems, unresolvedInvalids]);

  const visibleInvalidObsIds = useMemo(
    () => filteredInvalidRows.map((row) => row.item.observationId),
    [filteredInvalidRows]
  );

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleInvalidObsIds, selectedInvalidObsIds),
    [visibleInvalidObsIds, selectedInvalidObsIds]
  );

  const selectedVisibleInvalidCount = useMemo(
    () => countSelectedVisibleIds(visibleInvalidObsIds, selectedInvalidObsIds),
    [visibleInvalidObsIds, selectedInvalidObsIds]
  );

  const visibleValidCandidateIds = useMemo(
    () => (isReadOnly ? [] : filteredValidRows.map((row) => row.item.id)),
    [isReadOnly, filteredValidRows]
  );

  const validSelectAllState = useMemo(
    () =>
      computeSelectAllState(
        visibleValidCandidateIds,
        selectedValidCandidateIds
      ),
    [visibleValidCandidateIds, selectedValidCandidateIds]
  );

  const selectedVisibleValidCount = useMemo(
    () =>
      countSelectedVisibleIds(
        visibleValidCandidateIds,
        selectedValidCandidateIds
      ),
    [visibleValidCandidateIds, selectedValidCandidateIds]
  );

  if (!workingReceipt || (!line && !committedLine)) {
    return (
      <MobileAppShell screenId="P10-EPC-DETAIL" sourceNodeId="1710:1029">
        <AppHeader
          title="Danh sách EPC"
          onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa chọn dòng SKU để xem danh sách EPC.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Quay lại Phiếu Nhập
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const handleTabChange = (tab: 'VALID' | 'INVALID') => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
    setEpcDetailUiState((prev) => ({ ...prev, activeTab: tab }));
  };

  const handleSearchChange = (q: string) => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
    setManualSearchQuery(q);
    setEpcDetailUiState((prev) => ({ ...prev, searchQuery: q }));
  };

  const handleQrSearchResult = (epcCode: string) => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
    applyQrSearchResult(epcCode);
    setEpcDetailUiState((prev) => ({ ...prev, searchQuery: epcCode }));
  };

  const handleClearSearch = () => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidCandidateIds(new Set());
    clearSearch();
    setEpcDetailUiState((prev) => ({ ...prev, searchQuery: '' }));
  };

  const plType = isCancelled
    ? (workingReceipt.cancellationSnapshot?.frozenData?.packingListType ??
      'NEW_GOODS')
    : (sourcePl?.packingListType ?? 'NEW_GOODS');
  const skuCode =
    committedLine?.skuCode ?? frozenSkuLine?.skuCode ?? line!.skuCode;
  const productName =
    committedLine?.productName ??
    frozenSkuLine?.productName ??
    line!.productName;
  const plTotals = isCancelled
    ? undefined
    : plSummary?.lineTotalsById.get(activeReceiptLineId ?? '');
  const expectedQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.expectedQuantity ?? null)
    : (committedLine?.expectedQuantity ?? plTotals?.expectedQuantity ?? 0);
  const receivedQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.cumulativeReceivedAtCancellation ?? null)
    : (committedLine?.resultingCumulativeReceived ??
      plTotals?.receivedQuantity ??
      0);
  const remainingQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.remainingAtCancellation ?? null)
    : (committedLine?.remainingQuantity ?? plTotals?.remainingQuantity ?? 0);
  const remainingQty = remainingQtyDisplay ?? 0;

  const hadAnyInvalidEver =
    !isReadOnly && (line?.pendingInvalidObservations.length ?? 0) > 0;
  const hasRfidExcess = !isReadOnly && allValidItems.length > remainingQty;
  const isUnscanned =
    !isReadOnly &&
    allValidItems.length === 0 &&
    unresolvedInvalids.length === 0;

  const handleOpenRadarForEpc = (epcCode: string) => {
    openContextualRadar(epcCode, P10_ROUTE_PATHS.EPC_DETAIL);
    onNavigate(P4_ROUTE_PATHS.SETUP);
  };

  const handleSingleDeleteInvalid = (observationId: string) => {
    if (!line || isReadOnly) return;
    resolveInvalidObservation(line.packingListLineId, observationId);
    setSelectedInvalidObsIds((prev) => {
      const next = new Set(prev);
      next.delete(observationId);
      return next;
    });
    showFeedback('Đã xóa 1 EPC lỗi.', true);
  };

  const handleConfirmBulkDelete = () => {
    setBulkDeleteConfirmOpen(false);
    if (!line || isReadOnly) return;
    const targets = visibleInvalidObsIds.filter((id) =>
      selectedInvalidObsIds.has(id)
    );
    if (targets.length === 0) return;
    const removedCount = resolveInvalidObservations(
      line.packingListLineId,
      targets
    );
    setSelectedInvalidObsIds(new Set());
    if (removedCount > 0) {
      showFeedback(`Đã xóa ${removedCount} EPC lỗi.`, true);
    }
  };

  const handleConfirmValidBulkRemove = () => {
    setValidBulkRemoveConfirmOpen(false);
    if (!line || isReadOnly) return;
    const targets = visibleValidCandidateIds.filter((id) =>
      selectedValidCandidateIds.has(id)
    );
    if (targets.length === 0) return;
    const removedCount = unassignEpcCandidates(line.packingListLineId, targets);
    setSelectedValidCandidateIds(new Set());
    if (removedCount > 0) {
      showFeedback(`Đã xóa ${removedCount} EPC hợp lệ khỏi dòng SKU.`, true);
    }
  };

  const handleDiscardStrictEdits = () => {
    if (epcDetailUiState.strictEditSnapshot) {
      restoreWorkingReceiptSnapshot(epcDetailUiState.strictEditSnapshot);
    }
    setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const returnDestination = resolveModuleReturnDestination('P10', {
    p10Origin:
      receiptEntryOrigin === 'PL_DETAIL'
        ? 'PACKING_LISTS'
        : 'RECEIVING_DOCUMENTS',
  });

  const handleRequestReturnToList = () => {
    setReturnSaveError(null);
    if (isReadOnly) {
      onNavigate(returnDestination);
      return;
    }
    const decision = evaluateReturnToListGuard({
      lifecycle: isWorkingReceiptPersistedDraft ? 'DRAFT' : 'NEW_WORKING',
      isDirty: workingReceiptDirty,
      isPersistedDraft: isWorkingReceiptPersistedDraft,
      canSaveDraft: true,
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
      if (!isWorkingReceiptPersistedDraft) {
        discardWorkingEdits();
      }
      onNavigate(returnDestination);
      return;
    }
    setReturnGuardKind(decision.kind);
    setReturnCanSaveDraft(decision.canSaveDraft);
    setReturnGuardOpen(true);
  };

  const handleSaveDraftAndReturn = () => {
    setReturnSaveError(null);
    const res = saveCurrentDraft();
    if (!res.success) {
      setReturnSaveError(
        res.errorMessage ?? 'Không thể lưu tạm phiếu nhập. Vui lòng thử lại.'
      );
      return;
    }
    setReturnGuardOpen(false);
    setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
    showToast(
      `Đã lưu tạm ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
    onNavigate(returnDestination);
  };

  const handleDiscardAndReturn = () => {
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
    discardWorkingEdits();
    onNavigate(returnDestination);
  };

  const handleCleanDraftReturn = () => {
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
    onNavigate(returnDestination);
  };

  const currentTabTotal =
    isCompleted || activeTab === 'VALID'
      ? allValidItems.length
      : unresolvedInvalids.length;
  const currentTabVisible =
    isCompleted || activeTab === 'VALID'
      ? filteredValidRows.length
      : filteredInvalidRows.length;

  const sourceNodeId = isCompleted ? '1710:2223' : '1710:1029';

  return (
    <MobileAppShell screenId="P10-EPC-DETAIL" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Danh sách EPC"
        onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        backAriaLabel="Quay lại Chi tiết Phiếu Nhập"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[132px] space-y-[14px]">
        <EpcInlineFeedbackToast toast={toast} />

        {/* Prominent Light-Blue Selected SKU Context Card (Phase 08 Refinement #03 — REQ-02) */}
        <section
          data-p10-sku-info-block="true"
          className="rounded-[12px] border border-[#93C5FD] bg-[#EFF6FF] shadow-[0_1px_3px_rgba(21,93,252,0.08)] p-[16px]"
        >
          <div className="min-w-0">
            <p className="text-[17px] leading-[22px] font-bold text-[#0F172A] tracking-[-0.01em] break-words">
              {skuCode}
            </p>
            <p className="mt-[2px] text-[13.5px] leading-[19px] font-medium text-[#364153] break-words">
              {productName}
            </p>
          </div>
          <div className="mt-[12px] pt-[12px] border-t border-[#BFDBFE] grid grid-cols-3 gap-[8px] text-center">
            <div>
              <span className="text-[12px] leading-[16px] font-medium text-[#475569] block">
                Dự kiến
              </span>
              <span className="mt-[2px] block text-[18px] leading-[24px] font-bold text-[#101828] tabular-nums">
                {expectedQtyDisplay === null ? '—' : expectedQtyDisplay}
              </span>
            </div>
            <div>
              <span className="text-[12px] leading-[16px] font-medium text-[#475569] block">
                {isCancelled ? 'Lũy kế lúc hủy' : 'Đã nhận'}
              </span>
              <span className="mt-[2px] block text-[18px] leading-[24px] font-bold text-[#008236] tabular-nums">
                {receivedQtyDisplay === null ? '—' : receivedQtyDisplay}
              </span>
            </div>
            <div>
              <span className="text-[12px] leading-[16px] font-medium text-[#475569] block">
                {isCancelled ? 'Còn lại lúc hủy' : 'Còn lại'}
              </span>
              <span
                className={`mt-[2px] block text-[18px] leading-[24px] font-bold tabular-nums ${
                  remainingQtyDisplay !== null && remainingQtyDisplay > 0
                    ? 'text-[#EA580C]'
                    : 'text-[#101828]'
                }`}
              >
                {remainingQtyDisplay === null ? '—' : remainingQtyDisplay}
              </span>
            </div>
          </div>
          {isCancelled && expectedQtyDisplay === null && (
            <p className="text-[11px] text-[#9A3412] pt-[8px]">
              Không có dữ liệu tại thời điểm hủy cho chỉ số lũy kế Packing List.
            </p>
          )}
          {isCancelled && (
            <p className="text-[11px] text-[#4A5565] pt-[6px]">
              Danh sách EPC bên dưới là dữ liệu lịch sử đóng băng trước khi hủy (mở Radar sẽ dò tìm trạng thái trực tiếp hiện tại).
            </p>
          )}
        </section>

        {/* Direct Cumulative Rescan Action in DRAFT mode */}
        {!isReadOnly && (
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RFID_SCANNER)}
            className="w-full min-h-[42px] px-[14px] rounded-[10px] border border-[#155DFC] bg-white hover:bg-[#EFF6FF] text-[#155DFC] text-[13.5px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <Radio size={16} aria-hidden="true" />
            <span>Quét bổ sung EPC cho SKU này</span>
          </button>
        )}

        {/* RFID Excess Banner */}
        {hasRfidExcess && (
          <div className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[12px] flex items-start gap-[8px] text-[12px] text-[#CA3500]">
            <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
            <span>
              <strong>
                {plType === 'RETURN_RETAGGING'
                  ? RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE
                  : 'Cảnh báo nhận dư RFID'}
              </strong>{' '}
              ({allValidItems.length}/{remainingQty}).{' '}
              {plType === 'RETURN_RETAGGING'
                ? `Vui lòng nhấn “Hủy gán” bớt ${allValidItems.length - remainingQty} EPC.`
                : 'Hệ thống vẫn cho phép ghi nhận đầy đủ số lượng thực tế và sẽ tạo cảnh báo dư.'}
            </span>
          </div>
        )}

        {/* Canonical Tabs: Hợp lệ & Không hợp lệ (HUMAN_BA_UX_OVERRIDE) */}
        {!isCompleted ? (
          <div className="grid grid-cols-2 gap-[8px]">
            <button
              type="button"
              onClick={() => handleTabChange('VALID')}
              className={`min-h-[38px] px-[8px] rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer truncate ${
                activeTab === 'VALID'
                  ? 'bg-[#00A63E] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
              }`}
            >
              Hợp lệ ({allValidItems.length})
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('INVALID')}
              className={`min-h-[38px] px-[8px] rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer truncate ${
                activeTab === 'INVALID'
                  ? 'bg-[#E7000B] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
              }`}
            >
              Không hợp lệ ({unresolvedInvalids.length})
            </button>
          </div>
        ) : (
          <div className="rounded-[8px] bg-[#F0FDF4] border border-[#B9F8CF] px-[12px] py-[8px] text-[12px] font-semibold text-[#008236]">
            EPC đã gán vào SKU ({allValidItems.length} EPC — Chỉ xem)
          </div>
        )}

        {/* Unified EPC Search Bar + QR Search + Sort/Filter (preserved across P4 Radar round-trip) */}
        {currentTabTotal > 0 && (
          <EpcListSearchBar
            value={searchQuery}
            onChange={handleSearchChange}
            searchMode={searchMode}
            onQrScanResult={handleQrSearchResult}
            qrCandidates={qrCandidates}
            qrContextLabel={skuCode}
            onQrScannerOpenChange={setQrModalOpen}
            openQrTrigger={qrOpenToken}
            visibleCount={currentTabVisible}
            totalCount={currentTabTotal}
            onOpenSortFilter={() => setSortFilterSheetOpen(true)}
            activeSortFilterCount={activeSortFilterCount}
            sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
            onResetSortFilter={resetSortAndFilters}
          />
        )}

        {/* VALID EPC LIST (Read-Only on COMPLETED/CANCELLED, Bulk-Removable & Unassignable on DRAFT) */}
        {(isCompleted || activeTab === 'VALID') && (
          <div className="space-y-[10px]">
            {allValidItems.length === 0 ? (
              <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
                Chưa có EPC hợp lệ nào cho SKU này.
              </div>
            ) : (
              <>
                {!isReadOnly && visibleValidCandidateIds.length > 0 && (
                  <EpcBulkSelectionBar
                    variant="valid"
                    selectAllState={validSelectAllState}
                    selectedCount={selectedVisibleValidCount}
                    visibleCount={visibleValidCandidateIds.length}
                    onToggleSelectAll={() =>
                      setSelectedValidCandidateIds((prev) =>
                        toggleSelectAllVisibleIds(
                          visibleValidCandidateIds,
                          prev
                        )
                      )
                    }
                    onDeleteSelected={() => setValidBulkRemoveConfirmOpen(true)}
                    hideInlineDeleteButton
                  />
                )}

                {filteredValidRows.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      handleClearSearch();
                      resetSortAndFilters();
                    }}
                    onRescanQr={requestOpenQrScanner}
                    activeTabLabel={isCompleted ? undefined : 'Hợp lệ'}
                    siblingTabHint={
                      siblingTabMatch
                        ? {
                            tabLabel: siblingTabMatch.tabLabel,
                            matchCount: siblingTabMatch.matchCount,
                            onSwitchTab: () =>
                              handleTabChange(
                                siblingTabMatch.tabId as 'VALID' | 'INVALID'
                              ),
                          }
                        : null
                    }
                  />
                ) : (
                  filteredValidRows.map(({ item, sequenceLabel }) => {
                    const isSelected =
                      !isReadOnly && selectedValidCandidateIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[10px] border bg-white p-[12px] space-y-[8px] transition-colors ${
                          isSelected
                            ? 'border-[#155DFC] bg-[#F8FAFF]'
                            : item.staleReason
                              ? 'border-[#FFC9C9]'
                              : 'border-[#B9F8CF]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-[8px]">
                          <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                            {!isReadOnly && (
                              <div className="shrink-0 -ml-[6px] -mt-[6px]">
                                <EpcSelectionCheckbox
                                  checked={isSelected}
                                  onChange={() =>
                                    setSelectedValidCandidateIds((prev) =>
                                      toggleSingleEpcSelection(item.id, prev)
                                    )
                                  }
                                  ariaLabel={`Chọn EPC hợp lệ ${item.code}`}
                                />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-[6px] min-w-0">
                                <EpcSequenceBadge
                                  sequenceLabel={sequenceLabel}
                                  tone="valid"
                                />
                                <p className="text-[13px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                                  {item.code}
                                </p>
                              </div>
                              {item.batchCode && (
                                <p
                                  data-p10-epc-batch-label="true"
                                  className="mt-[3px] text-[11px] text-[#4A5565]"
                                >
                                  {item.batchCode}
                                </p>
                              )}
                              {item.staleReason && (
                                <p className="mt-[3px] text-[11px] font-medium text-[#E7000B]">
                                  Xung đột hiện tại: {item.staleReason}
                                </p>
                              )}
                            </div>
                          </div>
                          <EpcCopyButton
                            epcCode={item.code}
                            onCopied={showFeedback}
                          />
                        </div>

                        <div className="flex items-center gap-[8px]">
                          <button
                            type="button"
                            onClick={() => handleOpenRadarForEpc(item.code)}
                            className="flex-1 min-h-[34px] px-[10px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] hover:bg-[#DBEAFE] text-[#1447E6] text-[12px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer"
                          >
                            <Radar size={14} />
                            <span>Tìm EPC</span>
                          </button>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => {
                                unassignEpcCandidate(
                                  line!.packingListLineId,
                                  item.id
                                );
                                setSelectedValidCandidateIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(item.id);
                                  return next;
                                });
                              }}
                              className="flex-1 min-h-[34px] px-[10px] rounded-[8px] border border-[#FFC9C9] bg-white hover:bg-[#FEF2F2] text-[#E7000B] text-[12px] font-semibold cursor-pointer"
                            >
                              Hủy gán
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        )}

        {/* INVALID EPC LIST (Editable on DRAFT, Strictly Read-Only on CANCELLED, hidden on COMPLETED) */}
        {!isCompleted && activeTab === 'INVALID' && (
          <div className="space-y-[10px]">
            {unresolvedInvalids.length === 0 ? (
              <div className="rounded-[12px] border border-[#B9F8CF] bg-[#F0FDF4] p-[18px] text-center space-y-[6px]">
                <CheckCircle2
                  size={24}
                  className="text-[#00A63E] mx-auto"
                />
                <p className="text-[13px] font-semibold text-[#008236]">
                  {hadAnyInvalidEver
                    ? '✓ Đã xử lý hết EPC không hợp lệ.'
                    : 'Không có EPC không hợp lệ.'}
                </p>
              </div>
            ) : (
              <>
                {!isReadOnly && visibleInvalidObsIds.length > 0 && (
                  <EpcBulkSelectionBar
                    selectAllState={selectAllState}
                    selectedCount={selectedVisibleInvalidCount}
                    visibleCount={visibleInvalidObsIds.length}
                    onToggleSelectAll={() =>
                      setSelectedInvalidObsIds((prev) =>
                        toggleSelectAllVisibleIds(visibleInvalidObsIds, prev)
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
                    activeTabLabel="Không hợp lệ"
                    siblingTabHint={
                      siblingTabMatch
                        ? {
                            tabLabel: siblingTabMatch.tabLabel,
                            matchCount: siblingTabMatch.matchCount,
                            onSwitchTab: () =>
                              handleTabChange(
                                siblingTabMatch.tabId as 'VALID' | 'INVALID'
                              ),
                          }
                        : null
                    }
                  />
                ) : (
                  filteredInvalidRows.map(({ item: obs, sequenceLabel }) => {
                    const isSelected =
                      !isReadOnly &&
                      selectedInvalidObsIds.has(obs.observationId);
                    return (
                      <div
                        key={obs.observationId}
                        className={`rounded-[10px] border bg-white p-[12px] space-y-[8px] transition-colors ${
                          isSelected
                            ? 'border-[#155DFC] bg-[#F8FAFF]'
                            : 'border-[#FFC9C9]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-[8px]">
                          <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                            {!isReadOnly && (
                              <div className="shrink-0 -ml-[6px] -mt-[6px]">
                                <EpcSelectionCheckbox
                                  checked={isSelected}
                                  onChange={() =>
                                    setSelectedInvalidObsIds((prev) =>
                                      toggleSingleEpcSelection(
                                        obs.observationId,
                                        prev
                                      )
                                    )
                                  }
                                  ariaLabel={`Chọn EPC lỗi ${obs.canonicalEpcCode}`}
                                />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-[6px] min-w-0">
                                <EpcSequenceBadge
                                  sequenceLabel={sequenceLabel}
                                  tone="danger"
                                />
                                <p className="text-[13px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                                  {obs.canonicalEpcCode}
                                </p>
                              </div>
                              {(() => {
                                const statusMeta = resolveInvalidEpcStatusMeta(
                                  dataset,
                                  obs.canonicalEpcCode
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
                                <span>Lý do: {obs.reason}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-[4px] shrink-0">
                            <EpcCopyButton
                              epcCode={obs.canonicalEpcCode}
                              onCopied={showFeedback}
                            />
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSingleDeleteInvalid(obs.observationId)
                                }
                                aria-label={`Xóa EPC lỗi ${obs.canonicalEpcCode}`}
                                className="w-[36px] h-[36px] rounded-[8px] border border-[#FFC9C9] text-[#E7000B] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer shrink-0"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            handleOpenRadarForEpc(obs.canonicalEpcCode)
                          }
                          className="w-full min-h-[34px] px-[10px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] hover:bg-[#DBEAFE] text-[#1447E6] text-[12px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer"
                        >
                          <Radar size={14} />
                          <span>Tìm EPC</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        )}

      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          isReadOnly || isUnscanned
            ? [
                {
                  id: 'back-to-receipt',
                  label: 'Quay lại',
                  tone: 'neutral',
                  icon: <ArrowLeft size={17} aria-hidden="true" />,
                  onClick: () => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL),
                },
                createReturnToListFabAction(handleRequestReturnToList, {
                  id: 'p10-epc-detail-return-to-list',
                }),
              ]
            : epcDetailStrictEditMode
              ? [
                  {
                    id: 'save-strict-result',
                    label: 'Lưu kết quả',
                    tone: 'primary',
                    icon: <CheckCircle2 size={17} aria-hidden="true" />,
                    onClick: () => {
                      setEpcDetailUiState((prev) => ({
                        ...prev,
                        strictEditSnapshot: null,
                      }));
                      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
                    },
                  },
                  ...(activeTab === 'VALID' && selectedVisibleValidCount > 0
                    ? [
                        {
                          id: 'remove-selected-valid',
                          label: `Xóa đã chọn (${selectedVisibleValidCount})`,
                          tone: 'danger' as const,
                          icon: <Trash2 size={17} aria-hidden="true" />,
                          onClick: () => setValidBulkRemoveConfirmOpen(true),
                        } satisfies GlobalFloatingActionItem,
                      ]
                    : []),
                  ...(activeTab === 'INVALID' && selectedVisibleInvalidCount > 0
                    ? [
                        {
                          id: 'delete-selected',
                          label: `Xóa đã chọn (${selectedVisibleInvalidCount})`,
                          tone: 'danger' as const,
                          icon: <Trash2 size={17} aria-hidden="true" />,
                          onClick: () => setBulkDeleteConfirmOpen(true),
                        } satisfies GlobalFloatingActionItem,
                      ]
                    : []),
                  {
                    id: 'cancel-strict-edits',
                    label: 'Hủy',
                    tone: 'neutral',
                    icon: <X size={17} aria-hidden="true" />,
                    onClick: handleDiscardStrictEdits,
                  },
                  createReturnToListFabAction(handleRequestReturnToList, {
                    id: 'p10-epc-detail-return-to-list',
                  }),
                ]
              : [
                  {
                    id: 'save-and-continue',
                    label: 'Lưu & Tiếp tục',
                    tone: 'primary',
                    icon: <CheckCircle2 size={17} aria-hidden="true" />,
                    onClick: () => {
                      setEpcDetailUiState((prev) => ({
                        ...prev,
                        strictEditSnapshot: null,
                      }));
                      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
                    },
                  },
                  ...(activeTab === 'VALID' && selectedVisibleValidCount > 0
                    ? [
                        {
                          id: 'remove-selected-valid',
                          label: `Xóa đã chọn (${selectedVisibleValidCount})`,
                          tone: 'danger' as const,
                          icon: <Trash2 size={17} aria-hidden="true" />,
                          onClick: () => setValidBulkRemoveConfirmOpen(true),
                        } satisfies GlobalFloatingActionItem,
                      ]
                    : []),
                  ...(activeTab === 'INVALID' && selectedVisibleInvalidCount > 0
                    ? [
                        {
                          id: 'delete-selected',
                          label: `Xóa đã chọn (${selectedVisibleInvalidCount})`,
                          tone: 'danger' as const,
                          icon: <Trash2 size={17} aria-hidden="true" />,
                          onClick: () => setBulkDeleteConfirmOpen(true),
                        } satisfies GlobalFloatingActionItem,
                      ]
                    : []),
                  createReturnToListFabAction(handleRequestReturnToList, {
                    id: 'p10-epc-detail-return-to-list',
                  }),
                ]
        }
        selectionBadgeCount={
          isReadOnly
            ? 0
            : activeTab === 'INVALID'
              ? selectedVisibleInvalidCount
              : activeTab === 'VALID'
                ? selectedVisibleValidCount
                : 0
        }
        hidden={
          bulkDeleteConfirmOpen ||
          validBulkRemoveConfirmOpen ||
          returnGuardOpen ||
          qrModalOpen ||
          sortFilterSheetOpen
        }
      />

      <EpcSortFilterSheet
        open={sortFilterSheetOpen}
        onClose={() => setSortFilterSheetOpen(false)}
        sortOptions={activeSortOptions}
        filterGroups={activeFilterGroups}
        appliedSortKey={sortKey}
        appliedFilters={filters}
        onApply={applySortAndFilters}
      />

      {/* Bulk Invalid EPC Delete Confirmation Dialog (DRAFT ONLY) */}
      {!isReadOnly && (
        <>
          <EpcBulkDeleteConfirmationDialog
            open={bulkDeleteConfirmOpen}
            selectedCount={selectedVisibleInvalidCount}
            onCancel={() => setBulkDeleteConfirmOpen(false)}
            onConfirm={handleConfirmBulkDelete}
          />
          <EpcValidBulkRemoveConfirmationDialog
            open={validBulkRemoveConfirmOpen}
            selectedCount={selectedVisibleValidCount}
            title="Xác nhận xóa EPC hợp lệ (Hủy gán)"
            bodyText={`Bạn có chắc muốn gỡ ${selectedVisibleValidCount} EPC hợp lệ khỏi dòng SKU ${skuCode}?`}
            subNote="Chỉ hủy gán EPC khỏi phiếu nhập tạm hiện tại và tự động tính lại số lượng phiên. Không xóa EPC Master hay ảnh hưởng đến Phiếu đóng gói nguồn."
            confirmLabel="Xác nhận xóa"
            onCancel={() => setValidBulkRemoveConfirmOpen(false)}
            onConfirm={handleConfirmValidBulkRemove}
          />
        </>
      )}

      <ReturnToListGuardDialog
        open={returnGuardOpen}
        kind={returnGuardKind}
        canSaveDraft={returnCanSaveDraft}
        documentCode={workingReceipt.documentCode}
        saveError={returnSaveError}
        onStay={() => {
          setReturnGuardOpen(false);
          setReturnSaveError(null);
        }}
        onSaveAndReturn={handleSaveDraftAndReturn}
        onDiscardAndReturn={handleDiscardAndReturn}
        onConfirmCleanDraftReturn={handleCleanDraftReturn}
      />
    </MobileAppShell>
  );
};
