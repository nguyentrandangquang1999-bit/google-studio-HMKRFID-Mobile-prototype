import { ArrowLeft } from 'lucide-react';
import React from 'react';

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backAriaLabel?: string;
  variant?: 'home' | 'submenu';
  sourceReference?: string;
}

/**
 * AppHeader — Sections 8.1, XI, XII, XIII.
 * - Full-width white header, ~61px height, 1px solid #E5E7EB bottom border.
 * - Home variant: Inter Bold 20px, left-aligned, no back button, no extra action icons.
 * - Submenu / Module variant: Left back button (20px icon, 40x40px touch area) + title (+ optional subtitle).
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backAriaLabel = 'Quay lại',
  variant = 'home',
  sourceReference,
}) => {
  const isHome = variant === 'home' && !onBack;

  return (
    <header
      data-source-node-id={sourceReference}
      className="sticky top-0 z-20 w-full min-h-[61px] bg-[var(--color-surface)] border-b border-[var(--color-border-default)] px-[16px] py-[8px] flex items-center"
    >
      <div className="w-full flex items-center gap-[8px] min-w-0">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={backAriaLabel}
            className="w-[40px] h-[40px] -ml-[8px] shrink-0 rounded-[10px] flex items-center justify-center text-[var(--color-text-primary)] hover:bg-[var(--color-app-background)] active:bg-[#F3F4F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <div className="min-w-0 flex-1">
          <h1
            className={
              isHome
                ? 'text-[20px] font-bold leading-[28px] tracking-[-0.45px] text-[var(--color-text-primary)] truncate'
                : subtitle
                  ? 'text-[18px] font-semibold leading-[24px] tracking-[-0.3px] text-[var(--color-text-primary)] truncate'
                  : 'text-[20px] font-semibold leading-[28px] tracking-[-0.3px] text-[var(--color-text-primary)] truncate'
            }
          >
            {title}
          </h1>
          {subtitle && (
            <p className="text-[12px] font-normal leading-[16px] text-[#6A7282] truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </header>
  );
};
