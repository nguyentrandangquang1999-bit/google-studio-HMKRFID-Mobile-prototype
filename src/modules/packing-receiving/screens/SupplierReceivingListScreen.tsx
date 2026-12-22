/**
 * Phase 06 — P10: M1-F4 Danh sách Nhập hàng (Supplier Receiving Documents)
 * Figma V2 Nodes: 1710:304, 1710:2043, 1710:3006, 1710:3184, 1710:3313.
 * - Strictly displays PACKING_LIST_RECEIPT records only (never mixes P2 transfer receipts).
 * - Supports optional PL scope when entered from Packing List Detail ("Xem DS Nhập").
 * - Blue circular FAB triggers new receipt flow.
 */

import { ClipboardList } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  ActiveEpcLookupBanner,
  EpcLookupEmptyStateCard,
  SingleEpcLookupScannerModal,
  useDocumentEpcLookup,
} from '../../../components/shared/DocumentEpcLookupControls';
import { UnsavedWorkflowRecoveryBanner } from '../../../components/shared/DraftRecoveryControls';
import {
  GlobalListFilterBar,
  GlobalListStatusTag,
} from '../../../components/shared/GlobalListFilterBar';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { P10CreateReceiptSpeedDialFab } from '../components/P10CreateReceiptSpeedDialFab';
import { P10DocumentListCard } from '../components/P10DocumentListCard';
import {
  SupplierReceivingStatusBadge,
  SupplierReceivingTypeBadge,
} from '../components/PackingReceivingBadges';
import {
  ReceivingListFilterSheet,
  ReceivingToastBanner,
  ReceivingTypeDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  computeWorkingReceiptValue,
  DEFAULT_RECEIVING_LIST_FILTERS,
  filterSupplierReceivingDocuments,
  formatIsoDateShort,
  formatVndCurrency,
  getWorkingReceiptTotalUnits,
  ReceivingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const SupplierReceivingListScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const {
    dataset,
    packingLists,
    receivingDocuments,
    scopedReceivingPlId,
    setScopedReceivingPlId,
    setSelectPlBackOrigin,
    openExistingReceipt,
    openNewReceiptFromPackingList,
    toast,
    dismissToast,
    unsavedNewRecoveries,
    resumeUnsavedNewRecovery,
    discardUnsavedNewRecovery,
  } = usePackingReceiving();

  const [filters, setFilters] = useState<ReceivingListFilters>(
    DEFAULT_RECEIVING_LIST_FILTERS
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [scopedTypeDialogOpen, setScopedTypeDialogOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P10_RECEIVING_DOCUMENT',
    activeWarehouseId: activeWarehouse.id,
  });

  const scopedPl = useMemo(() => {
    if (!scopedReceivingPlId) return null;
    return (
      packingLists.find(
        (pl) =>
          pl.id === scopedReceivingPlId && pl.warehouseId === activeWarehouse.id
      ) ?? null
    );
  }, [packingLists, scopedReceivingPlId, activeWarehouse.id]);

  const scopedPlSummary = useMemo(
    () =>
      scopedPl ? computePackingListSummary(scopedPl, receivingDocuments) : null,
    [scopedPl, receivingDocuments]
  );

  const allWarehouseReceipts = useMemo(
    () =>
      receivingDocuments.filter(
        (r) =>
          r.warehouseId === activeWarehouse.id &&
          (!scopedPl || r.packingListId === scopedPl.id)
      ),
    [receivingDocuments, activeWarehouse.id, scopedPl]
  );

  const epcScopedReceivingDocuments = useMemo(() => {
    if (!epcLookup.activeLookup) return receivingDocuments;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return receivingDocuments.filter((r) => matchedSet.has(r.id));
  }, [receivingDocuments, epcLookup.activeLookup]);

  const warehouseReceipts = useMemo(
    () =>
      epcScopedReceivingDocuments.filter(
        (r) =>
          r.warehouseId === activeWarehouse.id &&
          (!scopedPl || r.packingListId === scopedPl.id)
      ),
    [epcScopedReceivingDocuments, activeWarehouse.id, scopedPl]
  );

  const counts = useMemo(() => {
    const draft = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.DRAFT
    ).length;
    const completed = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.COMPLETED
    ).length;
    const cancelled = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.CANCELLED
    ).length;
    return { all: warehouseReceipts.length, draft, completed, cancelled };
  }, [warehouseReceipts]);

  const suppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allWarehouseReceipts) {
      map.set(r.supplierId, r.supplierName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [allWarehouseReceipts]);

  const visibleReceipts = useMemo(
    () =>
      filterSupplierReceivingDocuments(
        epcScopedReceivingDocuments,
        activeWarehouse.id,
        filters,
        scopedPl?.id ?? null
      ),
    [epcScopedReceivingDocuments, activeWarehouse.id, filters, scopedPl?.id]
  );

  const activeFilterCount =
    (filters.receivingType !== 'ALL' ? 1 : 0) +
    (filters.supplierId ? 1 : 0) +
    (filters.dateFrom || filters.dateTo ? 1 : 0);
  const hasActiveFilterSheet = activeFilterCount > 0;

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: `Tất cả (${counts.all})` },
    {
      id: SupplierReceivingStatus.DRAFT,
      label: `Tạm (${counts.draft})`,
    },
    {
      id: SupplierReceivingStatus.COMPLETED,
      label: `Hoàn thành (${counts.completed})`,
    },
    {
      id: SupplierReceivingStatus.CANCELLED,
      label: `Đã hủy (${counts.cancelled})`,
      tone: 'danger',
    },
  ];

  const handleBack = () => {
    if (scopedPl) {
      setScopedReceivingPlId(null);
      onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
      return;
    }
    onBack();
  };

  const handleOpenReceipt = (receiptId: string) => {
    const opened = openExistingReceipt(receiptId, 'RECEIVING_LIST');
    if (opened) {
      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
    }
  };

  const handleFabCreate = () => {
    if (scopedPl && scopedPlSummary?.isEligibleForReceipt) {
      setScopedTypeDialogOpen(true);
      return;
    }
    setSelectPlBackOrigin('RECEIVING_LIST');
    onNavigate(P10_ROUTE_PATHS.SELECT_PACKING_LIST);
  };

  const handleCreateFromScopedPl = (type: SupplierReceivingType) => {
    if (!scopedPl) return;
    setScopedTypeDialogOpen(false);
    openNewReceiptFromPackingList(scopedPl, type, 'RECEIVING_LIST');
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const handleRevealAllMatchedReceipts = () => {
    setFilters(DEFAULT_RECEIVING_LIST_FILTERS);
    if (scopedPl) {
      setScopedReceivingPlId(null);
    }
  };

  return (
    <MobileAppShell screenId="P10-RECEIVING-LIST" sourceNodeId="1710:304">
      <AppHeader
        title="Danh sách Nhập hàng"
        onBack={handleBack}
        backAriaLabel={
          scopedPl
            ? `Quay lại Chi tiết ${scopedPl.documentCode}`
            : 'Quay lại menu Nhập hàng'
        }
        sourceReference="1710:304"
      />

      <ReceivingToastBanner toast={toast} onDismiss={dismissToast} />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col relative pb-[92px]">
        {/* Optional PL Scope Bar */}
        {scopedPl && (
          <div className="bg-[#EFF6FF] border-b border-[#BEDBFF] px-[16px] py-[8px] flex items-center justify-between gap-[8px]">
            <span className="text-[12px] font-medium text-[#1447E6] truncate">
              Đang lọc theo Packing List: <strong>{scopedPl.documentCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => setScopedReceivingPlId(null)}
              className="text-[12px] font-semibold text-[#1447E6] underline shrink-0 cursor-pointer"
            >
              Xem tất cả
            </button>
          </div>
        )}

        {/* Visual Anchor — Global Search, EPC Lookup, Filter & Status Filter Tags */}
        <GlobalListFilterBar
          searchQuery={filters.searchQuery}
          onSearchChange={(val) =>
            setFilters((p) => ({ ...p, searchQuery: val }))
          }
          searchPlaceholder="Tìm mã PN, mã PL, nhà cung cấp..."
          searchAriaLabel="Tìm mã PN, mã PL, nhà cung cấp"
          onOpenEpcLookup={epcLookup.openScanner}
          hasActiveEpcLookup={epcLookup.isLookupActive}
          epcLookupBanner={
            <ActiveEpcLookupBanner
              lookupResult={epcLookup.activeLookup}
              visibleMatchCount={visibleReceipts.length}
              totalModuleMatchCount={
                epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={handleRevealAllMatchedReceipts}
              onRetryLookup={epcLookup.retryLookup}
            />
          }
          onOpenFilter={() => setFilterOpen(true)}
          filterAriaLabel="Mở bộ lọc Phiếu nhập hàng"
          activeFilterCount={activeFilterCount}
          statusTags={statusTags}
          activeStatusId={filters.statusTab}
          onStatusChange={(id) =>
            setFilters((p) => ({
              ...p,
              statusTab: id as ReceivingListFilters['statusTab'],
            }))
          }
          statusAriaLabel="Lọc theo trạng thái phiếu nhập"
        />

        {/* Receiving Documents List */}
        <div className="flex-1 p-[16px] space-y-[12px]">
          {/* Phase 07 R2.6 (AC-29): Unsaved New Receipt Recovery Discovery Banner */}
          {unsavedNewRecoveries.map((cp) => (
            <UnsavedWorkflowRecoveryBanner
              key={cp.recoveryId}
              checkpoint={cp}
              title="Có phiếu nhập hàng chưa lưu tạm"
              onResume={() => {
                if (resumeUnsavedNewRecovery(cp.recoveryId)) {
                  onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
                }
              }}
              onDiscard={() => discardUnsavedNewRecovery(cp.recoveryId)}
            />
          ))}

          {epcLookup.activeLookup && visibleReceipts.length === 0 ? (
            <EpcLookupEmptyStateCard
              lookupResult={epcLookup.activeLookup}
              totalModuleMatchCount={
                epcLookup.activeLookup.matchedDocumentIds.length
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={handleRevealAllMatchedReceipts}
              onRetryLookup={epcLookup.retryLookup}
              onRescanEpc={epcLookup.openScanner}
            />
          ) : visibleReceipts.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[24px] text-center space-y-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                <ClipboardList size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                {allWarehouseReceipts.length === 0
                  ? 'Chưa có Phiếu Nhập hàng nào'
                  : 'Không tìm thấy Phiếu Nhập hàng phù hợp'}
              </p>
              <p className="text-[12px] text-[#6A7282]">
                {allWarehouseReceipts.length === 0
                  ? 'Nhấn nút + và chọn "Tạo phiếu nhập hàng" để chọn Packing List và tạo phiếu nhập mới.'
                  : 'Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc.'}
              </p>
              {(filters.searchQuery ||
                filters.statusTab !== 'ALL' ||
                hasActiveFilterSheet) && (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_RECEIVING_LIST_FILTERS)}
                  className="mt-[4px] inline-flex items-center px-[12px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] font-medium text-[#364153] cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          ) : (
            visibleReceipts.map((doc) => {
              const totalUnits = getWorkingReceiptTotalUnits(doc);
              const totalExcess =
                doc.completionEvidence?.excessLinesSummary.reduce(
                  (sum, l) => sum + l.excessDelta,
                  0
                ) ?? 0;
              const receiptVal =
                doc.completionEvidence?.totalReceiptValue ??
                doc.receiptValue ??
                computeWorkingReceiptValue(doc);

              const isCancelledDoc =
                doc.status === SupplierReceivingStatus.CANCELLED;
              const isRfidDoc = doc.receivingType === SupplierReceivingType.RFID;

              return (
                <P10DocumentListCard
                  key={doc.id}
                  cardKind="receiving-note"
                  onClick={() => handleOpenReceipt(doc.id)}
                  documentCode={doc.documentCode}
                  statusBadge={
                    <SupplierReceivingStatusBadge status={doc.status} />
                  }
                  contextRow={
                    <div className="flex items-center gap-[6px] min-w-0">
                      <SupplierReceivingTypeBadge type={doc.receivingType} />
                      <p className="text-[12px] leading-[18px] text-[#4A5565] truncate">
                        {doc.packingListCode} · {doc.supplierName}
                      </p>
                    </div>
                  }
                  leftMetaLabel={isCancelledDoc ? 'Ngày hủy' : 'Ngày tạo'}
                  leftMetaValue={formatIsoDateShort(
                    isCancelledDoc
                      ? (doc.cancelledAt ?? doc.updatedAt)
                      : doc.createdAt
                  )}
                  leftMetaValueClassName={
                    isCancelledDoc ? 'text-[#C10007]' : 'text-[#101828]'
                  }
                  rightMetaLabel="Trị giá phiếu nhập"
                  rightMetaValue={formatVndCurrency(
                    isCancelledDoc
                      ? (doc.cancellationSnapshot?.frozenData
                          .pendingReceiptValue ?? receiptVal)
                      : receiptVal
                  )}
                  quantityLabel={
                    isRfidDoc ? 'SL EPC phiên này' : 'SL SP phiên này'
                  }
                  quantityValue={
                    <>
                      {totalUnits} {isRfidDoc ? 'EPC' : 'SP'}
                      {totalExcess > 0 && (
                        <span className="ml-[4px] text-[#CA3500]">
                          (Dư: +{totalExcess})
                        </span>
                      )}
                    </>
                  }
                  extraDataAttributes={{
                    'data-receiving-doc-card': 'true',
                    'data-receiving-doc-code': doc.documentCode,
                  }}
                />
              );
            })
          )}
        </div>

        {/* Speed-Dial Floating Action Button — Tạo phiếu nhập hàng */}
        <P10CreateReceiptSpeedDialFab
          onCreateReceivingNote={handleFabCreate}
          hidden={filterOpen || scopedTypeDialogOpen || epcLookup.scannerOpen}
          sourceNodeId="1710:304"
        />
      </main>

      <ReceivingListFilterSheet
        open={filterOpen}
        filters={filters}
        suppliers={suppliers}
        onApply={setFilters}
        onReset={() => setFilters(DEFAULT_RECEIVING_LIST_FILTERS)}
        onClose={() => setFilterOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P10_RECEIVING_DOCUMENT"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />

      {scopedPl && scopedPlSummary && (
        <ReceivingTypeDialog
          open={scopedTypeDialogOpen}
          packingListCode={scopedPl.documentCode}
          hasRfidLines={scopedPlSummary.hasRfidLines}
          hasNonRfidLines={scopedPlSummary.hasNonRfidLines}
          rfidLineCount={scopedPlSummary.rfidLineCount}
          nonRfidLineCount={scopedPlSummary.nonRfidLineCount}
          onSelectType={handleCreateFromScopedPl}
          onClose={() => setScopedTypeDialogOpen(false)}
        />
      )}
    </MobileAppShell>
  );
};
