import React from 'react';
import { ReceivingResultTabKey } from '../services/receivingSelectors';

export interface ReceivingResultTabsProps {
  activeTab: ReceivingResultTabKey;
  unscannedGroupCount: number;
  validGroupCount: number;
  invalidGroupCount: number;
  readOnlyCompleted?: boolean;
  onSelectTab: (tab: ReceivingResultTabKey) => void;
}

/**
 * Updated 29/04 Master UI Result Tabs (Nodes 2682:2, 2682:134, 2682:355, 2458:2027).
 * - Editable states: Chưa quét | Hợp lệ | Không hợp lệ (all 3 always visible even when 0).
 * - Completed read-only state: Chưa quét | Hợp lệ (hides invalid mutation tab).
 * - Counters strictly represent SKU-group counts (never raw EPC counts).
 */
export const ReceivingResultTabs: React.FC<ReceivingResultTabsProps> = ({
  activeTab,
  unscannedGroupCount,
  validGroupCount,
  invalidGroupCount,
  readOnlyCompleted = false,
  onSelectTab,
}) => {
  const tabs: Array<{
    key: ReceivingResultTabKey;
    label: string;
    count: number;
    activeText: string;
    activeBorder: string;
    badgeBg: string;
    badgeText: string;
  }> = [
    {
      key: 'UNSCANNED',
      label: 'Chưa quét',
      count: unscannedGroupCount,
      activeText: 'text-[#101828]',
      activeBorder: 'border-b-2 border-[#101828]',
      badgeBg: 'bg-[#F3F4F6]',
      badgeText: 'text-[#364153]',
    },
    {
      key: 'VALID',
      label: 'Hợp lệ',
      count: validGroupCount,
      activeText: 'text-[#008236]',
      activeBorder: 'border-b-2 border-[#00A63E]',
      badgeBg: 'bg-[#DCFCE7]',
      badgeText: 'text-[#008236]',
    },
  ];

  if (!readOnlyCompleted) {
    tabs.push({
      key: 'INVALID',
      label: 'Không hợp lệ',
      count: invalidGroupCount,
      activeText: 'text-[#C10007]',
      activeBorder: 'border-b-2 border-[#E7000B]',
      badgeBg: 'bg-[#FFE2E2]',
      badgeText: 'text-[#C10007]',
    });
  }

  return (
    <div
      className={`grid ${
        readOnlyCompleted ? 'grid-cols-2' : 'grid-cols-3'
      } border-b border-[#E5E7EB] bg-white`}
      role="tablist"
      aria-label="Phân loại nhóm SKU nhận hàng"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectTab(tab.key)}
            data-receiving-tab={tab.key}
            className={`min-h-[44px] px-[6px] py-[10px] flex items-center justify-center gap-[5px] text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              isActive
                ? `${tab.activeText} ${tab.activeBorder}`
                : 'text-[#6A7282] border-b-2 border-transparent hover:text-[#364153]'
            }`}
          >
            <span className="truncate">{tab.label}</span>
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-[6px] rounded-full text-[11px] font-semibold tabular-nums shrink-0 ${tab.badgeBg} ${tab.badgeText}`}
            >
              {tab.count}
            </span>
          </button>
        );
      })}
    </div>
  );
};
