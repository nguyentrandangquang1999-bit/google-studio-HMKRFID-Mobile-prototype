import { ChevronRight } from 'lucide-react';
import React from 'react';
import {
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import { SkuEpcGroup } from '../services/transferSelectors';

export interface GroupedEpcResultCardProps {
  group: SkuEpcGroup;
  variant: 'VALID' | 'INVALID_OR_MIXED';
  onClick?: () => void;
  sourceNodeId?: string;
  sequenceLabel?: string;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}

/**
 * Canonical 29/04 Updated Scan Result SKU Card (Source Authority Override V1.1, P1-F01 E & F,
 * Refinement #14 Global Valid Card Standard, Refinement #16 SKU-Level Invalid EPC Bulk Selection).
 * Shared across Valid Result (2468:3), Invalid Result (2468:118), Ready-to-Complete (192:870),
 * Editable RFID Draft (192:552), and Read-Only Detail (192:461).
 */
export const GroupedEpcResultCard: React.FC<GroupedEpcResultCardProps> = ({
  group,
  variant,
  onClick,
  sourceNodeId = variant === 'VALID' ? '2468:3' : '2468:118',
  sequenceLabel,
  selectable = false,
  selected = false,
  onToggleSelect,
}) => {
  const isValid = variant === 'VALID';

  const cardBody = (
    <>
      {/* Row 1: STT + SKU code left, optional badge + upper-right arrow far right */}
      <div className="flex items-start justify-between gap-[8px]">
        <div className="flex items-center gap-[6px] min-w-0">
          {sequenceLabel && (
            <EpcSequenceBadge
              sequenceLabel={sequenceLabel}
              tone={isValid ? 'success' : 'danger'}
            />
          )}
          <span className="text-[18px] font-semibold leading-[24px] tracking-[-0.3px] text-[#101828] break-words min-w-0">
            {group.skuCode}
          </span>
        </div>
        <div className="flex items-center gap-[6px] shrink-0 mt-[2px]">
          {isValid && !selectable && (
            <span className="inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-medium leading-[16px] shrink-0">
              Hợp lệ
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

      {/* Row 2: Product name */}
      <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
        {group.skuName}
      </p>

      {/* Row 3: Quantity summary */}
      {isValid ? (
        <div className="mt-[12px] flex items-center justify-between gap-[8px]">
          <span className="text-[14px] font-medium leading-[20px] text-[#008236]">
            Đã quét:
          </span>
          <span className="text-[15px] font-semibold leading-[20px] text-[#0D542B] tabular-nums">
            {group.validCount} EPC
          </span>
        </div>
      ) : (
        <div className="mt-[12px] space-y-[6px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[14px] font-medium leading-[20px] text-[#008236]">
              Hợp lệ:
            </span>
            <span className="text-[15px] font-semibold leading-[20px] text-[#0D542B] tabular-nums">
              {group.validCount} EPC
            </span>
          </div>
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[14px] font-medium leading-[20px] text-[#C10007]">
              Không hợp lệ:
            </span>
            <span className="text-[15px] font-semibold leading-[20px] text-[#C10007] tabular-nums">
              {group.invalidCount} EPC
            </span>
          </div>
        </div>
      )}
    </>
  );

  if (selectable && onToggleSelect) {
    return (
      <div
        data-source-node-id={sourceNodeId}
        data-card-variant={variant}
        data-sku-key={group.skuKey}
        className={`w-full rounded-[16px] p-[16px] border shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors flex items-start gap-[8px] ${
          selected
            ? 'bg-[#FFF5F5] border-[#155DFC]'
            : 'bg-[#FEF2F2] border-[#FFC9C9] hover:border-[#FCA5A5]'
        }`}
      >
        <div className="shrink-0 -mt-[4px]">
          <EpcSelectionCheckbox
            checked={selected}
            onChange={onToggleSelect}
            ariaLabel={`Chọn SKU ${group.skuCode}`}
          />
        </div>
        <button
          type="button"
          onClick={onClick}
          className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E7000B]"
        >
          {cardBody}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      data-source-node-id={sourceNodeId}
      data-card-variant={variant}
      data-sku-key={group.skuKey}
      className={
        isValid
          ? 'w-full text-left bg-white border border-[#B9F8CF] rounded-[16px] p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#86EFAC] active:bg-[#F0FDF4]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] transition-colors cursor-pointer'
          : 'w-full text-left bg-[#FEF2F2] border border-[#FFC9C9] rounded-[16px] p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#FCA5A5] active:bg-[#FEE2E2]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E7000B] transition-colors cursor-pointer'
      }
    >
      {cardBody}
    </button>
  );
};
