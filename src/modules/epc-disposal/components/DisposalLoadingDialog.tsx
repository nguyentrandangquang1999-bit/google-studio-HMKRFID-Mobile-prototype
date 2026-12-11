import { Loader2 } from 'lucide-react';
import React from 'react';

export interface DisposalLoadingDialogProps {
  open: boolean;
}

/**
 * Processing Loading Dialog during atomic disposal completion (Source 2885:832).
 * Prevents duplicate submissions while commit is executing.
 */
export const DisposalLoadingDialog: React.FC<DisposalLoadingDialogProps> = ({
  open,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-busy="true"
      aria-labelledby="p7-loading-disposal-title"
      data-source-node-id="2885:832"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[384px] bg-white rounded-[16px] shadow-xl px-[24px] py-[28px] flex flex-col items-center text-center">
        <div className="w-[56px] h-[56px] rounded-full bg-[#EFF6FF] flex items-center justify-center">
          <Loader2
            size={32}
            className="text-[#155DFC] animate-spin"
            aria-hidden="true"
          />
        </div>
        <h2
          id="p7-loading-disposal-title"
          className="mt-[16px] text-[17px] font-semibold text-[#101828]"
        >
          Đang xử lý...
        </h2>
        <p className="mt-[6px] text-[14px] text-[#6A7282]">
          Vui lòng đợi trong giây lát
        </p>
      </div>
    </div>
  );
};
