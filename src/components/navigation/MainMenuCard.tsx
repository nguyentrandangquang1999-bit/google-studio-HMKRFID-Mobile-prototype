import { ChevronRight } from 'lucide-react';
import React from 'react';
import { MainMenuItemDefinition } from '../../modules/foundation/menuRegistry';
import { MenuIcon } from '../shared/MenuIcon';

export interface MainMenuCardProps {
  item: MainMenuItemDefinition;
  disabled?: boolean;
  onClick: (item: MainMenuItemDefinition) => void;
  sourceReference?: string;
}

/**
 * MainMenuCard — Section 8.7 & Section III (Updated Design Baseline).
 * - Full width, white surface, 1px border #E5E7EB, radius 10px, min-height 78px, padding ~16–17px.
 * - Left: 40x40px #2B7FFF icon container (radius 10px) with 20x20px white outline icon.
 * - Center: Title (16px semibold, -0.31px) + Description (14px medium, #6A7282, -0.15px).
 * - Right: 20px muted gray ChevronRight.
 * - Entire card is interactive when enabled; ~35% visual opacity and non-interactive when disabled.
 */
export const MainMenuCard: React.FC<MainMenuCardProps> = ({
  item,
  disabled = false,
  onClick,
  sourceReference,
}) => {
  const handleClick = () => {
    if (disabled) return;
    onClick(item);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={disabled}
      aria-label={`${item.title} — ${item.description}`}
      data-menu-id={item.id}
      data-source-node-id={sourceReference ?? item.sourceNodeId}
      onClick={handleClick}
      className={`w-full min-h-[78px] rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] p-[16px] flex items-center gap-[12px] text-left transition-colors ${
        disabled
          ? 'opacity-35 cursor-not-allowed'
          : 'opacity-100 hover:border-[#CBD5E1] active:bg-[#F9FAFB] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]'
      }`}
    >
      <div className="w-[40px] h-[40px] shrink-0 rounded-[10px] bg-[var(--color-primary)] text-white flex items-center justify-center">
        <MenuIcon iconKey={item.iconKey} size={20} strokeWidth={1.9} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-center gap-[2px]">
        <span className="text-[16px] font-semibold leading-[24px] tracking-[-0.31px] text-[var(--color-text-primary)] break-words">
          {item.title}
        </span>
        <span className="text-[14px] font-medium leading-[20px] tracking-[-0.15px] text-[var(--color-text-secondary)] break-words">
          {item.description}
        </span>
      </div>

      <ChevronRight
        size={20}
        strokeWidth={1.9}
        aria-hidden="true"
        className="shrink-0 text-[var(--color-text-muted)]"
      />
    </button>
  );
};
