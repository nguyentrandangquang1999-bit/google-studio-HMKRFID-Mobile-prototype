import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EMPTY_P3_LIST_FILTERS,
  LocationScanMode,
  LocationTransferOperation,
  P3DestinationScopeSnapshot,
  P3ListFilterCriteria,
  P3LocationScopeLevel,
  P3ResultTabKey,
  P3WarehouseMovableSkuCatalog,
  ResolvedLocationHierarchy,
  ResolvedP3DestinationScope,
} from '../../../domain/models/locationTransfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import {
  ensureP1BulkDemoFixturesSeeded,
  ensureP1MasterFixturesSeeded,
} from '../../transfer-out/services/transferFixtureProvider';
import { P3_ROUTE_PATHS } from '../p3Routes';
import { ensureP3FixturesSeeded } from '../services/locationFixtureProvider';
import { resolveP3DestinationScope } from '../services/locationHierarchyService';
import {
  LiveLocationGuardState,
  LocationNavigationBlockReason,
  PendingLocationCompletionSuccess,
} from '../services/locationNavigationGuard';
import {
  commitP3ScanRecordAutoFix,
  completeLocationTransfer,
  LocationTransferMutationResult,
} from '../services/locationTransferService';
import {
  buildP3LocationScopeSnapshot,
  buildP3WarehouseMovableSkuCatalog,
  mergeP3ScanBatchIntoOperation,
  removeSkusFromP3Operation,
  removeValidEpcsFromP3Operation,
} from '../services/locationTransferValidation';

export type P3SubScreenOriginPath =
  | typeof P3_ROUTE_PATHS.SETUP
  | typeof P3_ROUTE_PATHS.RESULTS;

export interface LocationEpcDetailSelection {
  skuKey: string;
  mode: 'UNSCANNED' | 'VALID' | 'INVALID';
  originPath?: P3SubScreenOriginPath;
}

export interface PendingLocationNavigationGuard {
  kind: Exclude<LocationNavigationBlockReason, null>;
  onProceed: () => void;
}

export interface LocationTransferContextValue {
  dataset: SharedDomainDataset;

  // Authoritative 4-level destination working state (Kho -> Phòng -> Kệ -> Ô)
  selectedWarehouseId: string | null;
  selectedRoomId: string | null;
  selectedShelfId: string | null;
  selectedBinId: string | null;
  destinationScopeLevel: P3LocationScopeLevel | null;
  destinationLocationId: string | null;
  destinationLocationPath: string | null;
  destinationScope: ResolvedP3DestinationScope | null;
  destinationSnapshot: P3DestinationScopeSnapshot | null;
  warehouseMovableCatalog: P3WarehouseMovableSkuCatalog | null;

  setManualWarehouse: (warehouseId: string | null) => void;
  setManualRoom: (roomId: string | null) => void;
  setManualShelf: (shelfId: string | null) => void;
  setManualBin: (binId: string | null) => void;
  applyConfirmedQrDestinationScope: (scope: ResolvedP3DestinationScope) => void;
  /** Backwards-compatible wrapper for leaf hierarchy QR callbacks */
  applyConfirmedQrDestination: (hierarchy: ResolvedLocationHierarchy) => void;

  // Local Scan selected SKU cards (Bulk & Single management inside Chưa quét tab)
  localSelectedSkuIds: string[];
  addLocalScanSku: (skuId: string) => void;
  addLocalScanSkusBatch: (skuIds: readonly string[]) => number;
  removeLocalScanSku: (
    skuId: string,
    options?: { alsoRemoveRecordedEpcs?: boolean }
  ) => void;
  removeLocalScanSkusBatch: (
    skuIds: readonly string[],
    options?: { alsoRemoveRecordedEpcs?: boolean }
  ) => number;

  // Active RFID scanner launch context
  activeScanMode: LocationScanMode;
  activeLocalSkuId: string | null;
  activeLocalSkuCode: string | null;
  scannerOriginPath: P3SubScreenOriginPath;
  prepareGlobalScan: (originPath?: P3SubScreenOriginPath) => boolean;
  prepareLocalScan: (
    skuId: string,
    skuCode: string,
    originPath?: P3SubScreenOriginPath
  ) => boolean;

  // Recorded operation & result screen state
  activeOperation: LocationTransferOperation | null;
  activeResultTab: P3ResultTabKey;
  setActiveResultTab: (tab: P3ResultTabKey) => void;
  epcDetailSelection: LocationEpcDetailSelection | null;
  openEpcDetail: (selection: LocationEpcDetailSelection) => void;
  closeEpcDetail: () => void;

  recordScannedBatch: (rawEpcCodes: string[]) => {
    success: boolean;
    validCount: number;
    invalidCount: number;
    autoFixedCount?: number;
    duplicateCount: number;
    errorMessage?: string;
  };
  removeInvalidEpcs: (epcCodes: string[]) => void;
  removeValidEpcs: (epcCodes: string[]) => number;
  discardActiveOperation: () => void;
  startNewLocationTransfer: () => void;

  // History List & Read-Only Detail state (Refinement #13 REQ-07)
  selectedHistoryOperationId: string | null;
  openMovementDetail: (operationId: string) => void;
  closeMovementDetail: () => void;
  listSearchQuery: string;
  setListSearchQuery: (query: string) => void;
  listFilters: P3ListFilterCriteria;
  setListFilters: (filters: P3ListFilterCriteria) => void;
  clearListFilters: () => void;

  // Synchronous navigation & scanner guard state
  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  getLiveGuardState: () => LiveLocationGuardState;
  pendingNavigationGuard: PendingLocationNavigationGuard | null;
  requestGuardedNavigation: (
    kind: Exclude<LocationNavigationBlockReason, null>,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;

  // Completion & post-success reset
  isMutating: boolean;
  injectNextCompletionFailure: boolean;
  setInjectNextCompletionFailure: (enabled: boolean) => void;
  controlledFailureReason: string;
  setControlledFailureReason: (reason: string) => void;
  pendingCompletionSuccess: PendingLocationCompletionSuccess | null;
  completeCurrentOperation: () => LocationTransferMutationResult;
  resetWorkflowAfterCompletion: () => void;

  // Toast feedback
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const LocationTransferContext = createContext<
  LocationTransferContextValue | undefined
>(undefined);

function createLocationOperationId(): string {
  return `LOC-TRF-OP-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;
}

export const LocationTransferProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { activeWarehouseId, registerSwitchGuard } = useWarehouseContext();
  const { activeActor } = useActorPermission();
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );

  // 4-level cascading destination selection state (Kho -> Phòng -> Kệ -> Ô)
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(
    null
  );
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(null);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);
  const [destinationScopeLevel, setDestinationScopeLevel] =
    useState<P3LocationScopeLevel | null>(null);
  const [destinationLocationId, setDestinationLocationId] = useState<
    string | null
  >(null);
  const [destinationLocationPath, setDestinationLocationPath] = useState<
    string | null
  >(null);

  // Local Scan selected SKU IDs
  const [localSelectedSkuIds, setLocalSelectedSkuIds] = useState<string[]>([]);

  // Active Scanner mode
  const [activeScanMode, setActiveScanMode] = useState<LocationScanMode>(
    LocationScanMode.GLOBAL
  );
  const [activeLocalSkuId, setActiveLocalSkuId] = useState<string | null>(null);
  const [activeLocalSkuCode, setActiveLocalSkuCode] = useState<string | null>(
    null
  );
  const [scannerOriginPath, setScannerOriginPath] =
    useState<P3SubScreenOriginPath>(P3_ROUTE_PATHS.SETUP);

  // Active recorded operation
  const [activeOperation, setActiveOperation] =
    useState<LocationTransferOperation | null>(null);
  const [activeResultTab, setActiveResultTab] =
    useState<P3ResultTabKey>('UNSCANNED');
  const [epcDetailSelection, setEpcDetailSelection] =
    useState<LocationEpcDetailSelection | null>(null);

  // History List & Read-Only Detail state
  const [selectedHistoryOperationId, setSelectedHistoryOperationId] = useState<
    string | null
  >(null);
  const [listSearchQuery, setListSearchQuery] = useState<string>('');
  const [listFilters, setListFilters] = useState<P3ListFilterCriteria>(
    EMPTY_P3_LIST_FILTERS
  );

  // Guard & mutation state
  const [hasPendingScanAttempt, setHasPendingScanAttemptState] =
    useState<boolean>(false);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<PendingLocationNavigationGuard | null>(null);
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [injectNextCompletionFailure, setInjectNextCompletionFailure] =
    useState<boolean>(false);
  const [controlledFailureReason, setControlledFailureReason] =
    useState<string>('Lỗi đồng bộ hệ thống (Mô phỏng thất bại)');
  const [pendingCompletionSuccess, setPendingCompletionSuccess] =
    useState<PendingLocationCompletionSuccess | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Synchronous authoritative guard refs prevent stale closure popups on same-tick navigation
  const hasPendingScanAttemptRef = useRef<boolean>(false);
  const hasActiveResultsRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    hasPendingScanAttemptRef.current = pending;
    setHasPendingScanAttemptState(pending);
  }, []);

  const getLiveGuardState = useCallback<() => LiveLocationGuardState>(
    () => ({
      hasPendingScanAttempt: hasPendingScanAttemptRef.current,
      hasActiveResults: hasActiveResultsRef.current,
    }),
    []
  );

  // Derived canonical destination scope & destination-scoped SKU/EPC snapshot
  const destinationScope = useMemo<ResolvedP3DestinationScope | null>(() => {
    if (!activeWarehouseId || !destinationLocationId) return null;
    const res = resolveP3DestinationScope(
      dataset,
      activeWarehouseId,
      destinationLocationId
    );
    return res.valid && res.scope ? res.scope : null;
  }, [dataset, activeWarehouseId, destinationLocationId]);

  const destinationSnapshot = useMemo<P3DestinationScopeSnapshot | null>(() => {
    if (!activeWarehouseId || !destinationLocationId) return null;
    return buildP3LocationScopeSnapshot(
      dataset,
      activeWarehouseId,
      destinationLocationId
    );
  }, [dataset, activeWarehouseId, destinationLocationId]);

  const warehouseMovableCatalog =
    useMemo<P3WarehouseMovableSkuCatalog | null>(() => {
      if (!activeWarehouseId || !destinationLocationId) return null;
      return buildP3WarehouseMovableSkuCatalog(
        dataset,
        activeWarehouseId,
        destinationLocationId
      );
    }, [dataset, activeWarehouseId, destinationLocationId]);

  // Seed P1 (master + bulk demo) then P3 (hierarchical locations + sub-location diversity) non-destructively once
  useEffect(() => {
    ensureP1MasterFixturesSeeded(mockDomainRepository);
    ensureP1BulkDemoFixturesSeeded(mockDomainRepository);
    ensureP3FixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());
    const unsub = mockDomainRepository.subscribe((next) => {
      setDataset(next);
    });
    return () => {
      unsub();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Guard warehouse switch if an unrecorded scan or active uncompleted result exists
  useEffect(() => {
    const unregister = registerSwitchGuard(
      'P3_LOCATION_TRANSFER_GUARD',
      (currentWh, nextWh) => {
        if (currentWh && currentWh !== nextWh) {
          if (hasPendingScanAttemptRef.current) {
            return {
              allowed: false,
              reason:
                'Đang có phiên quét chuyển vị trí chưa ghi nhận. Vui lòng ghi nhận hoặc hủy quét trước khi đổi kho.',
            };
          }
          if (hasActiveResultsRef.current) {
            return {
              allowed: false,
              reason:
                'Đang có kết quả quét chuyển vị trí chưa hoàn thành. Vui lòng hoàn thành hoặc hủy thao tác trước khi đổi kho.',
            };
          }
        }
        return { allowed: true };
      }
    );
    return unregister;
  }, [registerSwitchGuard]);

  const p3WorkingStorageKey = activeWarehouseId
    ? `hmk_rfid_p3_working_scan_v1:${activeWarehouseId}`
    : null;

  const clearPersistedP3WorkingSlot = useCallback((warehouseId?: string | null) => {
    const targetWh = warehouseId ?? activeWarehouseId;
    if (!targetWh || typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(`hmk_rfid_p3_working_scan_v1:${targetWh}`);
    } catch {
      // Ignore storage quota/sandbox errors
    }
  }, [activeWarehouseId]);

  // Persist active recorded P3 scan results immediately whenever activeOperation updates (auto-saved on Ghi nhận)
  useEffect(() => {
    if (!p3WorkingStorageKey || typeof window === 'undefined') return;
    if (pendingCompletionSuccess) return;
    if (
      !activeOperation ||
      !destinationLocationId ||
      (activeOperation.recordedValidEpcs.length === 0 &&
        activeOperation.recordedInvalidEpcs.length === 0)
    ) {
      return;
    }
    try {
      window.localStorage.setItem(
        p3WorkingStorageKey,
        JSON.stringify({
          warehouseId: activeWarehouseId,
          selectedWarehouseId,
          selectedRoomId,
          selectedShelfId,
          selectedBinId,
          destinationScopeLevel,
          destinationLocationId,
          destinationLocationPath,
          localSelectedSkuIds,
          activeOperation,
          activeResultTab,
          savedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [
    p3WorkingStorageKey,
    activeWarehouseId,
    selectedWarehouseId,
    selectedRoomId,
    selectedShelfId,
    selectedBinId,
    destinationScopeLevel,
    destinationLocationId,
    destinationLocationPath,
    localSelectedSkuIds,
    activeOperation,
    activeResultTab,
    pendingCompletionSuccess,
  ]);

  // Hydrate persisted P3 scan results for active warehouse on mount / warehouse switch
  useEffect(() => {
    if (!p3WorkingStorageKey || !activeWarehouseId || typeof window === 'undefined') {
      return;
    }
    if (activeOperation) return;
    try {
      const raw = window.localStorage.getItem(p3WorkingStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        warehouseId?: string;
        selectedWarehouseId?: string | null;
        selectedRoomId?: string | null;
        selectedShelfId?: string | null;
        selectedBinId?: string | null;
        destinationScopeLevel?: P3LocationScopeLevel | null;
        destinationLocationId?: string | null;
        destinationLocationPath?: string | null;
        localSelectedSkuIds?: string[];
        activeOperation?: LocationTransferOperation | null;
        activeResultTab?: P3ResultTabKey;
      };
      if (
        parsed &&
        parsed.warehouseId === activeWarehouseId &&
        parsed.destinationLocationId &&
        parsed.activeOperation
      ) {
        const check = resolveP3DestinationScope(
          mockDomainRepository.getSnapshot(),
          activeWarehouseId,
          parsed.destinationLocationId
        );
        if (!check.valid || !check.scope) {
          clearPersistedP3WorkingSlot(activeWarehouseId);
          return;
        }
        const hydratedHasRecordedEpcs =
          parsed.activeOperation.recordedValidEpcs.length > 0 ||
          parsed.activeOperation.recordedInvalidEpcs.length > 0;
        if (!hydratedHasRecordedEpcs) {
          clearPersistedP3WorkingSlot(activeWarehouseId);
          return;
        }
        hasActiveResultsRef.current = true;
        setSelectedWarehouseId(check.scope.warehouseId);
        setSelectedRoomId(check.scope.roomId);
        setSelectedShelfId(check.scope.shelfId);
        setSelectedBinId(check.scope.binId);
        setDestinationScopeLevel(check.scope.scopeLevel);
        setDestinationLocationId(check.scope.scopeId);
        setDestinationLocationPath(check.scope.fullPath);
        setLocalSelectedSkuIds(
          Array.isArray(parsed.localSelectedSkuIds)
            ? parsed.localSelectedSkuIds
            : []
        );
        setActiveOperation(parsed.activeOperation);
        setActiveResultTab(parsed.activeResultTab ?? 'VALID');
      }
    } catch {
      // Ignore malformed slot
    }
  }, [p3WorkingStorageKey, activeWarehouseId, activeOperation, clearPersistedP3WorkingSlot]);

  const clearWorkingOperationForScopeChange = useCallback(() => {
    hasActiveResultsRef.current = false;
    clearPersistedP3WorkingSlot();
    setActiveOperation(null);
    setLocalSelectedSkuIds([]);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
  }, [clearPersistedP3WorkingSlot]);

  // Reset P3 working context cleanly whenever activeWarehouseId changes
  const prevWarehouseRef = useRef<string | null>(activeWarehouseId);
  useEffect(() => {
    if (prevWarehouseRef.current !== activeWarehouseId) {
      prevWarehouseRef.current = activeWarehouseId;
      hasPendingScanAttemptRef.current = false;
      hasActiveResultsRef.current = false;
      setSelectedWarehouseId(null);
      setSelectedRoomId(null);
      setSelectedShelfId(null);
      setSelectedBinId(null);
      setDestinationScopeLevel(null);
      setDestinationLocationId(null);
      setDestinationLocationPath(null);
      setLocalSelectedSkuIds([]);
      setActiveOperation(null);
      setEpcDetailSelection(null);
      setSelectedHistoryOperationId(null);
      setListSearchQuery('');
      setListFilters(EMPTY_P3_LIST_FILTERS);
      setHasPendingScanAttemptState(false);
      setPendingCompletionSuccess(null);
      setPendingNavigationGuard(null);
    }
  }, [activeWarehouseId]);

  const applyResolvedScope = useCallback(
    (scope: ResolvedP3DestinationScope | null) => {
      clearWorkingOperationForScopeChange();
      if (!scope) {
        setSelectedWarehouseId(null);
        setSelectedRoomId(null);
        setSelectedShelfId(null);
        setSelectedBinId(null);
        setDestinationScopeLevel(null);
        setDestinationLocationId(null);
        setDestinationLocationPath(null);
        return;
      }
      setSelectedWarehouseId(scope.warehouseId);
      setSelectedRoomId(scope.roomId);
      setSelectedShelfId(scope.shelfId);
      setSelectedBinId(scope.binId);
      setDestinationScopeLevel(scope.scopeLevel);
      setDestinationLocationId(scope.scopeId);
      setDestinationLocationPath(scope.fullPath);
    },
    [clearWorkingOperationForScopeChange]
  );

  const applyWarehouseScopeOnly = useCallback(
    (warehouseId: string | null) => {
      clearWorkingOperationForScopeChange();
      setSelectedWarehouseId(warehouseId);
      setSelectedRoomId(null);
      setSelectedShelfId(null);
      setSelectedBinId(null);
      setDestinationScopeLevel(null);
      setDestinationLocationId(null);
      setDestinationLocationPath(null);
    },
    [clearWorkingOperationForScopeChange]
  );

  const setManualWarehouse = useCallback(
    (warehouseId: string | null) => {
      if (!warehouseId || !activeWarehouseId || warehouseId !== activeWarehouseId) {
        applyResolvedScope(null);
        return;
      }
      // Refinement #17 (A05): Kho sets working warehouse scope for cascading Room/Shelf/Bin dropdowns,
      // while destinationLocationId remains null until at least Phòng (ROOM) is selected.
      applyWarehouseScopeOnly(warehouseId);
    },
    [activeWarehouseId, applyResolvedScope, applyWarehouseScopeOnly]
  );

  const setManualRoom = useCallback(
    (roomId: string | null) => {
      if (!activeWarehouseId) {
        applyResolvedScope(null);
        return;
      }
      if (!roomId) {
        if (selectedWarehouseId) {
          applyWarehouseScopeOnly(selectedWarehouseId);
        } else {
          applyResolvedScope(null);
        }
        return;
      }

      const live = mockDomainRepository.getSnapshot();
      const res = resolveP3DestinationScope(live, activeWarehouseId, roomId);
      applyResolvedScope(res.valid && res.scope ? res.scope : null);
    },
    [
      activeWarehouseId,
      selectedWarehouseId,
      applyResolvedScope,
      applyWarehouseScopeOnly,
    ]
  );

  const setManualShelf = useCallback(
    (shelfId: string | null) => {
      if (!activeWarehouseId) {
        applyResolvedScope(null);
        return;
      }
      const live = mockDomainRepository.getSnapshot();
      if (!shelfId) {
        if (selectedRoomId) {
          const fallbackRes = resolveP3DestinationScope(
            live,
            activeWarehouseId,
            selectedRoomId
          );
          applyResolvedScope(
            fallbackRes.valid && fallbackRes.scope ? fallbackRes.scope : null
          );
        } else if (selectedWarehouseId) {
          applyWarehouseScopeOnly(selectedWarehouseId);
        } else {
          applyResolvedScope(null);
        }
        return;
      }

      const res = resolveP3DestinationScope(live, activeWarehouseId, shelfId);
      applyResolvedScope(res.valid && res.scope ? res.scope : null);
    },
    [
      activeWarehouseId,
      selectedRoomId,
      selectedWarehouseId,
      applyResolvedScope,
      applyWarehouseScopeOnly,
    ]
  );

  const setManualBin = useCallback(
    (binId: string | null) => {
      if (!activeWarehouseId) {
        applyResolvedScope(null);
        return;
      }
      const live = mockDomainRepository.getSnapshot();
      if (!binId) {
        const fallbackId = selectedShelfId ?? selectedRoomId;
        if (fallbackId) {
          const fallbackRes = resolveP3DestinationScope(
            live,
            activeWarehouseId,
            fallbackId
          );
          applyResolvedScope(
            fallbackRes.valid && fallbackRes.scope ? fallbackRes.scope : null
          );
        } else if (selectedWarehouseId) {
          applyWarehouseScopeOnly(selectedWarehouseId);
        } else {
          applyResolvedScope(null);
        }
        return;
      }

      const res = resolveP3DestinationScope(live, activeWarehouseId, binId);
      applyResolvedScope(res.valid && res.scope ? res.scope : null);
    },
    [
      activeWarehouseId,
      selectedShelfId,
      selectedRoomId,
      selectedWarehouseId,
      applyResolvedScope,
      applyWarehouseScopeOnly,
    ]
  );

  const applyConfirmedQrDestinationScope = useCallback(
    (scope: ResolvedP3DestinationScope) => {
      if (!activeWarehouseId || scope.warehouseId !== activeWarehouseId) {
        return;
      }
      applyResolvedScope(scope);
    },
    [activeWarehouseId, applyResolvedScope]
  );

  const applyConfirmedQrDestination = useCallback(
    (hierarchy: ResolvedLocationHierarchy) => {
      if (!activeWarehouseId || hierarchy.warehouseId !== activeWarehouseId) {
        return;
      }
      const live = mockDomainRepository.getSnapshot();
      const res = resolveP3DestinationScope(
        live,
        activeWarehouseId,
        hierarchy.binId
      );
      if (res.valid && res.scope) {
        applyResolvedScope(res.scope);
      }
    },
    [activeWarehouseId, applyResolvedScope]
  );

  const addLocalScanSku = useCallback((skuId: string) => {
    setLocalSelectedSkuIds((prev) => {
      if (prev.includes(skuId)) return prev;
      return [...prev, skuId];
    });
  }, []);

  const addLocalScanSkusBatch = useCallback(
    (skuIds: readonly string[]): number => {
      let addedCount = 0;
      setLocalSelectedSkuIds((prev) => {
        const existing = new Set(prev);
        const toAdd: string[] = [];
        for (const id of skuIds) {
          if (id && !existing.has(id)) {
            existing.add(id);
            toAdd.push(id);
          }
        }
        addedCount = toAdd.length;
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
      });
      return addedCount;
    },
    []
  );

  const syncActiveResultsGuardForOperation = useCallback(
    (nextOp: LocationTransferOperation | null) => {
      const hasAnyRecorded = Boolean(
        nextOp &&
          (nextOp.recordedValidEpcs.length > 0 ||
            nextOp.recordedInvalidEpcs.length > 0)
      );
      hasActiveResultsRef.current = hasAnyRecorded;
      if (!hasAnyRecorded) {
        clearPersistedP3WorkingSlot();
      }
    },
    [clearPersistedP3WorkingSlot]
  );

  const removeLocalScanSku = useCallback(
    (skuId: string, options?: { alsoRemoveRecordedEpcs?: boolean }) => {
      setLocalSelectedSkuIds((prev) => prev.filter((id) => id !== skuId));
      if (options?.alsoRemoveRecordedEpcs) {
        setActiveOperation((prev) => {
          if (!prev) return prev;
          const res = removeSkusFromP3Operation(prev, [skuId]);
          syncActiveResultsGuardForOperation(res.operation);
          return res.operation;
        });
      }
    },
    [syncActiveResultsGuardForOperation]
  );

  const removeLocalScanSkusBatch = useCallback(
    (
      skuIds: readonly string[],
      options?: { alsoRemoveRecordedEpcs?: boolean }
    ): number => {
      const target = new Set(skuIds.filter(Boolean));
      if (target.size === 0) return 0;
      let removedCount = 0;
      setLocalSelectedSkuIds((prev) => {
        const next = prev.filter((id) => !target.has(id));
        removedCount = prev.length - next.length;
        return next;
      });
      if (options?.alsoRemoveRecordedEpcs) {
        setActiveOperation((prev) => {
          if (!prev) return prev;
          const res = removeSkusFromP3Operation(prev, Array.from(target));
          syncActiveResultsGuardForOperation(res.operation);
          return res.operation;
        });
      }
      return removedCount;
    },
    [syncActiveResultsGuardForOperation]
  );

  const prepareGlobalScan = useCallback(
    (originPath: P3SubScreenOriginPath = P3_ROUTE_PATHS.SETUP): boolean => {
      if (!activeWarehouseId || !destinationLocationId) return false;
      const live = mockDomainRepository.getSnapshot();
      const check = resolveP3DestinationScope(
        live,
        activeWarehouseId,
        destinationLocationId
      );
      if (!check.valid) return false;
      setActiveScanMode(LocationScanMode.GLOBAL);
      setActiveLocalSkuId(null);
      setActiveLocalSkuCode(null);
      setScannerOriginPath(originPath);
      return true;
    },
    [activeWarehouseId, destinationLocationId]
  );

  const prepareLocalScan = useCallback(
    (
      skuId: string,
      skuCode: string,
      originPath: P3SubScreenOriginPath = P3_ROUTE_PATHS.SETUP
    ): boolean => {
      if (!activeWarehouseId || !destinationLocationId || !skuId) return false;
      const live = mockDomainRepository.getSnapshot();
      const check = resolveP3DestinationScope(
        live,
        activeWarehouseId,
        destinationLocationId
      );
      if (!check.valid) return false;
      setActiveScanMode(LocationScanMode.LOCAL);
      setActiveLocalSkuId(skuId);
      setActiveLocalSkuCode(skuCode);
      setScannerOriginPath(originPath);
      return true;
    },
    [activeWarehouseId, destinationLocationId]
  );

  const recordScannedBatch = useCallback(
    (rawEpcCodes: string[]) => {
      if (
        !activeWarehouseId ||
        !destinationLocationId ||
        !destinationLocationPath
      ) {
        return {
          success: false,
          validCount: 0,
          invalidCount: 0,
          duplicateCount: 0,
          errorMessage: 'Vui lòng chọn vị trí đích hợp lệ trước khi ghi nhận.',
        };
      }

      const live = mockDomainRepository.getSnapshot();
      const destCheck = resolveP3DestinationScope(
        live,
        activeWarehouseId,
        destinationLocationId
      );
      if (!destCheck.valid || !destCheck.scope) {
        return {
          success: false,
          validCount: 0,
          invalidCount: 0,
          duplicateCount: 0,
          errorMessage:
            destCheck.errorMessage ?? 'Vị trí đích không còn hợp lệ.',
        };
      }

      const now = new Date().toISOString();
      const operationId = createLocationOperationId();
      const batchResult = commitP3ScanRecordAutoFix(mockDomainRepository, {
        operationId,
        rawEpcCodes,
        activeWarehouseId,
        destinationLocationId: destCheck.scope.scopeId,
        scanMode: activeScanMode,
        selectedSkuId:
          activeScanMode === LocationScanMode.LOCAL ? activeLocalSkuId : null,
        actor: activeActor,
        capturedAt: now,
      });

      if (!batchResult.success) {
        return {
          success: false,
          validCount: 0,
          invalidCount: 0,
          autoFixedCount: 0,
          duplicateCount: 0,
          errorMessage:
            batchResult.errorMessage ??
            'Không thể ghi nhận phiên quét chuyển vị trí.',
        };
      }

      hasPendingScanAttemptRef.current = false;
      setHasPendingScanAttemptState(false);

      hasActiveResultsRef.current = true;
      setActiveOperation((prev) =>
        mergeP3ScanBatchIntoOperation(prev, {
          operationId,
          activeWarehouseId,
          destinationLocationId: destCheck.scope!.scopeId,
          destinationLocationPath: destCheck.scope!.fullPath,
          destinationScopeLevel: destCheck.scope!.scopeLevel,
          scanMode: activeScanMode,
          selectedSkuId:
            activeScanMode === LocationScanMode.LOCAL ? activeLocalSkuId : null,
          selectedSkuCode:
            activeScanMode === LocationScanMode.LOCAL
              ? activeLocalSkuCode
              : null,
          recordedValidEpcs: batchResult.recordedValidEpcs,
          recordedInvalidEpcs: batchResult.recordedInvalidEpcs,
          nowIso: now,
        })
      );
      setPendingCompletionSuccess(null);
      setEpcDetailSelection(null);
      setActiveResultTab(
        batchResult.recordedValidEpcs.length === 0 &&
          batchResult.recordedInvalidEpcs.length > 0
          ? 'INVALID'
          : 'VALID'
      );

      if (batchResult.autoFixedCount > 0) {
        showToast(
          `Đã tự động điều chỉnh bền vững ${batchResult.autoFixedCount} EPC về kho đang làm việc.`
        );
      }

      return {
        success: true,
        validCount: batchResult.recordedValidEpcs.length,
        invalidCount: batchResult.recordedInvalidEpcs.length,
        autoFixedCount: batchResult.autoFixedCount,
        duplicateCount: batchResult.duplicateCount,
      };
    },
    [
      activeWarehouseId,
      destinationLocationId,
      destinationLocationPath,
      activeScanMode,
      activeLocalSkuId,
      activeLocalSkuCode,
      activeActor,
      showToast,
    ]
  );

  const removeInvalidEpcs = useCallback(
    (epcCodes: string[]) => {
      if (epcCodes.length === 0) return;
      const toRemove = new Set(epcCodes.map((c) => c.trim().toUpperCase()));
      let clearedAllInvalid = false;
      setActiveOperation((prev) => {
        if (!prev) return prev;
        const hadInvalid = prev.recordedInvalidEpcs.length > 0;
        const nextInvalid = prev.recordedInvalidEpcs.filter(
          (e) => !toRemove.has(e.epcCode.trim().toUpperCase())
        );
        if (hadInvalid && nextInvalid.length === 0) {
          clearedAllInvalid = true;
        }
        const nextOp: LocationTransferOperation = {
          ...prev,
          recordedInvalidEpcs: nextInvalid,
          updatedAt: new Date().toISOString(),
        };
        syncActiveResultsGuardForOperation(nextOp);
        return nextOp;
      });
    if (clearedAllInvalid) {
      setActiveResultTab('VALID');
    }
  }, [syncActiveResultsGuardForOperation]);

  const removeValidEpcs = useCallback(
    (epcCodes: string[]): number => {
      if (epcCodes.length === 0 || !activeOperation) return 0;
      const res = removeValidEpcsFromP3Operation(activeOperation, epcCodes);
      if (res.removedCount > 0) {
        syncActiveResultsGuardForOperation(res.operation);
        setActiveOperation(res.operation);
      }
      return res.removedCount;
    },
    [activeOperation, syncActiveResultsGuardForOperation]
  );

  const discardActiveOperation = useCallback(() => {
    hasActiveResultsRef.current = false;
    hasPendingScanAttemptRef.current = false;
    clearPersistedP3WorkingSlot();
    setActiveOperation(null);
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
  }, [clearPersistedP3WorkingSlot]);

  const startNewLocationTransfer = useCallback(() => {
    hasPendingScanAttemptRef.current = false;
    hasActiveResultsRef.current = false;
    clearPersistedP3WorkingSlot();
    setSelectedWarehouseId(null);
    setSelectedRoomId(null);
    setSelectedShelfId(null);
    setSelectedBinId(null);
    setDestinationScopeLevel(null);
    setDestinationLocationId(null);
    setDestinationLocationPath(null);
    setLocalSelectedSkuIds([]);
    setActiveOperation(null);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
    setScannerOriginPath(P3_ROUTE_PATHS.SETUP);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
    setPendingNavigationGuard(null);
  }, [clearPersistedP3WorkingSlot]);

  const openMovementDetail = useCallback((operationId: string) => {
    setSelectedHistoryOperationId(operationId);
  }, []);

  const closeMovementDetail = useCallback(() => {
    setSelectedHistoryOperationId(null);
  }, []);

  const clearListFilters = useCallback(() => {
    setListFilters(EMPTY_P3_LIST_FILTERS);
  }, []);

  const openEpcDetail = useCallback((selection: LocationEpcDetailSelection) => {
    setEpcDetailSelection(selection);
  }, []);

  const closeEpcDetail = useCallback(() => {
    setEpcDetailSelection(null);
  }, []);

  const requestGuardedNavigation = useCallback(
    (
      kind: Exclude<LocationNavigationBlockReason, null>,
      onProceed: () => void
    ) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const completeCurrentOperation =
    useCallback((): LocationTransferMutationResult => {
      if (!activeOperation || !activeWarehouseId) {
        return {
          success: false,
          errorCode: 'NO_VALID_EPCS',
          errorMessage: 'Không có thao tác chuyển vị trí đang mở.',
        };
      }

      setIsMutating(true);
      try {
        const result = completeLocationTransfer(mockDomainRepository, {
          operationId: activeOperation.operationId,
          activeWarehouseId,
          destinationLocationId: activeOperation.destinationLocationId,
          scanMode: activeOperation.scanMode,
          selectedSkuId: activeOperation.selectedSkuId,
          recordedValidEpcs: activeOperation.recordedValidEpcs,
          recordedInvalidEpcs: activeOperation.recordedInvalidEpcs,
          hasPendingScanAttempt: hasPendingScanAttemptRef.current,
          actor: activeActor,
          injectControlledFailure: injectNextCompletionFailure
            ? {
                reason:
                  controlledFailureReason.trim() || 'Lỗi hệ thống mô phỏng',
              }
            : null,
        });

        if (injectNextCompletionFailure) {
          setInjectNextCompletionFailure(false);
        }

        if (result.success && result.operationRecord) {
          hasActiveResultsRef.current = false;
          hasPendingScanAttemptRef.current = false;
          clearPersistedP3WorkingSlot();
          setHasPendingScanAttemptState(false);
          setEpcDetailSelection(null);
          setPendingCompletionSuccess({
            operationId: result.operationRecord.operationId,
            documentCode: result.operationRecord.documentCode,
            movedCount: result.operationRecord.movedCount,
            destinationLocationId: result.operationRecord.destinationLocationId,
            destinationLocationPath:
              result.operationRecord.destinationLocationPath,
          });
        } else if (
          result.refreshedValidEpcs !== undefined &&
          result.refreshedInvalidEpcs !== undefined
        ) {
          setActiveOperation((prev) =>
            prev
              ? {
                  ...prev,
                  recordedValidEpcs:
                    result.refreshedValidEpcs ?? prev.recordedValidEpcs,
                  recordedInvalidEpcs:
                    result.refreshedInvalidEpcs ?? prev.recordedInvalidEpcs,
                  updatedAt: new Date().toISOString(),
                }
              : prev
          );
        }

        return result;
      } finally {
        setIsMutating(false);
      }
    }, [
      activeOperation,
      activeWarehouseId,
      injectNextCompletionFailure,
      controlledFailureReason,
      activeActor,
      clearPersistedP3WorkingSlot,
    ]);

  /**
   * Post-success workflow reset (Refinement #13 REQ-06):
   * Resets destination dropdowns, Local Scan SKU list, and temporary operation ONLY.
   * Retains activeWarehouseId and ALL persisted EPC/inventory/history records in shared repository.
   */
  const resetWorkflowAfterCompletion = useCallback(() => {
    hasPendingScanAttemptRef.current = false;
    hasActiveResultsRef.current = false;
    clearPersistedP3WorkingSlot();
    setSelectedWarehouseId(null);
    setSelectedRoomId(null);
    setSelectedShelfId(null);
    setSelectedBinId(null);
    setDestinationScopeLevel(null);
    setDestinationLocationId(null);
    setDestinationLocationPath(null);
    setLocalSelectedSkuIds([]);
    setActiveOperation(null);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
    setScannerOriginPath(P3_ROUTE_PATHS.SETUP);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
    setPendingNavigationGuard(null);
  }, [clearPersistedP3WorkingSlot]);

  const value = useMemo<LocationTransferContextValue>(
    () => ({
      dataset,
      selectedWarehouseId,
      selectedRoomId,
      selectedShelfId,
      selectedBinId,
      destinationScopeLevel,
      destinationLocationId,
      destinationLocationPath,
      destinationScope,
      destinationSnapshot,
      warehouseMovableCatalog,
      setManualWarehouse,
      setManualRoom,
      setManualShelf,
      setManualBin,
      applyConfirmedQrDestinationScope,
      applyConfirmedQrDestination,
      localSelectedSkuIds,
      addLocalScanSku,
      addLocalScanSkusBatch,
      removeLocalScanSku,
      removeLocalScanSkusBatch,
      activeScanMode,
      activeLocalSkuId,
      activeLocalSkuCode,
      scannerOriginPath,
      prepareGlobalScan,
      prepareLocalScan,
      activeOperation,
      activeResultTab,
      setActiveResultTab,
      epcDetailSelection,
      openEpcDetail,
      closeEpcDetail,
      recordScannedBatch,
      removeInvalidEpcs,
      removeValidEpcs,
      discardActiveOperation,
      startNewLocationTransfer,
      selectedHistoryOperationId,
      openMovementDetail,
      closeMovementDetail,
      listSearchQuery,
      setListSearchQuery,
      listFilters,
      setListFilters,
      clearListFilters,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      isMutating,
      injectNextCompletionFailure,
      setInjectNextCompletionFailure,
      controlledFailureReason,
      setControlledFailureReason,
      pendingCompletionSuccess,
      completeCurrentOperation,
      resetWorkflowAfterCompletion,
      toastMessage,
      showToast,
    }),
    [
      dataset,
      selectedWarehouseId,
      selectedRoomId,
      selectedShelfId,
      selectedBinId,
      destinationScopeLevel,
      destinationLocationId,
      destinationLocationPath,
      destinationScope,
      destinationSnapshot,
      warehouseMovableCatalog,
      setManualWarehouse,
      setManualRoom,
      setManualShelf,
      setManualBin,
      applyConfirmedQrDestinationScope,
      applyConfirmedQrDestination,
      localSelectedSkuIds,
      addLocalScanSku,
      addLocalScanSkusBatch,
      removeLocalScanSku,
      removeLocalScanSkusBatch,
      activeScanMode,
      activeLocalSkuId,
      activeLocalSkuCode,
      scannerOriginPath,
      prepareGlobalScan,
      prepareLocalScan,
      activeOperation,
      activeResultTab,
      epcDetailSelection,
      openEpcDetail,
      closeEpcDetail,
      recordScannedBatch,
      removeInvalidEpcs,
      removeValidEpcs,
      discardActiveOperation,
      startNewLocationTransfer,
      selectedHistoryOperationId,
      openMovementDetail,
      closeMovementDetail,
      listSearchQuery,
      listFilters,
      clearListFilters,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      isMutating,
      injectNextCompletionFailure,
      controlledFailureReason,
      pendingCompletionSuccess,
      completeCurrentOperation,
      resetWorkflowAfterCompletion,
      toastMessage,
      showToast,
    ]
  );

  return (
    <LocationTransferContext.Provider value={value}>
      {children}
    </LocationTransferContext.Provider>
  );
};

export function useLocationTransfer(): LocationTransferContextValue {
  const ctx = useContext(LocationTransferContext);
  if (!ctx) {
    throw new Error(
      'useLocationTransfer must be used within LocationTransferProvider'
    );
  }
  return ctx;
}
