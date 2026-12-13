import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Package,
  Plus,
  ScanLine,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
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
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import { GroupedEpcResultCard } from '../components/GroupedEpcResultCard';
import { TransferActionFooter } from '../components/TransferActionFooter';
import { TransferConfirmationDialog } from '../components/TransferConfirmationDialog';
import { TransferDocumentMetadata } from '../components/TransferDocumentMetadata';
import {
  EpcResultTabKey,
  TransferEpcResultTabs,
} from '../components/TransferEpcResultTabs';
import { TransferGoodsTypePanel } from '../components/TransferGoodsTypePanel';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  buildP1CancellationReviewSignature,
  evaluateCompletionEligibility,
  getTransferDocumentById,
} from '../services/transferOutboundService';
import {
  computeTransferTotals,
  getAvailableStockForSku,
  groupRecordedEpcsBySku,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Unified P1 Transfer Editor Screen (P1-F01, P1-F07, P1-F08 F & G, Section XII):
 * - RFID Empty (192:1009 valid tab, 192:1064 invalid tab)
 * - RFID Updated 29/04 Valid & Invalid Tabs (2468:3, 2468:118)
 * - RFID Ready-to-Complete (192:870 -> Updated 29/04 visual authority)
 * - RFID Editable Draft (192:552 -> Updated 29/04 visual authority)
 * - Non-RFID Empty (192:831), Added + Toast (192:1796), Populated (192:785), Editable Draft (192:713)
 * - Completion Confirm Dialogs (192:324 RFID, 192:346 Non-RFID) & Unsaved Back Guard
 */
export const TransferEditorScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    workingDraft,
    isMutating,
    staleReviewAlert,
    clearStaleReviewAlert,
    removeNonRfidLine,
    saveDraft,
    completeOutbound,
    cancelCurrentDraft,
    discardWorkingDraft,
    openEpcDetail,
    toastMessage,
    showToast,
    clearToast,
    saveIndicatorState,
    pendingRecovery,
    restorePendingRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
    retrySaveRecovery,
  } = useTransferWorkflow();

  const [activeTab, setActiveTab] = useState<EpcResultTabKey>('VALID');
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [confirmCancelDraftOpen, setConfirmCancelDraftOpen] = useState(false);
  const [cancelReviewSignature, setCancelReviewSignature] = useState<
    string | null
  >(null);
  const [cancelExpectedUpdatedAt, setCancelExpectedUpdatedAt] = useState<
    string | null
  >(null);
  const [unsavedBackOpen, setUnsavedBackOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const grouped = useMemo(
    () =>
      workingDraft && workingDraft.goodsType === TransferGoodsType.RFID
        ? groupRecordedEpcsBySku(workingDraft.recordedEpcs)
        : null,
    [workingDraft]
  );

  // If operator deleted all invalid EPCs and returned while on INVALID tab, switch smoothly to VALID
  useEffect(() => {
    if (
      grouped &&
      activeTab === 'INVALID' &&
      grouped.invalidGroups.length === 0 &&
      grouped.validGroups.length > 0
    ) {
      setActiveTab('VALID');
    }
  }, [grouped, activeTab]);

  const skuScopeKey = buildPresentationScopeKey({
    moduleId: 'P1_EDITOR_SKU',
    warehouseId: workingDraft?.sourceWarehouseId,
    documentId: workingDraft?.documentId ?? 'NEW_TRANSFER',
    tabId:
      workingDraft?.goodsType === TransferGoodsType.RFID
        ? `RFID_${activeTab}`
        : 'NON_RFID',
  });
  const skuPresentation = useScopedSkuPresentation(skuScopeKey);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);

  if (!workingDraft) {
    return (
      <MobileAppShell screenId="P1-TRANSFER-EDITOR-FALLBACK">
        <AppHeader
          title="Tạo Phiếu Chuyển"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[16px] font-semibold text-[#101828]">
            Chưa có phiếu chuyển đang thao tác
          </p>
          <p className="mt-[6px] text-[14px] text-[#6A7282]">
            Vui lòng chọn một phiếu tạm hoặc tạo phiếu chuyển hàng mới từ danh
            sách.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[16px] px-[18px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isRfid = workingDraft.goodsType === TransferGoodsType.RFID;
  const isEditingExistingDraft = workingDraft.documentId !== null;

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === workingDraft.sourceWarehouseId)
      ?.name ?? workingDraft.sourceWarehouseId;
  const destWarehouseName =
    dataset.warehouses.find((w) => w.id === workingDraft.destinationWarehouseId)
      ?.name ?? workingDraft.destinationWarehouseId;

  const totals = computeTransferTotals(workingDraft, dataset.skus);
  const eligibility = evaluateCompletionEligibility(
    mockDomainRepository,
    workingDraft
  );

  const isEmpty = isRfid
    ? workingDraft.recordedEpcs.length === 0
    : workingDraft.nonRfidLines.length === 0;
  const hasInvalidEpcs = isRfid && (grouped?.totalInvalidEpcCount ?? 0) > 0;

  // P1-F01 A: Create mode title "Tạo Phiếu Chuyển"; existing draft mode title "{documentCode}"
  const headerTitle = workingDraft.documentCode
    ? workingDraft.documentCode
    : 'Tạo Phiếu Chuyển';
  const headerSubtitle = `${sourceWarehouseName} → ${destWarehouseName}`;

  // Section XII: Canonical 38-node source frame IDs
  const sourceNodeId = isRfid
    ? isEmpty
      ? activeTab === 'INVALID'
        ? '192:1064'
        : '192:1009'
      : isEditingExistingDraft
        ? '192:552'
        : hasInvalidEpcs
          ? activeTab === 'INVALID'
            ? '2468:118'
            : '2468:3'
          : '192:870'
    : isEmpty
      ? '192:831'
      : isEditingExistingDraft
        ? '192:713'
        : '192:785';

  const handleBackRequest = () => {
    if (workingDraft.isDirty) {
      setUnsavedBackOpen(true);
      return;
    }
    discardWorkingDraft();
    onNavigate(P1_ROUTE_PATHS.LIST);
  };

  const handleSaveDraft = () => {
    if (isMutating) return;
    setActionError(null);
    clearStaleReviewAlert();
    const result = saveDraft();
    if (!result.success) {
      setActionError(result.errorMessage ?? 'Không thể lưu tạm phiếu chuyển.');
      return;
    }

    showToast(`Đã lưu tạm phiếu ${result.document?.documentCode ?? ''}`);
    onNavigate(P1_ROUTE_PATHS.LIST);
  };

  const handleConfirmComplete = () => {
    if (isMutating) return;
    setConfirmCompleteOpen(false);
    setActionError(null);
    const result = completeOutbound();
    if (!result.success) {
      if (result.errorCode === 'TRANSFER_ALREADY_DISPATCHED') {
        showToast(
          result.errorMessage ?? 'Phiếu chuyển này đã được xuất kho trước đó.'
        );
        onNavigate(P1_ROUTE_PATHS.LIST);
        return;
      }
      if (result.errorCode !== 'STALE_EPC_VALIDATION_REQUIRES_REVIEW') {
        setActionError(
          result.errorMessage ?? 'Không thể hoàn thành phiếu chuyển hàng.'
        );
      }
      return;
    }

    showToast(
      `Đã hoàn thành phiếu chuyển ${result.document?.documentCode ?? ''}`
    );
    onNavigate(P1_ROUTE_PATHS.LIST);
  };

  const handleOpenCancelDraftDialog = () => {
    if (!workingDraft?.documentId) return;
    setActionError(null);
    const persisted = getTransferDocumentById(
      mockDomainRepository,
      workingDraft.documentId
    );
    const baseUpdatedAt = persisted?.updatedAt ?? '';
    const sig = buildP1CancellationReviewSignature({
      documentId: workingDraft.documentId,
      baseUpdatedAt,
      destinationWarehouseId: workingDraft.destinationWarehouseId,
      recordedEpcs:
        workingDraft.goodsType === TransferGoodsType.RFID
          ? workingDraft.recordedEpcs
          : undefined,
      nonRfidLines:
        workingDraft.goodsType === TransferGoodsType.NON_RFID
          ? workingDraft.nonRfidLines
          : undefined,
    });
    setCancelReviewSignature(sig);
    setCancelExpectedUpdatedAt(baseUpdatedAt || null);
    setConfirmCancelDraftOpen(true);
  };

  const handleConfirmCancelDraft = () => {
    if (isMutating) return;
    setConfirmCancelDraftOpen(false);
    setActionError(null);
    const result = cancelCurrentDraft({
      reviewedPayloadSignature: cancelReviewSignature ?? undefined,
      expectedBaseUpdatedAt: cancelExpectedUpdatedAt ?? undefined,
    });
    if (!result.success) {
      setActionError(
        result.message ?? 'Không thể hủy phiếu chuyển hàng.'
      );
      return;
    }
    showToast(
      `Đã hủy phiếu chuyển ${result.document?.documentCode ?? ''}`
    );
    onNavigate(P1_ROUTE_PATHS.READONLY_DETAIL);
  };

  return (
    <MobileAppShell
      screenId={
        isRfid ? 'P1-TRANSFER-EDITOR-RFID' : 'P1-TRANSFER-EDITOR-NON-RFID'
      }
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={headerTitle}
        subtitle={headerSubtitle}
        variant="submenu"
        onBack={handleBackRequest}
        backAriaLabel="Quay lại danh sách chuyển hàng"
        sourceReference={sourceNodeId}
      />

      {/* Transient Green Toast (192:1796) */}
      {toastMessage && (
        <div data-source-node-id="192:1796" className="px-[16px] pt-[12px]">
          <div className="bg-[#DCFCE7] border border-[#B9F8CF] rounded-[12px] px-[12px] py-[10px] flex items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2 size={18} className="text-[#008236] shrink-0" />
              <span className="text-[13px] font-medium text-[#008236] break-words">
                {toastMessage}
              </span>
            </div>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Đóng thông báo"
              className="text-[#008236] hover:opacity-75 cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* P1-F07 Material EPC Validation Change Review Notice */}
      {staleReviewAlert && (
        <div className="px-[16px] pt-[12px]">
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-[12px] p-[12px] space-y-[6px] text-[13px] text-[#92400E]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="flex items-start gap-[8px]">
                <AlertTriangle size={18} className="shrink-0 mt-[1px]" />
                <span className="font-semibold">
                  Cần kiểm tra lại trạng thái EPC trước khi hoàn thành
                </span>
              </div>
              <button
                type="button"
                onClick={clearStaleReviewAlert}
                aria-label="Đóng cảnh báo"
                className="text-[#92400E] hover:opacity-75 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>
            <p className="leading-[19px]">{staleReviewAlert.message}</p>
            {staleReviewAlert.changes.length > 0 && (
              <ul className="list-disc pl-[18px] text-[12px] space-y-[2px]">
                {staleReviewAlert.changes.map((ch) => (
                  <li key={ch.epcCode}>
                    <strong className="font-mono">{ch.epcCode}</strong>:{' '}
                    {ch.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Truthful Error Banner */}
      {actionError && (
        <div className="px-[16px] pt-[12px]">
          <div className="bg-[#FEF2F2] border border-[#FFC9C9] rounded-[12px] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]">
            <AlertCircle size={18} className="shrink-0 mt-[1px]" />
            <span className="flex-1 break-words">{actionError}</span>
          </div>
        </div>
      )}

      <main className="flex-1 px-[16px] py-[14px] space-y-[16px]">
        {/* Góp ý #8 Compact Save Indicator (inline under header, no sticky footer) */}
        <CompactSaveIndicator
          status={saveIndicatorState.status}
          lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
          recoverySavedAt={saveIndicatorState.recoverySavedAt}
          errorMessage={saveIndicatorState.errorMessage}
          onRetryRecoverySave={retrySaveRecovery}
        />

        {/* Full Draft Metadata ONLY when editing an existing saved draft (192:552 / 192:713) */}
        {isEditingExistingDraft && (
          <TransferDocumentMetadata
            status={TransferStatus.DRAFT}
            goodsType={workingDraft.goodsType}
            createdByName={workingDraft.createdByName}
            createdAt={workingDraft.createdAt}
            receivedByName={workingDraft.receivedByName}
            receivedAt={workingDraft.receivedAt}
          />
        )}

        {/* Goods Type Panel (P1-F01 B) */}
        <TransferGoodsTypePanel
          goodsType={workingDraft.goodsType}
          variant={isRfid ? 'updated' : 'compact'}
        />

        {/* Primary Capture Section */}
        {isRfid ? (
          <section className="space-y-[8px]">
            <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828]">
              Quét hàng loạt
            </h2>
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                onNavigate(P1_ROUTE_PATHS.SCANNER);
              }}
              className="w-full h-[48px] rounded-[14px] bg-[#00A63E] hover:bg-[#008236] active:bg-[#016630] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] shadow-sm transition-colors cursor-pointer"
            >
              <ScanLine size={20} strokeWidth={2} />
              <span>Quét chung (Global Scan)</span>
            </button>
            <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
              Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
            </p>
          </section>
        ) : (
          <section className="space-y-[8px]">
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                onNavigate(P1_ROUTE_PATHS.SKU_PICKER);
              }}
              className="w-full h-[44px] rounded-[10px] bg-[#00A63E] hover:bg-[#008236] active:bg-[#016630] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] shadow-sm transition-colors cursor-pointer"
            >
              <Plus size={20} />
              <span>Thêm SKU</span>
            </button>
          </section>
        )}

        {/* Goods Body */}
        {isRfid ? (
          <section className="space-y-[10px]">
            <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828]">
              Danh sách EPC đã quét
            </h2>

            {/* P1-F01 D: Always render result tabs even when counts are 0 (192:1009 / 192:1064) */}
            <div className="bg-white border border-[#E5E7EB] rounded-[14px] overflow-hidden">
              <TransferEpcResultTabs
                activeTab={activeTab}
                onTabChange={setActiveTab}
                validCount={grouped?.validGroups.length ?? 0}
                invalidCount={grouped?.invalidGroups.length ?? 0}
              />

              <div className="p-[14px] space-y-[12px] bg-[#F9FAFB]/60">
                {activeTab === 'VALID' ? (
                  grouped && grouped.validGroups.length > 0 ? (
                    (() => {
                      const presented = processSkuListPresentation({
                        items: grouped.validGroups,
                        descriptor: {
                          getId: (g) => g.skuKey,
                          getSkuCode: (g) => g.skuCode,
                          getProductName: (g) => g.skuName,
                          getValidCount: (g) => g.validCount,
                          getInvalidCount: (g) => g.invalidCount,
                        },
                        searchQuery: skuPresentation.searchQuery,
                        sortKey: skuPresentation.sortKey,
                        filters: skuPresentation.filters,
                      });
                      return (
                        <>
                          <SkuListSearchFilterBar
                            value={skuPresentation.searchQuery}
                            onChange={skuPresentation.setSearchQuery}
                            totalCount={presented.totalCount}
                            visibleCount={presented.visibleCount}
                            activeSortFilterCount={
                              skuPresentation.activeSortFilterCount
                            }
                            activeSortKey={skuPresentation.sortKey}
                            onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                            onResetSortFilter={skuPresentation.resetSortAndFilters}
                          />
                          {presented.visibleItems.length === 0 ? (
                            <EpcSearchEmptyState
                              onClearSearch={() => {
                                skuPresentation.clearSearch();
                                skuPresentation.resetSortAndFilters();
                              }}
                            />
                          ) : (
                            presented.visibleItems.map((group) => (
                              <GroupedEpcResultCard
                                key={group.skuKey}
                                group={group}
                                variant="VALID"
                                sourceNodeId="2468:3"
                                onClick={() => {
                                  openEpcDetail({
                                    mode: 'VALID',
                                    skuKey: group.skuKey,
                                    origin: 'EDITOR',
                                  });
                                  onNavigate(P1_ROUTE_PATHS.EPC_DETAIL);
                                }}
                              />
                            ))
                          )}
                        </>
                      );
                    })()
                  ) : isEmpty ? (
                    <div
                      data-source-node-id="192:1009"
                      className="py-[28px] px-[12px] text-center"
                    >
                      <p className="text-[15px] font-semibold text-[#101828]">
                        Chưa có EPC nào
                      </p>
                      <p className="mt-[4px] text-[13px] text-[#6A7282]">
                        Nhấn "Quét chung" để bắt đầu bạn nha!
                      </p>
                    </div>
                  ) : (
                    <div className="py-[24px] text-center text-[13px] text-[#6A7282]">
                      Chưa có SKU nào hợp lệ hoàn toàn. Vui lòng kiểm tra tab{' '}
                      <strong>Không hợp lệ</strong>.
                    </div>
                  )
                ) : grouped && grouped.invalidGroups.length > 0 ? (
                  (() => {
                    const presented = processSkuListPresentation({
                      items: grouped.invalidGroups,
                      descriptor: {
                        getId: (g) => g.skuKey,
                        getSkuCode: (g) => g.skuCode,
                        getProductName: (g) => g.skuName,
                        getValidCount: (g) => g.validCount,
                        getInvalidCount: (g) => g.invalidCount,
                      },
                      searchQuery: skuPresentation.searchQuery,
                      sortKey: skuPresentation.sortKey,
                      filters: skuPresentation.filters,
                    });
                    return (
                      <>
                        {/* P1-F01 G: Source warning banner above invalid cards, hidden when 0 invalid */}
                        <div
                          data-source-node-id="2468:118"
                          className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] font-medium text-[#C10007]"
                        >
                          <AlertTriangle
                            size={18}
                            className="text-[#E7000B] shrink-0 mt-[1px]"
                          />
                          <span>
                            Phải xử lý tất cả EPC 'Không hợp lệ' trước khi Hoàn thành
                          </span>
                        </div>

                        <SkuListSearchFilterBar
                          value={skuPresentation.searchQuery}
                          onChange={skuPresentation.setSearchQuery}
                          totalCount={presented.totalCount}
                          visibleCount={presented.visibleCount}
                          activeSortFilterCount={
                            skuPresentation.activeSortFilterCount
                          }
                          activeSortKey={skuPresentation.sortKey}
                          onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                          onResetSortFilter={skuPresentation.resetSortAndFilters}
                        />

                        {presented.visibleItems.length === 0 ? (
                          <EpcSearchEmptyState
                            onClearSearch={() => {
                              skuPresentation.clearSearch();
                              skuPresentation.resetSortAndFilters();
                            }}
                          />
                        ) : (
                          presented.visibleItems.map((group) => (
                            <GroupedEpcResultCard
                              key={group.skuKey}
                              group={group}
                              variant="INVALID_OR_MIXED"
                              sourceNodeId="2468:118"
                              onClick={() => {
                                openEpcDetail({
                                  mode: 'INVALID',
                                  skuKey: group.skuKey,
                                  origin: 'EDITOR',
                                });
                                onNavigate(P1_ROUTE_PATHS.EPC_DETAIL);
                              }}
                            />
                          ))
                        )}
                      </>
                    );
                  })()
                ) : (
                  <div
                    data-source-node-id="192:1064"
                    className="py-[28px] text-center"
                  >
                    <CheckCircle2
                      size={28}
                      className="text-[#008236] mx-auto mb-[8px]"
                    />
                    <p className="text-[14px] font-medium text-[#008236]">
                      Không có EPC lỗi
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="space-y-[10px]">
            <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828]">
              Danh sách sản phẩm ({workingDraft.nonRfidLines.length})
            </h2>

            {isEmpty ? (
              <div
                data-source-node-id="192:831"
                className="bg-white border border-dashed border-[#D1D5DC] rounded-[14px] py-[32px] px-[20px] text-center"
              >
                <div className="w-[46px] h-[46px] rounded-full bg-[#F0FDF4] text-[#00A63E] flex items-center justify-center mx-auto mb-[10px]">
                  <Package size={22} />
                </div>
                <p className="text-[15px] font-semibold text-[#101828]">
                  Chưa có sản phẩm nào
                </p>
                <p className="mt-[4px] text-[13px] text-[#6A7282]">
                  Nhấn "Thêm SKU" để thêm sản phẩm bạn nha!
                </p>
              </div>
            ) : (
              (() => {
                const presentedNonRfid = processSkuListPresentation({
                  items: workingDraft.nonRfidLines,
                  descriptor: {
                    getId: (line) => line.skuId,
                    getSkuCode: (line) => line.skuCode,
                    getProductName: (line) => line.skuName,
                    getActualCount: (line) => line.requestedQuantity,
                    getHasConflict: (line) =>
                      line.requestedQuantity >
                      getAvailableStockForSku(
                        dataset,
                        workingDraft.sourceWarehouseId,
                        line.skuId
                      ),
                  },
                  searchQuery: skuPresentation.searchQuery,
                  sortKey: skuPresentation.sortKey,
                  filters: skuPresentation.filters,
                });
                return (
                  <div className="space-y-[10px]">
                    <SkuListSearchFilterBar
                      value={skuPresentation.searchQuery}
                      onChange={skuPresentation.setSearchQuery}
                      totalCount={presentedNonRfid.totalCount}
                      visibleCount={presentedNonRfid.visibleCount}
                      activeSortFilterCount={skuPresentation.activeSortFilterCount}
                      activeSortKey={skuPresentation.sortKey}
                      onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                      onResetSortFilter={skuPresentation.resetSortAndFilters}
                    />
                    {presentedNonRfid.visibleItems.length === 0 ? (
                      <EpcSearchEmptyState
                        onClearSearch={() => {
                          skuPresentation.clearSearch();
                          skuPresentation.resetSortAndFilters();
                        }}
                      />
                    ) : (
                      presentedNonRfid.visibleItems.map((line) => {
                        const liveStock = getAvailableStockForSku(
                          dataset,
                          workingDraft.sourceWarehouseId,
                          line.skuId
                        );
                        const stockExceeded = line.requestedQuantity > liveStock;

                        return (
                          <div
                            key={line.skuId}
                            className={`bg-white border rounded-[12px] p-[14px] ${
                              stockExceeded
                                ? 'border-[#FFC9C9] bg-[#FEF2F2]/40'
                                : 'border-[#E5E7EB]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-[10px]">
                              <div className="min-w-0 flex-1">
                                <p className="text-[15px] font-semibold text-[#101828] break-words">
                                  {line.skuCode}
                                </p>
                                <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                                  {line.skuName}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeNonRfidLine(line.skuId)}
                                aria-label={`Xóa ${line.skuCode}`}
                                className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                              >
                                <Trash2 size={18} />
                              </button>
                            </div>

                            <div className="mt-[10px] pt-[10px] border-t border-[#F3F4F6] flex items-center justify-between text-[13px]">
                              <span className="text-[#4A5565]">
                                Số lượng:{' '}
                                <strong className="text-[#101828] tabular-nums">
                                  {line.requestedQuantity} sản phẩm
                                </strong>
                              </span>
                              <span
                                className={
                                  stockExceeded
                                    ? 'text-[12px] font-medium text-[#C10007]'
                                    : 'text-[12px] text-[#6A7282] tabular-nums'
                                }
                              >
                                Tồn: {liveStock}
                                {stockExceeded ? ' (Không đủ tồn)' : ''}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()
            )}
          </section>
        )}
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 & R2.5 Global Floating Action Menu */}
      <TransferActionFooter
        isEmpty={isEmpty}
        canComplete={eligibility.eligible}
        hasInvalidEpcs={hasInvalidEpcs}
        onSaveDraft={handleSaveDraft}
        onComplete={() => {
          setActionError(null);
          setConfirmCompleteOpen(true);
        }}
        canCancelDraft={isEditingExistingDraft}
        onCancelDraft={handleOpenCancelDraftDialog}
        updatedGeometry={isRfid}
        isBusy={isMutating}
        hidden={
          confirmCompleteOpen ||
          confirmCancelDraftOpen ||
          unsavedBackOpen ||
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

      <SkuSortFilterSheet
        open={skuFilterSheetOpen}
        onClose={() => setSkuFilterSheetOpen(false)}
        sortOptions={
          isRfid
            ? [
                { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
                { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
                { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
                { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
                { key: 'VALID_DESC', label: SKU_SORT_LABELS.VALID_DESC },
                { key: 'INVALID_DESC', label: SKU_SORT_LABELS.INVALID_DESC },
              ]
            : [
                { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
                { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
                { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
                { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
                { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
              ]
        }
        availableFilterTags={
          isRfid
            ? activeTab === 'INVALID'
              ? (['HAS_INVALID'] as SkuFilterTag[])
              : []
            : (['HAS_CONFLICT'] as SkuFilterTag[])
        }
        appliedSortKey={skuPresentation.sortKey}
        appliedFilters={skuPresentation.filters}
        onApply={skuPresentation.applySortAndFilters}
      />

      <DraftCancellationConfirmationDialog
        open={confirmCancelDraftOpen}
        documentCode={workingDraft.documentCode ?? ''}
        documentLabel="phiếu chuyển hàng"
        impactDescription="Phiếu chuyển tạm sẽ được đóng băng. Không trừ tồn kho, không chuyển trạng thái EPC sang Đang vận chuyển và không tạo phiếu nhận tại kho đích."
        onCancel={() => setConfirmCancelDraftOpen(false)}
        onConfirm={handleConfirmCancelDraft}
        isSubmitting={isMutating}
      />

      {/* Completion Confirmation Dialog (P1-F08 F: 192:324 RFID / 192:346 Non-RFID) */}
      <TransferConfirmationDialog
        open={confirmCompleteOpen}
        title="Hoàn thành phiếu chuyển?"
        sourceNodeId={isRfid ? '192:324' : '192:346'}
        description={
          <div className="space-y-[4px] text-[14px] leading-[22px] text-[#4A5565]">
            <p>
              Kho đi: <strong className="text-[#101828]">{sourceWarehouseName}</strong>
            </p>
            <p>
              Kho đến: <strong className="text-[#101828]">{destWarehouseName}</strong>
            </p>
            {isRfid ? (
              <p>
                RFID hợp lệ:{' '}
                <strong className="text-[#101828] tabular-nums">
                  {totals.totalSkuCount} SKU ({totals.totalValidEpcCount} EPC)
                </strong>
              </p>
            ) : (
              <p>
                Không-RFID:{' '}
                <strong className="text-[#101828] tabular-nums">
                  {totals.totalSkuCount} SKU ({totals.totalNonRfidQuantity} sản phẩm)
                </strong>
              </p>
            )}
          </div>
        }
        confirmLabel="Xác nhận"
        cancelLabel="Hủy"
        confirmTone="dark"
        buttonLayout="stacked"
        onCancel={() => setConfirmCompleteOpen(false)}
        onConfirm={handleConfirmComplete}
      />

      {/* Unsaved Draft Back Guard Dialog (P1-F09) */}
      <TransferConfirmationDialog
        open={unsavedBackOpen}
        title="Lưu thay đổi?"
        description="Phiếu chuyển hàng hiện có thay đổi chưa được lưu. Bạn muốn lưu tạm trước khi thoát hay bỏ qua các thay đổi này?"
        confirmLabel="Lưu tạm"
        cancelLabel="Ở lại"
        confirmTone="dark"
        buttonLayout="stacked"
        secondaryActionLabel="Bỏ qua & Thoát"
        onSecondaryAction={() => {
          setUnsavedBackOpen(false);
          discardWorkingDraft();
          onNavigate(P1_ROUTE_PATHS.LIST);
        }}
        onCancel={() => setUnsavedBackOpen(false)}
        onConfirm={() => {
          setUnsavedBackOpen(false);
          handleSaveDraft();
        }}
      />
    </MobileAppShell>
  );
};
