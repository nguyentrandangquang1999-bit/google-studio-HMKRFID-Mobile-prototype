import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Warehouse } from '../../domain/models/types';
import { mockDomainRepository } from '../../services/repositories/mockRepository';

export enum WarehouseContextState {
  UNSELECTED = 'UNSELECTED',
  SELECTED = 'SELECTED',
}

export interface WarehouseSwitchCheckResult {
  allowed: boolean;
  reason?: string;
}

export type WarehouseSwitchGuard = (
  currentWarehouseId: string | null,
  nextWarehouseId: string
) => WarehouseSwitchCheckResult;

export interface WarehouseContextValue {
  warehouses: Warehouse[];
  activeWarehouseId: string | null;
  activeWarehouse: Warehouse | null;
  contextState: WarehouseContextState;
  menuSearchQuery: string;
  setMenuSearchQuery: (query: string) => void;
  selectWarehouse: (warehouseId: string) => WarehouseSwitchCheckResult;
  canSwitchWarehouse: (nextWarehouseId: string) => WarehouseSwitchCheckResult;
  registerSwitchGuard: (guardId: string, guardFn: WarehouseSwitchGuard) => () => void;
}

const WarehouseContext = createContext<WarehouseContextValue | undefined>(undefined);

export const WarehouseProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  // Initial app state per Section 10.1 & AC-004: UNSELECTED (activeWarehouseId = null)
  const [activeWarehouseId, setActiveWarehouseId] = useState<string | null>(null);
  const [menuSearchQuery, setMenuSearchQuery] = useState<string>('');
  const guardsRef = useRef<Map<string, WarehouseSwitchGuard>>(new Map());

  const warehouses = useMemo(() => mockDomainRepository.getWarehouses(), []);

  const activeWarehouse = useMemo(
    () => mockDomainRepository.getWarehouseById(activeWarehouseId),
    [activeWarehouseId]
  );

  const contextState =
    activeWarehouse !== null
      ? WarehouseContextState.SELECTED
      : WarehouseContextState.UNSELECTED;

  const canSwitchWarehouse = useCallback(
    (nextWarehouseId: string): WarehouseSwitchCheckResult => {
      const targetExists = mockDomainRepository.getWarehouseById(nextWarehouseId);
      if (!targetExists) {
        return {
          allowed: false,
          reason: 'Kho làm việc không hợp lệ.',
        };
      }

      for (const guard of guardsRef.current.values()) {
        const result = guard(activeWarehouseId, nextWarehouseId);
        if (!result.allowed) {
          return result;
        }
      }

      return { allowed: true };
    },
    [activeWarehouseId]
  );

  const registerSwitchGuard = useCallback(
    (guardId: string, guardFn: WarehouseSwitchGuard) => {
      guardsRef.current.set(guardId, guardFn);
      return () => {
        guardsRef.current.delete(guardId);
      };
    },
    []
  );

  const selectWarehouse = useCallback(
    (warehouseId: string): WarehouseSwitchCheckResult => {
      if (warehouseId === activeWarehouseId) {
        return { allowed: true };
      }

      const guardCheck = canSwitchWarehouse(warehouseId);
      if (!guardCheck.allowed) {
        return guardCheck;
      }

      // Section 10.5: Update Warehouse Context & clear transient Menu Search
      // without mutating or deleting any domain data or EPC ownership.
      setActiveWarehouseId(warehouseId);
      setMenuSearchQuery('');
      return { allowed: true };
    },
    [activeWarehouseId, canSwitchWarehouse]
  );

  const value = useMemo<WarehouseContextValue>(
    () => ({
      warehouses,
      activeWarehouseId,
      activeWarehouse,
      contextState,
      menuSearchQuery,
      setMenuSearchQuery,
      selectWarehouse,
      canSwitchWarehouse,
      registerSwitchGuard,
    }),
    [
      warehouses,
      activeWarehouseId,
      activeWarehouse,
      contextState,
      menuSearchQuery,
      selectWarehouse,
      canSwitchWarehouse,
      registerSwitchGuard,
    ]
  );

  return (
    <WarehouseContext.Provider value={value}>
      {children}
    </WarehouseContext.Provider>
  );
};

export function useWarehouseContext(): WarehouseContextValue {
  const ctx = useContext(WarehouseContext);
  if (!ctx) {
    throw new Error('useWarehouseContext must be used within a WarehouseProvider');
  }
  return ctx;
}
