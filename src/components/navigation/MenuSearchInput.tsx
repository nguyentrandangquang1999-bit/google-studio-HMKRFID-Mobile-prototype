import { Search } from 'lucide-react';
import React from 'react';

export interface MenuSearchInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  placeholder?: string;
  accessibleLabel?: string;
  sourceReference?: string;
}

/**
 * MenuSearchInput — Sections 8.5, 10.2, 10.6.
 * - Height: 46px, full width, border 1px solid #D1D5DC, radius 10px.
 * - Placeholder: "Tìm kiếm...", text size 16px.
 * - Search icon: 20px aligned right, muted gray; no separate search button.
 * - Disabled state (~50% opacity) when Warehouse Context is UNSELECTED.
 */
export const MenuSearchInput: React.FC<MenuSearchInputProps> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'Tìm kiếm...',
  accessibleLabel = 'Tìm kiếm chức năng',
  sourceReference = '2904:411',
}) => {
  return (
    <div
      data-source-node-id={sourceReference}
      className={`relative w-full transition-opacity duration-150 ${
        disabled ? 'opacity-50' : 'opacity-100'
      }`}
    >
      <input
        type="text"
        value={value}
        disabled={disabled}
        aria-label={accessibleLabel}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full h-[46px] rounded-[10px] border border-[var(--color-border-input)] bg-[var(--color-surface)] pl-[16px] pr-[44px] text-[16px] font-normal leading-[24px] text-[var(--color-text-primary)] placeholder:text-[var(--color-placeholder)] transition-colors ${
          disabled
            ? 'cursor-not-allowed'
            : 'focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary)]/15'
        }`}
      />
      <Search
        size={20}
        strokeWidth={1.85}
        aria-hidden="true"
        className="pointer-events-none absolute right-[16px] top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
      />
    </div>
  );
};
