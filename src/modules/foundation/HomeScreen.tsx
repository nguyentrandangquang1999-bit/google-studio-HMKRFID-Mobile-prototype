import React, { useMemo, useState } from 'react';
import { Shield, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { AppRoutePath } from '../../app/RouteRegistry';
import { MainMenuList } from '../../components/navigation/MainMenuList';
import { MenuSearchInput } from '../../components/navigation/MenuSearchInput';
import { AppHeader } from '../../components/shared/AppHeader';
import { MobileAppShell } from '../../components/shared/MobileAppShell';
import { WarehouseContextCard } from '../../components/warehouse/WarehouseContextCard';
import { getActorRoleLabel } from '../../domain/models/permissions';
import { useActorPermission } from '../../state/auth/ActorPermissionContext';
import {
  useWarehouseContext,
  WarehouseContextState,
} from '../../state/warehouse/WarehouseContext';
import { MAIN_MENU_ITEMS, MainMenuItemDefinition } from './menuRegistry';
import { filterMainMenuItems } from './searchUtils';

export interface HomeScreenProps {
  onNavigate: (route: AppRoutePath) => void;
}

/**
 * HomeScreen (FOUNDATION-HOME) — Section VIII Specification.
 * Visual Authority: Figma Node 2904:411 (Updated Design).
 * Structure:
 * 1. App Header ("RFID Mobile")
 * 2. Warehouse Selection Card
 * 3. Search Input (margin-top 16px)
 * 4. Vertical Main Menu List (margin-top 16px, 9 items, gap 12px)
 * 5. Collapsible Demo Actor Switcher (RBAC & Warehouse Scope, FRS_DERIVED_UI)
 */
export const HomeScreen: React.FC<HomeScreenProps> = ({ onNavigate }) => {
  const {
    warehouses,
    activeWarehouse,
    contextState,
    menuSearchQuery,
    setMenuSearchQuery,
    selectWarehouse,
  } = useWarehouseContext();
  const { activeActor, demoActors, setActiveActorById } = useActorPermission();
  const [switcherExpanded, setSwitcherExpanded] = useState(false);

  const isWarehouseUnselected =
    contextState === WarehouseContextState.UNSELECTED;

  const filteredMenuItems = useMemo(() => {
    if (isWarehouseUnselected) {
      return MAIN_MENU_ITEMS;
    }
    return filterMainMenuItems(MAIN_MENU_ITEMS, menuSearchQuery);
  }, [isWarehouseUnselected, menuSearchQuery]);

  const handleSelectMenuItem = (item: MainMenuItemDefinition) => {
    if (isWarehouseUnselected) return;
    onNavigate(item.entryRoute);
  };

  return (
    <MobileAppShell screenId="FOUNDATION-HOME" sourceNodeId="2904:411">
      <AppHeader
        title="RFID Mobile"
        variant="home"
        sourceReference="2904:411"
      />

      <main className="flex-1 w-full px-[16px] pt-[16px] pb-[24px]">
        <WarehouseContextCard
          warehouses={warehouses}
          activeWarehouse={activeWarehouse}
          onSelectWarehouse={selectWarehouse}
          sourceReference="2904:411"
        />

        <div className="mt-[16px]">
          <MenuSearchInput
            value={menuSearchQuery}
            onChange={setMenuSearchQuery}
            disabled={isWarehouseUnselected}
            sourceReference="2904:411"
          />
        </div>

        <div className="mt-[16px]">
          <MainMenuList
            items={filteredMenuItems}
            disabled={isWarehouseUnselected}
            onSelectMenuItem={handleSelectMenuItem}
          />
        </div>

        <section
          data-source-node="FRS_DERIVED_UI"
          aria-label="Tài khoản Demo RBAC"
          className="mt-[16px] rounded-[12px] border border-[#E5E7EB] bg-white p-[12px] shadow-xs"
        >
          <button
            type="button"
            onClick={() => setSwitcherExpanded((prev) => !prev)}
            className="w-full flex items-center justify-between gap-[8px] text-left cursor-pointer"
          >
            <div className="flex items-center gap-[8px] min-w-0">
              <div className="w-[32px] h-[32px] rounded-[8px] bg-[#EEF2FF] text-[#4338CA] flex items-center justify-center shrink-0">
                <Shield className="w-[16px] h-[16px]" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Tài khoản thao tác (Demo RBAC)
                </div>
                <div className="text-[13px] font-semibold text-[#111827] truncate">
                  {activeActor.actorName} · {getActorRoleLabel(activeActor.role)}
                </div>
                <div className="text-[11px] text-[#4B5563]">
                  Phạm vi kho: {activeActor.allowedWarehouseIds.join(', ')}
                </div>
              </div>
            </div>
            <span className="text-[#6B7280] shrink-0">
              {switcherExpanded ? (
                <ChevronUp className="w-[18px] h-[18px]" />
              ) : (
                <ChevronDown className="w-[18px] h-[18px]" />
              )}
            </span>
          </button>

          {switcherExpanded && (
            <div className="mt-[10px] pt-[10px] border-t border-[#E5E7EB] space-y-[8px]">
              {demoActors.map((actor) => {
                const isSelected = actor.actorId === activeActor.actorId;
                return (
                  <button
                    key={actor.actorId}
                    type="button"
                    onClick={() => {
                      setActiveActorById(actor.actorId);
                      setSwitcherExpanded(false);
                    }}
                    className={`w-full text-left rounded-[10px] border px-[10px] py-[8px] transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                        : 'border-[#E5E7EB] bg-[#F9FAFB] hover:bg-[#F3F4F6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[13px] font-semibold text-[#111827]">
                        {actor.actorName}
                      </span>
                      {isSelected && (
                        <Check className="w-[15px] h-[15px] text-[#1D4ED8] shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-[#374151] mt-[2px]">
                      {getActorRoleLabel(actor.role)} · Kho:{' '}
                      {actor.allowedWarehouseIds.join(', ')}
                    </div>
                    <div className="text-[11px] text-[#6B7280] mt-[2px]">
                      {actor.description}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </MobileAppShell>
  );
};
