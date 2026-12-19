import { Ban, CheckCircle2, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { GroupedEpcResultCard } from '../components/GroupedEpcResultCard';
import { TransferDocumentMetadata } from '../components/TransferDocumentMetadata';
import {
  EpcResultTabKey,
  TransferEpcResultTabs,
} from '../components/TransferEpcResultTabs';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  computeTransferTotals,
  flattenRfidLines,
  formatVnd,
  groupRecordedEpcsBySku,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Read-Only Transfer Detail Screen (IN_TRANSIT / COMPLETED / CANCELLED):
 * Strictly enforces Read-Only immutability: ZERO scan, add, delete, save, complete, or cancel actions.
 */
export const TransferReadOnlyDetailScreen: React.FC<
  ModuleRouteRendererProps
> = ({ onNavigate, onBack }) => {
  const {
    dataset,
    readOnlyDocument,
    openEpcDetail,
    toastMessage,
    clearToast,
  } = useTransferWorkflow();
  const [activeTab, setActiveTab] = useState<EpcResultTabKey>('VALID');

  const isCancelled = readOnlyDocument?.status === TransferStatus.CANCELLED;

  const frozenRfidLines = useMemo(() => {
    if (!readOnlyDocument) return [];
    if (isCancelled && readOnlyDocument.cancellationSnapshot?.frozenData) {
      return readOnlyDocument.cancellationSnapshot.frozenData.rfidLines;
    }
    return readOnlyDocument.rfidLines;
  }, [readOnlyDocument, isCancelled]);

  const frozenNonRfidLines = useMemo(() => {
    if (!readOnlyDocument) return [];
    if (isCancelled && readOnlyDocument.cancellationSnapshot?.frozenData) {
      return readOnlyDocument.cancellationSnapshot.frozenData.nonRfidLines;
    }
    return readOnlyDocument.nonRfidLines;
  }, [readOnlyDocument, isCancelled]);

  const groupedRfid = useMemo(() => {
    if (
      !readOnlyDocument ||
      readOnlyDocument.goodsType !== TransferGoodsType.RFID
    ) {
      return null;
    }
    return groupRecordedEpcsBySku(flattenRfidLines(frozenRfidLines));
  }, [readOnlyDocument, frozenRfidLines]);

  if (!readOnlyDocument) {
    return (
      <MobileAppShell screenId="P1-READONLY-DETAIL-FALLBACK">
        <AppHeader
          title="Chi tiết Phiếu Chuyển"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy phiếu chuyển hàng
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isRfid = readOnlyDocument.goodsType === TransferGoodsType.RFID;
  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === readOnlyDocument.sourceWarehouseId)
      ?.name ?? readOnlyDocument.sourceWarehouseId;
  const destWarehouseName =
    dataset.warehouses.find(
      (w) => w.id === readOnlyDocument.destinationWarehouseId
    )?.name ?? readOnlyDocument.destinationWarehouseId;

  const sourceNodeId = isRfid ? '192:461' : '192:660';
  const showCancelledResultTabs =
    isCancelled && isRfid && (groupedRfid?.invalidGroups.length ?? 0) > 0;

  const totals = computeTransferTotals(readOnlyDocument, dataset.skus);
  const displayValue =
    readOnlyDocument.totalValue > 0
      ? readOnlyDocument.totalValue
      : totals.totalValue;

  return (
    <MobileAppShell
      screenId={
        isCancelled
          ? 'P1-TRANSFER-CANCELLED-READONLY'
          : isRfid
            ? 'P1-TRANSFER-READONLY-RFID'
            : 'P1-TRANSFER-READONLY-NON-RFID'
      }
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={readOnlyDocument.documentCode}
        subtitle={`${sourceWarehouseName} → ${destWarehouseName}`}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách chuyển hàng"
        sourceReference={sourceNodeId}
      />

      {toastMessage && (
        <div className="px-[16px] pt-[12px]">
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

      <main className="flex-1 px-[16px] py-[14px] pb-[104px] space-y-[16px]">
        {isCancelled && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-[12px] px-[12px] py-[10px] flex items-start gap-[8px] text-[12px] text-[#B91C1C]">
            <Ban size={16} className="shrink-0 mt-[1px]" />
            <span>
              Phiếu chuyển hàng đã bị hủy và đóng băng chỉ đọc. Không có tồn kho
              hay trạng thái EPC nào bị xuất kho.
            </span>
          </div>
        )}

        {/* Transfer Metadata Card */}
        <TransferDocumentMetadata
          status={readOnlyDocument.status}
          goodsType={readOnlyDocument.goodsType}
          createdByName={readOnlyDocument.createdByName}
          createdAt={readOnlyDocument.createdAt}
          receivedByName={readOnlyDocument.receivedByName}
          receivedAt={readOnlyDocument.receivedAt}
          cancelledByName={
            readOnlyDocument.cancelledByName ??
            readOnlyDocument.cancellationSnapshot?.cancelledByName ??
            null
          }
          cancelledAt={
            readOnlyDocument.cancelledAt ??
            readOnlyDocument.cancellationSnapshot?.cancelledAt ??
            null
          }
        />

        {/* Document Valuation Summary */}
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[14px] py-[10px] flex items-center justify-between gap-[8px]">
          <span className="text-[13px] text-[#6A7282]">Trị giá phiếu chuyển</span>
          <span className="text-[15px] font-bold text-[#155DFC] tabular-nums">
            {formatVnd(displayValue)}
          </span>
        </div>

        {/* Read-Only Goods List */}
        {isRfid ? (
          showCancelledResultTabs ? (
            <section className="bg-white border border-[#E5E7EB] rounded-[14px] overflow-hidden">
              <TransferEpcResultTabs
                activeTab={activeTab}
                onTabChange={setActiveTab}
                validCount={groupedRfid?.validGroups.length ?? 0}
                invalidCount={groupedRfid?.invalidGroups.length ?? 0}
              />
              <div className="p-[14px] space-y-[12px] bg-[#F9FAFB]/60">
                {activeTab === 'VALID' ? (
                  groupedRfid && groupedRfid.validGroups.length > 0 ? (
                    groupedRfid.validGroups.map((group) => (
                      <GroupedEpcResultCard
                        key={group.skuKey}
                        group={group}
                        variant="VALID"
                        sourceNodeId="2468:3"
                        onClick={() => {
                          openEpcDetail({
                            mode: 'VALID',
                            skuKey: group.skuKey,
                            origin: 'READONLY',
                          });
                          onNavigate(P1_ROUTE_PATHS.EPC_DETAIL);
                        }}
                      />
                    ))
                  ) : (
                    <div className="py-[20px] text-center text-[13px] text-[#6A7282]">
                      Không có EPC hợp lệ trên phiếu đã hủy.
                    </div>
                  )
                ) : (
                  groupedRfid?.invalidGroups.map((group) => (
                    <GroupedEpcResultCard
                      key={group.skuKey}
                      group={group}
                      variant="INVALID_OR_MIXED"
                      sourceNodeId="2468:118"
                      onClick={() => {
                        openEpcDetail({
                          mode: 'INVALID',
                          skuKey: group.skuKey,
                          origin: 'READONLY',
                        });
                        onNavigate(P1_ROUTE_PATHS.EPC_DETAIL);
                      }}
                    />
                  ))
                )}
              </div>
            </section>
          ) : (
            <section className="space-y-[12px]" data-visual-authority="2468:3">
              <h2 className="text-[15px] font-semibold text-[#101828] px-[2px]">
                Danh sách EPC hợp lệ ({groupedRfid?.validGroups.length ?? 0})
              </h2>

              {groupedRfid && groupedRfid.validGroups.length > 0 ? (
                groupedRfid.validGroups.map((group) => (
                  <GroupedEpcResultCard
                    key={group.skuKey}
                    group={group}
                    variant="VALID"
                    sourceNodeId="2468:3"
                    onClick={() => {
                      openEpcDetail({
                        mode: 'VALID',
                        skuKey: group.skuKey,
                        origin: 'READONLY',
                      });
                      onNavigate(P1_ROUTE_PATHS.EPC_DETAIL);
                    }}
                  />
                ))
              ) : (
                <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[20px] text-center text-[13px] text-[#6A7282]">
                  Không có dữ liệu EPC trên phiếu này.
                </div>
              )}
            </section>
          )
        ) : (
          <section className="space-y-[12px]" data-source-node-id="192:660">
            <h2 className="text-[15px] font-semibold text-[#101828] px-[2px]">
              Danh sách sản phẩm ({frozenNonRfidLines.length})
            </h2>

            {frozenNonRfidLines.length === 0 ? (
              <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[20px] text-center text-[13px] text-[#6A7282]">
                Không có sản phẩm nào trên phiếu này.
              </div>
            ) : (
              frozenNonRfidLines.map((line) => (
                <div
                  key={line.skuId}
                  className="bg-white border border-[#E5E7EB] rounded-[14px] p-[14px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0 flex-1">
                      <p className="text-[16px] font-semibold text-[#101828] break-words">
                        {line.skuCode}
                      </p>
                      <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                        {line.skuName}
                      </p>
                    </div>
                    <span className="inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#F3F4F6] text-[#364153] text-[12px] font-semibold shrink-0 tabular-nums">
                      SL: {line.requestedQuantity}
                    </span>
                  </div>
                </div>
              ))
            )}
          </section>
        )}
      </main>

      {/* Refinement #09: Read-only Return-to-List FAB (ZERO mutation actions) */}
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(
            () => onNavigate(P1_ROUTE_PATHS.LIST),
            { id: 'p1-readonly-return-to-list' }
          ),
        ]}
        ariaLabel="Điều hướng danh sách phiếu chuyển hàng"
      />
    </MobileAppShell>
  );
};
