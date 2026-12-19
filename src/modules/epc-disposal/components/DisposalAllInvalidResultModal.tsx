import { AlertTriangle, X } from 'lucide-react';
import React, { useState } from 'react';
import {
  EpcCopyButton,
  EpcSequenceBadge,
  ShowEpcFeedbackFn,
} from '../../../components/shared/EpcListStandardControls';
import { InvalidEpcStatusContextRow } from '../../../components/shared/InvalidEpcStatusContextRow';
import { DisposalScannedEpc } from '../../../domain/models/epcDisposal';
import { formatEpcSequenceNumber } from '../../../services/utils/epcListUtils';
import { formatInvalidEpcLifecycleStatusLabel } from '../../../services/utils/invalidEpcStatusUtils';

export interface DisposalAllInvalidResultModalProps {
  open: boolean;
  invalidItems: DisposalScannedEpc[];
  onClose: () => void;
  onClearInvalidFromSession?: () => void;
  showFeedback?: ShowEpcFeedbackFn;
}

/**
 * Post-Record Classification Modal shown ONLY after the operator taps "Ghi nhận"
 * and 100% of scanned EPCs are classified as invalid (0 Hợp lệ / K Không hợp lệ).
 * Preserves pure raw scanning before Ghi nhận while transparently surfacing the
 * post-record Valid/Invalid classification without creating an empty draft document.
 */
export const DisposalAllInvalidResultModal: React.FC<
  DisposalAllInvalidResultModalProps
> = ({
  open,
  invalidItems,
  onClose,
  onClearInvalidFromSession,
  showFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<'VALID' | 'INVALID'>('INVALID');

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p7-post-record-all-invalid-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-[16px]"
    >
      <div className="w-full max-w-[430px] max-h-[86vh] bg-[#F9FAFB] rounded-t-[20px] sm:rounded-[16px] shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between gap-[10px]">
          <div className="min-w-0">
            <h2
              id="p7-post-record-all-invalid-title"
              className="text-[16px] font-bold text-[#101828] leading-[22px]"
            >
              Kết quả phân loại sau ghi nhận
            </h2>
            <p className="text-[12px] text-[#6A7282] mt-[2px]">
              Chưa tạo phiếu tạm vì chưa có EPC hợp lệ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng kết quả phân loại"
            className="w-[34px] h-[34px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Notice + Tabs */}
        <div className="px-[16px] pt-[12px] pb-[10px] space-y-[10px] bg-[#F9FAFB]">
          <div className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[12px] py-[10px] flex items-start gap-[8px] text-[12.5px] leading-[18px] text-[#C10007]">
            <AlertTriangle
              size={16}
              className="shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <span>
              Tất cả <strong>{invalidItems.length} EPC</strong> đã quét đều
              không đủ điều kiện xuất hủy. Vui lòng xem chi tiết lý do và quay
              lại quét thêm EPC hợp lệ.
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Phân loại EPC sau ghi nhận"
            className="grid grid-cols-2 gap-[6px] p-[4px] rounded-[10px] bg-[#E5E7EB]/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'VALID'}
              onClick={() => setActiveTab('VALID')}
              className={`h-[36px] rounded-[8px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                activeTab === 'VALID'
                  ? 'bg-white text-[#008236] shadow-xs'
                  : 'text-[#4A5565]'
              }`}
            >
              Hợp lệ (0)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'INVALID'}
              onClick={() => setActiveTab('INVALID')}
              className={`h-[36px] rounded-[8px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                activeTab === 'INVALID'
                  ? 'bg-white text-[#C10007] shadow-xs'
                  : 'text-[#4A5565]'
              }`}
            >
              Không hợp lệ ({invalidItems.length})
            </button>
          </div>
        </div>

        {/* Scrollable Classification List */}
        <div className="flex-1 overflow-y-auto px-[16px] pb-[14px] space-y-[8px]">
          {activeTab === 'VALID' ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[28px] text-center">
              <p className="text-[14px] font-semibold text-[#101828]">
                Không có EPC hợp lệ
              </p>
              <p className="mt-[4px] text-[12.5px] text-[#6A7282]">
                Chuyển sang tab “Không hợp lệ” để xem chi tiết lý do từng EPC.
              </p>
            </div>
          ) : (
            invalidItems.map((item, idx) => (
              <div
                key={`${item.epcCode}-${idx}`}
                className="bg-white border border-[#FFC9C9] rounded-[12px] p-[12px] flex items-start justify-between gap-[8px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-[6px] min-w-0">
                    <EpcSequenceBadge
                      label={formatEpcSequenceNumber(idx + 1)}
                      tone="danger"
                    />
                    <p className="text-[13.5px] font-mono font-semibold text-[#101828] break-all min-w-0 flex-1">
                      {item.epcCode}
                    </p>
                  </div>

                  <InvalidEpcStatusContextRow
                    statusLabel={
                      formatInvalidEpcLifecycleStatusLabel(
                        item.observedLifecycle
                      ) ?? 'Không tồn tại'
                    }
                    contextLabel={
                      [item.skuCode, item.observedWarehouseName]
                        .filter(Boolean)
                        .join(' • ') || null
                    }
                  />

                  <p className="mt-[6px] text-[12px] font-medium text-[#C10007] leading-[17px] break-words">
                    Lý do: {item.validationReason ?? 'EPC không hợp lệ'}
                  </p>
                </div>

                <EpcCopyButton
                  epcCode={item.epcCode}
                  onCopyFeedback={(kind, msg) => showFeedback?.(kind, msg)}
                />
              </div>
            ))
          )}
        </div>

        {/* Bottom Actions */}
        <div className="bg-white border-t border-[#E5E7EB] px-[16px] py-[12px] flex flex-col gap-[8px]">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold transition-colors cursor-pointer"
          >
            Quay lại quét tiếp
          </button>
          {onClearInvalidFromSession && (
            <button
              type="button"
              onClick={onClearInvalidFromSession}
              className="w-full h-[40px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              Xóa danh sách EPC lỗi &amp; quét lại
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
