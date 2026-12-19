import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import React from 'react';
import { WarehouseRouteSummaryBox } from '../../../components/shared/WarehouseRouteDisplay';
import { NonRfidLineComparison } from '../services/receivingSelectors';

/**
 * P2 RFID Receipt Confirmation Dialog (Section XXXI — Node 2458:2119 + Refinement #10 REQ-03).
 * Horizontal equal-width footer: Hủy (outlined neutral) | Hoàn thành (HMK Primary Blue #155DFC).
 */
export const RfidReceiptConfirmDialog: React.FC<{
  open: boolean;
  validEpcCount: number;
  sourceWarehouseName?: string;
  destinationWarehouseName?: string;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({
  open,
  validEpcCount,
  sourceWarehouseName,
  destinationWarehouseName,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Hoàn thành nhận hàng?"
      data-source-node-id="2458:2119"
    >
      <div className="w-full max-w-[408px] bg-white rounded-[16px] p-[20px] shadow-[0_12px_32px_rgba(16,24,40,0.22)]">
        <div className="flex items-start justify-between gap-[12px]">
          <h2 className="text-[20px] font-bold leading-[26px] text-[#101828]">
            Hoàn thành nhận hàng?
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng"
            className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <p className="mt-[10px] text-[14px] leading-[20px] text-[#4A5565]">
          Xác nhận hoàn thành nhận hàng với thông tin sau:
        </p>

        {sourceWarehouseName && destinationWarehouseName && (
          <WarehouseRouteSummaryBox
            sourceWarehouseName={sourceWarehouseName}
            destinationWarehouseName={destinationWarehouseName}
            className="mt-[12px]"
          />
        )}

        <div className="mt-[12px] rounded-[12px] bg-[#EFF6FF] border border-[#BEDBFF] p-[14px]">
          <p className="text-[14px] font-semibold text-[#193CB8]">RFID</p>
          <div className="mt-[8px] flex items-center justify-between gap-[8px] text-[14px]">
            <span className="text-[#364153]">EPC hợp lệ:</span>
            <span className="font-bold text-[#008236] tabular-nums">
              {validEpcCount}
            </span>
          </div>
        </div>

        <div className="mt-[20px] grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[50px] rounded-[12px] border border-[#D1D5DC] bg-white text-[15px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[50px] rounded-[12px] bg-[#155DFC] text-[15px] font-semibold text-white hover:bg-[#1447E6] cursor-pointer"
          >
            Hoàn thành
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * P2 Non-RFID Receipt Confirmation Dialog (Section XXXII — Node 2458:2143 + Refinement #10 REQ-03).
 * Displays Warehouse Route, actual / expected per SKU + discrepancy panel when discrepancies exist.
 */
export const NonRfidReceiptConfirmDialog: React.FC<{
  open: boolean;
  comparisons: NonRfidLineComparison[];
  sourceWarehouseName?: string;
  destinationWarehouseName?: string;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({
  open,
  comparisons,
  sourceWarehouseName,
  destinationWarehouseName,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  const discrepantLines = comparisons.filter((c) => c.status !== 'MATCH');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Hoàn thành nhận hàng?"
      data-source-node-id="2458:2143"
    >
      <div className="w-full max-w-[408px] max-h-[88vh] bg-white rounded-[16px] p-[20px] shadow-[0_12px_32px_rgba(16,24,40,0.22)] flex flex-col">
        <div className="flex items-start justify-between gap-[12px]">
          <h2 className="text-[20px] font-bold leading-[26px] text-[#101828]">
            Hoàn thành nhận hàng?
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng"
            className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <p className="mt-[10px] text-[14px] leading-[20px] text-[#4A5565]">
          Xác nhận hoàn thành nhận hàng với thông tin sau:
        </p>

        <div className="mt-[12px] overflow-y-auto space-y-[12px]">
          {sourceWarehouseName && destinationWarehouseName && (
            <WarehouseRouteSummaryBox
              sourceWarehouseName={sourceWarehouseName}
              destinationWarehouseName={destinationWarehouseName}
            />
          )}

          {/* Neutral summary panel: Không-RFID (actual / expected) */}
          <div className="rounded-[12px] bg-[#F9FAFB] border border-[#E5E7EB] p-[14px]">
            <p className="text-[14px] font-semibold text-[#101828]">
              Không-RFID
            </p>
            <div className="mt-[8px] space-y-[6px]">
              {comparisons.map((item) => (
                <div
                  key={item.skuId}
                  className="flex items-center justify-between gap-[8px] text-[14px]"
                >
                  <span className="text-[#364153] font-medium truncate">
                    {item.skuCode}:
                  </span>
                  <span className="font-semibold text-[#101828] tabular-nums shrink-0">
                    {item.actualQuantity} / {item.expectedQuantity}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Discrepancy panel (only rendered when discrepancies exist) */}
          {discrepantLines.length > 0 && (
            <div className="rounded-[12px] bg-[#FEFCE8] border border-[#FFF085] p-[14px]">
              <div className="flex items-center gap-[8px] text-[#894B00]">
                <AlertTriangle size={18} className="text-[#F0B100] shrink-0" />
                <p className="text-[14px] font-semibold">
                  Chênh lệch phát hiện
                </p>
              </div>
              <ul className="mt-[8px] space-y-[4px] text-[13px] text-[#894B00]">
                {discrepantLines.map((item) => (
                  <li
                    key={item.skuId}
                    className="flex items-center justify-between gap-[8px]"
                  >
                    <span className="font-medium truncate">
                      {item.skuCode}:
                    </span>
                    <span
                      className={`font-semibold tabular-nums shrink-0 ${
                        item.status === 'SHORTAGE'
                          ? 'text-[#7E22CE]'
                          : 'text-[#894B00]'
                      }`}
                    >
                      {item.status === 'EXCESS'
                        ? `Thừa ${Math.abs(item.difference)}`
                        : `Thiếu ${Math.abs(item.difference)}`}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-[8px] text-[12px] text-[#894B00]">
                Chênh lệch sẽ được ghi nhận vào báo cáo
              </p>
            </div>
          )}
        </div>

        <div className="mt-[20px] grid grid-cols-2 gap-[12px] shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="h-[50px] rounded-[12px] border border-[#D1D5DC] bg-white text-[15px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[50px] rounded-[12px] bg-[#155DFC] text-[15px] font-semibold text-white hover:bg-[#1447E6] cursor-pointer"
          >
            Hoàn thành
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * P2 Loading Dialog (Nodes 2458:1497 EPC Validation Loading & 2458:614 Completion Loading).
 */
export const ReceivingLoadingDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  sourceNodeId: string;
}> = ({ open, title, description, sourceNodeId }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-[16px]"
      role="status"
      aria-live="polite"
      aria-label={title}
      data-source-node-id={sourceNodeId}
    >
      <div className="w-full max-w-[384px] bg-white rounded-[16px] px-[24px] py-[28px] shadow-[0_12px_32px_rgba(16,24,40,0.22)] flex flex-col items-center text-center">
        <Loader2 size={44} className="text-[#155DFC] animate-spin" />
        <h3 className="mt-[16px] text-[18px] font-bold text-[#101828]">
          {title}
        </h3>
        <p className="mt-[6px] text-[14px] text-[#6A7282]">{description}</p>
      </div>
    </div>
  );
};

/**
 * P2 Receipt Success Dialog (Section XXXIII-B — Node 2458:2188).
 */
export const ReceivingSuccessDialog: React.FC<{
  open: boolean;
  onDismiss: () => void;
  onViewDetail?: () => void;
}> = ({ open, onDismiss, onViewDetail }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Hoàn thành phiếu thành công!"
      data-source-node-id="2458:2188"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[16px] px-[24px] py-[28px] shadow-[0_12px_32px_rgba(16,24,40,0.22)] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#DCFCE7] flex items-center justify-center">
          <CheckCircle2 size={32} className="text-[#00A63E]" />
        </div>
        <h3 className="mt-[16px] text-[18px] font-bold text-[#101828]">
          Hoàn thành phiếu thành công!
        </h3>
        {onViewDetail ? (
          <div className="mt-[18px] w-full flex flex-col gap-[8px]">
            <button
              type="button"
              onClick={onViewDetail}
              className="w-full h-[44px] px-[20px] rounded-[12px] bg-[#155DFC] text-white text-[14px] font-semibold hover:bg-[#1447E6] cursor-pointer"
            >
              Xem chi tiết phiếu
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="w-full h-[44px] px-[20px] rounded-[12px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] cursor-pointer"
            >
              Về danh sách
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onDismiss}
            className="mt-[18px] h-[44px] px-[24px] rounded-[12px] bg-[#155DFC] text-white text-[14px] font-semibold hover:bg-[#1447E6] cursor-pointer"
          >
            Về danh sách
          </button>
        )}
      </div>
    </div>
  );
};

/**
 * P2 Receipt Failure & Retry Dialog (Section XXXIII-C — Node 2458:2196).
 * Displays actual error reason and centered black "Thử lại" button.
 */
export const ReceivingFailureDialog: React.FC<{
  open: boolean;
  errorReason: string;
  onRetry: () => void;
}> = ({ open, errorReason, onRetry }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Hoàn thành thất bại!"
      data-source-node-id="2458:2196"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[16px] px-[24px] py-[28px] shadow-[0_12px_32px_rgba(16,24,40,0.22)] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#FFE2E2] flex items-center justify-center">
          <XCircle size={32} className="text-[#E7000B]" />
        </div>
        <h3 className="mt-[16px] text-[18px] font-bold text-[#101828]">
          Hoàn thành thất bại!
        </h3>
        <p className="mt-[8px] text-[14px] leading-[20px] text-[#C10007] break-words">
          Lỗi: {errorReason}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-[20px] min-w-[140px] h-[46px] px-[28px] rounded-[12px] bg-[#000000] text-white text-[15px] font-semibold hover:bg-[#1F2937] cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    </div>
  );
};
