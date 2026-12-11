import React from 'react';

export type EpcBatchTabKey = 'UNSCANNED' | 'VALID' | 'INVALID';

interface EpcBatchResultTabsProps {
  activeTab: EpcBatchTabKey;
  onChangeTab: (tab: EpcBatchTabKey) => void;
  unscannedCount: number;
  validCount: number;
  invalidCount: number;
}

/**
 * Three-tab EPC reconciliation bar (Chưa quét | Quét hợp lệ | Quét không hợp lệ)
 * with semantic counter badges beneath each label and blue active underline (Section XV & XVIII).
 */
export const EpcBatchResultTabs: React.FC<EpcBatchResultTabsProps> = ({
  activeTab,
  onChangeTab,
  unscannedCount,
  validCount,
  invalidCount,
}) => {
  const tabs: Array<{
    key: EpcBatchTabKey;
    label: string;
    count: number;
    badgeClass: string;
  }> = [
    {
      key: 'UNSCANNED',
      label: 'Chưa quét',
      count: unscannedCount,
      badgeClass: 'bg-[#F3F4F6] text-[#364153]',
    },
    {
      key: 'VALID',
      label: 'Quét hợp lệ',
      count: validCount,
      badgeClass: 'bg-[#DCFCE7] text-[#008236]',
    },
    {
      key: 'INVALID',
      label: 'Quét không hợp lệ',
      count: invalidCount,
      badgeClass: 'bg-[#FFE2E2] text-[#C10007]',
    },
  ];

  return (
    <div
      role="tablist"
      aria-label="Phân loại danh sách EPC"
      className="grid grid-cols-3 border-b border-[#E5E7EB] bg-white"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChangeTab(tab.key)}
            className={`relative flex flex-col items-center justify-center gap-[5px] py-[10px] px-[4px] min-h-[58px] transition-colors cursor-pointer ${
              isActive
                ? 'text-[#155DFC]'
                : 'text-[#4A5565] hover:text-[#101828]'
            }`}
          >
            <span className="text-[12px] leading-[15px] font-semibold text-center">
              {tab.label}
            </span>
            <span
              className={`inline-flex items-center justify-center min-w-[26px] h-[20px] px-[7px] rounded-[6px] text-[12px] font-bold tabular-nums ${tab.badgeClass}`}
            >
              {tab.count}
            </span>
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-[8px] right-[8px] h-[2.5px] rounded-t-full bg-[#155DFC]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
};
