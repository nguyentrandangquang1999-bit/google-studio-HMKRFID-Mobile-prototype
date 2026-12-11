import React from 'react';
import { MainMenuItemDefinition } from '../../modules/foundation/menuRegistry';
import { EmptyState } from '../shared/EmptyState';
import { MainMenuCard } from './MainMenuCard';

export interface MainMenuListProps {
  items: MainMenuItemDefinition[];
  disabled?: boolean;
  onSelectMenuItem: (item: MainMenuItemDefinition) => void;
  emptyMessage?: string;
}

/**
 * MainMenuList — Sections 8.6 & 10.6.
 * Single vertical column with 12px gap; displays EmptyState when search yields zero matches.
 */
export const MainMenuList: React.FC<MainMenuListProps> = ({
  items,
  disabled = false,
  onSelectMenuItem,
  emptyMessage = 'Không tìm thấy chức năng phù hợp',
}) => {
  if (items.length === 0) {
    return <EmptyState message={emptyMessage} />;
  }

  return (
    <nav aria-label="Danh sách chức năng chính" className="w-full">
      <ul className="m-0 p-0 list-none flex flex-col gap-[12px]">
        {items.map((item) => (
          <li key={item.id}>
            <MainMenuCard
              item={item}
              disabled={disabled}
              onClick={onSelectMenuItem}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
};
