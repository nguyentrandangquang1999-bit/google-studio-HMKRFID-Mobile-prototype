import React from 'react';
import { AppRoutePath } from '../../app/RouteRegistry';
import { SubmenuItemDefinition } from '../../modules/foundation/menuRegistry';
import { AppHeader } from '../shared/AppHeader';
import { MobileAppShell } from '../shared/MobileAppShell';
import { SubmenuCard } from './SubmenuCard';

export interface SubmenuScreenProps {
  screenId: string;
  title: string;
  items: SubmenuItemDefinition[];
  sourceNodeId: string;
  onBack: () => void;
  onNavigate: (route: AppRoutePath) => void;
}

/**
 * SubmenuScreen — Reusable screen layout shared by:
 * 1. Packing List & Nhập hàng Submenu (FOUNDATION-PACKING-RECEIVING, Node 1710:262)
 * 2. Xử lý Chênh lệch Submenu (FOUNDATION-DISCREPANCY, Node 2885:84)
 */
export const SubmenuScreen: React.FC<SubmenuScreenProps> = ({
  screenId,
  title,
  items,
  sourceNodeId,
  onBack,
  onNavigate,
}) => {
  const handleCardSelect = (item: SubmenuItemDefinition) => {
    if (!item.entryRoute) return;
    onNavigate(item.entryRoute);
  };

  return (
    <MobileAppShell screenId={screenId} sourceNodeId={sourceNodeId}>
      <AppHeader
        title={title}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại màn hình chính"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 w-full p-[16px]">
        <ul className="m-0 p-0 list-none flex flex-col gap-[12px]">
          {items.map((item) => (
            <li key={item.id}>
              <SubmenuCard item={item} onClick={handleCardSelect} />
            </li>
          ))}
        </ul>
      </main>
    </MobileAppShell>
  );
};
