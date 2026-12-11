import { CheckCircle2 } from 'lucide-react';
import React from 'react';

export interface DisposalSuccessDialogProps {
  open: boolean;
  documentCode: string;
  onAcknowledge: () => void;
}

/**
 * Completion Success Dialog (Source 2885:838).
 * Displays actual completed document code and navigates cleanly on "Đồng ý".
 */
export const DisposalSuccessDialog: React.FC<DisposalSuccessDialogProps> = ({
  open,
  documentCode,
  onAcknowledge,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p7-success-disposal-title"
      data-source-node-id="2885:838"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[16px] shadow-xl p-[24px] flex flex-col items-center text-center">
        <div className="w-[64px] h-[64px] rounded-full bg-[#DCFCE7] flex items-center justify-center">
          <CheckCircle2 size={36} className="text-[#00A63E]" aria-hidden="true" />
        </div>

        <h2
          id="p7-success-disposal-title"
          className="mt-[16px] text-[18px] font-bold text-[#00A63E]"
        >
          Hoàn thành xuất huỷ!
        </h2>

        <div className="w-full mt-[16px] bg-[#F0FDF4] border border-[#B9F8CF] rounded-[10px] py-[12px] px-[14px]">
          <p className="text-[14px] text-[#364153]">
            Mã phiếu:{' '}
            <span className="font-bold text-[#101828]">{documentCode}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onAcknowledge}
          className="w-full h-[46px] mt-[20px] rounded-[10px] bg-[#030213] hover:bg-[#1E1E2E] text-[15px] font-semibold text-white transition-colors cursor-pointer"
        >
          Đồng ý
        </button>
      </div>
    </div>
  );
};
