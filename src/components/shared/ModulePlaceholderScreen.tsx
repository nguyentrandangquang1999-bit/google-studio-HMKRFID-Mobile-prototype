import React from 'react';
import {
  ModuleId,
  ModuleImplementationStatus,
} from '../../app/ModuleRegistry';
import { Warehouse } from '../../domain/models/types';
import { AppHeader } from './AppHeader';
import { MobileAppShell } from './MobileAppShell';

export interface ModulePlaceholderScreenProps {
  moduleId: ModuleId;
  title: string;
  routeId: string;
  implementationStatus: ModuleImplementationStatus;
  activeWarehouse: Warehouse | null;
  onBack: () => void;
}

/**
 * ModulePlaceholderScreen — Section XIII Specification.
 * Single shared neutral destination for PENDING_MODULE and OUT_OF_SCOPE routes.
 * Displays truthful status text with zero fake document lists, forms, or non-working buttons.
 */
export const ModulePlaceholderScreen: React.FC<ModulePlaceholderScreenProps> = ({
  moduleId,
  title,
  routeId,
  implementationStatus,
  activeWarehouse,
  onBack,
}) => {
  const isOutOfScope =
    implementationStatus === ModuleImplementationStatus.OUT_OF_SCOPE;

  const message = isOutOfScope
    ? 'Chức năng chưa nằm trong phạm vi triển khai hiện tại.'
    : 'Chức năng sẽ được triển khai ở giai đoạn tiếp theo.';

  return (
    <MobileAppShell screenId={`PLACEHOLDER-${moduleId}`}>
      <AppHeader
        title={title}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại"
      />

      <main
        data-module-id={moduleId}
        data-route-id={routeId}
        data-implementation-status={implementationStatus}
        className="flex-1 w-full p-[16px]"
      >
        <section className="w-full rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] px-[16px] py-[24px]">
          <p className="text-[15px] font-medium leading-[22px] text-[var(--color-text-primary)]">
            {message}
          </p>

          {activeWarehouse && (
            <p className="mt-[8px] text-[12px] font-medium leading-[16px] text-[var(--color-success)]">
              Phiên làm việc đã chọn: {activeWarehouse.name}
            </p>
          )}
        </section>
      </main>
    </MobileAppShell>
  );
};
