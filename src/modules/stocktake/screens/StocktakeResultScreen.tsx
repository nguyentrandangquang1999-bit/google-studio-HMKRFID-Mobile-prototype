import { AlertCircle, AlertTriangle, CheckCircle2, ScanLine } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { CompactSaveIndicator } from '../../../components/shared/DraftRecoveryControls';
import {
  SkuListSearchFilterBar,
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import {
  BulkInvalidEpcRemovalDialog,
  InvalidSkuBulkSelectionBar,
} from '../../../components/shared/InvalidSkuBulkRemovalControls';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  StocktakeResultTabKey,
  StocktakeSkuAnalysisGroup,
} from '../../../domain/models/stocktake';
import { formatEpcSequenceNumber } from '../../../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import {
  formatInvalidSkuRemovalSuccessToast,
  InvalidSkuGroupDescriptor,
  useInvalidSkuBulkSelection,
} from '../../../services/utils/invalidSkuBulkRemovalUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { StocktakeGroupedSkuCard } from '../components/StocktakeGroupedSkuCard';
import { StocktakeQuantitySummaryCard } from '../components/StocktakeQuantitySummaryCard';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { revalidateLocationAnalysisAgainstCurrentDomain } from '../services/stocktakeDiscrepancyAnalyzer';
import { evaluateLocationConfirmationEligibility } from '../services/stocktakeReconciliationService';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Updated 29/04 Master Scan Result Screen (Sections XXVII–XXXVI).
 * Masters: 2695:196 (Chưa quét), 2695:253 (Hợp lệ), 2695:339 (Không hợp lệ).
 * Directly supersedes legacy red-framed 2459:1148, 2459:1223, 2459:1271.
 */
export const StocktakeResultScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeDocument,
    activeLocationId,
    workingAnalysis,
    activeResultTab,
    setActiveResultTab,
    openEpcDetail,
    removeWorkingInvalidEpcs,
    confirmWorkingLocationResult,
    discardWorkingAnalysis,
    toastMessage,
    showToast,
    saveIndicatorState,
    retrySaveRecovery,
  } = useStocktake();

  const [showEmptyAfterInvalidDialog, setShowEmptyAfterInvalidDialog] =
    useState(false);
  const [showPostObservationReviewDialog, setShowPostObservationReviewDialog] =
    useState(false);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);

  const skuScopeKey = buildPresentationScopeKey({
    moduleId: 'P5_RESULT_SKU',
    warehouseId: activeWarehouse.id,
    documentId: activeDocument?.id ?? null,
    subScopeId: activeLocationId ?? 'NONE',
    tabId: activeResultTab,
  });
  const {
    searchQuery: skuSearchQuery,
    sortKey: skuSortKey,
    filters: skuFilters,
    activeSortFilterCount: skuActiveFilterCount,
    setSearchQuery: setSkuSearchQuery,
    clearSearch: clearSkuSearch,
    applySortAndFilters: applySkuSortAndFilters,
    resetSortAndFilters: resetSkuSortAndFilters,
  } = useScopedSkuPresentation(skuScopeKey);

  const locationEntry = useMemo(
    () =>
      activeDocument?.selectedLocations.find(
        (l) => l.locationId === activeLocationId
      ) ?? null,
    [activeDocument, activeLocationId]
  );

  // Live revalidation against current shared domain (P5-F01 / P5-F02)
  const liveWorkingAnalysis = useMemo(() => {
    if (!activeDocument || !locationEntry || !workingAnalysis) {
      return workingAnalysis;
    }
    return revalidateLocationAnalysisAgainstCurrentDomain(
      dataset,
      activeDocument,
      locationEntry,
      workingAnalysis
    );
  }, [dataset, activeDocument, locationEntry, workingAnalysis]);

  const confirmationCheck = useMemo(
    () =>
      evaluateLocationConfirmationEligibility(
        dataset,
        activeDocument,
        activeLocationId,
        activeWarehouse.id,
        liveWorkingAnalysis
      ),
    [
      dataset,
      activeDocument,
      activeLocationId,
      activeWarehouse.id,
      liveWorkingAnalysis,
    ]
  );

  const unscannedGroups = useMemo(
    () =>
      (liveWorkingAnalysis?.skuGroups ?? []).filter(
        (g) => g.primaryTab === 'UNSCANNED'
      ),
    [liveWorkingAnalysis]
  );
  const validGroups = useMemo(
    () =>
      (liveWorkingAnalysis?.skuGroups ?? []).filter(
        (g) => g.primaryTab === 'VALID'
      ),
    [liveWorkingAnalysis]
  );
  const invalidGroups = useMemo(
    () =>
      (liveWorkingAnalysis?.skuGroups ?? []).filter(
        (g) => g.primaryTab === 'INVALID'
      ),
    [liveWorkingAnalysis]
  );

  const activeGroups =
    activeResultTab === 'UNSCANNED'
      ? unscannedGroups
      : activeResultTab === 'VALID'
        ? validGroups
        : invalidGroups;

  const skuPresentation = useMemo(
    () =>
      processSkuListPresentation({
        items: activeGroups,
        descriptor: {
          getId: (g) => g.skuKey,
          getSkuCode: (g) => g.skuCode,
          getProductName: (g) => g.productName,
          getValidCount: (g) => g.validObservedEpcs.length,
          getInvalidCount: (g) => g.invalidObservedEpcs.length,
          getExpectedCount: (g) => g.expectedEpcs.length,
          getActualCount: (g) => g.validObservedEpcs.length,
          getMissingCount: (g) => g.missingEpcIds.length,
          getExcessCount: (g) => g.excessEpcIds.length,
          getDiscrepancyMagnitude: (g) =>
            g.missingEpcIds.length + g.excessEpcIds.length,
          getUnscannedCount: (g) =>
            g.discrepancyKind === 'UNSCANNED'
              ? g.expectedEpcs.length
              : g.missingEpcIds.length,
        },
        searchQuery: skuSearchQuery,
        sortKey: skuSortKey,
        filters: skuFilters,
      }),
    [activeGroups, skuSearchQuery, skuSortKey, skuFilters]
  );

  const visibleSkuGroups = skuPresentation.visibleItems;

  const p5InvalidSkuDescriptor = useMemo<
    InvalidSkuGroupDescriptor<StocktakeSkuAnalysisGroup>
  >(
    () => ({
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => !g.skuId || g.skuKey.startsWith('UNKNOWN'),
      getInvalidEpcCount: (g) => g.invalidObservedEpcs.length,
      getRetainedValidEpcCount: (g) => g.validObservedEpcs.length,
      getTargetInvalidIds: (g) => g.invalidObservedEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) => g.expectedEpcs.length > 0,
    }),
    []
  );

  const invalidBulkSelection = useInvalidSkuBulkSelection({
    allInvalidGroups: invalidGroups,
    visibleInvalidGroups:
      activeResultTab === 'INVALID' ? visibleSkuGroups : [],
    descriptor: p5InvalidSkuDescriptor,
    resetKey: `${skuScopeKey}::${skuSearchQuery}::${skuSortKey}::${skuFilters.join(',')}`,
  });

  if (!activeDocument || !activeLocationId || !liveWorkingAnalysis || !locationEntry) {
    return (
      <MobileAppShell screenId="P5-RESULT-GUARD" sourceNodeId="2695:253">
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.DETAIL)}
          backAriaLabel="Quay lại chi tiết phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#171717]">
            Chưa có kết quả phân tích quét
          </p>
          <p className="mt-[6px] text-[13px] text-[#737373]">
            Vui lòng quay lại chi tiết phiếu kiểm và bắt đầu quét vị trí.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.DETAIL)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại phiếu kiểm
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const tabs: Array<{
    key: StocktakeResultTabKey;
    label: string;
    count: number;
  }> = [
    { key: 'UNSCANNED', label: 'Chưa quét', count: unscannedGroups.length },
    { key: 'VALID', label: 'Hợp lệ', count: validGroups.length },
    { key: 'INVALID', label: 'Không hợp lệ', count: invalidGroups.length },
  ];
  const skuSortOptions: Array<{ key: SkuSortKey; label: string }> = [
    { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
    { key: 'DISCREPANCY_DESC', label: SKU_SORT_LABELS.DISCREPANCY_DESC },
    { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
    { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
    { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
    { key: 'EXPECTED_DESC', label: SKU_SORT_LABELS.EXPECTED_DESC },
    { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
    { key: 'INVALID_DESC', label: SKU_SORT_LABELS.INVALID_DESC },
  ];
  const skuFilterTags: SkuFilterTag[] =
    activeResultTab === 'INVALID'
      ? ['HAS_INVALID', 'SHORTAGE', 'EXCESS']
      : activeResultTab === 'UNSCANNED'
        ? ['HAS_UNSCANNED']
        : ['MATCHED', 'SHORTAGE', 'EXCESS', 'HAS_UNSCANNED'];

  const masterSourceNodeId =
    activeResultTab === 'UNSCANNED'
      ? '2695:196'
      : activeResultTab === 'INVALID'
        ? '2695:339'
        : '2695:253';

  const handleOpenSkuDetail = (group: StocktakeSkuAnalysisGroup) => {
    openEpcDetail({
      origin: 'RESULTS',
      stocktakeId: activeDocument.id,
      locationId: activeLocationId,
      skuKey: group.skuKey,
      isLocationScanned: true,
      initialTab:
        group.discrepancyKind === 'UNSCANNED'
          ? 'EXPECTED'
          : group.discrepancyKind === 'EXCESS'
            ? 'EXCESS'
            : 'ACTUAL',
      initialShortageTab:
        group.discrepancyKind === 'SHORTAGE' ? 'ACTUAL' : undefined,
    });
    onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
  };

  const canTapConfirmButton =
    confirmationCheck.allowed ||
    Boolean(confirmationCheck.requiresEmptyAfterInvalidConfirmation);

  const executeConfirmLocation = (confirmEmptyAfterInvalidRemoval?: boolean) => {
    const res = confirmWorkingLocationResult(
      confirmEmptyAfterInvalidRemoval
        ? { confirmEmptyAfterInvalidRemoval: true }
        : undefined
    );
    if (!res.success) {
      showToast(res.errorMessage ?? 'Không thể xác nhận kết quả vị trí.');
      return;
    }
    showToast('Đã xác nhận kết quả kiểm kê vị trí.');
    onNavigate(P5_ROUTE_PATHS.DETAIL);
  };

  const hasPostObservationReview = Boolean(
    confirmationCheck.postObservationReviewWarnings &&
      confirmationCheck.postObservationReviewWarnings.length > 0
  );

  const handleConfirmLocation = () => {
    if (confirmationCheck.requiresEmptyAfterInvalidConfirmation) {
      setShowEmptyAfterInvalidDialog(true);
      return;
    }
    if (!confirmationCheck.allowed) return;
    if (hasPostObservationReview) {
      setShowPostObservationReviewDialog(true);
      return;
    }
    executeConfirmLocation();
  };

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isNewWorkingSession: true,
      hasWorkingEntries: true,
    });
    if (decision.mode === 'DIRECT') {
      discardWorkingAnalysis();
      onNavigate(P5_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  const snapshotIntegrityIssues = locationEntry.snapshotIntegrityIssues ?? [];
  const blockingInconsistencies =
    liveWorkingAnalysis.blockingInconsistencies ?? [];

  return (
    <MobileAppShell
      screenId="P5-SCAN-RESULTS"
      sourceNodeId={masterSourceNodeId}
    >
      <AppHeader
        title="Kết quả quét"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại chi tiết phiếu kiểm"
        sourceReference={masterSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[108px] space-y-[16px]">
        {/* SECTION 01: Vị trí kiểm Blue Info Panel */}
        <section className="rounded-[16px] border border-[#BEDBFF] bg-[#EFF6FF] p-[16px]">
          <p className="text-[14px] font-medium text-[#1447E6]">Vị trí kiểm</p>
          <p className="mt-[4px] text-[18px] font-semibold leading-[25px] text-[#1C398E] break-words">
            {liveWorkingAnalysis.locationPathSnapshot}
          </p>
        </section>

        {/* Phase 07 R2.6 (Góp ý #8): Compact inline Save Indicator */}
        <CompactSaveIndicator
          status={saveIndicatorState.status}
          lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
          recoverySavedAt={saveIndicatorState.recoverySavedAt}
          errorMessage={saveIndicatorState.errorMessage}
          onRetryRecoverySave={retrySaveRecovery}
        />

        {/* Quick Global Scan Continuation (accumulates 2nd+ scan into Hợp lệ & Không hợp lệ) */}
        <div className="space-y-[6px]">
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.SCANNER)}
            className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#008236] text-[13.5px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <ScanLine size={16} aria-hidden="true" />
            <span>Quét chung (Global Scan)</span>
          </button>
          <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
            Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
          </p>
        </div>

        {/* P5-F04: Snapshot Integrity Issue Blocking Alert */}
        {snapshotIntegrityIssues.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[8px] text-[#C10007] text-[12px] leading-[18px]"
          >
            <AlertCircle
              size={18}
              className="shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <div className="space-y-[4px]">
              <p className="font-semibold text-[13px]">
                Dữ liệu Snapshot không toàn vẹn — không thể xác nhận vị trí này
              </p>
              {snapshotIntegrityIssues.map((issue, idx) => (
                <p key={`${issue.skuId}-${idx}`}>{issue.message}</p>
              ))}
            </div>
          </div>
        )}

        {/* P5-F01: Blocking Live Domain Inconsistencies */}
        {blockingInconsistencies.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[8px] text-[#C10007] text-[12px] leading-[18px]"
          >
            <AlertCircle
              size={18}
              className="shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <div className="space-y-[4px]">
              <p className="font-semibold text-[13px]">
                Trạng thái EPC thực tế đã thay đổi — cần rà soát hoặc quét lại
              </p>
              {blockingInconsistencies.map((msg, idx) => (
                <p key={idx}>{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Stale Snapshot Warnings if live domain changed after snapshot (P5-F01 / P5-F02) */}
        {liveWorkingAnalysis.staleWarnings.length > 0 && (
          <div
            role="note"
            className="rounded-[12px] border border-[#FEE685] bg-[#FFFBEB] px-[14px] py-[10px] flex items-start gap-[8px] text-[#BB4D00] text-[12px] leading-[18px]"
          >
            <AlertTriangle
              size={16}
              className="shrink-0 mt-[2px]"
              aria-hidden="true"
            />
            <div className="space-y-[4px]">
              {liveWorkingAnalysis.staleWarnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          </div>
        )}

        {/* Other blocking guards (e.g., cross-location conflict, empty scan without zero-capture) */}
        {!confirmationCheck.allowed &&
          !confirmationCheck.requiresEmptyAfterInvalidConfirmation &&
          snapshotIntegrityIssues.length === 0 &&
          blockingInconsistencies.length === 0 &&
          liveWorkingAnalysis.invalidEpcCodes.length === 0 &&
          confirmationCheck.reason && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[10px] flex items-start gap-[8px] text-[#C10007] text-[13px] font-medium leading-[19px]"
            >
              <AlertCircle
                size={18}
                className="shrink-0 mt-[1px]"
                aria-hidden="true"
              />
              <span>{confirmationCheck.reason}</span>
            </div>
          )}

        {/* REQ-06: Unified Stocktake Quantity Summary Block */}
        <StocktakeQuantitySummaryCard
          expectedCount={locationEntry.expectedEpcs.length}
          recordedCount={liveWorkingAnalysis.acceptedEpcIds.length}
          isScanned
        />

        {/* SECTION 02: Danh sách SKU */}
        <section className="space-y-[12px]">
          <h2 className="text-[16px] font-semibold text-[#171717]">
            Danh sách SKU
          </h2>

          {/* SECTION 03: Three Equal-Width Updated 29/04 Tabs */}
          <div
            role="tablist"
            className="grid grid-cols-3 border-b border-[#E5E5E5]"
          >
            {tabs.map((tab) => {
              const isActive = activeResultTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveResultTab(tab.key)}
                  className={`relative pb-[10px] pt-[4px] px-[2px] flex items-center justify-center gap-[5px] text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#155DFC] font-semibold'
                      : 'text-[#737373] font-medium hover:text-[#171717]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-[6px] rounded-[6px] text-[12px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-[#DBEAFE] text-[#155DFC]'
                        : 'bg-[#F5F5F5] text-[#737373]'
                    }`}
                  >
                    {tab.count}
                  </span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-[4px] right-[4px] h-[2px] bg-[#155DFC] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* SECTION 04: Conditional Invalid Warning Banner (2695:339) */}
          {activeResultTab === 'INVALID' && invalidGroups.length > 0 && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
            >
              <AlertCircle
                size={18}
                className="shrink-0 mt-[1px] text-[#C10007]"
                aria-hidden="true"
              />
              <p className="text-[13px] font-medium leading-[19px]">
                Phải xử lý tất cả EPC không hợp lệ trước khi xác nhận kết quả
                quét
              </p>
            </div>
          )}

          {/* R2.6 Compact SKU Search + Sort/Filter Bar */}
          {activeGroups.length > 0 && (
            <SkuListSearchFilterBar
              value={skuSearchQuery}
              onChange={setSkuSearchQuery}
              totalCount={activeGroups.length}
              visibleCount={visibleSkuGroups.length}
              activeSortFilterCount={skuActiveFilterCount}
              activeSortKey={skuSortKey}
              onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
              onResetSortFilter={resetSkuSortAndFilters}
            />
          )}

          {/* Refinement #16: SKU-Level Bulk Invalid EPC Selection Toolbar */}
          {activeResultTab === 'INVALID' && visibleSkuGroups.length > 0 && (
            <InvalidSkuBulkSelectionBar
              visibleCount={visibleSkuGroups.length}
              selectAllState={invalidBulkSelection.selectAllState}
              impact={invalidBulkSelection.impact}
              onToggleSelectAll={invalidBulkSelection.toggleSelectAllVisible}
              onRequestBulkRemove={invalidBulkSelection.requestOpenDialog}
            />
          )}

          {/* SECTION 05: Updated Grouped SKU Cards */}
          {activeGroups.length === 0 ? (
            <div className="rounded-[16px] border border-[#E5E5E5] bg-[#FAFAFA] px-[16px] py-[32px] text-center">
              {activeResultTab === 'INVALID' ? (
                <div className="flex flex-col items-center">
                  <CheckCircle2
                    size={28}
                    className="text-[#00A63E]"
                    aria-hidden="true"
                  />
                  <p className="mt-[8px] text-[14px] font-semibold text-[#008236]">
                    Không có EPC không hợp lệ
                  </p>
                </div>
              ) : activeResultTab === 'UNSCANNED' ? (
                <p className="text-[14px] text-[#737373]">
                  Không có SKU nào chưa được quét.
                </p>
              ) : liveWorkingAnalysis.isZeroCaptureConfirmed &&
                liveWorkingAnalysis.skuGroups.length === 0 ? (
                <p className="text-[14px] text-[#525252]">
                  Ô lưu trữ trống (0 EPC dự kiến, 0 EPC thực tế). Bạn có thể xác
                  nhận kết quả kiểm kê vị trí này.
                </p>
              ) : liveWorkingAnalysis.hadInvalidOnlyRemoval &&
                liveWorkingAnalysis.rawObservedEpcCodes.length === 0 ? (
                <p className="text-[14px] text-[#BB4D00]">
                  Không còn EPC hợp lệ nào sau khi xử lý EPC lỗi. Nhấn Xác nhận
                  nếu bạn chắc chắn vị trí này không có EPC hợp lệ, hoặc quay lại
                  quét lại.
                </p>
              ) : (
                <p className="text-[14px] text-[#737373]">
                  Chưa có SKU hợp lệ trong tab này.
                </p>
              )}
            </div>
          ) : visibleSkuGroups.length === 0 ? (
            <div className="rounded-[14px] border border-dashed border-[#D4D4D4] bg-[#FAFAFA] px-[16px] py-[24px] text-center space-y-[10px]">
              <p className="text-[13px] text-[#525252]">
                Không tìm thấy SKU phù hợp với từ khóa hoặc bộ lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={() => {
                  clearSkuSearch();
                  resetSkuSortAndFilters();
                }}
                className="h-[36px] px-[14px] rounded-[8px] border border-[#155DFC] text-[#155DFC] text-[12px] font-semibold cursor-pointer"
              >
                Xóa tìm kiếm &amp; bộ lọc
              </button>
            </div>
          ) : (
            <div className="space-y-[12px]">
              {visibleSkuGroups.map((group, idx) => (
                <StocktakeGroupedSkuCard
                  key={group.skuKey}
                  group={group}
                  variant="SCAN_RESULT"
                  sequenceLabel={formatEpcSequenceNumber(idx + 1)}
                  selectable={activeResultTab === 'INVALID'}
                  selected={
                    activeResultTab === 'INVALID' &&
                    invalidBulkSelection.isSelected(group.skuKey)
                  }
                  onToggleSelect={
                    activeResultTab === 'INVALID'
                      ? () => invalidBulkSelection.toggleGroup(group.skuKey)
                      : undefined
                  }
                  onSelect={handleOpenSkuDetail}
                />
              ))}
            </div>
          )}
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 Global Floating Action Menu — Xác nhận kết quả vị trí */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p5-confirm-location',
            label: 'Xác nhận',
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: handleConfirmLocation,
            variant: 'primary',
            disabled: !canTapConfirmButton,
            disabledReason: !canTapConfirmButton
              ? 'Cần xử lý hết EPC không hợp lệ trước khi xác nhận'
              : undefined,
          },
          createReturnToListFabAction(handleRequestReturnToList, {
            id: 'p5-result-return-to-list',
          }),
        ]}
        hidden={
          showEmptyAfterInvalidDialog ||
          showPostObservationReviewDialog ||
          skuFilterSheetOpen ||
          returnGuardMode !== null ||
          invalidBulkSelection.dialogOpen
        }
        ariaLabel="Thao tác xác nhận kiểm kê"
      />

      <BulkInvalidEpcRemovalDialog
        open={invalidBulkSelection.dialogOpen}
        impact={invalidBulkSelection.impact}
        isSubmitting={invalidBulkSelection.isSubmitting}
        onCancel={invalidBulkSelection.closeDialog}
        onConfirm={() => {
          void invalidBulkSelection.confirmRemoval((currentImpact) => {
            removeWorkingInvalidEpcs(currentImpact.targetInvalidIds);
            showToast(
              formatInvalidSkuRemovalSuccessToast(
                currentImpact.invalidEpcToDeleteCount,
                currentImpact.retainedValidEpcCount
              )
            );
          });
        }}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-lg text-center"
        >
          {toastMessage}
        </div>
      )}

      <SkuSortFilterSheet
        open={skuFilterSheetOpen}
        onClose={() => setSkuFilterSheetOpen(false)}
        sortOptions={skuSortOptions}
        availableFilterTags={skuFilterTags}
        appliedSortKey={skuSortKey}
        appliedFilters={skuFilters}
        onApply={applySkuSortAndFilters}
      />

      {/* P5-F03: Explicit confirmation dialog when removing invalid EPCs leaves 0 valid EPCs */}
      <TransferConfirmationDialog
        open={showEmptyAfterInvalidDialog}
        title="Xác nhận kết quả không còn EPC hợp lệ"
        description="Không còn EPC hợp lệ sau khi xử lý EPC lỗi. Bạn có chắc muốn xác nhận kết quả kiểm kê vị trí này?"
        cancelLabel="Quay lại kiểm tra"
        confirmLabel="Xác nhận"
        confirmTone="primary"
        onCancel={() => setShowEmptyAfterInvalidDialog(false)}
        onConfirm={() => {
          setShowEmptyAfterInvalidDialog(false);
          executeConfirmLocation(true);
        }}
      />

      {/* P5-F01B: Explicit review confirmation dialog when EPC state changed after observation */}
      <TransferConfirmationDialog
        open={showPostObservationReviewDialog}
        title="Rà soát thay đổi sau khi quét"
        description={
          <div className="space-y-[8px]">
            <p>
              Một số EPC đã thay đổi vị trí hoặc trạng thái sau thời điểm quét.
              Hệ thống không đề xuất điều chỉnh ngược theo dữ liệu cũ và đã
              chuyển sang mục rà soát hậu kiểm. Bạn muốn quay lại kiểm tra/quét
              lại hay xác nhận kết quả rà soát?
            </p>
            <ul className="list-disc pl-[18px] text-[12px] text-[#BB4D00] space-y-[2px]">
              {(confirmationCheck.postObservationReviewWarnings ?? []).map(
                (msg, idx) => (
                  <li key={idx}>{msg}</li>
                )
              )}
            </ul>
          </div>
        }
        cancelLabel="Quay lại kiểm tra"
        confirmLabel="Xác nhận rà soát"
        confirmTone="primary"
        onCancel={() => setShowPostObservationReviewDialog(false)}
        onConfirm={() => {
          setShowPostObservationReviewDialog(false);
          executeConfirmLocation();
        }}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        titleOverride="Rời kết quả quét chưa xác nhận?"
        descriptionOverride="Kết quả quét của vị trí này chưa được xác nhận vào phiếu kiểm kê. Bạn muốn ở lại để xác nhận hay bỏ kết quả chưa xác nhận và về danh sách phiếu kiểm kê?"
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          discardWorkingAnalysis();
          onNavigate(P5_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
