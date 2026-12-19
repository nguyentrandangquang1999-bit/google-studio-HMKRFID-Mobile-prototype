import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Radio,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { CompactSaveIndicator } from '../../../components/shared/DraftRecoveryControls';
import {
  EpcBulkDeleteConfirmationDialog,
  EpcBulkSelectionBar,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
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
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  EpcBatchStatus,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import {
  buildBulkSelectionSignature,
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
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import {
  EpcBatchCompletionDialog,
  EpcBatchFailureDialog,
  EpcBatchLoadingDialog,
  EpcBatchReopenSuccessToast,
  EpcBatchScanMethodDialog,
} from '../components/EpcBatchDialogs';
import { EpcBatchMetadataCard } from '../components/EpcBatchMetadataCard';
import { EpcBatchProgressPanel } from '../components/EpcBatchProgressPanel';
import { resolveInvalidEpcStatusMeta } from '../../../services/utils/invalidEpcStatusUtils';
import {
  EpcBatchResultTabs,
  EpcBatchTabKey,
} from '../components/EpcBatchResultTabs';
import { EpcBatchTagCard } from '../components/EpcBatchTagCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { evaluateBatchCompletionEligibility } from '../services/batchCompletionService';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import {
  BatchTagRevocationEligibility,
  evaluateBatchTagRevocationEligibility,
} from '../services/batchReconciliationService';
import { evaluateBatchMembershipIntegrity } from '../services/batchTagEligibilityPolicy';
import { useEpcBatch } from '../state/EpcBatchContext';
import { EpcBatchCompletedScreen } from './EpcBatchCompletedScreen';

/**
 * P8 Batch Detail Screen — Routes cleanly between:
 * - RECONCILING Detail (Sources 1251:120, 1251:220, 1251:251, 1251:900, 1251:1016,
 *   1251:1147, 1251:1219, 1251:1395, 1251:1530, 1251:1557)
 * - COMPLETED Read-Only Detail (Source 452:1625 via EpcBatchCompletedScreen)
 *
 * Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 * - Canonical 3-tab labels: Chưa quét | Hợp lệ | Không hợp lệ.
 * - Unified EPC Search Bar, #01 sequence numbers preserved during search, Copy EPC on every row.
 * - 3-state Search-Scoped Checkbox / Select All & atomic Bulk Delete Confirmation on INVALID tab ONLY.
 */
export const EpcBatchDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    activeBatch,
    detailInitialTab,
    setDetailInitialTab,
    resolveActiveBatchInvalidObservation,
    resolveActiveBatchInvalidObservations,
    revokeActiveBatchConfirmedTags,
    completeActiveBatch,
    simulateNextCompletionFailure,
    setSimulateNextCompletionFailure,
    successToast,
    showCompletionToast,
    dismissSuccessToast,
  } = useEpcBatch();
  const { activeActor } = useActorPermission();

  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>(detailInitialTab);
  const [scanMethodOpen, setScanMethodOpen] = useState(false);
  const [partialDialogOpen, setPartialDialogOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureError, setFailureError] = useState<string | null>(null);
  const [inlineActionError, setInlineActionError] = useState<string | null>(
    null
  );
  const [showPrototypeTools, setShowPrototypeTools] = useState(false);

  // Global EPC List UX states (HUMAN_BA_UX_OVERRIDE + R2.6 Sort/Filter) — ALWAYS declared before early returns
  const [selectedInvalidObsIds, setSelectedInvalidObsIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [selectedValidTagIds, setSelectedValidTagIds] = useState<Set<string>>(
    () => new Set()
  );
  const [validBulkRemoveConfirmOpen, setValidBulkRemoveConfirmOpen] =
    useState(false);
  const [singleValidRevokeTarget, setSingleValidRevokeTarget] = useState<{
    tagId: string;
    epcCode: string;
  } | null>(null);
  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P8',
    warehouseId: activeWarehouse.id,
    documentId: activeBatch?.id ?? null,
    tabId: activeTab,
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
    setSelectedValidTagIds(new Set());
  });
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const pendingCompletionSignatureRef = useRef<string | undefined>(undefined);
  const pendingCompletionRequestIdRef = useRef<string>('');
  const completionSeqRef = useRef(0);
  const isSubmittingCompletionRef = useRef(false);

  useEffect(() => {
    setActiveTab(detailInitialTab);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  }, [detailInitialTab, activeBatch?.id]);

  useEffect(() => {
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  }, [searchQuery, sortKey, filters, activeTab]);

  const handleTabChange = (nextTab: EpcBatchTabKey) => {
    setActiveTab(nextTab);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleSearchChange = (nextQuery: string) => {
    setManualSearchQuery(nextQuery);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleQrSearchResult = (epcCode: string) => {
    applyQrSearchResult(epcCode);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleClearSearch = () => {
    clearSearch();
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleBackToList = () => {
    setDetailInitialTab('UNSCANNED');
    onNavigate(P8_ROUTE_PATHS.LIST);
  };

  // Compute counters, membership integrity, eligibility, and filtered lists BEFORE early returns
  // so React hook order never varies when activeBatch transitions from RECONCILING -> COMPLETED.
  const counters = useMemo(
    () => (activeBatch ? calculateBatchPersistedCounters(activeBatch) : null),
    [activeBatch]
  );

  const currentUnresolvedInvalidCount = counters?.unresolvedInvalidCount ?? 0;
  const prevUnresolvedInvalidRef = useRef<number>(currentUnresolvedInvalidCount);
  const trackedBatchIdRef = useRef<string | null>(activeBatch?.id ?? null);

  useEffect(() => {
    const batchId = activeBatch?.id ?? null;
    if (trackedBatchIdRef.current !== batchId) {
      trackedBatchIdRef.current = batchId;
      prevUnresolvedInvalidRef.current = currentUnresolvedInvalidCount;
      return;
    }
    if (
      prevUnresolvedInvalidRef.current > 0 &&
      currentUnresolvedInvalidCount === 0 &&
      activeTab === 'INVALID'
    ) {
      setActiveTab('VALID');
    }
    prevUnresolvedInvalidRef.current = currentUnresolvedInvalidCount;
  }, [activeBatch?.id, currentUnresolvedInvalidCount, activeTab]);

  const integrityReport = useMemo(
    () =>
      activeBatch
        ? evaluateBatchMembershipIntegrity(dataset, activeBatch)
        : null,
    [dataset, activeBatch]
  );

  const eligibility = useMemo(
    () =>
      evaluateBatchCompletionEligibility(
        dataset,
        activeBatch,
        activeWarehouse.id,
        { isCompleting: completingLoading, actor: activeActor }
      ),
    [dataset, activeBatch, activeWarehouse.id, completingLoading, activeActor]
  );

  // Valid EPC list synchronized strictly with persisted confirmed memberships
  const validDisplayList = useMemo<RecordedBatchValidResult[]>(() => {
    const batch = activeBatch;
    if (!batch || !counters) return [];
    const byTagId = new Map<string, RecordedBatchValidResult>();
    for (const r of batch.recordedValidResults) {
      if (!r.revokedByOperationId) {
        byTagId.set(r.tagId, r);
      }
    }
    return counters.confirmedMemberships.map((m) => {
      const rec = byTagId.get(m.tagId);
      if (rec) return rec;
      return {
        recordId: `REC-${m.tagId}`,
        tagId: m.tagId,
        canonicalEpcCode: m.canonicalEpcCode,
        sessionId: m.confirmedSessionId ?? 'UNKNOWN',
        scanMethod: 'RFID' as any,
        previousReceiptState:
          m.previousStateBeforeConfirmation ?? m.originalReceiptState,
        resultingReceiptState: m.receiptState as any,
        recordedAt: m.confirmedAt ?? activeBatch.updatedAt,
      };
    });
  }, [activeBatch, counters]);

  // Phase 07 R2.5: Current-cycle receipt revocation eligibility for visible valid EPC rows
  const validEligibilityByTagId = useMemo(() => {
    const map = new Map<string, BatchTagRevocationEligibility>();
    if (activeBatch) {
      for (const rec of validDisplayList) {
        map.set(
          rec.tagId,
          evaluateBatchTagRevocationEligibility(dataset, activeBatch, rec.tagId)
        );
      }
    }
    return map;
  }, [dataset, activeBatch, validDisplayList]);

  const unscannedDescriptor = useMemo<
    EpcSortableDescriptor<NonNullable<typeof counters>['unscannedMemberships'][number]>
  >(
    () => ({
      getId: (m) => m.tagId,
      getEpcCode: (m) => m.canonicalEpcCode,
      getLifecycleState: (m) => m.receiptState,
    }),
    []
  );

  const validDescriptor = useMemo<EpcSortableDescriptor<RecordedBatchValidResult>>(
    () => ({
      getId: (rec) => rec.recordId,
      getEpcCode: (rec) => rec.canonicalEpcCode,
      getScannedAt: (rec) => rec.recordedAt,
      getActionability: (rec) =>
        validEligibilityByTagId.get(rec.tagId)?.eligible
          ? 'REMOVABLE'
          : 'LOCKED',
      getLifecycleState: (rec) => rec.previousReceiptState,
    }),
    [validEligibilityByTagId]
  );

  const invalidDescriptor = useMemo<
    EpcSortableDescriptor<NonNullable<typeof counters>['unresolvedInvalidObservations'][number]>
  >(
    () => ({
      getId: (obs) => obs.observationId,
      getEpcCode: (obs) => obs.canonicalEpcCode,
      getScannedAt: (obs) => obs.recordedAt,
      getInvalidReason: (obs) => obs.reason,
    }),
    []
  );

  const filteredUnscannedRows = useMemo(
    () =>
      processEpcListPresentation({
        items: counters?.unscannedMemberships ?? [],
        descriptor: unscannedDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [counters?.unscannedMemberships, unscannedDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const filteredValidRows = useMemo(
    () =>
      processEpcListPresentation({
        items: validDisplayList,
        descriptor: validDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [validDisplayList, validDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const filteredInvalidRows = useMemo(
    () =>
      processEpcListPresentation({
        items: counters?.unresolvedInvalidObservations ?? [],
        descriptor: invalidDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [counters?.unresolvedInvalidObservations, invalidDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const activeSortOptions = useMemo(() => {
    if (activeTab === 'UNSCANNED') {
      return getAvailableEpcSortOptions(
        counters?.unscannedMemberships ?? [],
        unscannedDescriptor
      );
    }
    if (activeTab === 'VALID') {
      return getAvailableEpcSortOptions(validDisplayList, validDescriptor);
    }
    return getAvailableEpcSortOptions(
      counters?.unresolvedInvalidObservations ?? [],
      invalidDescriptor
    );
  }, [
    activeTab,
    counters?.unscannedMemberships,
    counters?.unresolvedInvalidObservations,
    validDisplayList,
    unscannedDescriptor,
    validDescriptor,
    invalidDescriptor,
  ]);

  const activeFilterGroups = useMemo(() => {
    if (activeTab === 'UNSCANNED') {
      return getAvailableEpcFilterGroups(
        counters?.unscannedMemberships ?? [],
        unscannedDescriptor
      );
    }
    if (activeTab === 'VALID') {
      return getAvailableEpcFilterGroups(validDisplayList, validDescriptor);
    }
    return getAvailableEpcFilterGroups(
      counters?.unresolvedInvalidObservations ?? [],
      invalidDescriptor
    );
  }, [
    activeTab,
    counters?.unscannedMemberships,
    counters?.unresolvedInvalidObservations,
    validDisplayList,
    unscannedDescriptor,
    validDescriptor,
    invalidDescriptor,
  ]);

  const qrCandidates = useMemo(() => {
    const all = [
      ...(counters?.unscannedMemberships ?? []).map((m) => m.canonicalEpcCode),
      ...validDisplayList.map((r) => r.canonicalEpcCode),
      ...(counters?.unresolvedInvalidObservations ?? []).map(
        (o) => o.canonicalEpcCode
      ),
    ];
    return Array.from(new Set(all));
  }, [
    counters?.unscannedMemberships,
    validDisplayList,
    counters?.unresolvedInvalidObservations,
  ]);

  const siblingTabMatch = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const allTabs: {
      tabId: EpcBatchTabKey;
      tabLabel: string;
      epcCodes: string[];
    }[] = [
      {
        tabId: 'UNSCANNED',
        tabLabel: 'Chưa quét',
        epcCodes: (counters?.unscannedMemberships ?? []).map(
          (m) => m.canonicalEpcCode
        ),
      },
      {
        tabId: 'VALID',
        tabLabel: 'Hợp lệ',
        epcCodes: validDisplayList.map((r) => r.canonicalEpcCode),
      },
      {
        tabId: 'INVALID',
        tabLabel: 'Không hợp lệ',
        epcCodes: (counters?.unresolvedInvalidObservations ?? []).map(
          (o) => o.canonicalEpcCode
        ),
      },
    ];
    return findSiblingTabEpcMatch(
      searchQuery,
      allTabs.filter((t) => t.tabId !== activeTab)
    );
  }, [
    searchQuery,
    activeTab,
    counters?.unscannedMemberships,
    validDisplayList,
    counters?.unresolvedInvalidObservations,
  ]);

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

  const visibleEligibleValidTagIds = useMemo(
    () =>
      filteredValidRows
        .filter((row) => validEligibilityByTagId.get(row.item.tagId)?.eligible)
        .map((row) => row.item.tagId),
    [filteredValidRows, validEligibilityByTagId]
  );

  const lockedVisibleValidCount =
    filteredValidRows.length - visibleEligibleValidTagIds.length;

  const validSelectAllState = useMemo(
    () => computeSelectAllState(visibleEligibleValidTagIds, selectedValidTagIds),
    [visibleEligibleValidTagIds, selectedValidTagIds]
  );

  const selectedVisibleValidCount = useMemo(
    () =>
      countSelectedVisibleIds(visibleEligibleValidTagIds, selectedValidTagIds),
    [visibleEligibleValidTagIds, selectedValidTagIds]
  );

  if (!activeBatch || !counters) {
    return (
      <MobileAppShell screenId="P8-EPC-BATCH-DETAIL-MISSING">
        <AppHeader
          title="Chi tiết Lô EPC"
          variant="submenu"
          onBack={handleBackToList}
          backAriaLabel="Quay lại Danh sách Lô EPC"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center space-y-[14px]">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy lô EPC đang chọn
          </p>
          <p className="text-[13px] text-[#6A7282]">
            Vui lòng chọn một lô EPC từ danh sách của kho hiện tại.
          </p>
          <button
            type="button"
            onClick={handleBackToList}
            className="h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại Danh sách Lô EPC
          </button>
        </main>
      </MobileAppShell>
    );
  }

  // Strictly read-only presentation for COMPLETED batches (P9 Source 452:1625 superseding 1251:1411)
  if (activeBatch.status === EpcBatchStatus.COMPLETED) {
    return (
      <EpcBatchCompletedScreen
        batch={activeBatch}
        activeWarehouseId={activeWarehouse.id}
        onBackToList={handleBackToList}
      />
    );
  }

  const hasResolvedAnyInvalid = activeBatch.recordedInvalidResults.some(
    (obs) => obs.resolved
  );

  const handleDeleteInvalidObservation = (observationId: string) => {
    setInlineActionError(null);
    const res = resolveActiveBatchInvalidObservation(observationId);
    if (!res.success) {
      setInlineActionError(
        res.errorMessage ?? 'Không thể xóa kết quả EPC không hợp lệ.'
      );
      return;
    }
    setSelectedInvalidObsIds((prev) => {
      const next = new Set(prev);
      next.delete(observationId);
      return next;
    });
    showFeedback('Đã xóa 1 EPC lỗi.', true);
  };

  const handleConfirmBulkDelete = () => {
    const targets = visibleInvalidObsIds.filter((id) =>
      selectedInvalidObsIds.has(id)
    );
    setBulkDeleteConfirmOpen(false);
    if (targets.length === 0) return;

    setInlineActionError(null);
    const res = resolveActiveBatchInvalidObservations(targets);
    if (!res.success) {
      setInlineActionError(
        res.errorMessage ??
          'Không thể xóa hàng loạt EPC không hợp lệ. Dữ liệu cũ vẫn được giữ nguyên.'
      );
      return;
    }
    setSelectedInvalidObsIds(new Set());
    showFeedback(`Đã xóa ${res.resolvedCount} EPC lỗi.`, true);
  };

  const handleConfirmValidBulkRevoke = () => {
    const targets = visibleEligibleValidTagIds.filter((id) =>
      selectedValidTagIds.has(id)
    );
    setValidBulkRemoveConfirmOpen(false);
    if (targets.length === 0) return;

    setInlineActionError(null);
    const signature = buildBulkSelectionSignature(targets);
    const res = revokeActiveBatchConfirmedTags(targets, signature);
    if (!res.success) {
      setInlineActionError(
        res.errorMessage ??
          'Không thể hủy xác nhận các EPC đã chọn. Dữ liệu lô EPC vẫn được giữ nguyên.'
      );
      return;
    }
    setSelectedValidTagIds(new Set());
    showFeedback(
      `Đã hủy xác nhận ${res.revokedCount} EPC hợp lệ và khôi phục trạng thái trước quét.`,
      true
    );
  };

  const handleConfirmSingleValidRevoke = () => {
    const target = singleValidRevokeTarget;
    setSingleValidRevokeTarget(null);
    if (!target) return;

    setInlineActionError(null);
    const signature = buildBulkSelectionSignature([target.tagId]);
    const res = revokeActiveBatchConfirmedTags([target.tagId], signature);
    if (!res.success) {
      setInlineActionError(
        res.errorMessage ??
          'Không thể hủy xác nhận EPC đã chọn. Dữ liệu lô EPC vẫn được giữ nguyên.'
      );
      return;
    }
    setSelectedValidTagIds((prev) => {
      const next = new Set(prev);
      next.delete(target.tagId);
      return next;
    });
    showFeedback(
      'Đã hủy xác nhận 1 EPC hợp lệ và khôi phục trạng thái trước quét.',
      true
    );
  };

  const executeCompletionCommit = (partialConfirmed: boolean) => {
    if (isSubmittingCompletionRef.current) return;
    isSubmittingCompletionRef.current = true;
    setPartialDialogOpen(false);
    setCompletingLoading(true);
    setFailureError(null);
    setInlineActionError(null);

    const reviewedSig = pendingCompletionSignatureRef.current;
    const reqId = pendingCompletionRequestIdRef.current;

    window.setTimeout(() => {
      const res = completeActiveBatch({
        reviewedCompletionSignature: reviewedSig,
        partialCompletionConfirmed: partialConfirmed,
        completionRequestId: reqId,
      });
      setCompletingLoading(false);
      isSubmittingCompletionRef.current = false;

      if (!res.success || !res.batch) {
        setFailureError(res.errorMessage ?? 'Lỗi mất kết nối dữ liệu');
        return;
      }

      showCompletionToast(
        res.batch.documentCode,
        res.completionRecord?.finalNewlyCancelledCount ?? 0
      );
      setDetailInitialTab('UNSCANNED');
      onNavigate(P8_ROUTE_PATHS.LIST);
    }, 260);
  };

  const handleTapCompleteBatch = () => {
    if (!eligibility.allowed || !eligibility.cancellationPlan) {
      return;
    }
    completionSeqRef.current += 1;
    pendingCompletionSignatureRef.current = eligibility.completionPlanSignature;
    pendingCompletionRequestIdRef.current = `CMP-REQ-${activeBatch.id}-${Date.now()}-${completionSeqRef.current}`;

    // Mandatory confirmation dialog for BOTH partial and full completion (APP-M4-F6 / CONFLICT-08)
    setPartialDialogOpen(true);
  };

  const handleDismissFailureAndReturn = () => {
    // Source 1251:1557 -> 1251:1219: "Thử lại" returns user to preserved detail without auto-retrying
    setFailureError(null);
  };

  const currentTabTotalCount =
    activeTab === 'UNSCANNED'
      ? counters.unscannedMemberships.length
      : activeTab === 'VALID'
        ? validDisplayList.length
        : counters.unresolvedInvalidObservations.length;

  const currentTabVisibleCount =
    activeTab === 'UNSCANNED'
      ? filteredUnscannedRows.length
      : activeTab === 'VALID'
        ? filteredValidRows.length
        : filteredInvalidRows.length;

  const sourceNodeId =
    counters.confirmedCount === 0 && counters.unresolvedInvalidCount === 0
      ? '1251:120'
      : counters.unresolvedInvalidCount > 0
        ? activeTab === 'INVALID'
          ? '1251:1016'
          : '1251:900'
        : activeTab === 'INVALID'
          ? '1251:1147'
          : '1251:1219';

  return (
    <MobileAppShell
      screenId="P8-EPC-BATCH-DETAIL"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Chi tiết ${activeBatch.documentCode}`}
        variant="submenu"
        onBack={handleBackToList}
        backAriaLabel="Quay lại Danh sách Lô EPC"
        sourceReference={sourceNodeId}
      />

      {/* Scrollable Body */}
      <div className="flex-1 bg-[#F9FAFB] pb-[136px]">
        {successToast?.kind === 'REOPEN' && (
          <div className="px-[16px] pt-[12px]">
            <EpcBatchReopenSuccessToast
              batchCode={successToast.batchCode}
              onDismiss={dismissSuccessToast}
            />
          </div>
        )}

        {/* Section 01 — Progress Panel */}
        <EpcBatchProgressPanel
          confirmedCount={counters.confirmedCount}
          expectedCount={counters.expectedCount}
        />

        {/* Section 02 — Batch Metadata */}
        <EpcBatchMetadataCard
          batch={activeBatch}
          expectedCount={counters.expectedCount}
        />

        {/* Phase 07 R2.6 (Góp ý #8): Compact inline Official Committed Indicator */}
        <div className="bg-white border-b border-[#E5E7EB] px-[16px] py-[10px]">
          <CompactSaveIndicator
            status="OFFICIAL_COMMITTED"
            lastBusinessSavedAt={activeBatch.updatedAt}
          />
        </div>

        {/* Section 03 — Bulk Scan Action */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px] space-y-[8px]">
          <p className="text-[13px] font-semibold text-[#364153]">
            Quét hàng loạt
          </p>
          <button
            type="button"
            onClick={() => setScanMethodOpen(true)}
            className="w-full h-[48px] rounded-[10px] bg-[#00BA98] hover:bg-[#009E81] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <Radio size={18} aria-hidden="true" />
            <span>Quét chung (Bulk Scan)</span>
          </button>
          <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
            Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
          </p>
        </section>

        {/* Membership Integrity Conflict Banner (P8-F02) */}
        {integrityReport?.hasConflicts && integrityReport.summaryMessage && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertCircle size={16} className="shrink-0 mt-[2px]" aria-hidden="true" />
              <div className="flex-1 space-y-[2px]">
                <p className="font-semibold">{integrityReport.summaryMessage}</p>
                {integrityReport.detailedMessage && (
                  <p className="text-[12px] text-[#9F1239]">
                    {integrityReport.detailedMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Inline action error alert (e.g. persistence failure on error delete) */}
        {inlineActionError && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertCircle size={16} className="shrink-0 mt-[2px]" aria-hidden="true" />
              <span className="flex-1">{inlineActionError}</span>
              <button
                type="button"
                onClick={() => setInlineActionError(null)}
                aria-label="Đóng lỗi"
                className="cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Section 04 — EPC List & 3-Tab Classification */}
        <section className="mt-[10px] bg-white border-t border-b border-[#E5E7EB]">
          <div className="px-[16px] pt-[14px] pb-[6px]">
            <h3 className="text-[15px] font-bold text-[#101828]">
              Danh sách EPC
            </h3>
          </div>

          <EpcBatchResultTabs
            activeTab={activeTab}
            onChangeTab={handleTabChange}
            unscannedCount={counters.unscannedCount}
            validCount={counters.confirmedCount}
            invalidCount={counters.unresolvedInvalidCount}
          />

          <div className="bg-[#F9FAFB] px-[16px] py-[14px] space-y-[10px]">
            <EpcInlineFeedbackToast toast={toast} />

            {/* Unified EPC Search Bar + QR Search + Sort/Filter for current tab */}
            {currentTabTotalCount > 0 && (
              <EpcListSearchBar
                value={searchQuery}
                onChange={handleSearchChange}
                searchMode={searchMode}
                onQrScanResult={handleQrSearchResult}
                qrCandidates={qrCandidates}
                qrContextLabel={activeBatch.documentCode}
                onQrScannerOpenChange={setQrModalOpen}
                openQrTrigger={qrOpenToken}
                visibleCount={currentTabVisibleCount}
                totalCount={currentTabTotalCount}
                onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                activeSortFilterCount={activeSortFilterCount}
                sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                onResetSortFilter={resetSortAndFilters}
              />
            )}

            {activeTab === 'UNSCANNED' && (
              <>
                {counters.unscannedMemberships.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[28px] px-[16px] text-center">
                    <CheckCircle2
                      size={26}
                      className="mx-auto text-[#00A63E]"
                      aria-hidden="true"
                    />
                    <p className="mt-[8px] text-[14px] font-semibold text-[#008236]">
                      Tất cả EPC trong lô đã được xác nhận nhận
                    </p>
                  </div>
                ) : filteredUnscannedRows.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={handleClearSearch}
                    onRescanQr={requestOpenQrScanner}
                    activeTabLabel="Chưa quét"
                    siblingTabHint={
                      siblingTabMatch
                        ? {
                            tabLabel: siblingTabMatch.tabLabel,
                            matchCount: siblingTabMatch.matchCount,
                            onSwitchTab: () =>
                              handleTabChange(
                                siblingTabMatch.tabId as EpcBatchTabKey
                              ),
                          }
                        : null
                    }
                  />
                ) : (
                  filteredUnscannedRows.map(({ item: member, sequenceLabel }) => (
                    <EpcBatchTagCard
                      key={member.tagId}
                      variant="UNSCANNED"
                      sequenceLabel={sequenceLabel}
                      epcCode={member.canonicalEpcCode}
                      receiptState={member.receiptState}
                      onCopyFeedback={showFeedback}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'VALID' && (
              <>
                {validDisplayList.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[28px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Chưa có EPC hợp lệ được ghi nhận trong lô này.
                  </div>
                ) : (
                  <>
                    {filteredValidRows.length > 0 && (
                      <EpcBulkSelectionBar
                        variant="valid"
                        selectAllState={validSelectAllState}
                        selectedCount={selectedVisibleValidCount}
                        visibleCount={visibleEligibleValidTagIds.length}
                        lockedCount={lockedVisibleValidCount}
                        onToggleSelectAll={() =>
                          setSelectedValidTagIds((prev) =>
                            toggleSelectAllVisibleIds(
                              visibleEligibleValidTagIds,
                              prev
                            )
                          )
                        }
                        onDeleteSelected={() =>
                          setValidBulkRemoveConfirmOpen(true)
                        }
                        hideInlineDeleteButton
                      />
                    )}

                    {filteredValidRows.length === 0 ? (
                      <EpcSearchEmptyState
                        onClearSearch={handleClearSearch}
                        onRescanQr={requestOpenQrScanner}
                        activeTabLabel="Hợp lệ"
                        siblingTabHint={
                          siblingTabMatch
                            ? {
                                tabLabel: siblingTabMatch.tabLabel,
                                matchCount: siblingTabMatch.matchCount,
                                onSwitchTab: () =>
                                  handleTabChange(
                                    siblingTabMatch.tabId as EpcBatchTabKey
                                  ),
                              }
                            : null
                        }
                      />
                    ) : (
                      filteredValidRows.map(({ item: rec, sequenceLabel }) => {
                        const elig = validEligibilityByTagId.get(rec.tagId);
                        const isEligible = Boolean(elig?.eligible);
                        return (
                          <EpcBatchTagCard
                            key={rec.recordId}
                            variant="VALID_RECORDED"
                            sequenceLabel={sequenceLabel}
                            epcCode={rec.canonicalEpcCode}
                            previousReceiptState={rec.previousReceiptState}
                            selectable
                            selected={
                              isEligible && selectedValidTagIds.has(rec.tagId)
                            }
                            selectionDisabled={!isEligible}
                            lockedReason={elig?.lockReason}
                            onToggleSelect={() => {
                              if (!isEligible) return;
                              setSelectedValidTagIds((prev) =>
                                toggleSingleEpcSelection(rec.tagId, prev)
                              );
                            }}
                            onDelete={
                              isEligible
                                ? () =>
                                    setSingleValidRevokeTarget({
                                      tagId: rec.tagId,
                                      epcCode: rec.canonicalEpcCode,
                                    })
                                : undefined
                            }
                            onCopyFeedback={showFeedback}
                          />
                        );
                      })
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === 'INVALID' && (
              <>
                {counters.unresolvedInvalidObservations.length === 0 ? (
                  <div
                    data-source-node="1251:1147"
                    className="bg-white border border-[#E5E7EB] rounded-[12px] py-[32px] px-[16px] text-center"
                  >
                    {hasResolvedAnyInvalid || counters.confirmedCount > 0 ? (
                      <p className="text-[14px] font-semibold text-[#008236]">
                        ✓ Đã xử lý hết EPC không hợp lệ.
                      </p>
                    ) : (
                      <p className="text-[13px] text-[#6A7282]">
                        Không có EPC không hợp lệ.
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    {/* 3-State Select All & Bulk Delete Bar strictly scoped to current visible invalid rows */}
                    {visibleInvalidObsIds.length > 0 && (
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
                        onClearSearch={handleClearSearch}
                        onRescanQr={requestOpenQrScanner}
                        activeTabLabel="Không hợp lệ"
                        siblingTabHint={
                          siblingTabMatch
                            ? {
                                tabLabel: siblingTabMatch.tabLabel,
                                matchCount: siblingTabMatch.matchCount,
                                onSwitchTab: () =>
                                  handleTabChange(
                                    siblingTabMatch.tabId as EpcBatchTabKey
                                  ),
                              }
                            : null
                        }
                      />
                    ) : (
                      filteredInvalidRows.map(({ item: obs, sequenceLabel }) => {
                        const statusMeta = resolveInvalidEpcStatusMeta(
                          dataset,
                          obs.canonicalEpcCode
                        );
                        return (
                          <EpcBatchTagCard
                            key={obs.observationId}
                            variant="INVALID_RECORDED"
                            sequenceLabel={sequenceLabel}
                            epcCode={obs.canonicalEpcCode}
                            reason={obs.reason}
                            currentStatusLabel={statusMeta.statusLabel}
                            currentContextLabel={statusMeta.contextLabel}
                            selectable
                            selected={selectedInvalidObsIds.has(obs.observationId)}
                            onToggleSelect={() =>
                              setSelectedInvalidObsIds((prev) =>
                                toggleSingleEpcSelection(obs.observationId, prev)
                              )
                            }
                            onDelete={() =>
                              handleDeleteInvalidObservation(obs.observationId)
                            }
                            onCopyFeedback={showFeedback}
                          />
                        );
                      })
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </section>

        {/* Compact Prototype QC Option for DEMO 16 Failure Recovery */}
        <div className="px-[16px] pt-[12px]">
          <button
            type="button"
            onClick={() => setShowPrototypeTools((prev) => !prev)}
            className="text-[12px] text-[#6A7282] hover:text-[#364153] flex items-center gap-[6px] cursor-pointer"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>
              {showPrototypeTools
                ? 'Ẩn tùy chọn mô phỏng lỗi hoàn thành'
                : 'Tùy chọn mô phỏng lỗi hoàn thành (QC)'}
            </span>
          </button>

          {showPrototypeTools && (
            <div className="mt-[8px] bg-white border border-[#E5E7EB] rounded-[10px] p-[12px]">
              <label className="flex items-start gap-[8px] text-[12px] text-[#364153] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateNextCompletionFailure}
                  onChange={(e) =>
                    setSimulateNextCompletionFailure(e.target.checked)
                  }
                  className="mt-[2px]"
                />
                <span>
                  Giả lập lỗi mất kết nối dữ liệu ở lần bấm &quot;Hoàn thành
                  Lô&quot; kế tiếp (kiểm chứng trạng thái bảo toàn &amp; thử lại).
                </span>
              </label>
            </div>
          )}
        </div>
        {/* Inline completion readiness hint (stays visible outside collapsed FAB) */}
        {!eligibility.allowed && eligibility.reason && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="note"
              className="rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-[12px] py-[10px] flex items-start gap-[8px] text-[12px] text-[#92400E]"
            >
              <Info size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
              <span>{eligibility.reason}</span>
            </div>
          </div>
        )}
      </div>

      {/* Section 05 — Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'complete-batch',
            label: 'Hoàn thành Lô',
            tone: 'success',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: !eligibility.allowed,
            disabledReason: !eligibility.allowed
              ? eligibility.reason
              : undefined,
            onClick: handleTapCompleteBatch,
          },
          ...(activeTab === 'VALID' && selectedVisibleValidCount > 0
            ? [
                {
                  id: 'revoke-selected-valid',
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
          createReturnToListFabAction(handleBackToList, {
            id: 'p8-detail-return-to-list',
          }),
        ]}
        selectionBadgeCount={
          activeTab === 'INVALID'
            ? selectedVisibleInvalidCount
            : activeTab === 'VALID'
              ? selectedVisibleValidCount
              : 0
        }
        hidden={
          bulkDeleteConfirmOpen ||
          validBulkRemoveConfirmOpen ||
          singleValidRevokeTarget !== null ||
          scanMethodOpen ||
          partialDialogOpen ||
          completingLoading ||
          failureError !== null ||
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

      {/* Bulk Invalid EPC Delete Confirmation Dialog (HUMAN_BA_UX_OVERRIDE) */}
      <EpcBulkDeleteConfirmationDialog
        open={bulkDeleteConfirmOpen}
        selectedCount={selectedVisibleInvalidCount}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />

      {/* Bulk Valid EPC Current-Cycle Receipt Revocation Confirmation Dialog (Phase 07 R2.5) */}
      <EpcValidBulkRemoveConfirmationDialog
        open={validBulkRemoveConfirmOpen}
        selectedCount={selectedVisibleValidCount}
        title="Xác nhận xóa EPC hợp lệ (Hủy xác nhận nhận)"
        bodyText={`Bạn có chắc muốn gỡ ${selectedVisibleValidCount} EPC hợp lệ khỏi danh sách đã xác nhận của chu kỳ đối soát hiện tại?`}
        subNote="Các EPC sẽ được khôi phục về đúng trạng thái trước khi xác nhận (Đã tạo / Hủy (Lô) / Mất) để có thể quét lại. Lịch sử xác nhận cũ được bảo toàn kèm nhật ký hoàn tác. Không xóa mã EPC khỏi hệ thống."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setValidBulkRemoveConfirmOpen(false)}
        onConfirm={handleConfirmValidBulkRevoke}
      />

      {/* Single Valid EPC Current-Cycle Receipt Revocation Confirmation Dialog (Refinement #09 REQ-02) */}
      <EpcValidBulkRemoveConfirmationDialog
        open={singleValidRevokeTarget !== null}
        selectedCount={1}
        title="Hủy xác nhận nhận EPC?"
        bodyText={`Bạn có chắc muốn gỡ EPC ${singleValidRevokeTarget?.epcCode ?? ''} khỏi danh sách đã xác nhận của chu kỳ đối soát hiện tại?`}
        subNote="EPC sẽ được khôi phục về đúng trạng thái trước khi xác nhận (Đã tạo / Hủy (Lô) / Mất) để có thể quét lại. Lịch sử xác nhận gốc được bảo toàn kèm nhật ký hoàn tác."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setSingleValidRevokeTarget(null)}
        onConfirm={handleConfirmSingleValidRevoke}
      />

      {/* Modal 1: Scan Method Selector (1251:220) */}
      <EpcBatchScanMethodDialog
        open={scanMethodOpen}
        onSelectRfid={() => {
          setScanMethodOpen(false);
          onNavigate(P8_ROUTE_PATHS.RFID_SCANNER);
        }}
        onSelectQr={() => {
          setScanMethodOpen(false);
          onNavigate(P8_ROUTE_PATHS.QR_SCANNER);
        }}
        onCancel={() => setScanMethodOpen(false)}
      />

      {/* Modal 2: Completion Confirmation (1251:1530 + full completion confirmation) */}
      <EpcBatchCompletionDialog
        open={partialDialogOpen}
        batchCode={activeBatch.documentCode}
        unscannedCount={eligibility.cancellationPlan?.unreceivedCount ?? 0}
        actualCancellationCount={
          eligibility.cancellationPlan?.newlyCancellableCount ?? 0
        }
        onCancel={() => setPartialDialogOpen(false)}
        onConfirm={() =>
          executeCompletionCommit(
            eligibility.cancellationPlan?.requiresPartialConfirmation ?? false
          )
        }
      />

      {/* Modal 3: Completing Loading Dialog (1251:1395) */}
      <EpcBatchLoadingDialog
        open={completingLoading}
        title="Đang hoàn thành lô..."
        subtitle="Đang cập nhật trạng thái lô và các EPC chưa nhận"
        sourceNodeId="1251:1395"
      />

      {/* Modal 4: Completion Failure Recovery Dialog (1251:1557) */}
      <EpcBatchFailureDialog
        open={failureError !== null}
        errorMessage={failureError ?? 'Lỗi mất kết nối dữ liệu'}
        onRetry={handleDismissFailureAndReturn}
      />
    </MobileAppShell>
  );
};
