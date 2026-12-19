import { Ban } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSequenceBadge,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import {
  EpcSortFilterSheet,
  formatActiveEpcSortLabel,
  useScopedEpcPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  CancelledReceivingAttemptRecord,
  isTransferDocument,
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  buildPresentationScopeKey,
  EpcSortableDescriptor,
  getAvailableEpcFilterGroups,
  getAvailableEpcSortOptions,
  processEpcListPresentation,
} from '../../../services/utils/epcSortFilterUtils';
import { formatDateTimeVi } from '../../transfer-out/services/transferSelectors';
import { ReceivingSuccessDialog } from '../components/ReceivingDialogs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  PendingCompletionSuccess,
  resolveReceivingDetailViewMode,
} from '../services/receivingNavigationGuard';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';
import { NonRfidReceivingEditorView } from './NonRfidReceivingEditorView';
import { ReceivingReadOnlyDetailView } from './ReceivingReadOnlyDetailView';
import { RfidReceivingEditorView } from './RfidReceivingEditorView';

function formatTransferStatusVi(status?: TransferStatus | string | null): string {
  switch (status) {
    case TransferStatus.DRAFT:
      return 'Nháp';
    case TransferStatus.IN_TRANSIT:
      return 'Đang đi';
    case TransferStatus.COMPLETED:
      return 'Hoàn thành';
    case TransferStatus.CANCELLED:
      return 'Đã hủy';
    default:
      return 'Không có dữ liệu tại thời điểm hủy.';
  }
}

type CancelledAttemptEpcTab = 'VALID' | 'UNEXPECTED' | 'INVALID' | 'UNSCANNED';

/**
 * Strictly read-only archived cancelled receiving attempt detail view
 * (Phase 07 R2.5 & R2.6 R26-F03 — Complete 4-category EPC + Non-RFID + dual historical/live source status).
 */
const CancelledReceivingAttemptReadOnlyView: React.FC<{
  attempt: CancelledReceivingAttemptRecord;
  currentSourceTransfer: TransferDocument | null;
  sourceWarehouseName: string;
  destWarehouseName: string;
  onBackToList: () => void;
}> = ({
  attempt,
  currentSourceTransfer,
  sourceWarehouseName,
  destWarehouseName,
  onBackToList,
}) => {
  const [tab, setTab] = useState<CancelledAttemptEpcTab>('VALID');
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P2_CANCELLED_ATTEMPT',
    warehouseId: attempt.destinationWarehouseId,
    documentId: attempt.attemptId,
    tabId: tab,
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
  } = useScopedEpcPresentation(scopeKey);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const frozenData = attempt.snapshot.frozenData;
  const isNonRfid = frozenData.goodsType === TransferGoodsType.NON_RFID;
  const frozenValid = frozenData.recordedValidEpcs ?? [];
  const frozenUnexpected = frozenData.recordedUnexpectedEligibleEpcs ?? [];
  const frozenInvalid = frozenData.recordedInvalidEpcs ?? [];
  const frozenUnscanned = frozenData.unscannedExpectedEpcsSnapshot ?? null;
  const frozenNonRfidLines = frozenData.nonRfidActualLines ?? [];
  const preservedAutoFixIds = attempt.snapshot.preservedAutoFixIds ?? [];

  const historicalSourceStatusLabel = frozenData.sourceTransferStatusAtCancellation
    ? formatTransferStatusVi(frozenData.sourceTransferStatusAtCancellation)
    : 'Không có dữ liệu tại thời điểm hủy.';
  const liveSourceStatusLabel = currentSourceTransfer
    ? formatTransferStatusVi(currentSourceTransfer.status)
    : 'Không thể truy xuất dữ liệu phiếu nguồn';

  const activeEpcList = useMemo(() => {
    if (tab === 'VALID') {
      return frozenValid.map((e) => ({
        epcCode: e.epcCode,
        skuCode: e.skuCode,
        scannedAt: e.recordedAt,
        detail: e.validationReason ?? 'Trong phiếu chuyển',
      }));
    }
    if (tab === 'UNEXPECTED') {
      return frozenUnexpected.map((e) => ({
        epcCode: e.epcCode,
        skuCode: e.skuCode,
        scannedAt: e.recordedAt,
        detail: e.validationReason ?? 'EPC ngoài phiếu đã ghi nhận',
      }));
    }
    if (tab === 'INVALID') {
      return frozenInvalid.map((e) => ({
        epcCode: e.epcCode,
        skuCode: e.skuCode,
        scannedAt: e.recordedAt,
        detail: e.validationReason ?? 'Không hợp lệ',
      }));
    }
    return (frozenUnscanned ?? []).map((e) => ({
      epcCode: e.epcCode,
      skuCode: e.skuCode,
      scannedAt: undefined as string | undefined,
      detail: `${e.skuName} · Chưa quét lúc hủy`,
    }));
  }, [tab, frozenValid, frozenUnexpected, frozenInvalid, frozenUnscanned]);

  const epcDescriptor = useMemo<
    EpcSortableDescriptor<(typeof activeEpcList)[number]>
  >(
    () => ({
      getId: (e) => `${tab}-${e.epcCode}`,
      getEpcCode: (e) => e.epcCode,
      getScannedAt: (e) => e.scannedAt,
      getInvalidReason: tab === 'INVALID' ? (e) => e.detail : undefined,
    }),
    [tab]
  );

  const filtered = useMemo(
    () =>
      processEpcListPresentation({
        items: activeEpcList,
        descriptor: epcDescriptor,
        searchQuery,
        searchMode,
        sortKey,
        filters,
      }).visibleRows,
    [activeEpcList, epcDescriptor, searchQuery, searchMode, sortKey, filters]
  );

  const sortOptions = useMemo(
    () => getAvailableEpcSortOptions(activeEpcList, epcDescriptor),
    [activeEpcList, epcDescriptor]
  );
  const filterGroups = useMemo(
    () => getAvailableEpcFilterGroups(activeEpcList, epcDescriptor),
    [activeEpcList, epcDescriptor]
  );

  const tabLabelMap: Record<CancelledAttemptEpcTab, string> = {
    VALID: 'Trong phiếu',
    UNEXPECTED: 'Ngoài phiếu',
    INVALID: 'Không hợp lệ',
    UNSCANNED: 'Chưa quét',
  };

  return (
    <MobileAppShell
      screenId="P2-CANCELLED-RECEIVING-ATTEMPT-READONLY"
      sourceNodeId="HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0"
    >
      <AppHeader
        title={`${attempt.receiptCode} (Lượt #${attempt.attemptSequence})`}
        subtitle={`${frozenData.sourceWarehouseName ?? sourceWarehouseName} → ${frozenData.destinationWarehouseName ?? destWarehouseName}`}
        variant="submenu"
        onBack={onBackToList}
        backAriaLabel="Quay lại danh sách phiếu nhận"
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[14px] pb-[104px] space-y-[14px]">
        <EpcInlineFeedbackToast feedback={feedback} />

        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-[12px] px-[12px] py-[10px] space-y-[4px] text-[12px] text-[#B91C1C]">
          <div className="flex items-start gap-[8px]">
            <Ban size={16} className="shrink-0 mt-[1px]" />
            <span>
              Phiên nhận hàng tạm đã hủy (chỉ đọc). Dữ liệu phiên này đã được
              đóng băng vĩnh viễn và không ghi nhận hoàn thành hay thay đổi tồn
              kho.
            </span>
          </div>
          {preservedAutoFixIds.length > 0 && (
            <p className="pl-[24px] text-[11px] text-[#7F1D1D]">
              Đã bảo toàn {preservedAutoFixIds.length} bản ghi Auto-Fix đã ghi
              nhận trước khi hủy ({preservedAutoFixIds.join(', ')}).
            </p>
          )}
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[14px] space-y-[10px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[13px] text-[#6A7282]">Trạng thái</span>
            <span className="inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEE2E2] text-[#B91C1C] text-[12px] font-semibold">
              Đã hủy
            </span>
          </div>
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[13px] text-[#6A7282]">Loại</span>
            <span
              className={
                isNonRfid
                  ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#F3E8FF] text-[#8200DB] text-[12px] font-semibold'
                  : 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#EFF6FF] text-[#155DFC] text-[12px] font-semibold'
              }
            >
              {isNonRfid ? 'Thường' : 'RFID'}
            </span>
          </div>
          <div className="pt-[8px] border-t border-[#F3F4F6] grid grid-cols-2 gap-[10px]">
            <div>
              <p className="text-[11px] text-[#6A7282]">Phiếu chuyển gốc</p>
              <p className="text-[13px] font-semibold text-[#101828]">
                {attempt.transferCode}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#6A7282]">Lượt nhận</p>
              <p className="text-[13px] font-semibold text-[#101828] tabular-nums">
                Lượt #{attempt.attemptSequence} ({isNonRfid ? 'Không-RFID' : 'RFID'})
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#6A7282]">Phiếu nguồn tại thời điểm hủy</p>
              <p className="text-[13px] font-medium text-[#101828]">
                {historicalSourceStatusLabel}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#6A7282]">Trạng thái hiện tại của phiếu nguồn</p>
              <p
                className={`text-[13px] font-semibold ${
                  currentSourceTransfer
                    ? 'text-[#155DFC]'
                    : 'text-[#B45309]'
                }`}
              >
                {liveSourceStatusLabel}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#B91C1C]">Người hủy</p>
              <p className="text-[13px] font-medium text-[#101828]">
                {attempt.cancelledByName}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#B91C1C]">Ngày hủy</p>
              <p className="text-[13px] text-[#101828] tabular-nums">
                {formatDateTimeVi(attempt.cancelledAt)}
              </p>
            </div>
          </div>
        </div>

        {isNonRfid ? (
          <section className="bg-white border border-[#E5E7EB] rounded-[14px] p-[14px] space-y-[10px]">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Dữ liệu số lượng Không-RFID đã đóng băng ({frozenNonRfidLines.length} SKU)
            </h2>
            {frozenNonRfidLines.length === 0 ? (
              <p className="py-[14px] text-center text-[13px] text-[#6A7282]">
                Chưa ghi nhận dòng SKU nào trước khi hủy.
              </p>
            ) : (
              <div className="space-y-[8px]">
                {frozenNonRfidLines.map((line) => {
                  const isUnset = line.explicitlyEntered === false;
                  const actualNumeric =
                    line.actualQuantityValue ?? line.actualQuantity;
                  const lineDiff = actualNumeric - line.expectedQuantity;
                  const actualDisplay = isUnset
                    ? 'Chưa nhập'
                    : String(actualNumeric);
                  const diffLabel = isUnset
                    ? 'Chưa nhập'
                    : lineDiff === 0
                      ? 'Đủ'
                      : lineDiff > 0
                        ? `Dư +${lineDiff}`
                        : `Thiếu ${lineDiff}`;
                  const diffClass = isUnset
                    ? 'bg-[#F3F4F6] text-[#4A5565]'
                    : lineDiff === 0
                      ? 'bg-[#DCFCE7] text-[#008236]'
                      : lineDiff > 0
                        ? 'bg-[#FEF3C7] text-[#B45309]'
                        : 'bg-[#FEE2E2] text-[#C10007]';
                  return (
                    <div
                      key={line.skuId}
                      className="rounded-[10px] border border-[#E5E7EB] p-[12px] space-y-[6px]"
                    >
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#101828]">
                            {line.skuCode}
                          </p>
                          <p className="text-[12px] text-[#6A7282] truncate">
                            {line.skuName}
                          </p>
                        </div>
                        <span
                          className={`px-[8px] py-[2px] rounded-full text-[11px] font-semibold shrink-0 ${diffClass}`}
                        >
                          {diffLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-[8px] pt-[6px] border-t border-[#F3F4F6] text-[12px]">
                        <div>
                          <span className="text-[#6A7282]">SL Dự kiến: </span>
                          <strong className="text-[#101828] tabular-nums">
                            {line.expectedQuantity}
                          </strong>
                        </div>
                        <div className="text-right">
                          <span className="text-[#6A7282]">Trước hủy: </span>
                          <strong className="text-[#101828] tabular-nums">
                            {actualDisplay}
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="bg-white border border-[#E5E7EB] rounded-[14px] overflow-hidden">
            <div
              role="tablist"
              className="grid grid-cols-2 border-b border-[#E5E7EB]"
            >
              {(
                [
                  {
                    id: 'VALID' as const,
                    label: `Trong phiếu (${frozenValid.length})`,
                    activeClass: 'text-[#008236] border-b-2 border-[#00A63E]',
                  },
                  {
                    id: 'UNEXPECTED' as const,
                    label: `Ngoài phiếu (${frozenUnexpected.length})`,
                    activeClass: 'text-[#B45309] border-b-2 border-[#D97706]',
                  },
                  {
                    id: 'INVALID' as const,
                    label: `Không hợp lệ (${frozenInvalid.length})`,
                    activeClass: 'text-[#C10007] border-b-2 border-[#E7000B]',
                  },
                  {
                    id: 'UNSCANNED' as const,
                    label: `Chưa quét (${frozenUnscanned ? frozenUnscanned.length : '—'})`,
                    activeClass: 'text-[#155DFC] border-b-2 border-[#155DFC]',
                  },
                ]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => {
                    setTab(item.id);
                    clearSearch();
                  }}
                  className={`py-[10px] px-[6px] text-[12px] font-semibold cursor-pointer border-b border-[#F3F4F6] ${
                    tab === item.id ? item.activeClass : 'text-[#6A7282]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="p-[12px] space-y-[10px] bg-[#F9FAFB]/60">
              {tab === 'UNSCANNED' && frozenUnscanned === null ? (
                <p className="py-[20px] text-center text-[13px] text-[#9A3412]">
                  Không có dữ liệu tại thời điểm hủy cho danh sách EPC chưa quét.
                </p>
              ) : (
                <>
                  {activeEpcList.length > 0 && (
                    <EpcListSearchBar
                      value={searchQuery}
                      onChange={setManualSearchQuery}
                      searchMode={searchMode}
                      onQrScanResult={applyQrSearchResult}
                      qrCandidates={activeEpcList.slice(0, 6).map((e) => ({
                        epcCode: e.epcCode,
                        tabLabel: tabLabelMap[tab],
                      }))}
                      openQrTrigger={qrOpenToken}
                      totalCount={activeEpcList.length}
                      filteredCount={filtered.length}
                      onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                      activeSortFilterCount={activeSortFilterCount}
                      sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                      onResetSortFilter={resetSortAndFilters}
                    />
                  )}

                  {activeEpcList.length === 0 ? (
                    <p className="py-[20px] text-center text-[13px] text-[#6A7282]">
                      Không có dữ liệu EPC trong mục này.
                    </p>
                  ) : filtered.length === 0 ? (
                    <EpcSearchEmptyState
                      onClearSearch={() => {
                        clearSearch();
                        resetSortAndFilters();
                      }}
                      onRescanQr={requestOpenQrScanner}
                    />
                  ) : (
                    filtered.map(({ item: epc, sequenceLabel }) => (
                      <div
                        key={`${tab}-${epc.epcCode}`}
                        className="bg-white border border-[#E5E7EB] rounded-[10px] p-[12px] flex items-center gap-[8px]"
                      >
                        <EpcSequenceBadge label={sequenceLabel} />
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-semibold font-mono text-[#101828] break-all">
                            {epc.epcCode}
                          </p>
                          <p className="text-[12px] text-[#6A7282] truncate">
                            {epc.skuCode}
                            {epc.detail ? ` · ${epc.detail}` : ''}
                          </p>
                        </div>
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </main>

      <EpcSortFilterSheet
        open={sortFilterSheetOpen}
        onClose={() => setSortFilterSheetOpen(false)}
        sortOptions={sortOptions}
        filterGroups={filterGroups}
        appliedSortKey={sortKey}
        appliedFilters={filters}
        onApply={applySortAndFilters}
      />

      {/* Refinement #09: Read-only Return-to-List FAB (ZERO mutation actions) */}
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(onBackToList, {
            id: 'p2-cancelled-return-to-list',
          }),
        ]}
        hidden={sortFilterSheetOpen}
        ariaLabel="Điều hướng danh sách phiếu nhận hàng"
      />
    </MobileAppShell>
  );
};

/**
 * Post-completion Success Dialog host (P2-F01 — Node 2458:2188 + Refinement #10 REQ-02).
 * Renders the actual persisted ReceivingReadOnlyDetailView underneath when available (never blank),
 * with primary CTA to stay on persisted Detail and secondary CTA to return to list.
 */
const ReceivingCompletionSuccessHost: React.FC<{
  completion: PendingCompletionSuccess;
  persistedTransfer: TransferDocument | null;
  toastMessage: string | null;
  onNavigate: ModuleRouteRendererProps['onNavigate'];
  onBack: ModuleRouteRendererProps['onBack'];
  onViewDetail: () => void;
  onDismissToList: () => void;
}> = ({
  completion,
  persistedTransfer,
  toastMessage,
  onNavigate,
  onBack,
  onViewDetail,
  onDismissToList,
}) => {
  const titlePrefix =
    completion.goodsType === TransferGoodsType.RFID
      ? 'Phiếu Nhận'
      : 'Phiếu nhận';

  if (persistedTransfer) {
    return (
      <>
        <ReceivingReadOnlyDetailView
          transfer={persistedTransfer}
          onNavigate={onNavigate}
          onBack={onBack}
        />
        <ReceivingSuccessDialog
          open
          onViewDetail={onViewDetail}
          onDismiss={onDismissToList}
        />
      </>
    );
  }

  return (
    <MobileAppShell
      screenId="P2-RECEIVING-COMPLETION-SUCCESS"
      sourceNodeId="2458:2188"
    >
      <AppHeader
        title={`${titlePrefix} ${completion.documentCode}`}
        subtitle={`${completion.sourceWarehouseName} → ${completion.destinationWarehouseName}`}
        variant="submenu"
        onBack={onDismissToList}
        backAriaLabel="Quay lại danh sách phiếu nhận"
        sourceReference="2458:2188"
      />

      <main className="flex-1 bg-[#F9FAFB]" aria-hidden="true" />

      <ReceivingSuccessDialog
        open
        onViewDetail={onViewDetail}
        onDismiss={onDismissToList}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[24px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};

/**
 * Unified Route Host for `/transfers/inbound/detail`.
 */
export const ReceivingDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    selectedTransfer,
    selectedCancelledAttempt,
    clearCancelledAttempt,
    pendingCompletionSuccess,
    dismissCompletionSuccess,
    openReceipt,
    lastPersistedNavigationTarget,
    clearLastPersistedNavigationTarget,
    toastMessage,
  } = useReceivingWorkflow();

  if (selectedCancelledAttempt) {
    const currentSourceTransfer =
      (dataset.transferDocuments.find(
        (d) => isTransferDocument(d) && d.id === selectedCancelledAttempt.transferId
      ) as TransferDocument | undefined) ?? null;
    const srcName =
      dataset.warehouses.find(
        (w) => w.id === selectedCancelledAttempt.sourceWarehouseId
      )?.name ?? selectedCancelledAttempt.sourceWarehouseId;
    const dstName =
      dataset.warehouses.find(
        (w) => w.id === selectedCancelledAttempt.destinationWarehouseId
      )?.name ?? selectedCancelledAttempt.destinationWarehouseId;

    return (
      <CancelledReceivingAttemptReadOnlyView
        attempt={selectedCancelledAttempt}
        currentSourceTransfer={currentSourceTransfer}
        sourceWarehouseName={srcName}
        destWarehouseName={dstName}
        onBackToList={() => {
          clearCancelledAttempt();
          onNavigate(P2_ROUTE_PATHS.LIST);
        }}
      />
    );
  }

  const viewMode = resolveReceivingDetailViewMode({
    selectedTransfer,
    activeWarehouseId: activeWarehouse.id,
    pendingCompletionSuccess,
  });

  if (viewMode === 'COMPLETION_SUCCESS' && pendingCompletionSuccess) {
    const handleDismissToList = () => {
      dismissCompletionSuccess();
      onNavigate(P2_ROUTE_PATHS.LIST);
    };

    const handleViewDetail = () => {
      const targetId = pendingCompletionSuccess.transferId;
      openReceipt(targetId);
    };

    return (
      <ReceivingCompletionSuccessHost
        completion={pendingCompletionSuccess}
        persistedTransfer={selectedTransfer}
        toastMessage={toastMessage}
        onNavigate={onNavigate}
        onBack={onBack}
        onViewDetail={handleViewDetail}
        onDismissToList={handleDismissToList}
      />
    );
  }

  if (viewMode === 'FALLBACK' || !selectedTransfer) {
    const canRecoverPersistedTarget = Boolean(lastPersistedNavigationTarget);

    return (
      <MobileAppShell
        screenId="P2-RECEIVING-DETAIL-FALLBACK"
        sourceNodeId="2458:620"
      >
        <AppHeader
          title="Nhận hàng"
          variant="submenu"
          onBack={() => onNavigate(P2_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu nhận"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          {canRecoverPersistedTarget && lastPersistedNavigationTarget ? (
            <div
              data-p2-nav-recovery-card="true"
              className="mx-auto max-w-[340px] bg-white border border-[#E5E7EB] rounded-[14px] p-[18px] space-y-[12px]"
            >
              <p className="text-[15px] font-semibold text-[#101828]">
                Phiếu nhận {lastPersistedNavigationTarget.receiptCode} đã được lưu thành công
              </p>
              <p className="text-[13px] text-[#6A7282]">
                Không thể tự động chuyển màn hình. Bạn có thể mở trực tiếp chi tiết phiếu đã lưu mà không tạo trùng dữ liệu.
              </p>
              <div className="flex flex-col gap-[8px] pt-[4px]">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = lastPersistedNavigationTarget.transferId;
                    clearLastPersistedNavigationTarget();
                    if (openReceipt(targetId)) {
                      onNavigate(P2_ROUTE_PATHS.DETAIL);
                    }
                  }}
                  className="w-full h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold hover:bg-[#1447E6] cursor-pointer"
                >
                  Mở chi tiết phiếu {lastPersistedNavigationTarget.receiptCode}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearLastPersistedNavigationTarget();
                    onNavigate(P2_ROUTE_PATHS.LIST);
                  }}
                  className="w-full h-[44px] px-[20px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] cursor-pointer"
                >
                  Về danh sách phiếu nhận
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-[#101828]">
                Chưa chọn phiếu nhận hợp lệ cho {activeWarehouse.name}
              </p>
              <p className="mt-[6px] text-[13px] text-[#6A7282]">
                Vui lòng quay lại danh sách phiếu nhận để chọn phiếu cần xử lý.
              </p>
              <button
                type="button"
                onClick={() => onNavigate(P2_ROUTE_PATHS.LIST)}
                className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
              >
                Về danh sách phiếu nhận
              </button>
            </>
          )}
        </main>
      </MobileAppShell>
    );
  }

  if (viewMode === 'READ_ONLY_DETAIL') {
    return (
      <ReceivingReadOnlyDetailView
        transfer={selectedTransfer}
        onNavigate={onNavigate}
        onBack={onBack}
      />
    );
  }

  if (viewMode === 'RFID_EDITOR') {
    return (
      <RfidReceivingEditorView
        transfer={selectedTransfer}
        activeWarehouseId={activeWarehouse.id}
        onNavigate={onNavigate}
        onBack={onBack}
      />
    );
  }

  return (
    <NonRfidReceivingEditorView
      transfer={selectedTransfer}
      onNavigate={onNavigate}
      onBack={onBack}
    />
  );
};
