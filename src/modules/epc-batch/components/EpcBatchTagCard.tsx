import { CheckCircle2, Trash2 } from 'lucide-react';
import React from 'react';
import {
  BatchTagReceiptState,
  formatReceiptTransitionLabel,
  getBatchTagReceiptStateLabel,
} from '../../../domain/models/epcBatch';

export type EpcBatchTagCardProps =
  | {
      variant: 'UNSCANNED';
      epcCode: string;
      receiptState: BatchTagReceiptState;
    }
  | {
      variant: 'VALID_SCANNING';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
    }
  | {
      variant: 'VALID_RECORDED';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
    }
  | {
      variant: 'INVALID_SCANNING';
      epcCode: string;
      reason: string;
    }
  | {
      variant: 'INVALID_RECORDED';
      epcCode: string;
      reason: string;
      onDelete: () => void;
    }
  | {
      variant: 'COMPLETED_VALID';
      epcCode: string;
      previousReceiptState: BatchTagReceiptState;
    };

/**
 * Individual EPC tag row cards matching Section XVI & XXXIX (14px radius, ~60-65px height).
 * Strictly no SKU grouping or quantity fields.
 */
export const EpcBatchTagCard: React.FC<EpcBatchTagCardProps> = (props) => {
  if (props.variant === 'UNSCANNED') {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[14px] py-[12px] min-h-[62px] flex items-center justify-between gap-[10px]">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#6A7282]">
            {getBatchTagReceiptStateLabel(props.receiptState)}
          </p>
        </div>
        <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#F3F4F6] text-[#364153] text-[12px] font-semibold shrink-0 whitespace-nowrap">
          Chưa quét
        </span>
      </div>
    );
  }

  if (props.variant === 'VALID_SCANNING') {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[14px] py-[12px] min-h-[62px] flex items-center justify-between gap-[10px]">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#4A5565]">
            {getBatchTagReceiptStateLabel(props.previousReceiptState)}
          </p>
        </div>
        <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0 whitespace-nowrap">
          Hợp lệ
        </span>
      </div>
    );
  }

  if (props.variant === 'VALID_RECORDED') {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[14px] py-[12px] min-h-[64px] flex items-center justify-between gap-[10px]">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#008236] font-medium">
            {formatReceiptTransitionLabel(props.previousReceiptState)}
          </p>
        </div>
        <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0 whitespace-nowrap">
          Hợp lệ
        </span>
      </div>
    );
  }

  if (props.variant === 'INVALID_SCANNING') {
    return (
      <div className="bg-white border border-[#FECACA] rounded-[14px] px-[14px] py-[12px] min-h-[64px] flex items-center justify-between gap-[10px]">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#C10007]">
            Lý do: {props.reason}
          </p>
        </div>
        <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#D4183D] text-white text-[12px] font-semibold shrink-0 whitespace-nowrap">
          Lỗi
        </span>
      </div>
    );
  }

  if (props.variant === 'INVALID_RECORDED') {
    return (
      <div className="bg-white border border-[#FECACA] rounded-[14px] px-[14px] py-[12px] min-h-[64px] flex items-center justify-between gap-[8px]">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#C10007]">
            Lý do: {props.reason}
          </p>
        </div>
        <div className="flex items-center gap-[6px] shrink-0">
          <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#D4183D] text-white text-[12px] font-semibold whitespace-nowrap">
            Lỗi
          </span>
          <button
            type="button"
            onClick={props.onDelete}
            aria-label={`Xóa kết quả lỗi của EPC ${props.epcCode}`}
            className="w-[40px] h-[40px] rounded-[10px] flex items-center justify-center text-[#D4183D] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] transition-colors cursor-pointer"
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  // COMPLETED_VALID (Source 1251:1411)
  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[14px] py-[12px] min-h-[64px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex items-center justify-between gap-[10px]">
      <div className="flex items-center gap-[10px] min-w-0 flex-1">
        <CheckCircle2
          size={20}
          className="text-[#00A63E] shrink-0"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#101828] break-all">
            {props.epcCode}
          </p>
          <p className="mt-[2px] text-[12px] text-[#4A5565]">
            {formatReceiptTransitionLabel(props.previousReceiptState)}
          </p>
        </div>
      </div>
      <span className="inline-flex items-center px-[9px] py-[4px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0 whitespace-nowrap">
        Hợp lệ
      </span>
    </div>
  );
};
