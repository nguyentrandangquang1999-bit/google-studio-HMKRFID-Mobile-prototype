import React from 'react';
import { ReceivingSkuGroup } from '../services/receivingSelectors';

export interface ReceivingGroupedSkuCardProps {
  group: ReceivingSkuGroup;
  onSelect?: (group: ReceivingSkuGroup) => void;
}

/**
 * Canonical Updated 29/04 P2 Grouped SKU Card (Master Visual Authority: 2682:2, 2682:134, 2682:355).
 * Used consistently across initial editor, recorded results, saved progress, ready-to-complete,
 * retry recovery, and completed read-only detail.
 */
export const ReceivingGroupedSkuCard: React.FC<
  ReceivingGroupedSkuCardProps
> = ({ group, onSelect }) => {
  const isInvalid = group.classification === 'INVALID_OR_MIXED';
  const isValid = group.classification === 'VALID_COMPLETE';
  const isClickable = Boolean(onSelect && (isValid || isInvalid));

  const containerStyle = isInvalid
    ? 'bg-[#FEF2F2] border-[#FFC9C9]'
    : isValid
      ? 'bg-[#F0FDF4]/80 border-[#B9F8CF]'
      : 'bg-[#F9FAFB] border-[#E5E7EB]';

  const badgeStyle = isInvalid
    ? 'bg-[#FFE2E2] text-[#C10007]'
    : isValid
      ? 'bg-[#DCFCE7] text-[#008236]'
      : 'bg-[#F3F4F6] text-[#364153]';

  const badgeLabel = isInvalid
    ? 'Lỗi'
    : isValid
      ? 'Hợp lệ'
      : 'Chưa quét';

  const content = (
    <>
      {/* Top row: SKU code + right semantic badge */}
      <div className="flex items-start justify-between gap-[8px]">
        <div className="min-w-0">
          <p className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
            {group.skuCode}
          </p>
          <p className="mt-[2px] text-[13px] leading-[18px] text-[#4A5565] break-words">
            {group.skuName}
          </p>
        </div>
        <span
          className={`inline-flex items-center px-[10px] py-[3px] rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 ${badgeStyle}`}
        >
          {badgeLabel}
        </span>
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
