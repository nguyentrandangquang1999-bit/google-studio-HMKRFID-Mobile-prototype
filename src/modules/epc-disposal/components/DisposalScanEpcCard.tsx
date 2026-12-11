import React from 'react';
import { DisposalScannedEpc } from '../../../domain/models/epcDisposal';
import { getDisposalLifecycleLabel } from '../services/disposalEpcValidator';

export interface DisposalScanEpcCardProps {
  item: DisposalScannedEpc;
}

/**
 * Individual EPC Card displayed directly inside P7 Scanner (Sources 2885:169 & 2885:271).
 * Valid row: EPC code + "{skuCode} • {lifecycleLabel} • {warehouseName}" + light-green "Hợp lệ" badge.
 * Invalid row: EPC code + optional SKU info + "Lý do: {actualReason}" + solid-red "Lỗi" badge.
 */
export const DisposalScanEpcCard: React.FC<DisposalScanEpcCardProps> = ({
  item,
}) => {
  const lifecycleLabel = getDisposalLifecycleLabel(item.observedLifecycle);
  const warehouseLabel = item.observedWarehouseName ?? 'Chưa xác định kho';

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[14px] py-[12px] flex items-start justify-between gap-[10px]">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold leading-[20px] text-[#101828] break-all">
          {item.epcCode}
        </p>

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

      <span
        className={`inline-flex items-center px-[10px] py-[3px] rounded-[8px] text-[12px] font-medium whitespace-nowrap shrink-0 ${
          item.isValid
            ? 'bg-[#DCFCE7] text-[#008236]'
            : 'bg-[#D4183D] text-white'
        }`}
      >
        {item.isValid ? 'Hợp lệ' : 'Lỗi'}
      </span>
    </div>
  );
};
