import React, { useMemo } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { TransferGoodsType } from '../../../domain/models/transfer';
import { GroupedEpcResultCard } from '../components/GroupedEpcResultCard';
import { TransferDocumentMetadata } from '../components/TransferDocumentMetadata';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  flattenRfidLines,
  groupRecordedEpcsBySku,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Read-Only Completed Transfer Detail Screen (P1-F02):
 * - RFID Read-Only Detail (192:461 -> Updated 29/04 Valid SKU cards 2468:3)
 * - Non-RFID Read-Only Detail (192:660)
 * Strictly enforces Read-Only immutability: ZERO scan, add, delete, save, or complete actions.
 * Matches source hierarchy cleanly without extraneous lock banners, duplicate goods type panels, or duplicate summary bars.
 */
export const TransferReadOnlyDetailScreen: React.FC<
  ModuleRouteRendererProps
> = ({ onNavigate, onBack }) => {
  const { dataset, readOnlyDocument, openEpcDetail } = useTransferWorkflow();

  const groupedRfid = useMemo(() => {
    if (
      !readOnlyDocument ||
      readOnlyDocument.goodsType !== TransferGoodsType.RFID
    ) {
      return null;
    }
    return groupRecordedEpcsBySku(flattenRfidLines(readOnlyDocument.rfidLines));
  }, [readOnlyDocument]);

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

  return (
    <MobileAppShell
      screenId={
        isRfid ? 'P1-TRANSFER-READONLY-RFID' : 'P1-TRANSFER-READONLY-NON-RFID'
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

      <main className="flex-1 px-[16px] py-[14px] pb-[28px] space-y-[16px]">
        {/* Transfer Metadata Card */}
        <TransferDocumentMetadata
          status={readOnlyDocument.status}
          goodsType={readOnlyDocument.goodsType}
          createdByName={readOnlyDocument.createdByName}
          createdAt={readOnlyDocument.createdAt}
          receivedByName={readOnlyDocument.receivedByName}
          receivedAt={readOnlyDocument.receivedAt}
        />

        {/* Read-Only Goods List */}
        {isRfid ? (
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
        ) : (
          <section className="space-y-[12px]" data-source-node-id="192:660">
            <h2 className="text-[15px] font-semibold text-[#101828] px-[2px]">
              Danh sách sản phẩm ({readOnlyDocument.nonRfidLines.length})
            </h2>

            {readOnlyDocument.nonRfidLines.map((line) => (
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
            ))}
          </section>
        )}
      </main>
    </MobileAppShell>
  );
};
