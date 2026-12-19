import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Info,
  ScanLine,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  CompactSaveIndicator,
  DraftRecoveryDialog,
} from '../../../components/shared/DraftRecoveryControls';
import { DraftCancellationConfirmationDialog } from '../../../components/shared/EpcListStandardControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { CANCELLATION_NON_COMPLETION_DISCLAIMER } from '../../../domain/models/documentCancellation';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  isStocktakeFinalized,
  StocktakeLocationProgressStatus,
  StocktakeSkuAnalysisGroup,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { formatInvalidSkuRemovalSuccessToast } from '../../../services/utils/invalidSkuBulkRemovalUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { StocktakeQuantitySummaryCard } from '../components/StocktakeQuantitySummaryCard';
import { StocktakeResultTabsPanel } from '../components/StocktakeResultTabsPanel';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  evaluateDocumentCompletionEligibility,
  reconcileDocumentAcrossLocations,
} from '../services/stocktakeReconciliationService';
import { formatStocktakeDateTime } from '../services/stocktakeSelectors';
import {
  getStocktakeScopeLevelLabel,
  resolveEntryScopeLevel,
} from '../services/stocktakeSnapshotService';
import { buildLocationResultReadModel } from '../services/stocktakeSkuReadModel';
import { useStocktake } from '../state/StocktakeContext';

/**
 * DRAFT Stocktake Detail Screen (Sections XVIII, XIX, XL — Sources 2459:408, 2459:695, 2459:1900).
 * - Displays canonical documentCode, Tạm badge, blue banner, and per-location cards with Chưa quét / Đã quét.
 * - Retains "Bắt đầu Quét (Global Scan)" even for Đã quét locations while DRAFT to allow replacement rescan.
 * - Enables "Hoàn thành Phiếu" only when all selected locations are confirmed & all guards pass.
 * - Direct navigation to Tổng hợp Chênh lệch on completion (no extra confirmation popup per Section XL).
 */
export const StocktakeDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeDocument,
    workingAnalysis,
    detailViewedLocationId,
    setDetailViewedLocationId,
    detailResultTab,
    setDetailResultTab,
    selectLocationForScan,
    removeWorkingInvalidEpcs,
    completeActiveDocument,
    cancelActiveDraftStocktake,
    openEpcDetail,
    toastMessage,
    showToast,
    saveIndicatorState,
    pendingRecovery,
    restorePendingRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
    retrySaveRecovery,
  } = useStocktake();

  const [showPostObservationReviewDialog, setShowPostObservationReviewDialog] =
    useState(false);
  const [showCancelDraftDialog, setShowCancelDraftDialog] = useState(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const [invalidBulkModalOpen, setInvalidBulkModalOpen] = useState(false);

  const displayLocations = useMemo(() => {
    if (!activeDocument) return [];
    if (
      activeDocument.status === StocktakeStatus.CANCELLED &&
      activeDocument.cancellationSnapshot?.frozenData?.selectedLocations
    ) {
      return activeDocument.cancellationSnapshot.frozenData.selectedLocations;
    }
    return activeDocument.selectedLocations;
  }, [activeDocument]);

  const liveSummary = useMemo(() => {
    if (!activeDocument) return null;
    if (activeDocument.status === StocktakeStatus.CANCELLED) {
      return (
        activeDocument.cancellationSnapshot?.frozenData?.summaryAtCancellation ??
        null
      );
    }
    return reconcileDocumentAcrossLocations(dataset, activeDocument);
  }, [dataset, activeDocument]);

  const completionEligibility = useMemo(
    () =>
      evaluateDocumentCompletionEligibility(
        dataset,
        activeDocument,
        activeWarehouse.id
      ),
    [dataset, activeDocument, activeWarehouse.id]
  );

  const effectiveViewedLocation = useMemo(() => {
    if (displayLocations.length === 0) {
      return null;
    }
    if (detailViewedLocationId) {
      const matched = displayLocations.find(
        (l) => l.locationId === detailViewedLocationId
      );
      if (matched) return matched;
    }
    return displayLocations[0];
  }, [displayLocations, detailViewedLocationId]);

  const viewedLocationReadModel = useMemo(() => {
    if (!activeDocument || !effectiveViewedLocation) return null;
    return buildLocationResultReadModel(
      dataset,
      activeDocument,
      effectiveViewedLocation,
      workingAnalysis
    );
  }, [dataset, activeDocument, effectiveViewedLocation, workingAnalysis]);

  if (!activeDocument) {
    return (
      <MobileAppShell screenId="P5-DETAIL-GUARD" sourceNodeId="2459:408">
        <AppHeader
          title="Chi tiết phiếu kiểm"
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy phiếu kiểm kê hợp lệ
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn một phiếu kiểm thuộc kho {activeWarehouse.name} từ danh
            sách.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.LIST)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại danh sách
          </button>
        </main>
      </MobileAppShell>
    );
  }

  // If document is CANCELLED, render strictly read-only frozen Cancelled Detail screen (R2.5)
  if (activeDocument.status === StocktakeStatus.CANCELLED) {
    const cancelledAt =
      activeDocument.cancelledAt ??
      activeDocument.cancellationSnapshot?.cancelledAt ??
      activeDocument.updatedAt;
    const cancelledByName =
      activeDocument.cancelledByName ??
      activeDocument.cancellationSnapshot?.cancelledByName ??
      'Nhân viên kho';

    const handleSelectFrozenLocation = (locationId: string) => {
      setDetailViewedLocationId(locationId);
      const targetLoc = displayLocations.find(
        (l) => l.locationId === locationId
      );
      if (!targetLoc) return;
      const model = buildLocationResultReadModel(
        dataset,
        activeDocument,
        targetLoc,
        null
      );
      if (model.invalidGroups.length > 0) {
        setDetailResultTab('INVALID');
      } else if (model.validGroups.length > 0) {
        setDetailResultTab('VALID');
      } else {
        setDetailResultTab('UNSCANNED');
      }
    };

    const handleOpenFrozenSku = (group: StocktakeSkuAnalysisGroup) => {
      if (!effectiveViewedLocation || !viewedLocationReadModel) return;
      openEpcDetail({
        origin: 'DETAIL',
        stocktakeId: activeDocument.id,
        locationId: effectiveViewedLocation.locationId,
        skuKey: group.skuKey,
        isLocationScanned: viewedLocationReadModel.isScanned,
        initialTab: viewedLocationReadModel.isScanned
          ? group.discrepancyKind === 'EXCESS'
            ? 'EXCESS'
            : group.discrepancyKind === 'UNSCANNED'
              ? 'EXPECTED'
              : 'ACTUAL'
          : 'EXPECTED',
        initialShortageTab:
          group.discrepancyKind === 'SHORTAGE' ? 'ACTUAL' : undefined,
      });
      onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
    };

    return (
      <MobileAppShell
        screenId="P5-STOCKTAKE-CANCELLED-DETAIL"
        sourceNodeId="2459:408"
      >
        <AppHeader
          title={activeDocument.documentCode}
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />

        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[104px] space-y-[14px]">
          {/* Cancelled Status & Audit Metadata Card */}
          <section className="rounded-[14px] border border-[#FFC9C9] bg-white px-[16px] py-[14px] space-y-[10px]">
            <div className="flex items-center justify-between gap-[10px]">
              <span className="text-[14px] font-medium text-[#364153]">
                Trạng thái
              </span>
              <span className="inline-flex items-center gap-[5px] px-[10px] py-[4px] rounded-[8px] bg-[#FEF2F2] border border-[#FFC9C9] text-[12px] font-semibold text-[#C10007]">
                <Ban size={13} aria-hidden="true" />
                Đã hủy
              </span>
            </div>

            <div className="pt-[10px] border-t border-[#F3F4F6] space-y-[6px] text-[13px]">
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[#6A7282]">Ngày hủy</span>
                <span className="font-medium text-[#101828] tabular-nums">
                  {formatStocktakeDateTime(cancelledAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[#6A7282]">Người hủy</span>
                <span className="font-medium text-[#101828]">
                  {cancelledByName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[#6A7282]">Ngày tạo</span>
                <span className="font-medium text-[#364153] tabular-nums">
                  {formatStocktakeDateTime(activeDocument.createdAt)}
                </span>
              </div>
            </div>
          </section>

          {/* Non-Completion Frozen Disclaimer Banner */}
          <div
            role="note"
            className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
          >
            <Info
              size={18}
              className="shrink-0 mt-[1px] text-[#C10007]"
              aria-hidden="true"
            />
            <p className="text-[12px] leading-[18px]">
              {activeDocument.cancellationSnapshot?.nonCompletionDisclaimer ??
                CANCELLATION_NON_COMPLETION_DISCLAIMER}{' '}
              Phiếu đã khóa ở chế độ chỉ đọc và không đánh dấu mất EPC hay gửi
              duyệt chênh lệch.
            </p>
          </div>

          {/* Frozen Locations (Strictly Read-Only — NO Scan button) */}
          <section className="space-y-[10px]">
            <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828] tabular-nums">
              {displayLocations.length > 1
                ? `Vị trí đã chọn (${displayLocations.length})`
                : 'Vị trí kiểm kê'}
            </h2>
            <div className="space-y-[10px]">
              {displayLocations.map((loc) => {
                const isConfirmed =
                  loc.progressStatus ===
                  StocktakeLocationProgressStatus.CONFIRMED;
                const isViewed =
                  effectiveViewedLocation?.locationId === loc.locationId;
                const scopeLabel = getStocktakeScopeLevelLabel(
                  resolveEntryScopeLevel(loc)
                );
                return (
                  <button
                    key={loc.locationId}
                    type="button"
                    onClick={() => handleSelectFrozenLocation(loc.locationId)}
                    className={`w-full text-left rounded-[14px] border bg-white p-[14px] space-y-[6px] transition-colors cursor-pointer ${
                      isViewed
                        ? 'border-[#155DFC] ring-1 ring-[#155DFC]/15'
                        : 'border-[#E5E7EB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-[10px]">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-[#6A7282]">
                          Cấp {scopeLabel}
                        </p>
                        <p className="mt-[2px] text-[15px] font-bold leading-[21px] text-[#101828] break-words">
                          {loc.binName}
                        </p>
                        <p className="mt-[2px] text-[12px] leading-[17px] text-[#6A7282] break-words">
                          {loc.locationPathSnapshot}
                        </p>
                      </div>
                      {isConfirmed ? (
                        <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold whitespace-nowrap">
                          Đã quét
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#F3F4F6] text-[#525252] text-[12px] font-semibold whitespace-nowrap">
                          Chưa quét
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* REQ-06: Unified Stocktake Quantity Summary Block */}
          {viewedLocationReadModel && (
            <StocktakeQuantitySummaryCard
              expectedCount={viewedLocationReadModel.expectedEpcCount}
              recordedCount={
                effectiveViewedLocation?.confirmedResult?.acceptedEpcIds
                  .length ?? 0
              }
              isScanned={viewedLocationReadModel.isScanned}
            />
          )}

          {/* Frozen 3-Tab SKU Result Panel (Read-Only) */}
          {viewedLocationReadModel && (
            <StocktakeResultTabsPanel
              mode="DOCUMENT_DETAIL"
              sectionTitle="Dữ liệu SKU đã đóng băng tại thời điểm hủy"
              locations={displayLocations.map((loc) => ({
                locationId: loc.locationId,
                binName: loc.binName,
                locationPathSnapshot: loc.locationPathSnapshot,
                badgeText:
                  loc.progressStatus ===
                  StocktakeLocationProgressStatus.CONFIRMED
                    ? 'Đã quét'
                    : 'Chưa quét',
              }))}
              viewedLocationId={viewedLocationReadModel.locationId}
              onChangeViewedLocation={handleSelectFrozenLocation}
              activeTab={detailResultTab}
              onChangeTab={setDetailResultTab}
              unscannedGroups={viewedLocationReadModel.unscannedGroups}
              validGroups={viewedLocationReadModel.validGroups}
              invalidGroups={viewedLocationReadModel.invalidGroups}
              expectedEpcCount={viewedLocationReadModel.expectedEpcCount}
              isLocationScanned={viewedLocationReadModel.isScanned}
              onSelectSkuGroup={handleOpenFrozenSku}
              hideLocationContext={displayLocations.length <= 1}
              hideHeaderExpectedCount
            />
          )}
          <div className="h-[72px]" aria-hidden="true" />
        </main>

        {/* Read-Only Global Floating Action Menu — Về danh sách ONLY */}
        <GlobalFloatingActionMenu
          actions={[
            createReturnToListFabAction(() => onNavigate(P5_ROUTE_PATHS.LIST), {
              id: 'p5-cancelled-return-to-list',
            }),
          ]}
          ariaLabel="Thao tác phiếu kiểm kê đã hủy"
        />
      </MobileAppShell>
    );
  }

  // If document is already finalized (SUBMITTED_FOR_APPROVAL / COMPLETED), redirect cleanly to Read-Only Summary
  if (isStocktakeFinalized(activeDocument.status)) {
    return (
      <MobileAppShell screenId="P5-DETAIL-COMPLETED" sourceNodeId="2459:1485">
        <AppHeader
          title={activeDocument.documentCode}
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Phiếu {activeDocument.documentCode} đã hoàn thành
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Phiếu đã khóa ở chế độ chỉ đọc. Nhấn bên dưới để xem Tổng hợp Chênh
            lệch.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.SUMMARY)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Xem Tổng hợp Chênh lệch
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const confirmedCount = activeDocument.selectedLocations.filter(
    (l) => l.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
  ).length;
  const allConfirmed =
    activeDocument.selectedLocations.length > 0 &&
    confirmedCount === activeDocument.selectedLocations.length;

  const sourceNodeId = allConfirmed
    ? '2459:695'
    : confirmedCount > 0
      ? '2459:1900'
      : '2459:408';

  const handleStartGlobalScan = (locationId: string) => {
    setDetailViewedLocationId(locationId);
    if (selectLocationForScan(locationId)) {
      onNavigate(P5_ROUTE_PATHS.SCANNER);
    }
  };

  const handleSelectViewedLocation = (locationId: string) => {
    setDetailViewedLocationId(locationId);
    const targetLoc = activeDocument.selectedLocations.find(
      (l) => l.locationId === locationId
    );
    if (!targetLoc) return;
    const model = buildLocationResultReadModel(
      dataset,
      activeDocument,
      targetLoc,
      workingAnalysis
    );
    if (model.invalidGroups.length > 0) {
      setDetailResultTab('INVALID');
    } else if (model.validGroups.length > 0) {
      setDetailResultTab('VALID');
    } else {
      setDetailResultTab('UNSCANNED');
    }
  };

  const handleOpenDetailSku = (group: StocktakeSkuAnalysisGroup) => {
    if (!effectiveViewedLocation || !viewedLocationReadModel) return;
    openEpcDetail({
      origin: 'DETAIL',
      stocktakeId: activeDocument.id,
      locationId: effectiveViewedLocation.locationId,
      skuKey: group.skuKey,
      isLocationScanned: viewedLocationReadModel.isScanned,
      initialTab: viewedLocationReadModel.isScanned
        ? group.discrepancyKind === 'EXCESS'
          ? 'EXCESS'
          : group.discrepancyKind === 'UNSCANNED'
            ? 'EXPECTED'
            : 'ACTUAL'
        : 'EXPECTED',
      initialShortageTab:
        group.discrepancyKind === 'SHORTAGE' ? 'ACTUAL' : undefined,
    });
    onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
  };

  const postObservationWarnings =
    completionEligibility.postObservationReviewWarnings ?? [];

  const executeCompleteDocument = () => {
    const res = completeActiveDocument();
    if (!res.success) {
      showToast(res.errorMessage ?? 'Không thể hoàn thành phiếu kiểm kê.');
      return;
    }
    onNavigate(P5_ROUTE_PATHS.SUMMARY);
  };

  const handleCompleteDocument = () => {
    if (!completionEligibility.allowed) return;
    if (postObservationWarnings.length > 0) {
      setShowPostObservationReviewDialog(true);
      return;
    }
    executeCompleteDocument();
  };

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isDraft: true,
      isPersistedDraft: true,
      isDirty: false,
      isReadOnly: false,
    });
    if (decision.mode === 'DIRECT') {
      onNavigate(P5_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  return (
    <MobileAppShell screenId="P5-STOCKTAKE-DETAIL" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={activeDocument.documentCode}
        variant="submenu"
        onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
        backAriaLabel="Quay lại danh sách phiếu kiểm"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[104px] space-y-[14px]">
        {/* Status Card */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[14px] flex items-center justify-between gap-[10px]">
          <span className="text-[14px] font-medium text-[#364153]">
            Trạng thái
          </span>
          <span className="inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#FEFCE8] border border-[#FFF085] text-[12px] font-semibold text-[#A65F00]">
            Tạm
          </span>
        </section>

        {/* Phase 07 R2.6 (Góp ý #8): Compact inline Save Indicator */}
        <CompactSaveIndicator
          status={saveIndicatorState.status}
          lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
          recoverySavedAt={saveIndicatorState.recoverySavedAt}
          errorMessage={saveIndicatorState.errorMessage}
          onRetryRecoverySave={retrySaveRecovery}
        />

        {/* Completion Rule Info Banner */}
        <div
          role="note"
          className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px] flex items-start gap-[10px] text-[#1C398E]"
        >
          <Info
            size={18}
            className="shrink-0 mt-[1px] text-[#1447E6]"
            aria-hidden="true"
          />
          <p className="text-[13px] leading-[19px]">
            {activeDocument.selectedLocations.length <= 1
              ? 'Cần quét và xác nhận kết quả vị trí kiểm kê trước khi Hoàn thành Phiếu.'
              : "Chỉ khi tất cả vị trí 'Đã quét' mới được Hoàn thành Phiếu."}
          </p>
        </div>

        {/* Cross-location conflict warning if detected */}
        {liveSummary && liveSummary.crossLocationConflicts.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
          >
            <AlertTriangle
              size={18}
              className="shrink-0 mt-[1px] text-[#C10007]"
              aria-hidden="true"
            />
            <div className="space-y-[4px] text-[13px] leading-[18px]">
              <p className="font-semibold">
                Phát hiện xung đột EPC giữa các vị trí
              </p>
              {liveSummary.crossLocationConflicts.map((c) => (
                <p key={c.epcId}>{c.message}</p>
              ))}
            </div>
          </div>
        )}

        {/* P5-F01 / P5-F04: Blocking Snapshot Integrity or Live Domain Inconsistency Alert */}
        {!completionEligibility.allowed &&
          ((completionEligibility.snapshotIntegrityIssues?.length ?? 0) > 0 ||
            (completionEligibility.blockingInconsistencies?.length ?? 0) > 0) && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
            >
              <AlertTriangle
                size={18}
                className="shrink-0 mt-[1px] text-[#C10007]"
                aria-hidden="true"
              />
              <div className="space-y-[4px] text-[12px] leading-[18px]">
                <p className="text-[13px] font-semibold">
                  Chưa thể hoàn thành phiếu kiểm kê
                </p>
                {completionEligibility.snapshotIntegrityIssues?.map(
                  (issue, idx) => (
                    <p key={`si-${issue.locationId}-${issue.skuId}-${idx}`}>
                      {issue.message}
                    </p>
                  )
                )}
                {completionEligibility.blockingInconsistencies?.map(
                  (msg, idx) => (
                    <p key={`bi-${idx}`}>{msg}</p>
                  )
                )}
              </div>
            </div>
          )}

        {/* P5-F01B: Post-observation state change warning banner (requires review or rescan) */}
        {completionEligibility.allowed && postObservationWarnings.length > 0 && (
          <div
            role="note"
            className="rounded-[12px] border border-[#FEE685] bg-[#FFFBEB] px-[14px] py-[12px] flex items-start gap-[10px] text-[#BB4D00]"
          >
            <AlertTriangle
              size={18}
              className="shrink-0 mt-[1px] text-[#BB4D00]"
              aria-hidden="true"
            />
            <div className="space-y-[4px] text-[12px] leading-[18px]">
              <p className="text-[13px] font-semibold">
                Có thay đổi phát sinh sau khi xác nhận vị trí — cần rà soát hoặc
                quét lại
              </p>
              {postObservationWarnings.map((msg, idx) => (
                <p key={`po-${idx}`}>{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Selected Locations Section */}
        <section className="space-y-[10px]">
          <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828] tabular-nums">
            {activeDocument.selectedLocations.length > 1
              ? `Vị trí cần kiểm (${activeDocument.selectedLocations.length})`
              : 'Vị trí kiểm kê'}
          </h2>

          <div className="space-y-[12px]">
            {activeDocument.selectedLocations.map((loc) => {
              const isConfirmed =
                loc.progressStatus ===
                StocktakeLocationProgressStatus.CONFIRMED;
              const isViewed =
                effectiveViewedLocation?.locationId === loc.locationId;
              const scopeLabel = getStocktakeScopeLevelLabel(
                resolveEntryScopeLevel(loc)
              );

              return (
                <div
                  key={loc.locationId}
                  className={`rounded-[14px] border bg-white p-[16px] space-y-[10px] transition-colors ${
                    isViewed
                      ? 'border-[#155DFC] ring-1 ring-[#155DFC]/15'
                      : 'border-[#E5E7EB]'
                  }`}
                >
                  {/* Top Row: Scope Path + Progress Badge */}
                  <div className="flex items-start justify-between gap-[10px]">
                    <button
                      type="button"
                      onClick={() => handleSelectViewedLocation(loc.locationId)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-[11px] font-medium text-[#6A7282]">
                        Cấp {scopeLabel}
                      </p>
                      <p className="mt-[2px] text-[16px] font-bold leading-[22px] text-[#155DFC] break-words">
                        {loc.binName}
                      </p>
                      <p className="mt-[2px] text-[13px] leading-[18px] text-[#6A7282] break-words">
                        {loc.locationPathSnapshot}
                      </p>
                    </button>
                    {isConfirmed ? (
                      <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#00A63E] text-white text-[12px] font-semibold whitespace-nowrap">
                        Đã quét
                      </span>
                    ) : loc.draftWorkingResult ? (
                      <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#DBEAFE] text-[#1D4ED8] text-[12px] font-semibold whitespace-nowrap">
                        Đã lưu quét
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#F3F4F6] text-[#525252] text-[12px] font-semibold whitespace-nowrap">
                        Chưa quét
                      </span>
                    )}
                  </div>

                  {loc.snapshotIntegrityIssues.length > 0 && (
                    <div className="space-y-[4px] text-[11px] leading-[16px] text-[#C10007] bg-[#FEF2F2] border border-[#FFC9C9] rounded-[8px] px-[10px] py-[8px]">
                      <p className="font-semibold">
                        Lỗi toàn vẹn Snapshot (chặn xác nhận vị trí &amp; hoàn
                        thành phiếu):
                      </p>
                      {loc.snapshotIntegrityIssues.map((issue, idx) => (
                        <p key={`${issue.skuId}-${idx}`}>{issue.message}</p>
                      ))}
                    </div>
                  )}

                  {/* Green Global Scan Button (retained for rescan while DRAFT per Section XIX) */}
                  <div className="space-y-[6px]">
                    <button
                      type="button"
                      onClick={() => handleStartGlobalScan(loc.locationId)}
                      className="w-full min-h-[42px] px-[14px] py-[8px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
                    >
                      <ScanLine size={16} aria-hidden="true" />
                      <span>Quét chung (Global Scan)</span>
                    </button>
                    <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
                      Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* REQ-06: Unified Stocktake Quantity Summary Block */}
        {viewedLocationReadModel && (
          <StocktakeQuantitySummaryCard
            expectedCount={viewedLocationReadModel.expectedEpcCount}
            recordedCount={
              viewedLocationReadModel.isScanned
                ? workingAnalysis &&
                  workingAnalysis.locationId ===
                    effectiveViewedLocation?.locationId
                  ? workingAnalysis.acceptedEpcIds.length
                  : (effectiveViewedLocation?.draftWorkingResult ??
                      effectiveViewedLocation?.confirmedResult)
                      ?.acceptedEpcIds.length ?? 0
                : 0
            }
            isScanned={viewedLocationReadModel.isScanned}
          />
        )}

        {/* Góp ý #1.1 (HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0): 3-Tab SKU Result Section on Stocktake Detail */}
        {viewedLocationReadModel && (
          <StocktakeResultTabsPanel
            mode="DOCUMENT_DETAIL"
            sectionTitle="Danh sách SKU kiểm kê"
            locations={activeDocument.selectedLocations.map((loc) => ({
              locationId: loc.locationId,
              binName: loc.binName,
              locationPathSnapshot: loc.locationPathSnapshot,
              badgeText:
                loc.progressStatus ===
                StocktakeLocationProgressStatus.CONFIRMED
                  ? 'Đã quét'
                  : loc.draftWorkingResult
                    ? 'Đã lưu quét'
                    : 'Chưa quét',
            }))}
            viewedLocationId={viewedLocationReadModel.locationId}
            onChangeViewedLocation={handleSelectViewedLocation}
            activeTab={detailResultTab}
            onChangeTab={setDetailResultTab}
            unscannedGroups={viewedLocationReadModel.unscannedGroups}
            validGroups={viewedLocationReadModel.validGroups}
            invalidGroups={viewedLocationReadModel.invalidGroups}
            expectedEpcCount={viewedLocationReadModel.expectedEpcCount}
            isLocationScanned={viewedLocationReadModel.isScanned}
            onSelectSkuGroup={handleOpenDetailSku}
            hideLocationContext={activeDocument.selectedLocations.length <= 1}
            hideHeaderExpectedCount
            allowBulkInvalidRemoval={Boolean(
              workingAnalysis &&
                workingAnalysis.locationId === viewedLocationReadModel.locationId
            )}
            onBulkRemoveInvalidEpcs={(epcCodes, impact) => {
              removeWorkingInvalidEpcs(epcCodes);
              showToast(
                formatInvalidSkuRemovalSuccessToast(
                  impact.invalidEpcToDeleteCount,
                  impact.retainedValidEpcCount
                )
              );
            }}
            onInvalidBulkModalOpenChange={setInvalidBulkModalOpen}
          />
        )}
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 + R2.5 Global Floating Action Menu — Hoàn thành Phiếu & Hủy phiếu (DRAFT only) */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p5-complete-document',
            label: 'Hoàn thành Phiếu',
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: handleCompleteDocument,
            variant: 'primary',
            disabled: !completionEligibility.allowed,
            disabledReason: !completionEligibility.allowed
              ? completionEligibility.reason ??
                'Cần hoàn thành xác nhận tất cả vị trí kiểm kê'
              : undefined,
          },
          {
            id: 'p5-cancel-draft',
            label: 'Hủy phiếu',
            icon: <XCircle className="w-[18px] h-[18px]" />,
            onClick: () => setShowCancelDraftDialog(true),
            variant: 'destructive',
          },
          createReturnToListFabAction(handleRequestReturnToList, {
            id: 'p5-draft-return-to-list',
          }),
        ]}
        hidden={
          showPostObservationReviewDialog ||
          showCancelDraftDialog ||
          Boolean(pendingRecovery) ||
          returnGuardMode !== null ||
          invalidBulkModalOpen
        }
        ariaLabel="Thao tác phiếu kiểm kê"
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-lg text-center"
        >
          {toastMessage}
        </div>
      )}

      {/* P5-F01B: Explicit review confirmation dialog before completing when EPC changed post-observation */}
      <TransferConfirmationDialog
        open={showPostObservationReviewDialog}
        title="Rà soát thay đổi sau khi quét"
        description={
          <div className="space-y-[8px]">
            <p>
              Một số EPC đã thay đổi vị trí hoặc trạng thái sau khi xác nhận vị
              trí. Hệ thống đã chuyển sang rà soát hậu kiểm (không đề xuất điều
              chỉnh ngược). Bạn muốn quay lại quét lại hay hoàn thành phiếu với
              cảnh báo rà soát?
            </p>
            <ul className="list-disc pl-[18px] text-[12px] text-[#BB4D00] space-y-[2px]">
              {postObservationWarnings.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          </div>
        }
        cancelLabel="Quay lại kiểm tra"
        confirmLabel="Hoàn thành & Rà soát"
        confirmTone="primary"
        onCancel={() => setShowPostObservationReviewDialog(false)}
        onConfirm={() => {
          setShowPostObservationReviewDialog(false);
          executeCompleteDocument();
        }}
      />

      {/* R2.5 Draft Document Cancellation Confirmation Dialog */}
      <DraftCancellationConfirmationDialog
        open={showCancelDraftDialog}
        documentCode={activeDocument.documentCode}
        documentLabel="phiếu kiểm kê tạm"
        impactDescription="Phiếu kiểm kê sẽ chuyển sang trạng thái Đã hủy (chỉ đọc vĩnh viễn) và đóng băng dữ liệu hiện có. Không đánh dấu Mất EPC, không gửi duyệt chênh lệch và không làm thay đổi tồn kho hệ thống."
        onCancel={() => setShowCancelDraftDialog(false)}
        onConfirm={() => {
          const res = cancelActiveDraftStocktake();
          setShowCancelDraftDialog(false);
          showToast(res.message);
        }}
      />

      {/* Phase 07 R2.6 (Góp ý #8): Explicit Local Unconfirmed Scan Recovery Dialog */}
      <DraftRecoveryDialog
        open={Boolean(pendingRecovery)}
        checkpoint={pendingRecovery?.checkpoint ?? null}
        compatibility={pendingRecovery?.compatibility ?? null}
        summaryText={
          pendingRecovery
            ? `Phiên phân tích quét chưa xác nhận tại vị trí ${pendingRecovery.checkpoint.recordedWorkingPayload.analysis.locationPathSnapshot} (${pendingRecovery.checkpoint.recordedWorkingPayload.analysis.rawObservedEpcCodes.length} EPC quét). Không thay đổi Snapshot kiểm kê chính thức.`
            : undefined
        }
        onRestore={() => {
          if (restorePendingRecovery()) {
            onNavigate(P5_ROUTE_PATHS.RESULTS);
          }
        }}
        onConfirmDiscard={discardPendingRecovery}
        onCloseKeepRecovery={dismissRecoveryDialog}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          onNavigate(P5_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
