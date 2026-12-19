import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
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
import { computeCanonicalSelectionSignature } from '../../../domain/models/documentCancellation';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  isStocktakeReadOnly,
  StocktakeCorrectionIntent,
  StocktakeSkuAnalysisGroup,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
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
import { P5_ROUTE_PATHS } from '../p5Routes';
import { revalidateLocationAnalysisAgainstCurrentDomain } from '../services/stocktakeDiscrepancyAnalyzer';
import { reconcileDocumentAcrossLocations } from '../services/stocktakeReconciliationService';
import {
  buildLiveLocationInventoryPreview,
  buildLocationResultReadModel,
  buildSkuEpcComparisonViewModel,
  StocktakeComparisonEpcRow,
  StocktakeComparisonTabKey,
  StocktakeComparisonTabTone,
} from '../services/stocktakeSkuReadModel';
import { useStocktake } from '../state/StocktakeContext';

function getComparisonStatusBadgeClasses(
  tone: StocktakeComparisonEpcRow['statusBadgeTone']
): string {
  switch (tone) {
    case 'SUCCESS':
      return 'bg-[#DCFCE7] text-[#008236]';
    case 'WARNING':
      return 'bg-[#FEF3C7] text-[#BB4D00]';
    case 'EXCESS':
      return 'bg-[#FFEDD5] text-[#CA3500]';
    case 'INFO':
      return 'bg-[#EFF6FF] text-[#1447E6]';
    default:
      return 'bg-[#F3F4F6] text-[#4A5565]';
  }
}

function getComparisonRowBorderClasses(
  tabKey: StocktakeComparisonTabKey,
  isStaleOrConflict: boolean
): string {
  if (isStaleOrConflict) return 'border-[#FEE685]';
  switch (tabKey) {
    case 'EXPECTED':
      return 'border-[#E5E5E5]';
    case 'ACTUAL':
      return 'border-[#B9F8CF]';
    case 'MISSING':
      return 'border-[#FEE685]';
    case 'EXCESS':
      return 'border-[#FFD6A8]';
  }
}

function getTabCounterClasses(
  tone: StocktakeComparisonTabTone,
  isActive: boolean
): string {
  switch (tone) {
    case 'SUCCESS':
      return 'bg-[#DCFCE7] text-[#008236]';
    case 'WARNING':
      return 'bg-[#FEF3C7] text-[#BB4D00]';
    case 'EXCESS':
      return 'bg-[#FFEDD5] text-[#CA3500]';
    case 'NEUTRAL':
    default:
      return isActive
        ? 'bg-[#DBEAFE] text-[#155DFC]'
        : 'bg-[#F3F4F6] text-[#525252]';
  }
}

function getSummaryCardStyle(
  group: StocktakeSkuAnalysisGroup,
  isCreatePreview: boolean,
  isLocationScanned: boolean
): {
  title: string;
  sourceNodeId: string;
  borderClass: string;
  badgeClass: string;
  badgeLabel: string;
} {
  if (isCreatePreview) {
    return {
      title: 'Danh sách EPC dự kiến',
      sourceNodeId: '2459:1321',
      borderClass: 'border-[#BEDBFF]',
      badgeClass: 'bg-[#EFF6FF] text-[#1447E6]',
      badgeLabel: 'Dự kiến',
    };
  }
  if (!isLocationScanned) {
    return {
      title: 'Danh sách EPC chưa quét',
      sourceNodeId: '2459:1321',
      borderClass: 'border-[#E5E5E5]',
      badgeClass: 'bg-[#F5F5F5] text-[#525252]',
      badgeLabel: 'Chưa quét',
    };
  }
  switch (group.discrepancyKind) {
    case 'MATCHED':
      return {
        title: 'Danh sách EPC khớp đủ',
        sourceNodeId: '2459:854',
        borderClass: 'border-[#B9F8CF]',
        badgeClass: 'bg-[#DCFCE7] text-[#008236]',
        badgeLabel: 'Đủ',
      };
    case 'SHORTAGE':
      return {
        title: 'Danh sách EPC thiếu',
        sourceNodeId: '2459:945',
        borderClass: 'border-[#FEE685]',
        badgeClass: 'bg-[#FFFBEB] text-[#BB4D00]',
        badgeLabel: 'Thiếu',
      };
    case 'EXCESS':
      return {
        title: 'Danh sách EPC dư',
        sourceNodeId: '2459:1102',
        borderClass: 'border-[#FFD6A8]',
        badgeClass: 'bg-[#FFF7ED] text-[#CA3500]',
        badgeLabel: 'Dư',
      };
    case 'MIXED_DISCREPANCY':
      return {
        title: 'Chi tiết EPC chênh lệch',
        sourceNodeId: '2459:945',
        borderClass: 'border-[#FFD6A8]',
        badgeClass: 'bg-[#FFF7ED] text-[#CA3500]',
        badgeLabel: 'Dư & Thiếu',
      };
    case 'UNSCANNED':
    default:
      return {
        title: 'Danh sách EPC chưa quét',
        sourceNodeId: '2459:1321',
        borderClass: 'border-[#FEE685]',
        badgeClass: 'bg-[#F5F5F5] text-[#525252]',
        badgeLabel: 'Chưa quét',
      };
  }
}

/**
 * P5 Stocktake EPC Detail Screen — Unified Expected / Actual / Missing / Excess Comparison + Invalid Resolution.
 *
 * Phase 07 R2.2 (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0):
 * - Unified Search Bar, Sequence Number (#01, preserving original index during search), and Copy EPC icon
 *   on EVERY individual EPC list across editable & read-only views.
 * - 3-state Search-Scoped Checkbox + Bulk Delete Confirmation Dialog on editable Invalid Resolution mode ONLY.
 *
 * Phase 07 R2.3 (HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0 / Góp ý #1):
 * - Always renders "Dự kiến" tab to the left of "Thực tế" across Cases A–F (Đủ, Thiếu, Dư, Dư Expected=0,
 *   Chưa quét unscanned vs scanned-0, Mixed Discrepancy).
 * - Supports caller origins: RESULTS, SUMMARY, DETAIL, and CREATE_PREVIEW with exact return navigation.
 */
export const StocktakeEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    activeDocument,
    workingAnalysis,
    epcDetailTarget,
    closeEpcDetail,
    removeWorkingInvalidEpcs,
    removeWorkingValidEpcs,
    removeConfirmedLocationValidEpcs,
    discardWorkingAnalysis,
    showToast,
  } = useStocktake();

  // Resolve current SKU group, scanned state, finalized state, and relevant correction intents
  const resolvedContext = useMemo<{
    group: StocktakeSkuAnalysisGroup | null;
    isLocationScanned: boolean;
    isFinalized: boolean;
    isCreatePreview: boolean;
    correctionIntents: StocktakeCorrectionIntent[];
  }>(() => {
    if (!epcDetailTarget) {
      return {
        group: null,
        isLocationScanned: false,
        isFinalized: false,
        isCreatePreview: false,
        correctionIntents: [],
      };
    }

    if (epcDetailTarget.origin === 'CREATE_PREVIEW') {
      const preview = buildLiveLocationInventoryPreview(
        dataset,
        activeWarehouse.id,
        epcDetailTarget.locationId
      );
      const group =
        preview?.skuGroups.find((g) => g.skuKey === epcDetailTarget.skuKey) ??
        null;
      return {
        group,
        isLocationScanned: false,
        isFinalized: false,
        isCreatePreview: true,
        correctionIntents: [],
      };
    }

    if (!activeDocument) {
      return {
        group: null,
        isLocationScanned: false,
        isFinalized: false,
        isCreatePreview: false,
        correctionIntents: [],
      };
    }

    const isFinalized = isStocktakeReadOnly(activeDocument.status);

    if (epcDetailTarget.origin === 'RESULTS') {
      if (!workingAnalysis) {
        return {
          group: null,
          isLocationScanned: true,
          isFinalized,
          isCreatePreview: false,
          correctionIntents: [],
        };
      }
      const locationEntry = activeDocument.selectedLocations.find(
        (l) => l.locationId === epcDetailTarget.locationId
      );
      const effectiveAnalysis = locationEntry
        ? revalidateLocationAnalysisAgainstCurrentDomain(
            dataset,
            activeDocument,
            locationEntry,
            workingAnalysis
          )
        : workingAnalysis;
      const group =
        effectiveAnalysis.skuGroups.find(
          (g) => g.skuKey === epcDetailTarget.skuKey
        ) ?? null;
      return {
        group,
        isLocationScanned: true,
        isFinalized: false,
        isCreatePreview: false,
        correctionIntents: effectiveAnalysis.correctionIntents,
      };
    }

    if (epcDetailTarget.origin === 'DETAIL') {
      const locationEntry = activeDocument.selectedLocations.find(
        (l) => l.locationId === epcDetailTarget.locationId
      );
      if (!locationEntry) {
        return {
          group: null,
          isLocationScanned: false,
          isFinalized,
          isCreatePreview: false,
          correctionIntents: [],
        };
      }
      const locReadModel = buildLocationResultReadModel(
        dataset,
        activeDocument,
        locationEntry,
        workingAnalysis
      );
      const group =
        locReadModel.skuGroups.find((g) => g.skuKey === epcDetailTarget.skuKey) ??
        null;
      return {
        group,
        isLocationScanned:
          epcDetailTarget.isLocationScanned ?? locReadModel.isScanned,
        isFinalized: locReadModel.isFinalized,
        isCreatePreview: false,
        correctionIntents: locReadModel.correctionIntents,
      };
    }

    // origin === 'SUMMARY'
    const summary =
      activeDocument.finalSummary ??
      reconcileDocumentAcrossLocations(dataset, activeDocument);
    const locBreakdown = summary.locationBreakdowns.find(
      (b) => b.locationId === epcDetailTarget.locationId
    );
    if (!locBreakdown) {
      return {
        group: null,
        isLocationScanned: true,
        isFinalized,
        isCreatePreview: false,
        correctionIntents: summary.reconciledCorrectionIntents,
      };
    }

    const group =
      locBreakdown.matchedGroups.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      locBreakdown.shortageGroups?.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      locBreakdown.excessGroups?.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      locBreakdown.discrepancyGroups.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      null;

    return {
      group,
      isLocationScanned: true,
      isFinalized,
      isCreatePreview: false,
      correctionIntents: summary.reconciledCorrectionIntents,
    };
  }, [
    dataset,
    activeWarehouse.id,
    activeDocument,
    epcDetailTarget,
    workingAnalysis,
  ]);

  const resolvedGroup = resolvedContext.group;

  // Remember initial invalid mode + SKU header so clearing all invalid EPCs cleanly renders 2459:1451 resolved screen
  const initialModeRef = useRef<{
    targetKey: string;
    openedAsInvalid: boolean;
    skuCode: string;
    productName: string;
  } | null>(null);

  const currentTargetKey = epcDetailTarget
    ? `${epcDetailTarget.origin}:${epcDetailTarget.stocktakeId}:${epcDetailTarget.locationId}:${epcDetailTarget.skuKey}`
    : '';

  if (
    epcDetailTarget &&
    resolvedGroup &&
    initialModeRef.current?.targetKey !== currentTargetKey
  ) {
    initialModeRef.current = {
      targetKey: currentTargetKey,
      openedAsInvalid: resolvedGroup.discrepancyKind === 'INVALID',
      skuCode: resolvedGroup.skuCode,
      productName: resolvedGroup.productName,
    };
  }

  const isInvalidResolutionView = Boolean(
    epcDetailTarget?.origin === 'RESULTS' &&
      activeDocument?.status === StocktakeStatus.DRAFT &&
      initialModeRef.current?.targetKey === currentTargetKey &&
      initialModeRef.current?.openedAsInvalid
  );

  // Build unified Expected / Actual / Missing / Excess comparison view model
  const comparisonModel = useMemo(() => {
    if (!resolvedGroup || isInvalidResolutionView) return null;
    const requestedInitialTab: StocktakeComparisonTabKey | undefined =
      epcDetailTarget?.initialTab ??
      (epcDetailTarget?.initialShortageTab === 'MISSING'
        ? 'MISSING'
        : epcDetailTarget?.initialShortageTab === 'ACTUAL'
          ? 'ACTUAL'
          : undefined);

    return buildSkuEpcComparisonViewModel(resolvedGroup, {
      isLocationScanned: resolvedContext.isLocationScanned,
      isFinalized: resolvedContext.isFinalized,
      isCreatePreview: resolvedContext.isCreatePreview,
      dataset,
      correctionIntents: resolvedContext.correctionIntents,
      initialTab: requestedInitialTab,
    });
  }, [
    resolvedGroup,
    isInvalidResolutionView,
    epcDetailTarget?.initialTab,
    epcDetailTarget?.initialShortageTab,
    resolvedContext.isLocationScanned,
    resolvedContext.isFinalized,
    resolvedContext.isCreatePreview,
    resolvedContext.correctionIntents,
    dataset,
  ]);

  const [selectedInvalidIds, setSelectedInvalidIds] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedValidIds, setSelectedValidIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkValidRemoveConfirmOpen, setBulkValidRemoveConfirmOpen] =
    useState(false);
  const [singleValidRemoveCode, setSingleValidRemoveCode] = useState<
    string | null
  >(null);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [activeComparisonTab, setActiveComparisonTab] =
    useState<StocktakeComparisonTabKey>('EXPECTED');
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const handleRequestReturnToList = () => {
    const isReadOnlyOrigin =
      !epcDetailTarget ||
      epcDetailTarget.origin === 'SUMMARY' ||
      epcDetailTarget.origin === 'CREATE_PREVIEW' ||
      resolvedContext.isFinalized ||
      activeDocument?.status !== StocktakeStatus.DRAFT;

    if (isReadOnlyOrigin) {
      closeEpcDetail();
      onNavigate(P5_ROUTE_PATHS.LIST);
      return;
    }

    const decision =
      epcDetailTarget.origin === 'RESULTS'
        ? evaluateReturnToListGuard({
            isNewWorkingSession: true,
            hasWorkingEntries: true,
          })
        : evaluateReturnToListGuard({
            isDraft: true,
            isPersistedDraft: true,
            isDirty: false,
            isReadOnly: false,
          });

    if (decision.mode === 'DIRECT') {
      closeEpcDetail();
      onNavigate(P5_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  const handleConfirmReturnToList = () => {
    setReturnGuardMode(null);
    if (epcDetailTarget?.origin === 'RESULTS') {
      discardWorkingAnalysis();
    }
    closeEpcDetail();
    onNavigate(P5_ROUTE_PATHS.LIST);
  };

  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P5',
    warehouseId: activeWarehouse.id,
    documentId: epcDetailTarget?.stocktakeId ?? null,
    subScopeId: `${epcDetailTarget?.origin ?? 'NONE'}:${epcDetailTarget?.locationId ?? 'NONE'}:${epcDetailTarget?.skuKey ?? 'NONE'}`,
    tabId: isInvalidResolutionView ? 'INVALID' : activeComparisonTab,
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
    setSelectedInvalidIds(new Set());
    setSelectedValidIds(new Set());
  });

  // Sync active comparison tab when opening a new SKU / target
  useEffect(() => {
    if (comparisonModel) {
      setActiveComparisonTab(comparisonModel.defaultTab);
    }
  }, [currentTargetKey, comparisonModel?.defaultTab]);

  // Clear checkbox selections on search, sort/filter, tab, or SKU switch (R2.2, R2.5 & R2.6 AC-20)
  useEffect(() => {
    setSelectedInvalidIds(new Set());
    setSelectedValidIds(new Set());
  }, [
    searchQuery,
    sortKey,
    filters,
    activeComparisonTab,
    epcDetailTarget?.skuKey,
    epcDetailTarget?.locationId,
  ]);

  const handleClose = () => {
    const returnPath =
      epcDetailTarget?.origin === 'SUMMARY'
        ? P5_ROUTE_PATHS.SUMMARY
        : epcDetailTarget?.origin === 'DETAIL'
          ? P5_ROUTE_PATHS.DETAIL
          : epcDetailTarget?.origin === 'CREATE_PREVIEW'
            ? P5_ROUTE_PATHS.CREATE
            : P5_ROUTE_PATHS.RESULTS;
    closeEpcDetail();
    onNavigate(returnPath);
  };

  if (!epcDetailTarget || (!resolvedGroup && !isInvalidResolutionView)) {
    return (
      <MobileAppShell screenId="P5_EPC_DETAIL" sourceNodeId="2459:854">
        <div className="min-h-screen bg-[#F9FAFB] flex flex-col">
          <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] h-[56px] flex items-center gap-[12px]">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Quay lại"
              className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="text-[18px] font-semibold text-[#171717]">
              Danh sách EPC
            </h1>
          </header>
          <div className="flex-1 flex flex-col items-center justify-center px-[24px] text-center">
            <p className="text-[15px] font-medium text-[#525252]">
              Không tìm thấy dữ liệu EPC cho SKU đã chọn.
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-[16px] h-[44px] px-[20px] rounded-[12px] bg-[#171717] text-white text-[14px] font-medium cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 1: INVALID EPC RESOLUTION (2459:1409 & 2459:1451) — Editable DRAFT only
  // =========================================================================
  if (isInvalidResolutionView) {
    const invalidEpcs = resolvedGroup?.invalidObservedEpcs ?? [];
    const invalidCount = invalidEpcs.length;
    const validCount = resolvedGroup?.validObservedEpcs.length ?? 0;
    const expectedCount = resolvedGroup?.expectedEpcs.length ?? 0;
    const skuCode =
      resolvedGroup?.skuCode ?? initialModeRef.current?.skuCode ?? 'SKU';
    const productName =
      resolvedGroup?.productName ?? initialModeRef.current?.productName ?? '';

    const invalidDescriptor: EpcSortableDescriptor<(typeof invalidEpcs)[number]> = {
      getId: (e) => e.epcCode,
      getEpcCode: (e) => e.epcCode,
      getInvalidReason: (e) => e.reason ?? 'EPC không hợp lệ',
    };
    const invalidPresentation = processEpcListPresentation({
      items: invalidEpcs,
      descriptor: invalidDescriptor,
      searchQuery,
      searchMode,
      sortKey,
      filters,
    });
    const filteredInvalid = invalidPresentation.visibleRows;
    const invalidSortOptions = getAvailableEpcSortOptions(
      invalidEpcs,
      invalidDescriptor
    );
    const invalidFilterGroups = getAvailableEpcFilterGroups(
      invalidEpcs,
      invalidDescriptor
    );
    const invalidQrCandidates = invalidEpcs.map((e) => e.epcCode);
    const visibleInvalidCodes = filteredInvalid.map((row) => row.item.epcCode);
    const selectAllState = computeSelectAllState(
      visibleInvalidCodes,
      selectedInvalidIds
    );
    const selectedVisibleCount = countSelectedVisibleIds(
      visibleInvalidCodes,
      selectedInvalidIds
    );
    const hasSearch = searchQuery.trim().length > 0;
    const hasFilterOrSearch = hasSearch || activeSortFilterCount > 0;

    const handleToggleOne = (code: string) => {
      setSelectedInvalidIds((prev) => toggleSingleEpcSelection(code, prev));
    };

    const handleToggleAll = () => {
      setSelectedInvalidIds((prev) =>
        toggleSelectAllVisibleIds(visibleInvalidCodes, prev)
      );
    };

    const handleDeleteSingle = (code: string) => {
      removeWorkingInvalidEpcs([code]);
      setSelectedInvalidIds((prev) => {
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
      showFeedback('success', 'Đã xóa 1 EPC lỗi.');
    };

    const handleConfirmBulkDelete = () => {
      const toDelete = visibleInvalidCodes.filter((code) =>
        selectedInvalidIds.has(code)
      );
      if (toDelete.length === 0) {
        setBulkDeleteConfirmOpen(false);
        return;
      }
      removeWorkingInvalidEpcs(toDelete);
      setSelectedInvalidIds(new Set());
      setBulkDeleteConfirmOpen(false);
      showFeedback('success', `Đã xóa ${toDelete.length} EPC lỗi.`);
    };

    return (
      <MobileAppShell
        screenId="P5_EPC_DETAIL_INVALID"
        sourceNodeId={invalidCount === 0 ? '2459:1451' : '2459:1409'}
      >
        <div className="min-h-screen bg-[#F9FAFB] flex flex-col">
          {/* Header */}
          <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Quay lại kết quả quét"
              className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="min-w-0">
              <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
                Danh sách EPC lỗi
              </h1>
              <p className="text-[12px] text-[#737373] truncate">{skuCode}</p>
            </div>
          </header>

          <div className="flex-1 px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
            <EpcInlineFeedbackToast feedback={feedback} />

            {/* Summary Card */}
            <div className="rounded-[16px] border border-[#FFC9C9] bg-white p-[16px]">
              <div className="flex items-start justify-between gap-[10px]">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[#171717] truncate">
                    {skuCode}
                  </p>
                  {productName && (
                    <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                      {productName}
                    </p>
                  )}
                </div>
                <span
                  className={`shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] text-[12px] font-semibold tabular-nums ${
                    invalidCount > 0
                      ? 'bg-[#E7000B] text-white'
                      : 'bg-[#DCFCE7] text-[#008236]'
                  }`}
                >
                  {invalidCount} EPC lỗi
                </span>
              </div>

              {(expectedCount > 0 || validCount > 0) && (
                <div className="mt-[10px] pt-[10px] border-t border-[#F5F5F5] flex items-center gap-[16px] text-[13px] text-[#525252]">
                  <span>
                    Dự kiến:{' '}
                    <strong className="text-[#171717] tabular-nums">
                      {expectedCount}
                    </strong>
                  </span>
                  <span>
                    Hợp lệ được giữ lại:{' '}
                    <strong className="text-[#008236] tabular-nums">
                      {validCount}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Conditional Blocking Warning Banner */}
            {invalidCount > 0 && (
              <div className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px]">
                <AlertTriangle
                  size={18}
                  className="text-[#C10007] shrink-0 mt-[1px]"
                  aria-hidden="true"
                />
                <p className="text-[13px] leading-[18px] text-[#C10007] font-medium">
                  Phải xử lý tất cả EPC lỗi trước khi xác nhận kết quả quét
                </p>
              </div>
            )}

            {/* Invalid List or Resolved Empty State (2459:1451) */}
            {invalidCount === 0 ? (
              <div className="rounded-[16px] border border-[#B9F8CF] bg-white px-[20px] py-[36px] flex flex-col items-center text-center">
                <div className="w-[52px] h-[52px] rounded-full bg-[#DCFCE7] text-[#00A63E] flex items-center justify-center">
                  <CheckCircle2 size={28} />
                </div>
                <p className="mt-[12px] text-[15px] font-semibold text-[#008236]">
                  ✓ Đã xử lý hết EPC không hợp lệ.
                </p>
                <p className="mt-[4px] text-[13px] text-[#525252] max-w-[280px]">
                  Các EPC lỗi đã được gỡ khỏi kết quả quét hiện tại. Dữ liệu EPC
                  gốc và các EPC hợp lệ vẫn được bảo toàn.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-[10px]">
                  <h2 className="text-[15px] font-semibold text-[#171717] tabular-nums">
                    Danh sách EPC lỗi ({invalidCount})
                  </h2>

                  <EpcListSearchBar
                    value={searchQuery}
                    onChange={setManualSearchQuery}
                    searchMode={searchMode}
                    onQrScanResult={applyQrSearchResult}
                    qrCandidates={invalidQrCandidates}
                    qrContextLabel={skuCode}
                    onQrScannerOpenChange={setQrModalOpen}
                    openQrTrigger={qrOpenToken}
                    totalCount={invalidCount}
                    filteredCount={filteredInvalid.length}
                    onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                    activeSortFilterCount={activeSortFilterCount}
                    sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                    onResetSortFilter={resetSortAndFilters}
                  />

                  <EpcBulkSelectionBar
                    visibleCount={visibleInvalidCodes.length}
                    selectedCount={selectedVisibleCount}
                    selectAllState={selectAllState}
                    onToggleSelectAll={handleToggleAll}
                    onRequestBulkDelete={() => setBulkDeleteConfirmOpen(true)}
                    hideInlineDeleteButton
                  />
                </div>

                {filteredInvalid.length === 0 && hasFilterOrSearch ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      clearSearch();
                      resetSortAndFilters();
                    }}
                    onRescanQr={requestOpenQrScanner}
                  />
                ) : (
                  <div className="space-y-[10px]">
                    {filteredInvalid.map(({ item: epc, sequenceLabel }) => {
                      const checked = selectedInvalidIds.has(epc.epcCode);
                      return (
                        <div
                          key={epc.epcCode}
                          className="rounded-[14px] border border-[#FFC9C9] bg-white px-[12px] py-[12px] flex items-start gap-[8px]"
                        >
                          <EpcSelectionCheckbox
                            checked={checked}
                            onChange={() => handleToggleOne(epc.epcCode)}
                            ariaLabel={`Chọn EPC ${epc.epcCode}`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-[6px] min-w-0">
                              <EpcSequenceBadge label={sequenceLabel} />
                              <p className="font-mono text-[13px] font-semibold text-[#171717] break-all min-w-0">
                                {epc.epcCode}
                              </p>
                            </div>
                            {(() => {
                              const statusMeta = resolveInvalidEpcStatusMeta(
                                dataset,
                                epc.epcCode
                              );
                              return (
                                <InvalidEpcStatusContextRow
                                  statusLabel={statusMeta.statusLabel}
                                  contextLabel={statusMeta.contextLabel}
                                />
                              );
                            })()}
                            <p className="mt-[6px] text-[12px] font-medium leading-[17px] text-[#C10007] flex items-start gap-[4px] break-words">
                              <AlertTriangle
                                size={14}
                                className="shrink-0 mt-[1px]"
                                aria-hidden="true"
                              />
                              <span>
                                Lý do: {epc.reason ?? 'EPC không hợp lệ'}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-[4px] shrink-0">
                            <EpcCopyButton
                              epcCode={epc.epcCode}
                              onCopyFeedback={showFeedback}
                            />
                            <button
                              type="button"
                              onClick={() => handleDeleteSingle(epc.epcCode)}
                              aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                              className="w-[36px] h-[36px] rounded-[8px] text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FEE2E2] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <GlobalFloatingActionMenu
            actions={[
              ...(selectedVisibleCount > 0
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
                id: 'p5-epc-invalid-return-to-list',
              }),
            ]}
            selectionBadgeCount={selectedVisibleCount}
            hidden={
              bulkDeleteConfirmOpen ||
              qrModalOpen ||
              sortFilterSheetOpen ||
              returnGuardMode !== null
            }
          />
        </div>

        <EpcSortFilterSheet
          open={sortFilterSheetOpen}
          onClose={() => setSortFilterSheetOpen(false)}
          sortOptions={invalidSortOptions}
          filterGroups={invalidFilterGroups}
          appliedSortKey={sortKey}
          appliedFilters={filters}
          onApply={applySortAndFilters}
        />

        <EpcBulkDeleteConfirmationDialog
          open={bulkDeleteConfirmOpen}
          selectedCount={selectedVisibleCount}
          onCancel={() => setBulkDeleteConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />

        <ReturnToListGuardDialog
          mode={returnGuardMode}
          titleOverride="Rời kết quả quét chưa xác nhận?"
          descriptionOverride="Kết quả quét của vị trí này chưa được xác nhận vào phiếu kiểm kê. Bạn muốn ở lại hay bỏ kết quả chưa xác nhận và về danh sách phiếu kiểm kê?"
          onStay={() => setReturnGuardMode(null)}
          onConfirmReturn={handleConfirmReturnToList}
        />
      </MobileAppShell>
    );
  }

  // =========================================================================
  // UNIFIED COMPARISON VIEW (Cases A–F — HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0)
  // Always displays: [Dự kiến] [Thực tế] [+ Thiếu (if scanned & >0)] [+ Dư (if >0)]
  // Strictly read-only (no checkboxes / no delete buttons).
  // =========================================================================
  const group = resolvedGroup!;
  const vm = comparisonModel!;
  const cardStyle = getSummaryCardStyle(
    group,
    vm.isCreatePreview,
    vm.isLocationScanned
  );

  const activeDescriptor =
    vm.tabs.find((t) => t.key === activeComparisonTab) ?? vm.tabs[0];

  const comparisonDescriptor: EpcSortableDescriptor<StocktakeComparisonEpcRow> = {
    getId: (row) => row.rowKey,
    getEpcCode: (row) => row.epcCode,
    getLifecycleState: (row) => row.statusBadgeLabel ?? undefined,
  };
  const comparisonPresentation = processEpcListPresentation({
    items: activeDescriptor.items,
    descriptor: comparisonDescriptor,
    searchQuery,
    searchMode,
    sortKey,
    filters,
  });
  const filteredRows = comparisonPresentation.visibleRows;
  const comparisonSortOptions = getAvailableEpcSortOptions(
    activeDescriptor.items,
    comparisonDescriptor
  );
  const comparisonFilterGroups = getAvailableEpcFilterGroups(
    activeDescriptor.items,
    comparisonDescriptor
  );
  const hasSearch = searchQuery.trim().length > 0;
  const hasFilterOrSearch = hasSearch || activeSortFilterCount > 0;

  const comparisonQrCandidates = Array.from(
    new Set(vm.tabs.flatMap((t) => t.items.map((r) => r.epcCode)))
  );

  // R2.5 Editable Valid EPC Bulk Removal eligibility:
  // Allowed ONLY on DRAFT Stocktake (RESULTS or DETAIL), scanned location, ACTUAL or EXCESS observed tabs.
  // NEVER on EXPECTED (immutable snapshot), MISSING, SUMMARY, CREATE_PREVIEW, COMPLETED, or CANCELLED.
  const canBulkRemoveValidEpcs = Boolean(
    activeDocument?.status === StocktakeStatus.DRAFT &&
      !vm.isFinalized &&
      !vm.isCreatePreview &&
      vm.isLocationScanned &&
      (epcDetailTarget.origin === 'RESULTS' ||
        epcDetailTarget.origin === 'DETAIL') &&
      (activeDescriptor.key === 'ACTUAL' || activeDescriptor.key === 'EXCESS') &&
      activeDescriptor.items.length > 0
  );

  const visibleValidCodes = canBulkRemoveValidEpcs
    ? filteredRows.map((r) => r.item.epcCode)
    : [];
  const validSelectAllState = computeSelectAllState(
    visibleValidCodes,
    selectedValidIds
  );
  const selectedValidVisibleCount = countSelectedVisibleIds(
    visibleValidCodes,
    selectedValidIds
  );

  const handleToggleValidOne = (code: string) => {
    setSelectedValidIds((prev) => toggleSingleEpcSelection(code, prev));
  };

  const handleToggleValidAll = () => {
    setSelectedValidIds((prev) =>
      toggleSelectAllVisibleIds(visibleValidCodes, prev)
    );
  };

  const handleConfirmValidBulkRemove = () => {
    const toRemove = visibleValidCodes.filter((code) =>
      selectedValidIds.has(code)
    );
    if (toRemove.length === 0) {
      setBulkValidRemoveConfirmOpen(false);
      return;
    }

    if (epcDetailTarget.origin === 'RESULTS') {
      const res = removeWorkingValidEpcs(toRemove);
      setSelectedValidIds(new Set());
      setBulkValidRemoveConfirmOpen(false);
      if (res.removedCount > 0) {
        showFeedback(
          'success',
          `Đã xóa ${res.removedCount} EPC hợp lệ khỏi kết quả quét hiện tại.`
        );
      }
      return;
    }

    const sig = computeCanonicalSelectionSignature(
      toRemove.map((c) => c.trim().toUpperCase())
    );
    const res = removeConfirmedLocationValidEpcs(
      epcDetailTarget.locationId,
      toRemove,
      sig
    );
    setSelectedValidIds(new Set());
    setBulkValidRemoveConfirmOpen(false);
    if (!res.success) {
      showFeedback('error', res.message);
      return;
    }
    if (res.revertedToNotScanned) {
      showToast(res.message);
      handleClose();
      return;
    }
    showFeedback('success', res.message);
  };

  const handleConfirmSingleValidRemove = () => {
    const code = singleValidRemoveCode;
    setSingleValidRemoveCode(null);
    if (!code) return;

    if (epcDetailTarget.origin === 'RESULTS') {
      const res = removeWorkingValidEpcs([code]);
      setSelectedValidIds((prev) => {
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
      if (res.removedCount > 0) {
        showFeedback(
          'success',
          'Đã xóa EPC hợp lệ khỏi kết quả kiểm kê hiện tại.'
        );
      }
      return;
    }

    const sig = computeCanonicalSelectionSignature([code.trim().toUpperCase()]);
    const res = removeConfirmedLocationValidEpcs(
      epcDetailTarget.locationId,
      [code],
      sig
    );
    setSelectedValidIds((prev) => {
      const next = new Set(prev);
      next.delete(code);
      return next;
    });
    if (!res.success) {
      showFeedback('error', res.message);
      return;
    }
    if (res.revertedToNotScanned) {
      showToast(res.message);
      handleClose();
      return;
    }
    showFeedback('success', res.message);
  };

  const siblingTabMatch = hasSearch && filteredRows.length === 0
    ? findSiblingTabEpcMatch(
        searchQuery,
        vm.tabs
          .filter((t) => t.key !== activeDescriptor.key)
          .map((t) => ({
            tabId: t.key,
            tabLabel: t.label,
            epcCodes: t.items.map((r) => r.epcCode),
          }))
      )
    : null;

  const metricColumns =
    2 + (vm.isLocationScanned && vm.missingCount > 0 ? 1 : 0) + (vm.excessCount > 0 ? 1 : 0);

  return (
    <MobileAppShell
      screenId="P5_EPC_DETAIL_COMPARISON"
      sourceNodeId={cardStyle.sourceNodeId}
    >
      <div
        className="min-h-screen bg-[#F9FAFB] flex flex-col"
        data-ux-override="HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0"
      >
        {/* Top Header */}
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              {cardStyle.title}
            </h1>
            <p className="text-[12px] text-[#737373] truncate">
              {group.skuCode}
            </p>
          </div>
        </header>

        <div className="flex-1 px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
          <EpcInlineFeedbackToast feedback={feedback} />

          {/* SKU Summary Card */}
          <div
            className={`rounded-[16px] border ${cardStyle.borderClass} bg-white p-[16px] space-y-[12px]`}
          >
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {group.skuCode}
                </p>
                <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                  {group.productName}
                </p>
              </div>
              <span
                className={`shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] text-[12px] font-semibold whitespace-nowrap ${cardStyle.badgeClass}`}
              >
                {cardStyle.badgeLabel}
              </span>
            </div>

            {/* Aligned Metric Tiles (Neutral Dự kiến, Green Thực tế, Amber Thiếu, Orange Dư) */}
            <div
              className={`grid gap-[8px] pt-[10px] border-t border-[#F5F5F5] ${
                metricColumns === 4
                  ? 'grid-cols-4'
                  : metricColumns === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-2'
              }`}
            >
              <div className="rounded-[10px] bg-[#F5F5F5] px-[8px] py-[8px] text-center">
                <p className="text-[11px] text-[#525252]">Dự kiến</p>
                <p className="text-[15px] font-bold text-[#171717] tabular-nums">
                  {vm.expectedCount}
                </p>
              </div>
              <div className="rounded-[10px] bg-[#DCFCE7]/60 px-[8px] py-[8px] text-center">
                <p className="text-[11px] text-[#008236]">Thực tế</p>
                <p className="text-[15px] font-bold text-[#008236] tabular-nums">
                  {vm.actualCount}
                </p>
              </div>
              {vm.isLocationScanned && vm.missingCount > 0 && (
                <div className="rounded-[10px] bg-[#FFFBEB] px-[8px] py-[8px] text-center">
                  <p className="text-[11px] text-[#BB4D00]">Thiếu</p>
                  <p className="text-[15px] font-bold text-[#BB4D00] tabular-nums">
                    {vm.missingCount}
                  </p>
                </div>
              )}
              {vm.excessCount > 0 && (
                <div className="rounded-[10px] bg-[#FFF7ED] px-[8px] py-[8px] text-center">
                  <p className="text-[11px] text-[#CA3500]">Dư</p>
                  <p className="text-[15px] font-bold text-[#CA3500] tabular-nums">
                    {vm.excessCount}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Canonical Comparison Tabs: Dự kiến ALWAYS left of Thực tế */}
          <div className="rounded-[14px] border border-[#E5E5E5] bg-white overflow-hidden">
            <div
              role="tablist"
              aria-label="So sánh danh sách EPC"
              className={
                vm.tabs.length <= 3
                  ? `grid ${vm.tabs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} border-b border-[#E5E5E5]`
                  : 'flex items-center overflow-x-auto border-b border-[#E5E5E5]'
              }
            >
              {vm.tabs.map((tab) => {
                const isActive = activeDescriptor.key === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setActiveComparisonTab(tab.key);
                      clearSearch();
                    }}
                    className={`relative py-[11px] px-[8px] flex items-center justify-center gap-[5px] text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                      vm.tabs.length > 3 ? 'shrink-0 flex-1 min-w-[92px]' : ''
                    } ${
                      isActive
                        ? 'text-[#155DFC] font-semibold'
                        : 'text-[#737373] font-medium hover:text-[#171717]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-[6px] rounded-[6px] text-[11px] font-semibold tabular-nums ${getTabCounterClasses(
                        tab.tone,
                        isActive
                      )}`}
                    >
                      {tab.paddedCount}
                    </span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-[6px] right-[6px] h-[2px] bg-[#155DFC] rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-[14px] space-y-[12px]">
              {/* Contextual Tab Info / Warning Banner */}
              {activeDescriptor.bannerText && (
                <div
                  role="note"
                  className={`rounded-[10px] border px-[12px] py-[9px] flex items-start gap-[8px] text-[12px] leading-[17px] ${
                    activeDescriptor.bannerTone === 'WARNING'
                      ? 'border-[#FEE685] bg-[#FFFBEB] text-[#BB4D00]'
                      : 'border-[#BEDBFF] bg-[#EFF6FF] text-[#1C398E]'
                  }`}
                >
                  {activeDescriptor.bannerTone === 'WARNING' ? (
                    <AlertTriangle
                      size={15}
                      className="shrink-0 mt-[2px] text-[#BB4D00]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Info
                      size={15}
                      className="shrink-0 mt-[2px] text-[#1447E6]"
                      aria-hidden="true"
                    />
                  )}
                  <span>{activeDescriptor.bannerText}</span>
                </div>
              )}

              {/* Global R2.2 + R2.4 + R2.6 Search Bar with QR & Sort/Filter */}
              {activeDescriptor.items.length > 0 && (
                <EpcListSearchBar
                  value={searchQuery}
                  onChange={setManualSearchQuery}
                  searchMode={searchMode}
                  onQrScanResult={applyQrSearchResult}
                  qrCandidates={comparisonQrCandidates}
                  qrContextLabel={`${group.skuCode} — ${activeDescriptor.label}`}
                  onQrScannerOpenChange={setQrModalOpen}
                  openQrTrigger={qrOpenToken}
                  totalCount={activeDescriptor.items.length}
                  filteredCount={filteredRows.length}
                  onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                  activeSortFilterCount={activeSortFilterCount}
                  sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                  onResetSortFilter={resetSortAndFilters}
                />
              )}

              {/* R2.5 Editable Valid EPC Selection Bar (ACTUAL / EXCESS in DRAFT only) */}
              {canBulkRemoveValidEpcs && (
                <EpcBulkSelectionBar
                  variant="valid"
                  visibleCount={visibleValidCodes.length}
                  selectedCount={selectedValidVisibleCount}
                  selectAllState={validSelectAllState}
                  onToggleSelectAll={handleToggleValidAll}
                  onRequestBulkDelete={() =>
                    setBulkValidRemoveConfirmOpen(true)
                  }
                  hideInlineDeleteButton
                />
              )}

              {/* EPC List or Truthful Empty State */}
              {activeDescriptor.items.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[#D4D4D4] bg-[#FAFAFA] px-[16px] py-[28px] text-center">
                  <p className="text-[13px] font-medium text-[#525252]">
                    {activeDescriptor.emptyMessage}
                  </p>
                </div>
              ) : filteredRows.length === 0 && hasFilterOrSearch ? (
                <EpcSearchEmptyState
                  onClearSearch={() => {
                    clearSearch();
                    resetSortAndFilters();
                  }}
                  onRescanQr={requestOpenQrScanner}
                  activeTabLabel={activeDescriptor.label}
                  siblingTabHint={
                    siblingTabMatch
                      ? {
                          tabLabel: siblingTabMatch.tabLabel,
                          matchCount: siblingTabMatch.matchCount,
                          onSwitchTab: () =>
                            setActiveComparisonTab(
                              siblingTabMatch.tabId as StocktakeComparisonTabKey
                            ),
                        }
                      : null
                  }
                />
              ) : (
                <div className="space-y-[8px]">
                  {filteredRows.map(({ item: row, sequenceLabel }) => {
                    const isChecked =
                      canBulkRemoveValidEpcs &&
                      selectedValidIds.has(row.epcCode);
                    return (
                      <div
                        key={row.rowKey}
                        className={`rounded-[12px] border ${
                          isChecked
                            ? 'border-[#155DFC] bg-[#F8FAFF]'
                            : `${getComparisonRowBorderClasses(
                                activeDescriptor.key,
                                row.isStaleOrConflict
                              )} bg-white`
                        } px-[12px] py-[11px] flex items-start gap-[8px]`}
                      >
                        {canBulkRemoveValidEpcs && (
                          <EpcSelectionCheckbox
                            checked={isChecked}
                            onChange={() => handleToggleValidOne(row.epcCode)}
                            ariaLabel={`Chọn EPC hợp lệ ${row.epcCode}`}
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-[5px]">
                          <div className="flex items-start justify-between gap-[8px]">
                            <div className="flex items-center gap-[6px] min-w-0 flex-1 pt-[2px]">
                              <EpcSequenceBadge label={sequenceLabel} />
                              <p className="font-mono text-[13px] font-semibold text-[#171717] break-all min-w-0">
                                {row.epcCode}
                              </p>
                            </div>
                            <div className="flex items-center gap-[4px] shrink-0">
                              <EpcCopyButton
                                epcCode={row.epcCode}
                                onCopyFeedback={showFeedback}
                              />
                              {canBulkRemoveValidEpcs && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSingleValidRemoveCode(row.epcCode)
                                  }
                                  aria-label={`Xóa EPC hợp lệ ${row.epcCode}`}
                                  className="w-[34px] h-[34px] rounded-[8px] text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FEE2E2] flex items-center justify-center shrink-0 cursor-pointer"
                                >
                                  <Trash2 size={16} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>

                          {(row.statusBadgeLabel || row.secondaryMeta) && (
                            <div className="flex flex-wrap items-center gap-[6px]">
                              {row.statusBadgeLabel && (
                                <span
                                  className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[11px] font-semibold ${getComparisonStatusBadgeClasses(
                                    row.statusBadgeTone
                                  )}`}
                                >
                                  {row.statusBadgeLabel}
                                </span>
                              )}
                              {row.secondaryMeta && (
                                <span className="text-[11px] text-[#525252] break-words">
                                  {row.secondaryMeta}
                                </span>
                              )}
                            </div>
                          )}

                          {row.detailNote && (
                            <p
                              className={`text-[12px] leading-[17px] ${
                                row.isStaleOrConflict
                                  ? 'text-[#BB4D00]'
                                  : activeDescriptor.key === 'EXCESS'
                                    ? 'text-[#9A3412]'
                                    : 'text-[#525252]'
                              }`}
                            >
                              {row.detailNote}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <GlobalFloatingActionMenu
          actions={[
            ...(canBulkRemoveValidEpcs && selectedValidVisibleCount > 0
              ? [
                  {
                    id: 'remove-selected-valid',
                    label: `Xóa đã chọn (${selectedValidVisibleCount})`,
                    tone: 'danger' as const,
                    icon: <Trash2 size={17} aria-hidden="true" />,
                    onClick: () => setBulkValidRemoveConfirmOpen(true),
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
              id: 'p5-epc-comparison-return-to-list',
            }),
          ]}
          selectionBadgeCount={
            canBulkRemoveValidEpcs ? selectedValidVisibleCount : 0
          }
          hidden={
            qrModalOpen ||
            bulkValidRemoveConfirmOpen ||
            singleValidRemoveCode !== null ||
            sortFilterSheetOpen ||
            returnGuardMode !== null
          }
        />

        <EpcSortFilterSheet
          open={sortFilterSheetOpen}
          onClose={() => setSortFilterSheetOpen(false)}
          sortOptions={comparisonSortOptions}
          filterGroups={comparisonFilterGroups}
          appliedSortKey={sortKey}
          appliedFilters={filters}
          onApply={applySortAndFilters}
        />

        <EpcValidBulkRemoveConfirmationDialog
          open={bulkValidRemoveConfirmOpen}
          selectedCount={selectedValidVisibleCount}
          bodyText={`Bạn có chắc muốn xóa ${selectedValidVisibleCount} EPC hợp lệ khỏi kết quả kiểm kê hiện tại không?`}
          subNote="Hệ thống sẽ giữ nguyên Snapshot dự kiến và tính lại chênh lệch (Thiếu/Dư). Không xóa EPC khỏi dữ liệu gốc và không đánh dấu Mất EPC."
          onCancel={() => setBulkValidRemoveConfirmOpen(false)}
          onConfirm={handleConfirmValidBulkRemove}
        />

        <EpcValidBulkRemoveConfirmationDialog
          open={singleValidRemoveCode !== null}
          selectedCount={1}
          title="Xóa EPC hợp lệ?"
          bodyText={`Bạn có chắc muốn xóa EPC ${singleValidRemoveCode ?? ''} khỏi kết quả kiểm kê hiện tại không?`}
          subNote="Hệ thống sẽ giữ nguyên Snapshot dự kiến và tính lại chênh lệch (Thiếu/Dư). Bạn có thể quét lại EPC này nếu cần."
          onCancel={() => setSingleValidRemoveCode(null)}
          onConfirm={handleConfirmSingleValidRemove}
        />

        <ReturnToListGuardDialog
          mode={returnGuardMode}
          titleOverride={
            epcDetailTarget.origin === 'RESULTS'
              ? 'Rời kết quả quét chưa xác nhận?'
              : undefined
          }
          descriptionOverride={
            epcDetailTarget.origin === 'RESULTS'
              ? 'Kết quả quét của vị trí này chưa được xác nhận vào phiếu kiểm kê. Bạn muốn ở lại hay bỏ kết quả chưa xác nhận và về danh sách phiếu kiểm kê?'
              : undefined
          }
          onStay={() => setReturnGuardMode(null)}
          onConfirmReturn={handleConfirmReturnToList}
        />
      </div>
    </MobileAppShell>
  );
};
