import { Check, ChevronDown } from 'lucide-react';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Warehouse } from '../../domain/models/types';

export interface WarehouseSelectorProps {
  warehouses: Warehouse[];
  selectedWarehouse: Warehouse | null;
  onSelect: (warehouseId: string) => void;
  disabled?: boolean;
  accessibleLabel?: string;
  sourceReference?: string;
}

/**
 * WarehouseSelector — Section 8.3 & DECISION-006.
 * Accessible dropdown displaying the selected warehouse name clearly inside the control
 * (per supporting source 1710:129) or a muted placeholder when UNSELECTED.
 */
export const WarehouseSelector: React.FC<WarehouseSelectorProps> = ({
  warehouses,
  selectedWarehouse,
  onSelect,
  disabled = false,
  accessibleLabel = 'Chọn kho làm việc',
  sourceReference = '1710:129',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!isOpen) return;

    const handleOutsidePointer = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => !prev);
  };

  const handleSelectOption = (warehouseId: string) => {
    onSelect(warehouseId);
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      data-source-node-id={sourceReference}
      className="relative w-full"
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onClick={handleToggle}
        className={`w-full min-h-[38px] px-[12px] py-[7px] rounded-[10px] border bg-[var(--color-surface)] flex items-center justify-between gap-[8px] text-left transition-colors ${
          disabled
            ? 'border-[var(--color-border-input)] opacity-50 cursor-not-allowed'
            : isOpen
              ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/15 cursor-pointer'
              : 'border-[var(--color-border-input)] hover:border-[#9CA3AF] cursor-pointer'
        } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]`}
      >
        <span
          className={`text-[16px] font-normal leading-[22px] truncate ${
            selectedWarehouse
              ? 'text-[var(--color-text-primary)]'
              : 'text-[var(--color-placeholder)]'
          }`}
        >
          {selectedWarehouse ? selectedWarehouse.name : 'Chọn kho làm việc...'}
        </span>

        <ChevronDown
          size={18}
          strokeWidth={1.9}
          aria-hidden="true"
          className={`shrink-0 text-[var(--color-text-secondary)] transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && !disabled && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={accessibleLabel}
          className="absolute left-0 right-0 z-30 mt-[6px] rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] py-[4px] shadow-sm"
        >
          {warehouses.map((warehouse) => {
            const isSelected = selectedWarehouse?.id === warehouse.id;
            return (
              <li
                key={warehouse.id}
                role="option"
                aria-selected={isSelected}
              >
                <button
                  type="button"
                  onClick={() => handleSelectOption(warehouse.id)}
                  className={`w-full min-h-[42px] px-[12px] py-[8px] flex items-center justify-between gap-[8px] text-left text-[16px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--color-primary-light)] text-[var(--color-text-primary)] font-medium'
                      : 'text-[var(--color-text-primary)] hover:bg-[var(--color-app-background)]'
                  }`}
                >
                  <span className="truncate">{warehouse.name}</span>
                  {isSelected && (
                    <Check
                      size={16}
                      strokeWidth={2.2}
                      className="shrink-0 text-[var(--color-primary)]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
