import React from 'react';
import { Warehouse } from '../../domain/models/types';
import { WarehouseSelector } from './WarehouseSelector';

export interface WarehouseContextCardProps {
  warehouses: Warehouse[];
  activeWarehouse: Warehouse | null;
  onSelectWarehouse: (warehouseId: string) => void;
  sourceReference?: string;
}

/**
 * WarehouseContextCard — Sections 8.3 & 8.4.
 * - Label: "Chọn kho làm việc" (14px, 500, #4A5565)
 * - Dropdown: WarehouseSelector
 * - Helper Text:
 *   - UNSELECTED: "Phiên làm việc thực tế sẽ phụ thuộc vào kho được chọn" (12px, muted gray)
 *   - SELECTED: "Phiên làm việc đã chọn: {warehouseName}" (12px, #00A63E, DECISION-005)
 */
export const WarehouseContextCard: React.FC<WarehouseContextCardProps> = ({
  warehouses,
  activeWarehouse,
  onSelectWarehouse,
  sourceReference = '2904:411',
}) => {
  return (
    <section
      aria-label="Ngữ cảnh kho làm việc"
      data-source-node-id={sourceReference}
      className="w-full rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] p-[16px]"
    >
      <div className="flex flex-col">
        <label className="text-[14px] font-medium leading-[20px] text-[var(--color-text-label)] mb-[8px]">
          Chọn kho làm việc
        </label>

        <WarehouseSelector
          warehouses={warehouses}
          selectedWarehouse={activeWarehouse}
          onSelect={onSelectWarehouse}
        />

        {activeWarehouse ? (
          <p
            role="status"
            className="mt-[8px] text-[12px] font-medium leading-[16px] text-[var(--color-success)]"
          >
            Phiên làm việc đã chọn: {activeWarehouse.name}
          </p>
        ) : (
          <p
            role="status"
            className="mt-[8px] text-[12px] font-normal leading-[16px] text-[var(--color-text-muted)]"
          >
            Phiên làm việc thực tế sẽ phụ thuộc vào kho được chọn
          </p>
        )}
      </div>
    </section>
  );
};
