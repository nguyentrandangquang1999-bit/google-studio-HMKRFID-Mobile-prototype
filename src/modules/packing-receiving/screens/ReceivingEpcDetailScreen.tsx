/**
 * Phase 06 & Phase 07 R2.0 — P10: Danh sách EPC (SKU-Scoped EPC Detail & Error Resolution)
 * Covers Figma V2 Nodes: 1710:1029, 1710:1152, 1710:1198, 1710:1270, 1710:1425, 1710:1670, 1710:2223.
 *
 * Enforces:
 * - Persisted context UI state (`activeTab`, `searchQuery`, `strictEditSnapshot`) across
 *   contextual P4 Radar round-trips (FINAL-F05).
 * - Uses `buildCommittedReceiptLineViews` on completed read-only receipts (`1710:2223`).
 * - Differentiates NEW_GOODS RFID over-receipt warning vs RETURN_RETAGGING excess block.
 * - "Tìm EPC" opens P4 Radar contextually in read-only mode and returns intact to this screen.
 */

import {
  AlertTriangle,
  CheckCircle2,
  Radar,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  isPackingListDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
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
    activeReceiptLineId,
    unassignEpcCandidate,
    resolveInvalidObservation,
    restoreWorkingReceiptSnapshot,
    epcDetailStrictEditMode,
    setEpcDetailStrictEditMode,
    epcDetailUiState,
    setEpcDetailUiState,
  } = usePackingReceiving();

  const { openContextualRadar } = useEpcRadar();

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;

  // Capture initial strict-edit snapshot once per line editing session (preserved across Radar round-trip)
  useEffect(() => {
    if (!workingReceipt || isCompleted || !activeReceiptLineId) return;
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
  }, [activeReceiptLineId, isCompleted, setEpcDetailUiState, workingReceipt]);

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

  const line = useMemo(
    () =>
      workingReceipt?.receiptLines.find(
        (l) => l.packingListLineId === activeReceiptLineId
      ) ?? null,
    [workingReceipt, activeReceiptLineId]
  );

  const committedLine = useMemo(() => {
    if (!workingReceipt || !isCompleted) return null;
    const views = buildCommittedReceiptLineViews(workingReceipt, plSummary);
    return views.find((cl) => cl.packingListLineId === activeReceiptLineId) ?? null;
  }, [workingReceipt, isCompleted, plSummary, activeReceiptLineId]);

  const staleMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!workingReceipt || isCompleted) return map;
    const report = revalidateDraftAgainstLiveDataset(
      dataset,
      workingReceipt,
      activeWarehouse.id
    );
    for (const c of report.staleConflicts) {
      map.set(c.candidateId, c.reason);
    }
    return map;
  }, [dataset, workingReceipt, activeWarehouse.id, isCompleted]);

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

  const activeTab = epcDetailUiState.activeTab;
  const searchQuery = epcDetailUiState.searchQuery;
  const setActiveTab = (tab: 'VALID' | 'INVALID') =>
    setEpcDetailUiState((prev) => ({ ...prev, activeTab: tab }));
  const setSearchQuery = (q: string) =>
    setEpcDetailUiState((prev) => ({ ...prev, searchQuery: q }));

  const plType = sourcePl?.packingListType ?? 'NEW_GOODS';
  const skuCode = committedLine?.skuCode ?? line!.skuCode;
  const productName = committedLine?.productName ?? line!.productName;
  const plTotals = plSummary?.lineTotalsById.get(activeReceiptLineId ?? '');
  const expectedQty =
    committedLine?.expectedQuantity ?? plTotals?.expectedQuantity ?? 0;
  const receivedQty =
    committedLine?.resultingCumulativeReceived ??
    plTotals?.receivedQuantity ??
    0;
  const remainingQty =
    committedLine?.remainingQuantity ?? plTotals?.remainingQuantity ?? 0;

  const allValidItems = isCompleted
    ? (committedLine?.committedEpcs ?? []).map((e) => ({
        id: e.epcId,
        code: e.canonicalEpcCode,
        batchCode: e.sourceBatchCode,
        staleReason: undefined as string | undefined,
      }))
    : (line?.pendingAcceptedEpcs ?? []).map((c) => ({
        id: c.candidateId,
        code: c.canonicalEpcCode,
        batchCode: c.sourceBatchCode,
        staleReason: staleMap.get(c.candidateId),
      }));

  const unresolvedInvalids = isCompleted
    ? []
    : (line?.pendingInvalidObservations ?? []).filter((o) => !o.resolved);
  const hadAnyInvalidEver =
    !isCompleted && (line?.pendingInvalidObservations.length ?? 0) > 0;

  const normSearch = searchQuery.trim().toUpperCase();
  const visibleValidItems = normSearch
    ? allValidItems.filter((item) =>
        item.code.toUpperCase().includes(normSearch)
      )
    : allValidItems;
  const visibleInvalids = normSearch
    ? unresolvedInvalids.filter(
        (obs) =>
          obs.canonicalEpcCode.toUpperCase().includes(normSearch) ||
          obs.reason.toUpperCase().includes(normSearch)
      )
    : unresolvedInvalids;

  const hasRfidExcess = !isCompleted && allValidItems.length > remainingQty;
  const isUnscanned =
    !isCompleted &&
    allValidItems.length === 0 &&
    unresolvedInvalids.length === 0;

  const handleOpenRadarForEpc = (epcCode: string) => {
    openContextualRadar(epcCode, P10_ROUTE_PATHS.EPC_DETAIL);
    onNavigate(P4_ROUTE_PATHS.SETUP);
  };

  const handleDiscardStrictEdits = () => {
    if (epcDetailUiState.strictEditSnapshot) {
      restoreWorkingReceiptSnapshot(epcDetailUiState.strictEditSnapshot);
    }
    setEpcDetailUiState((prev) => ({ ...prev, strictEditSnapshot: null }));
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const sourceNodeId = isCompleted ? '1710:2223' : '1710:1029';

  return (
    <MobileAppShell screenId="P10-EPC-DETAIL" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Danh sách EPC"
        onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        backAriaLabel="Quay lại Chi tiết Phiếu Nhập"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[108px] space-y-[14px]">
        {/* Light-blue Selected SKU Context Panel */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] p-[14px] space-y-[8px]">
          <div>
            <p className="text-[15px] font-semibold text-[#101828]">{skuCode}</p>
            <p className="text-[13px] text-[#364153] truncate">{productName}</p>
          </div>
          <div className="grid grid-cols-3 gap-[8px] pt-[6px] border-t border-[#BEDBFF]/80 text-[12px] text-center">
            <div>
              <span className="text-[#1447E6] block">Dự kiến</span>
              <span className="font-bold text-[#101828]">{expectedQty}</span>
            </div>
            <div>
              <span className="text-[#1447E6] block">Đã nhận</span>
              <span className="font-bold text-[#008236]">{receivedQty}</span>
            </div>
            <div>
              <span className="text-[#1447E6] block">Còn lại</span>
              <span className="font-bold text-[#1447E6]">{remainingQty}</span>
            </div>
          </div>
        </section>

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

        {/* Tabs: Quét hợp lệ & Quét không hợp lệ */}
        {!isCompleted ? (
          <div className="grid grid-cols-2 gap-[8px]">
            <button
              type="button"
              onClick={() => setActiveTab('VALID')}
              className={`min-h-[38px] px-[8px] rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer truncate ${
                activeTab === 'VALID'
                  ? 'bg-[#00A63E] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
              }`}
            >
              Quét hợp lệ ({allValidItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('INVALID')}
              className={`min-h-[38px] px-[8px] rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer truncate ${
                activeTab === 'INVALID'
                  ? 'bg-[#E7000B] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
              }`}
            >
              Quét không hợp lệ ({unresolvedInvalids.length})
            </button>
          </div>
        ) : (
          <div className="rounded-[8px] bg-[#F0FDF4] border border-[#B9F8CF] px-[12px] py-[8px] text-[12px] font-semibold text-[#008236]">
            EPC đã gán vào SKU ({allValidItems.length} EPC — Chỉ xem)
          </div>
        )}

        {/* Search EPC */}
        <div className="relative">
          <Search
            size={15}
            className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm EPC..."
            className="w-full min-h-[38px] pl-[32px] pr-[28px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa tìm kiếm EPC"
              className="absolute right-[8px] top-1/2 -translate-y-1/2 text-[#6A7282] p-[2px] cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* VALID EPC LIST */}
        {(isCompleted || activeTab === 'VALID') && (
          <div className="space-y-[10px]">
            {visibleValidItems.length === 0 ? (
              <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
                {allValidItems.length === 0
                  ? 'Chưa có EPC hợp lệ nào cho SKU này.'
                  : 'Không tìm thấy EPC phù hợp với từ khóa.'}
              </div>
            ) : (
              visibleValidItems.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-[10px] border bg-white p-[12px] space-y-[8px] ${
                    item.staleReason ? 'border-[#FFC9C9]' : 'border-[#B9F8CF]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#101828] break-all">
                        {item.code}
                      </p>
                      <p className="text-[11px] text-[#4A5565]">
                        Nguồn lô: {item.batchCode}
                      </p>
                      {item.staleReason && (
                        <p className="mt-[3px] text-[11px] font-medium text-[#E7000B]">
                          Xung đột hiện tại: {item.staleReason}
                        </p>
                      )}
                    </div>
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
                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={() =>
                          unassignEpcCandidate(line!.packingListLineId, item.id)
                        }
                        className="flex-1 min-h-[34px] px-[10px] rounded-[8px] border border-[#FFC9C9] bg-white hover:bg-[#FEF2F2] text-[#E7000B] text-[12px] font-semibold cursor-pointer"
                      >
                        Hủy gán
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* INVALID EPC LIST */}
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
                    ? '✓ Đã xử lý hết EPC không hợp lệ'
                    : 'Không có EPC không hợp lệ'}
                </p>
              </div>
            ) : visibleInvalids.length === 0 ? (
              <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[18px] text-center text-[13px] text-[#6A7282]">
                Không tìm thấy EPC lỗi phù hợp.
              </div>
            ) : (
              visibleInvalids.map((obs) => (
                <div
                  key={obs.observationId}
                  className="rounded-[10px] border border-[#FFC9C9] bg-white p-[12px] space-y-[8px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#101828] break-all">
                        {obs.canonicalEpcCode}
                      </p>
                      <p className="mt-[2px] text-[12px] font-medium text-[#E7000B]">
                        Lý do: {obs.reason}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        resolveInvalidObservation(
                          line!.packingListLineId,
                          obs.observationId
                        )
                      }
                      aria-label={`Xóa EPC lỗi ${obs.canonicalEpcCode}`}
                      className="p-[6px] rounded-[8px] border border-[#FFC9C9] text-[#E7000B] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenRadarForEpc(obs.canonicalEpcCode)}
                    className="w-full min-h-[34px] px-[10px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] hover:bg-[#DBEAFE] text-[#1447E6] text-[12px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer"
                  >
                    <Radar size={14} />
                    <span>Tìm EPC</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Optional Footer Mode Toggle */}
        {!isCompleted && !isUnscanned && (
          <div className="pt-[6px]">
            <label className="flex items-center gap-[8px] text-[11px] text-[#6A7282] cursor-pointer">
              <input
                type="checkbox"
                checked={epcDetailStrictEditMode}
                onChange={(e) => setEpcDetailStrictEditMode(e.target.checked)}
              />
              <span>Chế độ xác nhận lưu thủ công (Lưu kết quả / Hủy)</span>
            </label>
          </div>
        )}
      </main>

      {/* Sticky Footer */}
      <footer className="sticky bottom-0 left-0 right-0 bg-white border-t border-[#E5E7EB] p-[12px] px-[16px]">
        {isCompleted || isUnscanned ? (
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
            className="w-full min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#101828] cursor-pointer"
          >
            Quay lại
          </button>
        ) : epcDetailStrictEditMode ? (
          <div className="grid grid-cols-2 gap-[10px]">
            <button
              type="button"
              onClick={handleDiscardStrictEdits}
              className="min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                setEpcDetailUiState((prev) => ({
                  ...prev,
                  strictEditSnapshot: null,
                }));
                onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
              }}
              className="min-h-[42px] rounded-[8px] bg-[#030213] hover:bg-[#1E1E2E] text-[14px] font-semibold text-white cursor-pointer"
            >
              Lưu kết quả
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setEpcDetailUiState((prev) => ({
                ...prev,
                strictEditSnapshot: null,
              }));
              onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
            }}
            className="w-full min-h-[42px] rounded-[8px] bg-[#030213] hover:bg-[#1E1E2E] text-[14px] font-semibold text-white cursor-pointer"
          >
            Lưu &amp; Tiếp tục
          </button>
        )}
      </footer>
    </MobileAppShell>
  );
};
