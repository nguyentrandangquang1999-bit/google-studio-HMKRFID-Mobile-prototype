import { Trash2 } from 'lucide-react';
import React from 'react';
import {
  EpcCopyButton,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import { DisposalScannedEpc } from '../../../domain/models/epcDisposal';
import { getDisposalLifecycleLabel } from '../services/disposalEpcValidator';

export interface DisposalScanEpcCardProps {
  item: DisposalScannedEpc;
  sequenceLabel: string;
  onCopyFeedback?: (message: string, ok: boolean) => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onRemoveSingle?: () => void;
}

/**
 * Individual EPC Card displayed directly inside P7 Scanner (Sources 2885:169 & 2885:271).
 * Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 * - Sequence badge (#01, #02, ...) and Copy EPC button on every individual EPC row.
 * - Checkbox & single Trash button strictly on removable invalid EPC rows.
 */
export const DisposalScanEpcCard: React.FC<DisposalScanEpcCardProps> = ({
  item,
  sequenceLabel,
  onCopyFeedback,
  selectable = false,
  selected = false,
  onToggleSelect,
  onRemoveSingle,
}) => {
  const lifecycleLabel = getDisposalLifecycleLabel(item.observedLifecycle);
  const warehouseLabel = item.observedWarehouseName ?? 'Chưa xác định kho';

  return (
    <div
      className={`bg-white border rounded-[14px] px-[12px] py-[12px] flex items-start justify-between gap-[8px] transition-colors ${
        selected
          ? 'border-[#155DFC] bg-[#F8FAFF]'
          : item.isValid
            ? 'border-[#E5E7EB]'
            : 'border-[#FFC9C9]'
      }`}
    >
      <div className="min-w-0 flex-1 flex items-start gap-[6px]">
        {selectable && onToggleSelect && (
          <div className="shrink-0 -ml-[6px] -mt-[6px]">
            <EpcSelectionCheckbox
              checked={selected}
              onChange={onToggleSelect}
              ariaLabel={
                item.isValid
                  ? `Chọn EPC hợp lệ ${item.epcCode}`
                  : `Chọn EPC lỗi ${item.epcCode}`
              }
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-[6px] min-w-0">
            <EpcSequenceBadge
              sequenceLabel={sequenceLabel}
              tone={item.isValid ? 'neutral' : 'danger'}
            />
            <p className="text-[14px] font-semibold leading-[20px] text-[#101828] break-all min-w-0 flex-1">
              {item.epcCode}
            </p>
          </div>

          {item.isValid ? (
            <p className="mt-[4px] text-[12px] leading-[17px] text-[#4A5565] break-words">
              {item.skuCode ?? 'SKU'} • {lifecycleLabel} • {warehouseLabel}
            </p>
          ) : (
            <div className="mt-[4px] space-y-[2px]">
              {item.skuCode && (
                <p className="text-[12px] leading-[16px] text-[#6A7282] break-words">
                  {item.skuCode}
                  {item.productName ? ` — ${item.productName}` : ''}
                </p>
              )}
              <p className="text-[12px] leading-[17px] text-[#D4183D] font-medium break-words">
                Lý do: {item.validationReason ?? 'EPC không hợp lệ'}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-[4px] shrink-0">
        <span
          className={`inline-flex items-center px-[8px] py-[3px] rounded-[8px] text-[11px] font-medium whitespace-nowrap ${
            item.isValid
              ? 'bg-[#DCFCE7] text-[#008236]'
              : 'bg-[#D4183D] text-white'
          }`}
        >
          {item.isValid ? 'Hợp lệ' : 'Lỗi'}
        </span>

        <EpcCopyButton
          epcCode={item.epcCode}
          onCopied={onCopyFeedback}
        />

        {!item.isValid && onRemoveSingle && (
          <button
            type="button"
            onClick={onRemoveSingle}
            aria-label={`Xóa EPC lỗi ${item.epcCode}`}
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] transition-colors cursor-pointer"
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
