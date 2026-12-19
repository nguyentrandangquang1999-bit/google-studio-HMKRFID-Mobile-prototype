import { ChevronRight } from 'lucide-react';
import React from 'react';
import {
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import { ReceivingSkuGroup } from '../services/receivingSelectors';

export interface ReceivingGroupedSkuCardProps {
  group: ReceivingSkuGroup;
  onSelect?: (group: ReceivingSkuGroup) => void;
  sequenceLabel?: string;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}

/**
 * Canonical Updated 29/04 P2 Grouped SKU Card (Master Visual Authority: 2682:2, 2682:134, 2682:355).
 * Updated for Refinement #14 (white surface + green border on Valid SKU cards + STT badge)
 * and Refinement #16 (SKU-level selection checkbox on tab "Không hợp lệ" separated from card drill-down).
 */
export const ReceivingGroupedSkuCard: React.FC<
  ReceivingGroupedSkuCardProps
> = ({
  group,
  onSelect,
  sequenceLabel,
  selectable = false,
  selected = false,
  onToggleSelect,
}) => {
  const isInvalid = group.classification === 'INVALID_OR_MIXED';
  const isValid = group.classification === 'VALID_COMPLETE';
  const isClickable = Boolean(onSelect);

  const containerStyle = isInvalid
    ? selected
      ? 'bg-[#FFF5F5] border-[#155DFC]'
      : 'bg-[#FEF2F2] border-[#FFC9C9]'
    : isValid
      ? 'bg-white border-[#B9F8CF]'
      : 'bg-[#F9FAFB] border-[#E5E7EB]';

  const badgeStyle = isInvalid
    ? 'bg-[#FFE2E2] text-[#C10007]'
    : isValid
      ? 'bg-[#DCFCE7] text-[#008236]'
      : 'bg-[#F3F4F6] text-[#364153]';

  const badgeLabel = isInvalid ? 'Lỗi' : isValid ? 'Hợp lệ' : 'Chưa quét';

  const content = (
    <>
      {/* Top row: STT + SKU code + optional semantic badge + upper-right arrow */}
      <div className="flex items-start justify-between gap-[8px]">
        <div className="min-w-0">
          <div className="flex items-center gap-[6px] min-w-0">
            {sequenceLabel && (
              <EpcSequenceBadge
                sequenceLabel={sequenceLabel}
                tone={isInvalid ? 'danger' : isValid ? 'success' : 'neutral'}
              />
            )}
            <p className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words min-w-0">
              {group.skuCode}
            </p>
          </div>
          <p className="mt-[2px] text-[13px] leading-[18px] text-[#4A5565] break-words">
            {group.skuName}
          </p>
        </div>
        <div className="flex items-center gap-[6px] shrink-0 mt-[1px]">
          {!selectable && (
            <span
              className={`inline-flex items-center px-[10px] py-[3px] rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 ${badgeStyle}`}
            >
              {badgeLabel}
            </span>
          )}
          <ChevronRight
            size={18}
            data-sku-card-chevron="upper-right"
            className="text-[#99A1AF] shrink-0"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Quantity breakdown rows */}
      <div className="mt-[12px] space-y-[6px] text-[13px]">
        <div className="flex items-center justify-between gap-[8px]">
          <span className="text-[#6A7282]">Dự kiến:</span>
          <span className="font-medium text-[#4A5565] tabular-nums">
            {group.expectedCount} EPC
          </span>
        </div>

        {isInvalid ? (
          <>
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#008236]">Hợp lệ:</span>
              <span className="font-semibold text-[#008236] tabular-nums">
                {group.validCount} EPC
              </span>
            </div>
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#C10007]">Không hợp lệ:</span>
              <span className="font-semibold text-[#C10007] tabular-nums">
                {group.invalidCount} EPC
              </span>
            </div>
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#364153]">Chưa quét:</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {group.missingCount} EPC
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-[8px]">
              <span className={isValid ? 'text-[#008236]' : 'text-[#4A5565]'}>
                Đã quét:
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  isValid ? 'text-[#008236]' : 'text-[#101828]'
                }`}
              >
                {group.validCount} EPC
              </span>
            </div>
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#364153]">Chưa quét:</span>
              <span className="font-semibold text-[#101828] tabular-nums">
                {group.missingCount} EPC
              </span>
            </div>
          </>
        )}
      </div>
    </>
  );

  if (selectable && onToggleSelect) {
    return (
      <div
        data-receiving-sku-card={group.skuKey}
        data-receiving-sku-class={group.classification}
        className={`w-full text-left border rounded-[12px] p-[16px] transition-colors flex items-start gap-[8px] ${containerStyle}`}
      >
        <div className="shrink-0 -mt-[4px]">
          <EpcSelectionCheckbox
            checked={selected}
            onChange={onToggleSelect}
            ariaLabel={`Chọn SKU ${group.skuCode}`}
          />
        </div>
        {isClickable ? (
          <button
            type="button"
            onClick={() => onSelect?.(group)}
            className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC]"
          >
            {content}
          </button>
        ) : (
          <div className="min-w-0 flex-1">{content}</div>
        )}
      </div>
    );
  }

  if (isClickable) {
    return (
      <button
        type="button"
        onClick={() => onSelect?.(group)}
        data-receiving-sku-card={group.skuKey}
        data-receiving-sku-class={group.classification}
        className={`w-full text-left border rounded-[12px] p-[16px] transition-colors hover:brightness-[0.98] active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] cursor-pointer ${containerStyle}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      data-receiving-sku-card={group.skuKey}
      data-receiving-sku-class={group.classification}
      className={`w-full text-left border rounded-[12px] p-[16px] ${containerStyle}`}
    >
      {content}
    </div>
  );
};
