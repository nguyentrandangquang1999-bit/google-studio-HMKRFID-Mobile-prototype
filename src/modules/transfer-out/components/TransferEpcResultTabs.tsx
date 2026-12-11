import React from 'react';

export type EpcResultTabKey = 'VALID' | 'INVALID';

export interface TransferEpcResultTabsProps {
  activeTab: EpcResultTabKey;
  onTabChange: (tab: EpcResultTabKey) => void;
  validCount: number;
  invalidCount: number;
  validLabel?: string;
  invalidLabel?: string;
}

/**
 * Result tabs for Updated 29/04 RFID editor (2468:3 / 2468:118) and Raw Scanner (371:58 / 371:150).
 * Dynamically computes and renders live counts with semantic badges.
 */
export const TransferEpcResultTabs: React.FC<TransferEpcResultTabsProps> = ({
  activeTab,
  onTabChange,
  validCount,
  invalidCount,
  validLabel = 'Quét hợp lệ',
  invalidLabel = 'Quét không hợp lệ',
}) => {
  return (
    <div
      role="tablist"
      className="w-full grid grid-cols-2 border-b border-[#E5E7EB] bg-white rounded-t-[12px]"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'VALID'}
        onClick={() => onTabChange('VALID')}
        className={`relative py-[12px] px-[8px] flex items-center justify-center gap-[6px] text-[14px] font-medium transition-colors cursor-pointer ${
          activeTab === 'VALID'
            ? 'text-[#155DFC]'
            : 'text-[#4A5565] hover:text-[#101828]'
        }`}
      >
        <span className="truncate">{validLabel}</span>
        <span
          className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-[6px] rounded-full text-[12px] font-semibold tabular-nums ${
            validCount > 0
              ? 'bg-[#DCFCE7] text-[#008236]'
              : 'bg-[#F3F4F6] text-[#6A7282]'
          }`}
        >
          {validCount}
        </span>
        {activeTab === 'VALID' && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#155DFC]"
          />
        )}
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'INVALID'}
        onClick={() => onTabChange('INVALID')}
        className={`relative py-[12px] px-[8px] flex items-center justify-center gap-[6px] text-[14px] font-medium transition-colors cursor-pointer ${
          activeTab === 'INVALID'
            ? 'text-[#155DFC]'
            : 'text-[#4A5565] hover:text-[#101828]'
        }`}
      >
        <span className="truncate">{invalidLabel}</span>
        <span
          className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-[6px] rounded-full text-[12px] font-semibold tabular-nums ${
            invalidCount > 0
              ? 'bg-[#FEE2E2] text-[#C10007]'
              : 'bg-[#F3F4F6] text-[#6A7282]'
          }`}
        >
          {invalidCount}
        </span>
        {activeTab === 'INVALID' && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#155DFC]"
          />
        )}
      </button>
    </div>
  );
};
