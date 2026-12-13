/**
 * Phase 06 & Phase 07 R2.0 — P10: M1-F5 Chi tiết / Tạo & Chỉnh sửa Phiếu Nhập hàng (RFID & Thường)
 * Covers Figma V2 Nodes:
 * - RFID Editor: 1829:2, 1829:389, 1829:830, 1829:1079, 1829:1237, 1710:1805
 * - Non-RFID Editor: 1829:1167, 1710:2598, 1710:2712, 1710:2813
 * - Completed Read-Only Detail: 1710:2161 (RFID), 1710:3060 (Non-RFID)
 *
 * Strictly enforces:
 * - Unconditional React hook declaration order (FINAL-F06).
 * - Exact Figma traceability node IDs (FINAL-F04: 1829:1167 for Non-RFID editor).
 * - Authoritative PL line integrity warnings (FINAL-F02 — no silent ?? 0 fallback on orphaned lines).
 * - Exclusive SKU tab classification (RFID: Chưa quét / Hợp lệ / Không hợp lệ; Non-RFID: Chưa nhập / Khớp / Không khớp).
 * - NEW_GOODS allows RFID & Non-RFID over-receipt with Discrepancy + Notification alerts;
 *   RETURN_RETAGGING strictly blocks excess allocation and checks TEMP_CENTRAL balance.
 * - Post-completion navigates to updated source PL Detail (FINAL-F06 / APP-M1-F4-AC-08).
 */

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  ListChecks,
  Radio,
  Save,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  CompactSaveIndicator,
  DraftRecoveryDialog,
} from '../../../components/shared/DraftRecoveryControls';
import {
  DraftCancellationConfirmationDialog,
  EpcSearchEmptyState,
} from '../../../components/shared/EpcListStandardControls';
import {
  SkuListSearchFilterBar,
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import {
  GlobalFloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import {
  getPackingListStatusLabel,
  isPackingListDocument,
  SupplierReceivingLine,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import {
  SupplierReceivingStatusBadge,
  SupplierReceivingTypeBadge,
} from '../components/PackingReceivingBadges';
import {
  ReceivingCompleteConfirmDialog,
  ReceivingSaveDraftDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  buildCommittedReceiptLineViews,
  classifyNonRfidSkuLine,
  classifyRfidSkuLine,
  computePackingListSummary,
  computeWorkingReceiptValue,
  formatIsoDateTimeShort,
  formatVndCurrency,
  getUnresolvedInvalidCount,
  getWorkingReceiptTotalUnits,
  NonRfidReceivingSkuTab,
  RfidReceivingSkuTab,
} from '../services/packingListReadModel';
import {
  evaluateReceivingCompletionEligibility,
  RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE,
} from '../services/supplierReceivingCompletionService';
import {
  buildP10CancellationReviewSignature,
  revalidateDraftAgainstLiveDataset,
} from '../services/supplierReceivingDraftService';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const SupplierReceivingEditorScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const { activeActor } = useActorPermission();
  const {
    dataset,
    receivingDocuments,
    workingReceipt,
    isWorkingReceiptPersistedDraft,
    receiptEntryOrigin,
    selectPackingList,
    setPlDetailBackOrigin,
    selectActiveReceiptLine,
    saveCurrentDraft,
    cancelCurrentDraftReceipt,
    completeCurrentReceipt,
    showToast,
    simulateNextCommitFailure,
    setSimulateNextCommitFailure,
    saveIndicatorState,
    pendingRecovery,
    restorePendingRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
    retrySaveRecovery,
  } = usePackingReceiving();

  const [rfidTab, setRfidTab] = useState<RfidReceivingSkuTab>('UNSCANNED');
  const [nonRfidTab, setNonRfidTab] =
    useState<NonRfidReceivingSkuTab>('UNENTERED');
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [cancelDraftDialogOpen, setCancelDraftDialogOpen] = useState(false);
  const [cancelReviewSignature, setCancelReviewSignature] = useState<
    string | null
  >(null);
  const [cancelExpectedUpdatedAt, setCancelExpectedUpdatedAt] = useState<
    string | null
  >(null);
  const [completeDialogOpen, setCompleteDialogOpen] = useState(false);
  const [reviewedSignature, setReviewedSignature] = useState<string>('');
  const [pendingOperationId, setPendingOperationId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [qcPanelOpen, setQcPanelOpen] = useState(false);

  const sourcePl = useMemo(() => {
    if (!workingReceipt) return null;
    const found = dataset.packingLists.find(
      (doc) =>
        isPackingListDocument(doc) && doc.id === workingReceipt.packingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, workingReceipt]);

  const plSummary = useMemo(() => {
    if (!sourcePl) return null;
    return computePackingListSummary(sourcePl, receivingDocuments);
  }, [sourcePl, receivingDocuments]);

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;
  const isCancelled =
    workingReceipt?.status === SupplierReceivingStatus.CANCELLED;
  const isReadOnly = isCompleted || isCancelled;
  const isRfid = workingReceipt?.receivingType === SupplierReceivingType.RFID;
  const plType = sourcePl?.packingListType ?? 'NEW_GOODS';

  const completionEval = useMemo(() => {
    if (!workingReceipt || isReadOnly) return null;
    return evaluateReceivingCompletionEligibility(
      dataset,
      workingReceipt,
      activeWarehouse.id,
      activeActor
    );
  }, [dataset, workingReceipt, activeWarehouse.id, activeActor, isReadOnly]);

  const draftRevalidation = useMemo(() => {
    if (!workingReceipt || isReadOnly) return null;
    return revalidateDraftAgainstLiveDataset(
      dataset,
      workingReceipt,
      activeWarehouse.id
    );
  }, [dataset, workingReceipt, activeWarehouse.id, isReadOnly]);

  const committedLines = useMemo(() => {
    if (!workingReceipt || !isCompleted) return [];
    return buildCommittedReceiptLineViews(workingReceipt, plSummary);
  }, [workingReceipt, isCompleted, plSummary]);

  // FINAL-F06: All hooks MUST be called unconditionally above any early return!
  const rfidGroups = useMemo(() => {
    const unscanned: SupplierReceivingLine[] = [];
    const valid: SupplierReceivingLine[] = [];
    const invalid: SupplierReceivingLine[] = [];
    if (workingReceipt && !isReadOnly && isRfid) {
      for (const line of workingReceipt.receiptLines) {
        const cls = classifyRfidSkuLine(line);
        if (cls === 'INVALID') invalid.push(line);
        else if (cls === 'VALID') valid.push(line);
        else unscanned.push(line);
      }
    }
    return { unscanned, valid, invalid };
  }, [workingReceipt, isReadOnly, isRfid]);

  const nonRfidGroups = useMemo(() => {
    const unentered: SupplierReceivingLine[] = [];
    const matched: SupplierReceivingLine[] = [];
    const mismatched: SupplierReceivingLine[] = [];
    if (workingReceipt && !isReadOnly && !isRfid) {
      for (const line of workingReceipt.receiptLines) {
        const rem =
          plSummary?.lineTotalsById.get(line.packingListLineId)
            ?.remainingQuantity ?? 0;
        const cls = classifyNonRfidSkuLine(line, rem);
        if (cls === 'MATCHED') matched.push(line);
        else if (cls === 'MISMATCHED') mismatched.push(line);
        else unentered.push(line);
      }
    }
    return { unentered, matched, mismatched };
  }, [workingReceipt, isReadOnly, isRfid, plSummary]);

  const skuPresentationScopeKey = buildPresentationScopeKey({
    moduleId: 'P10_EDITOR_SKU',
    warehouseId: activeWarehouse.id,
    documentId: workingReceipt?.id ?? 'NEW_RECEIPT',
    tabId: isCompleted
      ? 'COMPLETED'
      : isCancelled
        ? 'CANCELLED'
        : isRfid
          ? `RFID_${rfidTab}`
          : `NON_RFID_${nonRfidTab}`,
  });
  const skuPresentation = useScopedSkuPresentation(skuPresentationScopeKey);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);

  if (!workingReceipt) {
    return (
      <MobileAppShell screenId="P10-RECEIPT-DETAIL" sourceNodeId="1829:2">
        <AppHeader title="Chi tiết Phiếu Nhập" onBack={onBack} />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center text-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa có Phiếu Nhập nào đang mở.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Về Danh sách Nhập hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const navigateBackToOrigin = () => {
    if (receiptEntryOrigin === 'PL_DETAIL') {
      onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
    } else {
      onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS);
    }
  };

  // ============================================================================
  // READ-ONLY COMPLETED DETAIL VIEW (Nodes 1710:2161 & 1710:3060)
  // ============================================================================
  if (isCompleted) {
    const evidence = workingReceipt.completionEvidence;
    const plReceivedAfter =
      plSummary?.receivedTotal ?? evidence?.totalReceivedUnits ?? 0;
    const plExpectedAfter =
      plSummary?.expectedTotal ?? evidence?.totalReceivedUnits ?? 0;
    const displayReceiptValue =
      evidence?.totalReceiptValue ??
      workingReceipt.receiptValue ??
      computeWorkingReceiptValue(workingReceipt);

    return (
      <MobileAppShell
        screenId="P10-RECEIPT-COMPLETED"
        sourceNodeId={isRfid ? '1710:2161' : '1710:3060'}
      >
        <AppHeader
          title={`Chi tiết ${workingReceipt.documentCode}`}
          onBack={navigateBackToOrigin}
          backAriaLabel="Quay lại danh sách"
          sourceReference={isRfid ? '1710:2161' : '1710:3060'}
        />

        <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[96px] space-y-[14px]">
          {/* Metadata Card */}
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-semibold text-[#101828]">
                  {workingReceipt.documentCode}
                </p>
                <p className="text-[13px] text-[#4A5565] truncate">
                  Từ {workingReceipt.packingListCode} •{' '}
                  {workingReceipt.supplierName}
                </p>
              </div>
              <div className="flex items-center gap-[6px] shrink-0">
                <SupplierReceivingTypeBadge
                  type={workingReceipt.receivingType}
                />
                <SupplierReceivingStatusBadge status={workingReceipt.status} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-[10px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
              <div>
                <span className="text-[#6A7282] block">Hoàn thành lúc</span>
                <span className="font-medium text-[#101828]">
                  {formatIsoDateTimeShort(workingReceipt.completedAt)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">Trị giá phiếu nhập</span>
                <span className="font-semibold text-[#101828]">
                  {formatVndCurrency(displayReceiptValue)}
                </span>
              </div>
            </div>
          </section>

          {/* Green Summary Panel (Tóm tắt phiên nhập) */}
          {evidence && (
            <section className="rounded-[12px] border border-[#B9F8CF] bg-[#F0FDF4] p-[14px] space-y-[8px]">
              <div className="flex items-center gap-[6px] text-[14px] font-semibold text-[#008236]">
                <CheckCircle2 size={17} />
                <span>Tóm tắt phiên nhập</span>
              </div>
              <div className="space-y-[5px] text-[13px] text-[#016630]">
                <div className="flex justify-between">
                  <span>Số SKU đã nhập phiên này</span>
                  <span className="font-semibold">
                    {committedLines.length} SKU
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>
                    {isRfid ? 'Tổng EPC đã gán SKU' : 'Tổng SL đã nhập phiên này'}
                  </span>
                  <span className="font-semibold">
                    {evidence.totalReceivedUnits} {isRfid ? 'EPC' : 'SP'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Lũy kế Packing List hiện tại</span>
                  <span className="font-semibold">
                    {plReceivedAfter} / {plExpectedAfter}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Committed Affected SKU Lines ONLY (Read-Only Sort & Filter supported) */}
          {(() => {
            const committedSortOptions: Array<{ key: SkuSortKey; label: string }> = [
              { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
              { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
              { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
              { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
              { key: 'EXPECTED_DESC', label: SKU_SORT_LABELS.EXPECTED_DESC },
              { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
              { key: 'DISCREPANCY_DESC', label: SKU_SORT_LABELS.DISCREPANCY_DESC },
            ];
            const committedFilterTags: SkuFilterTag[] = ['MATCHED', 'EXCESS', 'SHORTAGE'];
            const presentedCommitted = processSkuListPresentation({
              items: committedLines,
              descriptor: {
                getId: (cl) => cl.packingListLineId,
                getSkuCode: (cl) => cl.skuCode,
                getProductName: (cl) => cl.productName,
                getExpectedCount: (cl) => cl.expectedQuantity,
                getActualCount: (cl) => cl.committedQuantity,
                getExcessCount: (cl) => cl.excessQuantity,
                getMissingCount: (cl) =>
                  Math.max(0, cl.expectedQuantity - cl.resultingCumulativeReceived),
              },
              searchQuery: skuPresentation.searchQuery,
              sortKey: skuPresentation.sortKey,
              filters: skuPresentation.filters,
            });
            return (
              <section className="space-y-[10px]">
                <h2 className="text-[14px] font-semibold text-[#101828]">
                  Danh sách SKUs đã nhập ({committedLines.length})
                </h2>

                {committedLines.length > 0 && (
                  <SkuListSearchFilterBar
                    value={skuPresentation.searchQuery}
                    onChange={skuPresentation.setSearchQuery}
                    totalCount={presentedCommitted.totalCount}
                    visibleCount={presentedCommitted.visibleCount}
                    activeSortFilterCount={skuPresentation.activeSortFilterCount}
                    activeSortKey={skuPresentation.sortKey}
                    onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                    onResetSortFilter={skuPresentation.resetSortAndFilters}
                  />
                )}

                {presentedCommitted.visibleItems.length === 0 && committedLines.length > 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : (
                  presentedCommitted.visibleItems.map((cl) => (
              <button
                key={cl.packingListLineId}
                type="button"
                onClick={() => {
                  selectActiveReceiptLine(cl.packingListLineId);
                  onNavigate(
                    isRfid
                      ? P10_ROUTE_PATHS.EPC_DETAIL
                      : P10_ROUTE_PATHS.QUANTITY_INPUT
                  );
                }}
                className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px]"
              >
                <div className="flex items-start justify-between gap-[8px]">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#101828]">
                      {cl.skuCode}
                    </p>
                    <p className="text-[13px] text-[#4A5565] truncate">
                      {cl.productName}
                    </p>
                  </div>
                  <ChevronRight
                    size={18}
                    className="text-[#99A1AF] shrink-0 mt-[2px]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px] text-center">
                  <div className="rounded-[8px] bg-[#F9FAFB] p-[7px]">
                    <span className="text-[#6A7282] block">Dự kiến</span>
                    <span className="font-semibold text-[#101828]">
                      {cl.expectedQuantity}
                    </span>
                  </div>
                  <div className="rounded-[8px] bg-[#EFF6FF] p-[7px]">
                    <span className="text-[#1447E6] block">Phiên này</span>
                    <span className="font-semibold text-[#1447E6]">
                      +{cl.committedQuantity}
                    </span>
                  </div>
                  {cl.excessQuantity > 0 ? (
                    <div className="rounded-[8px] bg-[#FFF7ED] border border-[#FFD6A7] p-[7px]">
                      <span className="text-[#CA3500] block">Dư</span>
                      <span className="font-semibold text-[#CA3500]">
                        +{cl.excessQuantity}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-[8px] bg-[#F0FDF4] p-[7px]">
                      <span className="text-[#008236] block">Đã nhận</span>
                      <span className="font-semibold text-[#008236]">
                        {cl.resultingCumulativeReceived}
                      </span>
                    </div>
                  )}
                </div>

                {isRfid && (
                  <p className="text-[12px] font-medium text-[#155DFC]">
                    Xem {cl.committedEpcs.length} EPC đã gán →
                  </p>
                )}
              </button>
                  ))
                )}

                <SkuSortFilterSheet
                  open={skuFilterSheetOpen}
                  onClose={() => setSkuFilterSheetOpen(false)}
                  sortOptions={committedSortOptions}
                  availableFilterTags={committedFilterTags}
                  appliedSortKey={skuPresentation.sortKey}
                  appliedFilters={skuPresentation.filters}
                  onApply={skuPresentation.applySortAndFilters}
                />
              </section>
            );
          })()}
        </main>

        {/* Read-only Global Floating Action Menu (NO Hoàn thành / NO Mở lại) */}
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'back-to-origin',
              label: 'Quay lại',
              tone: 'neutral',
              icon: <ArrowLeft size={17} aria-hidden="true" />,
              onClick: navigateBackToOrigin,
            },
          ]}
          hidden={skuFilterSheetOpen}
        />
      </MobileAppShell>
    );
  }

  // ============================================================================
  // STRICTLY READ-ONLY CANCELLED DETAIL VIEW (Phase 07 R2.5 & R2.6 R26-F02)
  // Reads EXCLUSIVELY from frozen cancellationSnapshot — NEVER live Packing List!
  // ============================================================================
  if (isCancelled) {
    const snap = workingReceipt.cancellationSnapshot;
    const frozenData = snap?.frozenData;
    const hasFullHistoricalSnapshot = Boolean(
      frozenData?.frozenSkuLines && frozenData.frozenSkuLines.length > 0
    );
    const frozenSkuLines = frozenData?.frozenSkuLines ?? null;
    const fallbackReceiptLines =
      frozenData?.receiptLines ?? workingReceipt.receiptLines;
    const frozenTotalUnits =
      frozenData?.pendingTotalUnits ??
      frozenData?.totalPendingSessionUnits ??
      getWorkingReceiptTotalUnits(workingReceipt);
    const frozenValue =
      frozenData?.pendingTotalValue ??
      frozenData?.pendingReceiptValue ??
      computeWorkingReceiptValue(workingReceipt);
    const frozenWarehouseName =
      frozenData?.warehouseName ?? frozenData?.warehouseId ?? workingReceipt.warehouseId;
    const frozenPlTypeLabel =
      frozenData?.packingListType === 'RETURN_RETAGGING'
        ? 'Hàng hoàn dán lại nhãn'
        : frozenData?.packingListType === 'NEW_GOODS'
          ? 'Hàng mới'
          : 'Không có dữ liệu tại thời điểm hủy.';
    const frozenPlStatusLabel = frozenData?.packingListStatusAtCancellation
      ? getPackingListStatusLabel(frozenData.packingListStatusAtCancellation)
      : 'Không có dữ liệu tại thời điểm hủy.';
    const frozenCreatedAt =
      frozenData?.documentCreatedAt ?? workingReceipt.createdAt;
    const hasFrozenPlCumulative =
      typeof frozenData?.packingListCumulativeExpectedAtCancellation === 'number' &&
      typeof frozenData?.packingListCumulativeReceivedAtCancellation === 'number';
    const displayLineCount = frozenSkuLines
      ? frozenSkuLines.length
      : fallbackReceiptLines.length;

    return (
      <MobileAppShell
        screenId="P10-RECEIPT-CANCELLED"
        sourceNodeId="HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0"
      >
        <AppHeader
          title={`Chi tiết ${workingReceipt.documentCode}`}
          onBack={navigateBackToOrigin}
          backAriaLabel="Quay lại danh sách"
        />

        <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[96px] space-y-[14px]">
          {/* Cancelled Metadata Card — Strictly from Frozen Snapshot */}
          <section className="rounded-[12px] border border-[#FECACA] bg-white p-[14px] space-y-[10px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-semibold text-[#101828]">
                  {workingReceipt.documentCode}
                </p>
                <p className="text-[13px] text-[#4A5565] truncate">
                  Từ {frozenData?.packingListCode ?? workingReceipt.packingListCode} •{' '}
                  {frozenData?.supplierName ?? workingReceipt.supplierName}
                </p>
              </div>
              <div className="flex items-center gap-[6px] shrink-0">
                <SupplierReceivingTypeBadge
                  type={frozenData?.receivingType ?? workingReceipt.receivingType}
                />
                <SupplierReceivingStatusBadge status={workingReceipt.status} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-[10px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
              <div>
                <span className="text-[#6A7282] block">Kho nhập</span>
                <span className="font-medium text-[#101828]">
                  {frozenWarehouseName}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">Loại Packing List</span>
                <span className="font-medium text-[#101828]">
                  {frozenPlTypeLabel}
                </span>
              </div>
              <div>
                <span className="text-[#6A7282] block">Trạng thái PL lúc hủy</span>
                <span className="font-medium text-[#101828]">
                  {frozenPlStatusLabel}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">Lũy kế PL lúc hủy</span>
                <span className="font-medium text-[#101828] tabular-nums">
                  {hasFrozenPlCumulative
                    ? `${frozenData!.packingListCumulativeReceivedAtCancellation}/${frozenData!.packingListCumulativeExpectedAtCancellation}`
                    : 'Không có dữ liệu tại thời điểm hủy.'}
                </span>
              </div>
              <div>
                <span className="text-[#6A7282] block">Ngày tạo phiếu</span>
                <span className="font-medium text-[#101828] tabular-nums">
                  {formatIsoDateTimeShort(frozenCreatedAt)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">Ngày hủy</span>
                <span className="font-semibold text-[#C10007] tabular-nums">
                  {formatIsoDateTimeShort(
                    workingReceipt.cancelledAt ?? snap?.cancelledAt
                  )}
                </span>
              </div>
              <div>
                <span className="text-[#6A7282] block">Người hủy</span>
                <span className="font-medium text-[#101828]">
                  {workingReceipt.cancelledByName ?? snap?.cancelledByName ?? '-'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">
                  {isRfid
                    ? 'SL EPC ghi nhận trước khi hủy'
                    : 'SL SP ghi nhận trước khi hủy'}
                </span>
                <span className="font-semibold text-[#101828] tabular-nums">
                  {frozenTotalUnits} {isRfid ? 'EPC' : 'SP'}
                </span>
              </div>
              <div className="col-span-2 flex items-center justify-between pt-[6px] border-t border-[#F3F4F6]">
                <span className="text-[#6A7282]">Trị giá phiên trước khi hủy</span>
                <span className="font-semibold text-[#101828] tabular-nums">
                  {formatVndCurrency(frozenValue)}
                </span>
              </div>
            </div>
          </section>

          {/* Non-Completion Disclaimer */}
          <section
            role="note"
            className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] p-[12px] space-y-[4px] text-[12px] text-[#9F1239]"
          >
            <p className="font-semibold text-[#C10007]">
              Phiếu nhập đã hủy — Dữ liệu lịch sử đã đóng băng (Chỉ đọc)
            </p>
            <p className="leading-[18px]">
              {snap?.nonCompletionDisclaimer ??
                'Phiếu nhập hàng này đã được hủy từ trạng thái Tạm. Không ghi nhận hoàn thành, không cập nhật tồn kho hay lũy kế Phiếu đóng gói nguồn, và không thể mở lại.'}
            </p>
            {snap && snap.preservedAutoFixIds.length > 0 && (
              <p className="text-[11px] text-[#7F1D1D]">
                Đã bảo toàn {snap.preservedAutoFixIds.length} bản ghi tự động xử lý EPC Mất (Auto-Fix) đã ghi nhận trước khi hủy.
              </p>
            )}
            {!hasFullHistoricalSnapshot && (
              <p className="text-[11px] text-[#9A3412] pt-[2px]">
                Bản lưu hủy cũ: Không có dữ liệu tại thời điểm hủy cho một số chỉ số lũy kế Packing List.
              </p>
            )}
          </section>

          {/* Frozen SKU Lines (Strictly Read-Only drill-down + Read-Only Sort & Filter) */}
          {(() => {
            const cancelledSortOptions: Array<{ key: SkuSortKey; label: string }> = [
              { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
              { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
              { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
              { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
              { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
              ...(isRfid
                ? [{ key: 'INVALID_DESC' as SkuSortKey, label: SKU_SORT_LABELS.INVALID_DESC }]
                : []),
            ];
            const cancelledFilterTags: SkuFilterTag[] = isRfid ? ['HAS_INVALID'] : [];
            const presentedFrozen = frozenSkuLines
              ? processSkuListPresentation({
                  items: frozenSkuLines,
                  descriptor: {
                    getId: (s) => s.packingListLineId,
                    getSkuCode: (s) => s.skuCode,
                    getProductName: (s) => s.productName,
                    getExpectedCount: (s) => s.expectedQuantity,
                    getActualCount: (s) =>
                      isRfid ? s.acceptedEpcCount : s.sessionQuantity,
                    getValidCount: (s) => s.acceptedEpcCount,
                    getInvalidCount: (s) => s.invalidObservationCount,
                  },
                  searchQuery: skuPresentation.searchQuery,
                  sortKey: skuPresentation.sortKey,
                  filters: skuPresentation.filters,
                })
              : null;
            const presentedFallback = !frozenSkuLines
              ? processSkuListPresentation({
                  items: fallbackReceiptLines,
                  descriptor: {
                    getId: (l) => l.packingListLineId,
                    getSkuCode: (l) => l.skuCode,
                    getProductName: (l) => l.productName,
                    getActualCount: (l) =>
                      isRfid ? l.pendingAcceptedEpcs.length : l.sessionQuantity,
                    getValidCount: (l) => l.pendingAcceptedEpcs.length,
                    getInvalidCount: (l) => getUnresolvedInvalidCount(l),
                  },
                  searchQuery: skuPresentation.searchQuery,
                  sortKey: skuPresentation.sortKey,
                  filters: skuPresentation.filters,
                })
              : null;
            const visibleCancelledCount = presentedFrozen
              ? presentedFrozen.visibleCount
              : (presentedFallback?.visibleCount ?? 0);

            return (
              <section className="space-y-[10px]">
                <h2 className="text-[14px] font-semibold text-[#101828]">
                  Danh sách SKUs đã đóng băng ({displayLineCount})
                </h2>

                {displayLineCount > 0 && (
                  <SkuListSearchFilterBar
                    value={skuPresentation.searchQuery}
                    onChange={skuPresentation.setSearchQuery}
                    totalCount={displayLineCount}
                    visibleCount={visibleCancelledCount}
                    activeSortFilterCount={skuPresentation.activeSortFilterCount}
                    activeSortKey={skuPresentation.sortKey}
                    onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                    onResetSortFilter={skuPresentation.resetSortAndFilters}
                  />
                )}

                {visibleCancelledCount === 0 && displayLineCount > 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : presentedFrozen
                  ? presentedFrozen.visibleItems.map((skuLine) => (
                  <button
                    key={skuLine.packingListLineId}
                    type="button"
                    onClick={() => {
                      selectActiveReceiptLine(skuLine.packingListLineId);
                      onNavigate(
                        isRfid
                          ? P10_ROUTE_PATHS.EPC_DETAIL
                          : P10_ROUTE_PATHS.QUANTITY_INPUT
                      );
                    }}
                    className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#9CA3AF] transition-colors cursor-pointer space-y-[8px]"
                  >
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#101828]">
                          {skuLine.skuCode}
                        </p>
                        <p className="text-[13px] text-[#4A5565] truncate">
                          {skuLine.productName}
                        </p>
                      </div>
                      <ChevronRight
                        size={18}
                        className="text-[#99A1AF] shrink-0 mt-[2px]"
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-[6px] pt-[6px] border-t border-[#F3F4F6] text-[11px] text-center">
                      <div>
                        <span className="text-[#6A7282] block">Dự kiến</span>
                        <span className="font-semibold text-[#101828] tabular-nums">
                          {skuLine.expectedQuantity}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6A7282] block">Lũy kế lúc hủy</span>
                        <span className="font-semibold text-[#008236] tabular-nums">
                          {skuLine.cumulativeReceivedAtCancellation}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6A7282] block">Còn lại lúc hủy</span>
                        <span className="font-semibold text-[#155DFC] tabular-nums">
                          {skuLine.remainingAtCancellation}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6A7282] block">Trước hủy</span>
                        <span className="font-semibold text-[#101828] tabular-nums">
                          {skuLine.sessionQuantity}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-[6px] border-t border-[#F3F4F6] text-[12px]">
                      <span className="text-[#6A7282]">
                        {isRfid
                          ? `SL EPC ghi nhận trước khi hủy: ${skuLine.acceptedEpcCount} · Lỗi: ${skuLine.invalidObservationCount}`
                          : `SL ghi nhận trước khi hủy: ${skuLine.sessionQuantity} SP`}
                      </span>
                      <span className="font-medium text-[#155DFC]">
                        Xem chi tiết →
                      </span>
                    </div>

                    {skuLine.returnAllocationReference?.returnSourceReference && (
                      <p className="text-[11px] text-[#4A5565]">
                        Nguồn hoàn: {skuLine.returnAllocationReference.returnSourceReference} (Tối đa: {skuLine.returnAllocationReference.maxAllowedQuantity ?? 0})
                      </p>
                    )}
                  </button>
                ))
              : (presentedFallback?.visibleItems ?? []).map((line) => {
                  const acceptedCount = line.pendingAcceptedEpcs.length;
                  const invalidCount = getUnresolvedInvalidCount(line);
                  const qty = isRfid ? acceptedCount : line.sessionQuantity;

                  return (
                    <button
                      key={line.packingListLineId}
                      type="button"
                      onClick={() => {
                        selectActiveReceiptLine(line.packingListLineId);
                        onNavigate(
                          isRfid
                            ? P10_ROUTE_PATHS.EPC_DETAIL
                            : P10_ROUTE_PATHS.QUANTITY_INPUT
                        );
                      }}
                      className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#9CA3AF] transition-colors cursor-pointer space-y-[8px]"
                    >
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#101828]">
                            {line.skuCode}
                          </p>
                          <p className="text-[13px] text-[#4A5565] truncate">
                            {line.productName}
                          </p>
                        </div>
                        <ChevronRight
                          size={18}
                          className="text-[#99A1AF] shrink-0 mt-[2px]"
                        />
                      </div>

                      <p className="text-[11px] text-[#9A3412]">
                        Dự kiến / Lũy kế PL: Không có dữ liệu tại thời điểm hủy.
                      </p>

                      <div className="flex items-center justify-between pt-[6px] border-t border-[#F3F4F6] text-[12px]">
                        <span className="text-[#6A7282]">
                          {isRfid
                            ? `SL EPC ghi nhận trước khi hủy: ${acceptedCount} · Lỗi: ${invalidCount}`
                            : `SL ghi nhận trước khi hủy: ${qty} SP`}
                        </span>
                        <span className="font-medium text-[#155DFC]">
                          Xem chi tiết →
                        </span>
                      </div>
                    </button>
                  );
                })}

                <SkuSortFilterSheet
                  open={skuFilterSheetOpen}
                  onClose={() => setSkuFilterSheetOpen(false)}
                  sortOptions={cancelledSortOptions}
                  availableFilterTags={cancelledFilterTags}
                  appliedSortKey={skuPresentation.sortKey}
                  appliedFilters={skuPresentation.filters}
                  onApply={skuPresentation.applySortAndFilters}
                />
              </section>
            );
          })()}
        </main>

        {/* Strictly Read-Only FAB (Quay lại only — ZERO edit/scan/cancel/reopen actions) */}
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'back-to-origin',
              label: 'Quay lại',
              tone: 'neutral',
              icon: <ArrowLeft size={17} aria-hidden="true" />,
              onClick: navigateBackToOrigin,
            },
          ]}
          hidden={skuFilterSheetOpen}
        />
      </MobileAppShell>
    );
  }

  // ============================================================================
  // ACTIVE DRAFT / WORKING EDITOR VIEW (RFID & Non-RFID)
  // ============================================================================
  const visibleLines = isRfid
    ? rfidTab === 'INVALID'
      ? rfidGroups.invalid
      : rfidTab === 'VALID'
        ? rfidGroups.valid
        : rfidGroups.unscanned
    : nonRfidTab === 'MATCHED'
      ? nonRfidGroups.matched
      : nonRfidTab === 'MISMATCHED'
        ? nonRfidGroups.mismatched
        : nonRfidGroups.unentered;

  const totalUnits = getWorkingReceiptTotalUnits(workingReceipt);
  const canComplete = Boolean(completionEval?.allowed);

  const handleOpenCompleteDialog = () => {
    setActionError(null);
    if (!completionEval || !completionEval.allowed || !completionEval.completionSignature) {
      setActionError(
        completionEval?.blockMessage ??
          'Phiếu nhập chưa đủ điều kiện hoàn thành.'
      );
      return;
    }
    setReviewedSignature(completionEval.completionSignature);
    setPendingOperationId(
      `P10-CMP-${workingReceipt.id}-${Date.now().toString(36)}`
    );
    setCompleteDialogOpen(true);
  };

  const handleConfirmComplete = () => {
    setCompleteDialogOpen(false);
    const res = completeCurrentReceipt({
      completionOperationId: pendingOperationId,
      reviewedCompletionSignature: reviewedSignature,
    });
    if (!res.success) {
      setActionError(res.errorMessage ?? 'Không thể hoàn thành phiếu nhập.');
      return;
    }
    // FINAL-F06 & APP-M1-F4-AC-08: Navigate directly to updated source Packing List Detail
    selectPackingList(workingReceipt.packingListId);
    setPlDetailBackOrigin(
      receiptEntryOrigin === 'RECEIVING_LIST' ? 'RECEIVING_LIST' : 'PACKING_LISTS'
    );
    showToast(
      `Thành công! Đã hoàn thành ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'success'
    );
    onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
  };

  const handleConfirmSaveDraft = () => {
    setDraftDialogOpen(false);
    setActionError(null);
    const res = saveCurrentDraft();
    if (!res.success) {
      setActionError(res.errorMessage ?? 'Không thể lưu tạm phiếu nhập.');
      return;
    }
    showToast(
      `Đã lưu tạm ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
    onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS);
  };

  const handleOpenCancelDraftDialog = () => {
    setActionError(null);
    const sig = buildP10CancellationReviewSignature({
      receiptId: workingReceipt.id,
      baseUpdatedAt: workingReceipt.updatedAt,
      receiptLines: workingReceipt.receiptLines,
    });
    setCancelReviewSignature(sig);
    setCancelExpectedUpdatedAt(workingReceipt.updatedAt);
    setCancelDraftDialogOpen(true);
  };

  const handleConfirmCancelDraft = () => {
    setCancelDraftDialogOpen(false);
    setActionError(null);
    const res = cancelCurrentDraftReceipt({
      reviewedPayloadSignature: cancelReviewSignature ?? undefined,
      expectedBaseUpdatedAt: cancelExpectedUpdatedAt ?? undefined,
    });
    if (!res.success) {
      setActionError(
        res.message ?? 'Không thể hủy phiếu nhập tạm. Dữ liệu vẫn được giữ nguyên.'
      );
      return;
    }
    showToast(
      `Đã hủy phiếu nhập ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
  };

  // FINAL-F04: Non-RFID Editor maps to Figma V2 node 1829:1167
  const sourceNodeId = isRfid ? '1829:2' : '1829:1167';

  return (
    <MobileAppShell screenId="P10-RECEIPT-EDITOR" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={`Phiếu Nhập ${workingReceipt.documentCode}`}
        onBack={navigateBackToOrigin}
        backAriaLabel="Quay lại"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[118px] space-y-[14px]">
        {/* Góp ý #8 Compact Save Indicator */}
        <CompactSaveIndicator
          status={saveIndicatorState.status}
          lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
          recoverySavedAt={saveIndicatorState.recoverySavedAt}
          errorMessage={saveIndicatorState.errorMessage}
          onRetryRecoverySave={retrySaveRecovery}
        />

        {/* Header Metadata Summary */}
        <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]">
          <div className="flex items-start justify-between gap-[8px]">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[#101828]">
                Từ {workingReceipt.packingListCode}
              </p>
              <p className="text-[12px] text-[#4A5565] truncate">
                {workingReceipt.supplierName}
              </p>
            </div>
            <div className="flex items-center gap-[6px] shrink-0">
              <SupplierReceivingTypeBadge type={workingReceipt.receivingType} />
              <SupplierReceivingStatusBadge status={workingReceipt.status} />
            </div>
          </div>

          {plSummary && (
            <div className="grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
              <div>
                <span className="text-[#6A7282] block">
                  SL SP PL (Đã nhận / Dự kiến)
                </span>
                <span className="font-semibold text-[#101828]">
                  {plSummary.receivedTotal} / {plSummary.expectedTotal}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">
                  {isRfid ? 'SL EPC phiên này' : 'SL SP phiên này'}
                </span>
                <span className="font-semibold text-[#155DFC]">
                  {totalUnits} {isRfid ? 'EPC' : 'SP'}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Action / Blocking Error Banner */}
        {actionError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] flex items-start gap-[8px] text-[12px] text-[#9F0712]"
          >
            <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
            <span>{actionError}</span>
          </div>
        )}

        {/* FINAL-F02: Authoritative PL Integrity Error Banner */}
        {draftRevalidation?.hasAuthoritativePlErrors && (
          <div
            role="alert"
            data-source-node="FRS_DERIVED_UI"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] space-y-[4px] text-[12px] text-[#9F0712]"
          >
            <div className="flex items-center gap-[6px] font-semibold">
              <AlertTriangle size={15} />
              <span>Dữ liệu phiếu nhập không khớp với Packing List gốc:</span>
            </div>
            <ul className="pl-[18px] list-disc space-y-[2px]">
              {draftRevalidation.plIntegrityReport.violations
                .slice(0, 3)
                .map((v, idx) => (
                  <li key={`${v.code}-${idx}`}>{v.message}</li>
                ))}
            </ul>
          </div>
        )}

        {/* RFID Excess Banner (Allowed on NEW_GOODS with Discrepancy Alert; Blocked on RETURN_RETAGGING) */}
        {isRfid &&
          completionEval?.excessLines &&
          completionEval.excessLines.length > 0 && (
            <div className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[12px] flex items-start gap-[8px] text-[12px] text-[#CA3500]">
              <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
              <div>
                <p className="font-semibold">
                  {plType === 'RETURN_RETAGGING'
                    ? RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE
                    : 'Cảnh báo nhận dư RFID so với số lượng còn lại trên PL'}
                </p>
                <p className="mt-[2px] text-[#9F2D00]">
                  {plType === 'RETURN_RETAGGING'
                    ? 'Vui lòng mở “Xem DS EPC” và dùng “Hủy gán” để đưa số lượng về đúng giới hạn hàng hoàn đã phân bổ.'
                    : 'Hệ thống vẫn cho phép hoàn thành phiếu nhập theo thực tế và sẽ ghi nhận sự kiện chênh lệch dư.'}
                </p>
              </div>
            </div>
          )}

        {/* Stale Draft Revalidation Conflict Warning */}
        {draftRevalidation?.hasStaleConflicts && (
          <div className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] space-y-[4px] text-[12px] text-[#9F0712]">
            <div className="flex items-center gap-[6px] font-semibold">
              <AlertTriangle size={15} />
              <span>
                Phát hiện {draftRevalidation.staleConflicts.length} EPC tạm không còn hợp lệ:
              </span>
            </div>
            <ul className="pl-[18px] list-disc space-y-[2px]">
              {draftRevalidation.staleConflicts.slice(0, 3).map((c) => (
                <li key={c.candidateId}>
                  {c.canonicalEpcCode} ({c.skuCode}): {c.reason}
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-[#7F1D1D]">
              Mở “Xem DS EPC” để Hủy gán các EPC xung đột trước khi hoàn thành.
            </p>
          </div>
        )}

        {/* Section Heading + Exclusive 3 Tabs */}
        <section className="space-y-[10px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            {isRfid ? 'Chọn SKUs RFID cần nhập' : 'Chọn SKUs thường cần nhập'}
          </h2>

          {isRfid ? (
            <div className="grid grid-cols-3 gap-[6px]">
              {(
                [
                  {
                    id: 'UNSCANNED',
                    label: `Chưa quét (${rfidGroups.unscanned.length})`,
                  },
                  {
                    id: 'VALID',
                    label: `Hợp lệ (${rfidGroups.valid.length})`,
                  },
                  {
                    id: 'INVALID',
                    label: `Không hợp lệ (${rfidGroups.invalid.length})`,
                  },
                ] as const
              ).map((t) => {
                const active = rfidTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRfidTab(t.id)}
                    className={`min-h-[36px] px-[6px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer truncate ${
                      active
                        ? t.id === 'INVALID'
                          ? 'bg-[#E7000B] text-white'
                          : 'bg-[#155DFC] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-[6px]">
              {(
                [
                  {
                    id: 'UNENTERED',
                    label: `Chưa nhập (${nonRfidGroups.unentered.length})`,
                  },
                  {
                    id: 'MATCHED',
                    label: `Khớp (${nonRfidGroups.matched.length})`,
                  },
                  {
                    id: 'MISMATCHED',
                    label: `Không khớp (${nonRfidGroups.mismatched.length})`,
                  },
                ] as const
              ).map((t) => {
                const active = nonRfidTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setNonRfidTab(t.id)}
                    className={`min-h-[36px] px-[6px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#155DFC] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* SKU Search, Sort & Filter Toolbar */}
          {(() => {
            const draftSortOptions: Array<{ key: SkuSortKey; label: string }> = [
              { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
              { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
              { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
              { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
              { key: 'EXPECTED_DESC', label: SKU_SORT_LABELS.EXPECTED_DESC },
              { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
              { key: 'DISCREPANCY_DESC', label: SKU_SORT_LABELS.DISCREPANCY_DESC },
              ...(isRfid
                ? [{ key: 'INVALID_DESC' as SkuSortKey, label: SKU_SORT_LABELS.INVALID_DESC }]
                : []),
            ];
            const draftFilterTags: SkuFilterTag[] = isRfid
              ? ['HAS_INVALID', 'EXCESS', 'SHORTAGE', 'MATCHED']
              : ['EXCESS', 'SHORTAGE', 'MATCHED'];
            const presentedDraft = processSkuListPresentation({
              items: visibleLines,
              descriptor: {
                getId: (l) => l.packingListLineId,
                getSkuCode: (l) => l.skuCode,
                getProductName: (l) => l.productName,
                getExpectedCount: (l) =>
                  plSummary?.lineTotalsById.get(l.packingListLineId)?.expectedQuantity ?? 0,
                getActualCount: (l) =>
                  isRfid ? l.pendingAcceptedEpcs.length : l.sessionQuantity,
                getValidCount: (l) => l.pendingAcceptedEpcs.length,
                getInvalidCount: (l) => getUnresolvedInvalidCount(l),
                getExcessCount: (l) => {
                  const rem =
                    plSummary?.lineTotalsById.get(l.packingListLineId)?.remainingQuantity ?? 0;
                  const q = isRfid ? l.pendingAcceptedEpcs.length : l.sessionQuantity;
                  return Math.max(0, q - rem);
                },
                getMissingCount: (l) => {
                  const rem =
                    plSummary?.lineTotalsById.get(l.packingListLineId)?.remainingQuantity ?? 0;
                  const q = isRfid ? l.pendingAcceptedEpcs.length : l.sessionQuantity;
                  return Math.max(0, rem - q);
                },
              },
              searchQuery: skuPresentation.searchQuery,
              sortKey: skuPresentation.sortKey,
              filters: skuPresentation.filters,
            });
            const hasSearchOrFilter =
              skuPresentation.searchQuery.trim().length > 0 ||
              skuPresentation.activeSortFilterCount > 0;

            return (
              <>
                {visibleLines.length > 0 && (
                  <SkuListSearchFilterBar
                    value={skuPresentation.searchQuery}
                    onChange={skuPresentation.setSearchQuery}
                    totalCount={presentedDraft.totalCount}
                    visibleCount={presentedDraft.visibleCount}
                    activeSortFilterCount={skuPresentation.activeSortFilterCount}
                    activeSortKey={skuPresentation.sortKey}
                    onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                    onResetSortFilter={skuPresentation.resetSortAndFilters}
                  />
                )}

                {visibleLines.length === 0 ? (
                  <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
                    Không có SKU nào trong mục này.
                  </div>
                ) : presentedDraft.visibleItems.length === 0 && hasSearchOrFilter ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : (
                  <div className="space-y-[10px]">
                    {presentedDraft.visibleItems.map((line) => {
                const totals = plSummary?.lineTotalsById.get(
                  line.packingListLineId
                );
                const isOrphanedLine = !totals;
                const expectedDisplay = totals ? totals.expectedQuantity : 'Lỗi';
                const prevRecvDisplay = totals ? totals.receivedQuantity : 'Lỗi';
                const remainingNum = totals?.remainingQuantity ?? 0;
                const remainingDisplay = totals ? totals.remainingQuantity : 'Lỗi';
                const unresolvedInvalid = getUnresolvedInvalidCount(line);
                const acceptedCount = line.pendingAcceptedEpcs.length;
                const sessionQty = isRfid ? acceptedCount : line.sessionQuantity;
                const sessionExcess = totals
                  ? Math.max(sessionQty - remainingNum, 0)
                  : 0;

                if (isRfid) {
                  const hasExcessWarning = !isOrphanedLine && acceptedCount > remainingNum;
                  return (
                    <div
                      key={line.packingListLineId}
                      className={`rounded-[12px] border bg-white p-[14px] space-y-[10px] ${
                        isOrphanedLine || unresolvedInvalid > 0
                          ? 'border-[#FFC9C9]'
                          : hasExcessWarning
                            ? 'border-[#FFD6A7]'
                            : acceptedCount > 0
                              ? 'border-[#B9F8CF]'
                              : 'border-[#E5E7EB]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#101828]">
                            {line.skuCode}
                          </p>
                          <p className="text-[13px] text-[#4A5565] truncate">
                            {line.productName}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold px-[7px] py-[2px] rounded-[6px] bg-[#EFF6FF] text-[#1447E6] shrink-0">
                          Còn lại: {remainingDisplay}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-[8px] text-[12px] text-center">
                        <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                          <span className="text-[#6A7282] block">Dự kiến</span>
                          <span className="font-semibold text-[#101828]">
                            {expectedDisplay}
                          </span>
                        </div>
                        <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                          <span className="text-[#6A7282] block">Đã nhận</span>
                          <span className="font-semibold text-[#101828]">
                            {prevRecvDisplay}
                          </span>
                        </div>
                        <div className="rounded-[8px] bg-[#F0FDF4] p-[6px]">
                          <span className="text-[#008236] block">Hợp lệ</span>
                          <span className="font-semibold text-[#008236]">
                            {acceptedCount}
                          </span>
                        </div>
                      </div>

                      {unresolvedInvalid > 0 && (
                        <p className="text-[12px] font-medium text-[#E7000B]">
                          ⚠ {unresolvedInvalid} EPC không hợp lệ cần xử lý trước khi hoàn thành.
                        </p>
                      )}

                      {hasExcessWarning && (
                        <p className="text-[12px] font-medium text-[#CA3500]">
                          ⚠ Nhận dư +{acceptedCount - remainingNum} EPC ({acceptedCount}/{remainingNum})
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-[8px] pt-[4px]">
                        <button
                          type="button"
                          onClick={() => {
                            selectActiveReceiptLine(line.packingListLineId);
                            onNavigate(P10_ROUTE_PATHS.RFID_SCANNER);
                          }}
                          className="min-h-[38px] px-[10px] rounded-[8px] bg-[#030213] hover:bg-[#1E1E2E] text-white text-[13px] font-medium flex items-center justify-center gap-[6px] cursor-pointer"
                        >
                          <Radio size={14} />
                          <span>Map EPC</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            selectActiveReceiptLine(line.packingListLineId);
                            onNavigate(P10_ROUTE_PATHS.EPC_DETAIL);
                          }}
                          className="min-h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#101828] text-[13px] font-medium flex items-center justify-center gap-[6px] cursor-pointer"
                        >
                          <ListChecks size={14} />
                          <span>Xem DS EPC</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                // Non-RFID SKU Card (tap to enter/edit quantity)
                return (
                  <button
                    key={line.packingListLineId}
                    type="button"
                    onClick={() => {
                      selectActiveReceiptLine(line.packingListLineId);
                      onNavigate(P10_ROUTE_PATHS.QUANTITY_INPUT);
                    }}
                    className={`w-full text-left rounded-[12px] border bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px] ${
                      isOrphanedLine
                        ? 'border-[#FFC9C9]'
                        : sessionExcess > 0
                          ? 'border-[#FFD6A7]'
                          : sessionQty > 0 && sessionQty === remainingNum
                            ? 'border-[#B9F8CF]'
                            : 'border-[#E5E7EB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#101828]">
                          {line.skuCode}
                        </p>
                        <p className="text-[13px] text-[#4A5565] truncate">
                          {line.productName}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-[4px] text-[12px] font-medium text-[#155DFC] shrink-0">
                        <Edit3 size={14} />
                        <span>{sessionQty > 0 ? 'Sửa SL' : 'Nhập SL'}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-[6px] text-[11px] text-center">
                      <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                        <span className="text-[#6A7282] block">Dự kiến</span>
                        <span className="text-[13px] font-semibold text-[#101828]">
                          {expectedDisplay}
                        </span>
                      </div>
                      <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                        <span className="text-[#6A7282] block">Đã nhận</span>
                        <span className="text-[13px] font-semibold text-[#101828]">
                          {prevRecvDisplay}
                        </span>
                      </div>
                      <div className="rounded-[8px] bg-[#EFF6FF] p-[6px]">
                        <span className="text-[#1447E6] block">Còn lại</span>
                        <span className="text-[13px] font-semibold text-[#1447E6]">
                          {remainingDisplay}
                        </span>
                      </div>
                      <div
                        className={`rounded-[8px] p-[6px] ${
                          sessionExcess > 0
                            ? 'bg-[#FFF7ED] border border-[#FFD6A7]'
                            : sessionQty > 0
                              ? 'bg-[#F0FDF4]'
                              : 'bg-[#F9FAFB]'
                        }`}
                      >
                        <span
                          className={`block ${
                            sessionExcess > 0
                              ? 'text-[#CA3500]'
                              : sessionQty > 0
                                ? 'text-[#008236]'
                                : 'text-[#6A7282]'
                          }`}
                        >
                          Phiên này
                        </span>
                        <span
                          className={`text-[13px] font-semibold ${
                            sessionExcess > 0
                              ? 'text-[#CA3500]'
                              : sessionQty > 0
                                ? 'text-[#008236]'
                                : 'text-[#101828]'
                          }`}
                        >
                          {sessionQty}
                        </span>
                      </div>
                    </div>

                    {sessionExcess > 0 && (
                      <div className="rounded-[8px] bg-[#FFF7ED] border border-[#FFD6A7] px-[10px] py-[6px] text-[12px] font-medium text-[#CA3500]">
                        Cảnh báo dư: +{sessionExcess} so với số lượng còn lại ({remainingNum})
                      </div>
                    )}
                  </button>
                );
              })}
                    </div>
                  )}

                  <SkuSortFilterSheet
                    open={skuFilterSheetOpen}
                    onClose={() => setSkuFilterSheetOpen(false)}
                    sortOptions={draftSortOptions}
                    availableFilterTags={draftFilterTags}
                    appliedSortKey={skuPresentation.sortKey}
                    appliedFilters={skuPresentation.filters}
                    onApply={skuPresentation.applySortAndFilters}
                  />
                </>
              );
            })()}
          </section>

        {/* Collapsible Prototype QC Helper (rollback simulation) */}
        <section className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setQcPanelOpen((p) => !p)}
            className="w-full min-h-[40px] px-[14px] flex items-center justify-between text-[12px] font-semibold text-[#4A5565] cursor-pointer"
          >
            <span>Tùy chọn kiểm thử giao dịch (Prototype QC)</span>
            {qcPanelOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {qcPanelOpen && (
            <div className="px-[14px] pb-[12px] pt-[6px] border-t border-[#F3F4F6]">
              <label className="flex items-center gap-[8px] text-[12px] text-[#364153] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateNextCommitFailure}
                  onChange={(e) =>
                    setSimulateNextCommitFailure(e.target.checked)
                  }
                />
                <span>
                  Mô phỏng lỗi ghi dữ liệu ở lần Hoàn thành kế tiếp (kiểm tra rollback)
                </span>
              </label>
            </div>
          )}
        </section>
      </main>

      {/* Global Floating Action Menu: Hoàn thành Phiếu Nhập + Lưu tạm + Hủy phiếu (persisted DRAFT only) */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'complete-receipt',
            label: 'Hoàn thành Phiếu Nhập',
            tone: 'primary',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: !canComplete,
            disabledReason: !canComplete
              ? (completionEval?.blockMessage ??
                'Phiếu nhập chưa đủ điều kiện hoàn thành.')
              : undefined,
            onClick: handleOpenCompleteDialog,
          },
          {
            id: 'save-draft',
            label: 'Lưu tạm',
            tone: 'neutral',
            icon: <Save size={17} aria-hidden="true" />,
            onClick: () => setDraftDialogOpen(true),
          },
          ...(isWorkingReceiptPersistedDraft
            ? [
                {
                  id: 'cancel-draft-receipt',
                  label: 'Hủy phiếu',
                  tone: 'danger' as const,
                  icon: <XCircle size={17} aria-hidden="true" />,
                  onClick: handleOpenCancelDraftDialog,
                } satisfies GlobalFloatingActionItem,
              ]
            : []),
        ]}
        hidden={
          draftDialogOpen ||
          completeDialogOpen ||
          cancelDraftDialogOpen ||
          skuFilterSheetOpen ||
          Boolean(pendingRecovery)
        }
      />

      <DraftRecoveryDialog
        open={Boolean(pendingRecovery)}
        checkpoint={pendingRecovery?.checkpoint ?? null}
        compatibility={pendingRecovery?.compatibility ?? null}
        onRestore={restorePendingRecovery}
        onConfirmDiscard={discardPendingRecovery}
        onCloseKeepRecovery={dismissRecoveryDialog}
      />

      <ReceivingSaveDraftDialog
        open={draftDialogOpen}
        documentCode={workingReceipt.documentCode}
        receivingType={workingReceipt.receivingType}
        totalUnits={totalUnits}
        onConfirm={handleConfirmSaveDraft}
        onCancel={() => setDraftDialogOpen(false)}
      />

      <ReceivingCompleteConfirmDialog
        open={completeDialogOpen}
        documentCode={workingReceipt.documentCode}
        packingListCode={workingReceipt.packingListCode}
        receivingType={workingReceipt.receivingType}
        totalUnits={completionEval?.totalUnits ?? totalUnits}
        affectedLineCount={completionEval?.positiveSkuLineCount ?? 0}
        excessLines={completionEval?.excessLines ?? []}
        onConfirm={handleConfirmComplete}
        onCancel={() => setCompleteDialogOpen(false)}
      />

      {/* Draft Cancellation Confirmation Dialog (HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0) */}
      <DraftCancellationConfirmationDialog
        open={cancelDraftDialogOpen}
        documentCode={workingReceipt.documentCode}
        documentLabel="phiếu nhập hàng"
        impactDescription={`Chỉ hủy phiếu nhập tạm ${workingReceipt.documentCode}. Phiếu đóng gói nguồn ${workingReceipt.packingListCode}, số lượng lũy kế PL, tồn kho và phân bổ hàng hoàn sẽ không bị thay đổi.`}
        onCancel={() => setCancelDraftDialogOpen(false)}
        onConfirm={handleConfirmCancelDraft}
      />
    </MobileAppShell>
  );
};
