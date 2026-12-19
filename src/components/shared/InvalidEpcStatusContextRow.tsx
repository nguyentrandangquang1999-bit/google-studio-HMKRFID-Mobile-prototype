import React from 'react';

export interface InvalidEpcStatusContextRowProps {
  statusLabel: string;
  contextLabel?: string | null;
  className?: string;
}

/**
 * Standardized current EPC lifecycle status pill + warehouse/batch context row
 * for Invalid EPC cards across all applicable modules (P1, P2, P3, P5, P7, P8/P9, P10).
 * Renders directly above the "Lý do: ..." rejection line.
 */
export const InvalidEpcStatusContextRow: React.FC<
  InvalidEpcStatusContextRowProps
> = ({ statusLabel, contextLabel, className = 'mt-[6px]' }) => {
  if (!statusLabel) return null;

  return (
    <div
      data-invalid-epc-status-row="true"
      className={`flex items-center flex-wrap gap-[6px] ${className}`}
    >
      <span className="inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold bg-[#FFE2E2] text-[#C10007]">
        {statusLabel}
      </span>
      {contextLabel && (
        <span className="text-[12px] text-[#4A5565] break-words">
          {contextLabel}
        </span>
      )}
    </div>
  );
};
