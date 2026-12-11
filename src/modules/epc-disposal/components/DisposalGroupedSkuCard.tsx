import { AlertTriangle, ChevronRight } from 'lucide-react';
import React from 'react';
import { DisposalSkuGroup } from '../../../domain/models/epcDisposal';

export interface DisposalGroupedSkuCardProps {
  group: DisposalSkuGroup;
  isDraft: boolean;
  onSelect: () => void;
}

/**
 * Grouped SKU Card for P7 Draft & Completed Document Detail
 * (Sources 2885:478, 2885:574, 2885:670).
 * Strictly follows 02/06 Remastered layout (no 29/04 tabs or annotation borders).
 */
export const DisposalGroupedSkuCard: React.FC<DisposalGroupedSkuCardProps> = ({
  group,
  isDraft,
  onSelect,
}) => {
  const showInvalidState = isDraft && group.hasBlockingInvalid;
  const showMaterialChange =
    isDraft && !group.hasBlockingInvalid && group.hasMaterialChange;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left bg-white rounded-[12px] p-[16px] border transition-colors cursor-pointer active:scale-[0.995] ${
        showInvalidState
          ? 'border-[#FFC9C9] hover:border-[#FFA2A2]'
          : showMaterialChange
          ? 'border-[#FDE68A] hover:border-[#F59E0B]'
          : 'border-[#B9F8CF] hover:border-[#7BF1A8]'
      }`}
    >
      <div className="flex items-start justify-between gap-[10px]">
        <div className="min-w-0 flex-1">
          <div className="flex items-center flex-wrap gap-[8px]">
            <span className="text-[15px] font-bold text-[#101828] leading-[20px] break-all">
              {group.skuCode}
            </span>
            {showInvalidState ? (
              <span className="inline-flex items-center px-[8px] py-[2px] rounded-[6px] bg-[#FFE2E2] text-[#C10007] text-[12px] font-semibold">
                Cần xử lý
              </span>
            ) : (
              <span className="inline-flex items-center px-[8px] py-[2px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold">
                Hợp lệ
              </span>
            )}
          </div>

          <p className="mt-[6px] text-[13px] text-[#4A5565] leading-[18px] break-words">
            {group.productName}
          </p>

          <p className="mt-[8px] text-[13px] font-semibold text-[#101828]">
            {group.epcCount} EPC
          </p>
        </div>

        <ChevronRight
          size={18}
          className="text-[#99A1AF] shrink-0 mt-[2px]"
          aria-hidden="true"
        />
      </div>

      {/* Compact warning strip ONLY on DRAFT when revalidation detects invalidation or material drift */}
      {(showInvalidState || showMaterialChange) && group.warningSummary && (
        <div
          className={`mt-[10px] pt-[8px] border-t flex items-start gap-[6px] text-[12px] leading-[16px] ${
            showInvalidState
              ? 'border-[#FFE2E2] text-[#C10007]'
              : 'border-[#FEF3C7] text-[#A65F00]'
          }`}
        >
          <AlertTriangle size={14} className="shrink-0 mt-[1px]" aria-hidden="true" />
          <span>{group.warningSummary}</span>
        </div>
      )}
    </button>
  );
};
