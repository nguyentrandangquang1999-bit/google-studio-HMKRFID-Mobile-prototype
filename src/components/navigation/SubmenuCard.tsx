import { ChevronRight } from 'lucide-react';
import React from 'react';
import { ModuleImplementationStatus } from '../../app/ModuleRegistry';
import { SubmenuItemDefinition } from '../../modules/foundation/menuRegistry';
import { MenuIcon } from '../shared/MenuIcon';

export interface SubmenuCardProps {
  item: SubmenuItemDefinition;
  disabled?: boolean;
  onClick: (item: SubmenuItemDefinition) => void;
  sourceReference?: string;
}

/**
 * SubmenuCard — Sections XI & XII (Nodes 1710:262 & 2885:84).
 * - Min-height ~86px, border 1px solid #E5E7EB, radius 10px, padding 16px, internal gap 16px.
 * - 48x48px tinted icon container (Light orange + orange outline OR Light red + red outline).
 * - Title ~20px medium/semibold, Description 14px #6A7282, right ChevronRight 20px.
 * - Enforces disabled state for DISABLED_CANCELLED items (e.g., P6 Yêu cầu điều chỉnh).
 */
export const SubmenuCard: React.FC<SubmenuCardProps> = ({
  item,
  disabled = false,
  onClick,
  sourceReference,
}) => {
  const isCancelledOrDisabled =
    disabled ||
    item.implementationStatus === ModuleImplementationStatus.DISABLED_CANCELLED ||
    item.entryRoute === null;

  const iconContainerStyle =
    item.iconTheme === 'ORANGE'
      ? 'bg-[var(--color-accent-orange-bg)] text-[var(--color-accent-orange-fg)]'
      : 'bg-[var(--color-accent-red-bg)] text-[var(--color-accent-red-fg)]';

  const handleClick = () => {
    if (isCancelledOrDisabled) return;
    onClick(item);
  };

  return (
    <button
      type="button"
      disabled={isCancelledOrDisabled}
      aria-disabled={isCancelledOrDisabled}
      aria-label={`${item.title} — ${item.description}`}
      data-submenu-id={item.id}
      data-source-node-id={sourceReference ?? item.sourceNodeId}
      onClick={handleClick}
      className={`w-full min-h-[86px] rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] p-[16px] flex items-center gap-[16px] text-left transition-colors ${
        isCancelledOrDisabled
          ? 'opacity-45 cursor-not-allowed'
          : 'opacity-100 hover:border-[#CBD5E1] active:bg-[#F9FAFB] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]'
      }`}
    >
      <div
        className={`w-[48px] h-[48px] shrink-0 rounded-[10px] flex items-center justify-center ${iconContainerStyle}`}
      >
        <MenuIcon iconKey={item.iconKey} size={22} strokeWidth={1.9} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-center gap-[2px]">
        <span className="text-[20px] font-medium leading-[26px] tracking-[-0.25px] text-[var(--color-text-primary)] break-words">
          {item.title}
        </span>
        <span className="text-[14px] font-normal leading-[20px] text-[var(--color-text-secondary)] break-words">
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
