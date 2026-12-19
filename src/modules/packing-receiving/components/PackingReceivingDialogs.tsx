/**
 * Phase 06 — P10: Modal Dialogs, Toast Banner & Minimal Filter Sheets
 * Covers Figma V2 nodes:
 * - Phương thức tạo phiếu nhập (1710:536, 1710:559, 1710:2318)
 * - Lưu Tạm confirmation (1710:3172, 1710:3300)
 * - Hoàn thành Phiếu Nhập confirmation (1710:1805, 1829:1237, 1710:2813)
 * - Completion / Save Success Toast (1710:1818, 1710:2825, 1710:2843)
 * - Minimal V2 Filter Sheets for Packing Lists & Receiving Documents
 */

import {
  AlertTriangle,
  CheckCircle2,
  Package,
  Radio,
  X,
} from 'lucide-react';
import React from 'react';
import {
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import {
  PackingListFilters,
  ReceivingListFilters,
} from '../services/packingListReadModel';
import { ReceivingExcessLinePreview } from '../services/supplierReceivingCompletionService';
import { P10ToastMessage } from '../state/PackingReceivingContext';

// ============================================================================
// 1. RECEIVING TYPE SELECTION DIALOG (Phương thức tạo phiếu nhập)
// ============================================================================

export const ReceivingTypeDialog: React.FC<{
  open: boolean;
  packingListCode: string;
  hasRfidLines: boolean;
  hasNonRfidLines: boolean;
  rfidLineCount: number;
  nonRfidLineCount: number;
  onSelectType: (type: SupplierReceivingType) => void;
  onClose: () => void;
}> = ({
  open,
  packingListCode,
  hasRfidLines,
  hasNonRfidLines,
  rfidLineCount,
  nonRfidLineCount,
  onSelectType,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="p10-type-dialog-title"
      data-source-node="1710:536"
    >
      <div className="w-full max-w-[360px] rounded-[14px] bg-white shadow-xl border border-[#E5E7EB] overflow-hidden">
        <div className="px-[18px] pt-[18px] pb-[12px] flex items-start justify-between gap-[10px]">
          <div>
            <h3
              id="p10-type-dialog-title"
              className="text-[16px] leading-[22px] font-semibold text-[#101828]"
            >
              Phương thức tạo phiếu nhập
            </h3>
            <p className="mt-[4px] text-[13px] leading-[18px] text-[#4A5565]">
              Chọn loại hàng hóa cho phiếu nhập từ{' '}
              <span className="font-semibold text-[#101828]">
                {packingListCode}
              </span>
              . Mỗi phiếu nhập chỉ xử lý một loại hàng.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chọn phương thức"
            className="p-[4px] rounded-[6px] text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-[18px] pb-[16px] space-y-[10px]">
          <button
            type="button"
            disabled={!hasRfidLines}
            onClick={() => onSelectType(SupplierReceivingType.RFID)}
            className={`w-full p-[14px] rounded-[10px] border text-left flex items-start gap-[12px] transition-colors ${
              hasRfidLines
                ? 'border-[#BEDBFF] bg-[#EFF6FF]/60 hover:bg-[#EFF6FF] cursor-pointer'
                : 'border-[#E5E7EB] bg-[#F9FAFB] opacity-60 cursor-not-allowed'
            }`}
          >
            <div className="w-[36px] h-[36px] rounded-[8px] bg-[#DBEAFE] text-[#1447E6] flex items-center justify-center shrink-0">
              <Radio size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[14px] font-semibold text-[#101828]">
                  Nhập hàng RFID
                </span>
                <span className="text-[11px] font-medium text-[#1447E6] bg-[#DBEAFE] px-[6px] py-[2px] rounded-[6px]">
                  {rfidLineCount} SKU
                </span>
              </div>
              <p className="mt-[3px] text-[12px] leading-[17px] text-[#4A5565]">
                {hasRfidLines
                  ? 'Quét thẻ EPC đã đối soát lô và gán từng mã SKU RFID.'
                  : 'Packing List này không có dòng SKU RFID.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasNonRfidLines}
            onClick={() => onSelectType(SupplierReceivingType.NON_RFID)}
            className={`w-full p-[14px] rounded-[10px] border text-left flex items-start gap-[12px] transition-colors ${
              hasNonRfidLines
                ? 'border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] cursor-pointer'
                : 'border-[#E5E7EB] bg-[#F9FAFB] opacity-60 cursor-not-allowed'
            }`}
          >
            <div className="w-[36px] h-[36px] rounded-[8px] bg-[#F3F4F6] text-[#364153] flex items-center justify-center shrink-0">
              <Package size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[14px] font-semibold text-[#101828]">
                  Nhập hàng Thường
                </span>
                <span className="text-[11px] font-medium text-[#4A5565] bg-[#F3F4F6] px-[6px] py-[2px] rounded-[6px]">
                  {nonRfidLineCount} SKU
                </span>
              </div>
              <p className="mt-[3px] text-[12px] leading-[17px] text-[#4A5565]">
                {hasNonRfidLines
                  ? 'Nhập số lượng thực tế cho từng SKU không gắn thẻ RFID.'
                  : 'Packing List này không có dòng SKU Thường.'}
              </p>
            </div>
          </button>
        </div>

        <div className="px-[18px] pb-[16px]">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[40px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. SAVE DRAFT DIALOG (Lưu Tạm — 1710:3172 / 1710:3300)
// ============================================================================

export const ReceivingSaveDraftDialog: React.FC<{
  open: boolean;
  documentCode: string;
  receivingType: SupplierReceivingType;
  totalUnits: number;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  documentCode,
  receivingType,
  totalUnits,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  const unitLabel =
    receivingType === SupplierReceivingType.RFID ? 'EPC hợp lệ' : 'sản phẩm';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="p10-draft-dialog-title"
      data-source-node="1710:3172"
    >
      <div className="w-full max-w-[344px] rounded-[14px] bg-white shadow-xl border border-[#E5E7EB] p-[18px] space-y-[14px]">
        <div className="space-y-[6px]">
          <h3
            id="p10-draft-dialog-title"
            className="text-[16px] leading-[22px] font-semibold text-[#101828]"
          >
            Lưu Tạm
          </h3>
          <p className="text-[13px] leading-[19px] text-[#4A5565]">
            Lưu tạm phiếu nhập{' '}
            <span className="font-semibold text-[#101828]">{documentCode}</span>{' '}
            ({totalUnits} {unitLabel})? Tiến độ sẽ được giữ lại và{' '}
            <span className="font-medium text-[#101828]">
              chưa cộng tồn kho hoặc cập nhật số lượng đã nhận trên Packing List
            </span>
            .
          </p>
        </div>

        <div className="grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
          >
            Quay lại
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[40px] rounded-[8px] bg-[#030213] hover:bg-[#1E1E2E] text-[14px] font-medium text-white cursor-pointer"
          >
            Xác nhận lưu
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. COMPLETE RECEIPT CONFIRMATION DIALOG (1710:1805, 1829:1237, 1710:2813)
// ============================================================================

export const ReceivingCompleteConfirmDialog: React.FC<{
  open: boolean;
  documentCode: string;
  packingListCode: string;
  receivingType: SupplierReceivingType;
  totalUnits: number;
  affectedLineCount: number;
  excessLines: ReceivingExcessLinePreview[];
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  documentCode,
  packingListCode,
  receivingType,
  totalUnits,
  affectedLineCount,
  excessLines,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  const isRfid = receivingType === SupplierReceivingType.RFID;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="p10-complete-dialog-title"
      data-source-node={isRfid ? '1710:1805' : '1710:2813'}
    >
      <div className="w-full max-w-[356px] rounded-[14px] bg-white shadow-xl border border-[#E5E7EB] p-[18px] space-y-[14px]">
        <div className="space-y-[6px]">
          <h3
            id="p10-complete-dialog-title"
            className="text-[16px] leading-[22px] font-semibold text-[#101828]"
          >
            Xác nhận hoàn thành phiếu nhập
          </h3>
          <p className="text-[13px] leading-[19px] text-[#4A5565]">
            Hoàn thành{' '}
            <span className="font-semibold text-[#101828]">{documentCode}</span>{' '}
            từ <span className="font-semibold text-[#101828]">{packingListCode}</span>?
          </p>
        </div>

        <div className="rounded-[10px] bg-[#F9FAFB] border border-[#E5E7EB] p-[12px] space-y-[6px] text-[13px]">
          <div className="flex items-center justify-between">
            <span className="text-[#4A5565]">Loại phiếu nhập</span>
            <span className="font-semibold text-[#101828]">
              {isRfid ? 'RFID' : 'Thường'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#4A5565]">Số SKU nhận phiên này</span>
            <span className="font-semibold text-[#101828]">
              {affectedLineCount} SKU
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#4A5565]">
              {isRfid ? 'Tổng EPC hợp lệ gán SKU' : 'Tổng SL nhập phiên này'}
            </span>
            <span className="font-semibold text-[#155DFC]">
              {totalUnits} {isRfid ? 'EPC' : 'SP'}
            </span>
          </div>
        </div>

        {excessLines.length > 0 && (
          <div className="rounded-[10px] bg-[#FFF7ED] border border-[#FFD6A7] p-[10px] space-y-[4px]">
            <div className="flex items-center gap-[6px] text-[12px] font-semibold text-[#CA3500]">
              <AlertTriangle size={14} className="shrink-0" />
              <span>Có SKU nhận dư so với số lượng dự kiến:</span>
            </div>
            <ul className="space-y-[2px] pl-[20px] text-[12px] text-[#9F2D00] list-disc">
              {excessLines.map((ex) => (
                <li key={ex.packingListLineId}>
                  {ex.skuCode}: nhập {ex.receivedInThisReceipt} (dư +{ex.excessDelta})
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-[12px] leading-[17px] text-[#6A7282]">
          Sau khi hoàn thành, tồn kho sẽ được cộng ngay vào kho hiện tại (tại khu vực nhận hàng mặc định đối với hàng RFID) và phiếu nhập sẽ chuyển sang chế độ chỉ xem.
        </p>

        <div className="grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[40px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-[14px] font-semibold text-white cursor-pointer"
          >
            Xác nhận
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. TRANSIENT TOAST BANNER (1710:1818, 1710:2825, 1710:2843)
// ============================================================================

export const ReceivingToastBanner: React.FC<{
  toast: P10ToastMessage | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  const toneClass =
    toast.tone === 'error'
      ? 'bg-[#FEF2F2] border-[#FFC9C9] text-[#9F0712]'
      : toast.tone === 'info'
        ? 'bg-[#EFF6FF] border-[#BEDBFF] text-[#1447E6]'
        : 'bg-[#F0FDF4] border-[#B9F8CF] text-[#008236]';

  return (
    <div
      role="status"
      data-source-node="1710:1818"
      className={`mx-[16px] mt-[10px] px-[12px] py-[10px] rounded-[10px] border flex items-center justify-between gap-[8px] text-[13px] font-medium ${toneClass}`}
    >
      <div className="flex items-center gap-[8px] min-w-0">
        {toast.tone === 'error' ? (
          <AlertTriangle size={16} className="shrink-0" />
        ) : (
          <CheckCircle2 size={16} className="shrink-0" />
        )}
        <span className="truncate">{toast.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Đóng thông báo"
        className="p-[2px] opacity-70 hover:opacity-100 cursor-pointer shrink-0"
      >
        <X size={15} />
      </button>
    </div>
  );
};

// ============================================================================
// 5. MINIMAL FILTER SHEETS (Packing Lists & Receiving Documents)
// ============================================================================

export const PackingListFilterSheet: React.FC<{
  open: boolean;
  title?: string;
  filters: PackingListFilters;
  suppliers: Array<{ id: string; name: string }>;
  onApply: (next: PackingListFilters) => void;
  onReset: () => void;
  onClose: () => void;
}> = ({
  open,
  title = 'Bộ lọc Phiếu đóng gói',
  filters,
  suppliers,
  onApply,
  onReset,
  onClose,
}) => {
  const [local, setLocal] = React.useState<PackingListFilters>(filters);

  React.useEffect(() => {
    if (open) setLocal(filters);
  }, [open, filters]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-[440px] rounded-t-[16px] bg-white p-[18px] space-y-[14px] shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold text-[#101828]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="p-[4px] rounded-[6px] text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-[12px]">
          <div className="space-y-[4px]">
            <label className="text-[12px] font-medium text-[#4A5565]">
              Nhà cung cấp
            </label>
            <select
              value={local.supplierId}
              onChange={(e) =>
                setLocal((p) => ({ ...p, supplierId: e.target.value }))
              }
              className="w-full min-h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
            >
              <option value="">Tất cả nhà cung cấp</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-[10px]">
            <div className="space-y-[4px]">
              <label className="text-[12px] font-medium text-[#4A5565]">
                Ngày nhận từ
              </label>
              <input
                type="date"
                value={local.receivedDateFrom}
                onChange={(e) =>
                  setLocal((p) => ({ ...p, receivedDateFrom: e.target.value }))
                }
                className="w-full min-h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828]"
              />
            </div>
            <div className="space-y-[4px]">
              <label className="text-[12px] font-medium text-[#4A5565]">
                Ngày nhận đến
              </label>
              <input
                type="date"
                value={local.receivedDateTo}
                onChange={(e) =>
                  setLocal((p) => ({ ...p, receivedDateTo: e.target.value }))
                }
                className="w-full min-h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828]"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-[10px] pt-[4px]">
          <button
            type="button"
            onClick={() => {
              onReset();
              onClose();
            }}
            className="min-h-[40px] rounded-[8px] border border-[#D1D5DC] bg-white text-[14px] font-medium text-[#364153] cursor-pointer"
          >
            Đặt lại
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(local);
              onClose();
            }}
            className="min-h-[40px] rounded-[8px] bg-[#155DFC] text-[14px] font-semibold text-white cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};

export const ReceivingListFilterSheet: React.FC<{
  open: boolean;
  filters: ReceivingListFilters;
  suppliers: Array<{ id: string; name: string }>;
  onApply: (next: ReceivingListFilters) => void;
  onReset: () => void;
  onClose: () => void;
}> = ({ open, filters, suppliers, onApply, onReset, onClose }) => {
  const [local, setLocal] = React.useState<ReceivingListFilters>(filters);

  React.useEffect(() => {
    if (open) setLocal(filters);
  }, [open, filters]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="Bộ lọc Danh sách Nhập hàng"
    >
      <div className="w-full max-w-[440px] rounded-t-[16px] bg-white p-[18px] space-y-[14px] shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold text-[#101828]">
            Bộ lọc Phiếu Nhập hàng
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="p-[4px] rounded-[6px] text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-[12px]">
          <div className="space-y-[4px]">
            <label className="text-[12px] font-medium text-[#4A5565]">
              Loại phiếu nhập
            </label>
            <div className="grid grid-cols-3 gap-[8px]">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: SupplierReceivingType.RFID, label: 'RFID' },
                  { id: SupplierReceivingType.NON_RFID, label: 'Thường' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setLocal((p) => ({ ...p, receivingType: opt.id }))
                  }
                  className={`min-h-[36px] rounded-[8px] border text-[12px] font-medium cursor-pointer ${
                    local.receivingType === opt.id
                      ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
                      : 'bg-white border-[#D1D5DC] text-[#364153]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-[4px]">
            <label className="text-[12px] font-medium text-[#4A5565]">
              Trạng thái
            </label>
            <div className="grid grid-cols-3 gap-[8px]">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: SupplierReceivingStatus.DRAFT, label: 'Tạm' },
                  {
                    id: SupplierReceivingStatus.COMPLETED,
                    label: 'Hoàn thành',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocal((p) => ({ ...p, statusTab: opt.id }))}
                  className={`min-h-[36px] rounded-[8px] border text-[12px] font-medium cursor-pointer ${
                    local.statusTab === opt.id
                      ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
                      : 'bg-white border-[#D1D5DC] text-[#364153]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-[4px]">
            <label className="text-[12px] font-medium text-[#4A5565]">
              Nhà cung cấp
            </label>
            <select
              value={local.supplierId}
              onChange={(e) =>
                setLocal((p) => ({ ...p, supplierId: e.target.value }))
              }
              className="w-full min-h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
            >
              <option value="">Tất cả nhà cung cấp</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-[10px] pt-[4px]">
          <button
            type="button"
            onClick={() => {
              onReset();
              onClose();
            }}
            className="min-h-[40px] rounded-[8px] border border-[#D1D5DC] bg-white text-[14px] font-medium text-[#364153] cursor-pointer"
          >
            Đặt lại
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(local);
              onClose();
            }}
            className="min-h-[40px] rounded-[8px] bg-[#155DFC] text-[14px] font-semibold text-white cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};
