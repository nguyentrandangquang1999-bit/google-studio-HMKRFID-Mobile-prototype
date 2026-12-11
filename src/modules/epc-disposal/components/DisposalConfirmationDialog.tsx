import { AlertTriangle } from 'lucide-react';
import React from 'react';
import { DisposalDraftRevalidationSummary } from '../../../domain/models/epcDisposal';

export interface DisposalConfirmationDialogProps {
  open: boolean;
  epcCount: number;
  reasonDisplay: string;
  revalidation?: DisposalDraftRevalidationSummary;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Irreversible Disposal Confirmation Dialog (Source 2885:850).
 * Displays actual EPC count, canonical saved reason display, irreversibility warning,
 * and compact operational safeguard summary for cross-warehouse or drifted EPCs.
 */
export const DisposalConfirmationDialog: React.FC<
  DisposalConfirmationDialogProps
> = ({ open, epcCount, reasonDisplay, revalidation, onCancel, onConfirm }) => {
  if (!open) return null;

  const foreignImpacts = revalidation?.affectedForeignWarehouses ?? [];
  const materialWarnings = revalidation?.materialChangeWarnings ?? [];
  const lostCount = revalidation?.totalLostZeroDeductions ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p7-confirm-disposal-title"
      data-source-node-id="2885:850"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[16px] shadow-xl overflow-hidden">
        <div className="p-[20px]">
          <div className="flex items-start gap-[12px]">
            <div className="w-[40px] h-[40px] rounded-full bg-[#FFEDD4] text-[#EA580C] shrink-0 flex items-center justify-center">
              <AlertTriangle size={20} aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1">
              <h2
                id="p7-confirm-disposal-title"
                className="text-[17px] font-semibold leading-[24px] text-[#101828]"
              >
                Xác nhận hủy EPC
              </h2>
              <p className="mt-[8px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                Xác nhận hủy{' '}
                <span className="font-semibold text-[#101828]">
                  {epcCount} EPC
                </span>{' '}
                với lý do:{' '}
                <span className="font-semibold text-[#101828]">
                  “{reasonDisplay}”
                </span>{' '}
                ?
              </p>
              <p className="mt-[8px] text-[13px] font-medium leading-[18px] text-[#E7000B]">
                ⚠️ Hành động này không thể hoàn tác.
              </p>
            </div>
          </div>

          {(foreignImpacts.length > 0 ||
            lostCount > 0 ||
            materialWarnings.length > 0) && (
            <div className="mt-[14px] rounded-[10px] bg-[#F9FAFB] border border-[#E5E7EB] p-[12px] space-y-[6px] text-[12px] leading-[17px] text-[#364153]">
              {foreignImpacts.length > 0 && (
                <p>
                  <span className="font-semibold text-[#101828]">
                    Ảnh hưởng tồn kho khác:
                  </span>{' '}
                  {foreignImpacts
                    .map(
                      (impact) =>
                        `trừ ${impact.activeDeductionCount} tồn khả dụng tại ${impact.warehouseName}`
                    )
                    .join('; ')}
                  .
                </p>
              )}
              {lostCount > 0 && (
                <p>
                  <span className="font-semibold text-[#101828]">
                    EPC trạng thái Mất ({lostCount}):
                  </span>{' '}
                  chuyển sang Đã xuất hủy, trừ 0 tồn kho khả dụng.
                </p>
              )}
              {materialWarnings.length > 0 && (
                <p className="text-[#A65F00]">
                  <span className="font-semibold">Lưu ý cập nhật mới nhất:</span>{' '}
                  {materialWarnings.length} EPC có thay đổi trạng thái/vị trí sau
                  lúc ghi nhận và sẽ được xử lý theo dữ liệu hiện hành.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="bg-[#F9FAFB] border-t border-[#E5E7EB] px-[20px] py-[14px] grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={onCancel}
            className="h-[44px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F3F4F6] text-[14px] font-medium text-[#364153] transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-[44px] rounded-[10px] bg-[#E7000B] hover:bg-[#C10007] text-[14px] font-semibold text-white transition-colors cursor-pointer"
          >
            Xác nhận
          </button>
        </div>
      </div>
    </div>
  );
};
