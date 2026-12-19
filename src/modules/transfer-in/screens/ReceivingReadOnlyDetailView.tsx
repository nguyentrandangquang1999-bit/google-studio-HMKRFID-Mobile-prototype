import { CheckCircle2, ScanLine, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { AppRoutePath } from '../../../app/RouteRegistry';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  TransferDocument,
  TransferGoodsType,
} from '../../../domain/models/transfer';
import { ReceivingDetailMetadata } from '../components/ReceivingDetailMetadata';
import { ReceivingGroupedSkuCard } from '../components/ReceivingGroupedSkuCard';
import { ReceivingResultTabs } from '../components/ReceivingResultTabs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  computeReceivingSkuGroups,
  ReceivingResultTabKey,
  ReceivingSkuGroup,
} from '../services/receivingSelectors';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

export interface ReceivingReadOnlyDetailViewProps {
  transfer: TransferDocument;
  onNavigate: (target: AppRoutePath) => void;
  onBack: () => void;
}

/**
 * Completed Read-Only Detail Screen for both RFID (Node 2458:2027 — inherits Updated 29/04 SKU Cards
 * with disabled Global Scan) and Non-RFID (Node 2458:2506 — expected/actual cards with green/amber border).
 */
export const ReceivingReadOnlyDetailView: React.FC<
  ReceivingReadOnlyDetailViewProps
> = ({ transfer, onNavigate, onBack }) => {
  const { dataset, openEpcDetail, toastMessage, clearToast } =
    useReceivingWorkflow();
  const [readOnlyTab, setReadOnlyTab] =
    useState<ReceivingResultTabKey>('VALID');

  const isRfid = transfer.goodsType === TransferGoodsType.RFID;
  const sourceNodeId = isRfid ? '2458:2027' : '2458:2506';

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.sourceWarehouseId)?.name ??
    transfer.sourceWarehouseId;
  const destWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.destinationWarehouseId)
      ?.name ?? transfer.destinationWarehouseId;

  const grouped = useMemo(() => {
    if (!isRfid) return null;
    return computeReceivingSkuGroups(
      transfer.handoff?.dispatchedEpcs ?? [],
      transfer.receipt?.recordedValidEpcs ?? [],
      []
    );
  }, [isRfid, transfer.handoff?.dispatchedEpcs, transfer.receipt?.recordedValidEpcs]);

  const nonRfidCompletedLines = useMemo(() => {
    if (isRfid) return [];
    const actualBySku = new Map(
      (transfer.receipt?.nonRfidActualLines ?? []).map((a) => [a.skuId, a])
    );
    return (transfer.handoff?.dispatchedNonRfidLines ?? []).map((dispatched) => {
      const actualRec = actualBySku.get(dispatched.skuId);
      const expectedQuantity = dispatched.dispatchedQuantity;
      const actualQuantity =
        actualRec?.actualQuantity ?? dispatched.receivedQuantity;
      return {
        skuId: dispatched.skuId,
        skuCode: dispatched.skuCode,
        skuName: dispatched.skuName,
        expectedQuantity,
        actualQuantity,
        isMatch: expectedQuantity === actualQuantity,
        isShortage: actualQuantity < expectedQuantity,
      };
    });
  }, [isRfid, transfer.handoff?.dispatchedNonRfidLines, transfer.receipt?.nonRfidActualLines]);

  const handleOpenValidDetail = (group: ReceivingSkuGroup) => {
    openEpcDetail({
      transferId: transfer.id,
      skuKey: group.skuKey,
      mode:
        group.classification === 'UNSCANNED_OR_INCOMPLETE'
          ? 'EXPECTED'
          : 'VALID',
      readOnly: true,
    });
    onNavigate(P2_ROUTE_PATHS.EPC_DETAIL);
  };

  return (
    <MobileAppShell
      screenId={
        isRfid ? 'P2-RFID-READONLY-DETAIL' : 'P2-NON-RFID-READONLY-DETAIL'
      }
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={
          isRfid
            ? `Phiếu Nhận ${transfer.documentCode}`
            : `Phiếu nhận ${transfer.documentCode}`
        }
        subtitle={`${sourceWarehouseName} → ${destWarehouseName}`}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách phiếu nhận"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] pb-[104px]">
        {toastMessage && (
          <div
            role="status"
            data-p2-post-complete-banner="true"
            className="mx-[16px] mt-[14px] rounded-[12px] bg-[#ECFDF5] border border-[#A7F3D0] px-[12px] py-[10px] flex items-center justify-between gap-[8px]"
          >
            <div className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2 size={16} className="text-[#008236] shrink-0" />
              <p className="text-[13px] font-medium text-[#065F46] break-words">
                {toastMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Đóng thông báo"
              className="text-[#065F46] hover:text-[#064E3B] shrink-0 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        )}

        <ReceivingDetailMetadata
          status={transfer.status}
          goodsType={transfer.goodsType}
          receiptProgressStatus={transfer.receipt?.progressStatus ?? null}
          createdByName={transfer.createdByName}
          createdAt={transfer.createdAt}
          receivedByName={transfer.receivedByName}
          receivedAt={transfer.receivedAt}
        />

        {isRfid && grouped ? (
          <>
            {/* Preserved Disabled Global Scan Section (Section XXXVIII — Node 2458:2027) */}
            <section className="mt-[12px] bg-white border-y border-[#E5E7EB] px-[16px] py-[16px]">
              <h2 className="text-[15px] font-semibold text-[#101828]">
                Quét hàng loạt
              </h2>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="mt-[10px] w-full h-[48px] rounded-[12px] bg-[#D1D5DC] text-[#6A7282] text-[15px] font-semibold flex items-center justify-center gap-[8px] cursor-not-allowed"
              >
                <ScanLine size={20} />
                <span>Quét chung (Global Scan)</span>
              </button>
              <p className="mt-[8px] text-[12px] text-[#6A7282] text-center">
                Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
              </p>
            </section>

            {/* Completed Valid SKU/EPC Section */}
            <section>
              <div className="px-[16px] pt-[16px] pb-[10px]">
                <h2 className="text-[15px] font-semibold text-[#101828]">
                  Danh sách SKU/EPC hợp lệ
                </h2>
              </div>

              <ReceivingResultTabs
                activeTab={readOnlyTab}
                unscannedGroupCount={grouped.unscannedGroups.length}
                validGroupCount={grouped.validGroups.length}
                invalidGroupCount={0}
                readOnlyCompleted
                onSelectTab={setReadOnlyTab}
              />

              <div className="px-[16px] py-[14px] space-y-[12px]">
                {readOnlyTab === 'UNSCANNED' ? (
                  grouped.unscannedGroups.length === 0 ? (
                    <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[16px] py-[28px] text-center">
                      <CheckCircle2
                        size={28}
                        className="mx-auto text-[#00A63E]"
                      />
                      <p className="mt-[8px] text-[14px] font-medium text-[#101828]">
                        {grouped.totalMissingEpcCount === 0
                          ? 'Không còn EPC chưa quét'
                          : 'Không còn SKU nào chưa quét'}
                      </p>
                    </div>
                  ) : (
                    grouped.unscannedGroups.map((group) => (
                      <ReceivingGroupedSkuCard
                        key={group.skuKey}
                        group={group}
                        onSelect={handleOpenValidDetail}
                      />
                    ))
                  )
                ) : (
                  grouped.validGroups.map((group) => (
                    <ReceivingGroupedSkuCard
                      key={group.skuKey}
                      group={group}
                      onSelect={handleOpenValidDetail}
                    />
                  ))
                )}
              </div>
            </section>
          </>
        ) : (
          /* Non-RFID Completed Read-Only Cards (Section XXXIX — Node 2458:2506) */
          <section className="px-[16px] pt-[16px] space-y-[12px]">
            <h2 className="text-[15px] font-semibold text-[#101828]">
              Danh sách SKUs ({nonRfidCompletedLines.length})
            </h2>

            {nonRfidCompletedLines.map((line) => (
              <div
                key={line.skuId}
                data-readonly-non-rfid-sku={line.skuId}
                className={`bg-white border rounded-[12px] p-[16px] ${
                  line.isMatch
                    ? 'border-[#B9F8CF]'
                    : line.isShortage
                      ? 'border-[#C4B5FD]'
                      : 'border-[#F0B100]'
                }`}
              >
                <p className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
                  {line.skuCode}
                </p>
                <p className="mt-[2px] text-[13px] text-[#6A7282] break-words">
                  {line.skuName}
                </p>
                <div className="mt-[12px] pt-[10px] border-t border-[#F3F4F6] flex items-center justify-between gap-[8px]">
                  <span className="text-[13px] text-[#4A5565]">
                    SL Dự kiến/ SL thực nhận
                  </span>
                  <span className="text-[15px] font-bold tabular-nums">
                    <span className="text-[#101828]">
                      {line.expectedQuantity}
                    </span>
                    <span className="text-[#6A7282]">/</span>
                    <span
                      className={
                        line.isMatch
                          ? 'text-[#008236]'
                          : line.isShortage
                            ? 'text-[#7E22CE]'
                            : 'text-[#894B00]'
                      }
                    >
                      {line.actualQuantity}
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>

      {/* Refinement #09: Read-only Return-to-List FAB (ZERO mutation actions) */}
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(
            () => onNavigate(P2_ROUTE_PATHS.LIST),
            { id: 'p2-readonly-return-to-list' }
          ),
        ]}
        ariaLabel="Điều hướng danh sách phiếu nhận hàng"
      />
    </MobileAppShell>
  );
};
