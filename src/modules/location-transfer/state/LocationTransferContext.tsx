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
  LocationScanMode,
  LocationTransferOperation,
  P3ResultTabKey,
  ResolvedLocationHierarchy,
} from '../../../domain/models/locationTransfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { ensureP1MasterFixturesSeeded } from '../../transfer-out/services/transferFixtureProvider';
import { ensureP3FixturesSeeded } from '../services/locationFixtureProvider';
import { validateLeafDestinationLocation } from '../services/locationHierarchyService';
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
import { mergeP3ScanBatchIntoOperation } from '../services/locationTransferValidation';

export interface LocationEpcDetailSelection {
  skuKey: string;
  mode: 'VALID' | 'INVALID';
}

export interface PendingLocationNavigationGuard {
  kind: Exclude<LocationNavigationBlockReason, null>;
  onProceed: () => void;
}

export interface LocationTransferContextValue {
  dataset: SharedDomainDataset;

  // Authoritative destination working state (shared by manual dropdowns & QR confirmation)
  selectedRoomId: string | null;
  selectedShelfId: string | null;
  selectedBinId: string | null;
  destinationLocationId: string | null;
  destinationLocationPath: string | null;
  setManualRoom: (roomId: string | null) => void;
  setManualShelf: (shelfId: string | null) => void;
  setManualBin: (binId: string | null) => void;
  applyConfirmedQrDestination: (hierarchy: ResolvedLocationHierarchy) => void;

  // Local Scan selected SKU cards
  localSelectedSkuIds: string[];
  addLocalScanSku: (skuId: string) => void;
  removeLocalScanSku: (skuId: string) => void;

  // Active RFID scanner launch context
  activeScanMode: LocationScanMode;
  activeLocalSkuId: string | null;
  activeLocalSkuCode: string | null;
  prepareGlobalScan: () => boolean;
  prepareLocalScan: (skuId: string, skuCode: string) => boolean;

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
  discardActiveOperation: () => void;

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

  // Destination selection state
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(null);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);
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

  // Active recorded operation
  const [activeOperation, setActiveOperation] =
    useState<LocationTransferOperation | null>(null);
  const [activeResultTab, setActiveResultTab] =
    useState<P3ResultTabKey>('UNSCANNED');
  const [epcDetailSelection, setEpcDetailSelection] =
    useState<LocationEpcDetailSelection | null>(null);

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

  // Seed P1 then P3 non-destructively once and subscribe to shared repository
  useEffect(() => {
    ensureP1MasterFixturesSeeded(mockDomainRepository);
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

  // Reset P3 working context cleanly whenever activeWarehouseId changes
  const prevWarehouseRef = useRef<string | null>(activeWarehouseId);
  useEffect(() => {
    if (prevWarehouseRef.current !== activeWarehouseId) {
      prevWarehouseRef.current = activeWarehouseId;
      hasPendingScanAttemptRef.current = false;
      hasActiveResultsRef.current = false;
      setSelectedRoomId(null);
      setSelectedShelfId(null);
      setSelectedBinId(null);
      setDestinationLocationId(null);
      setDestinationLocationPath(null);
      setLocalSelectedSkuIds([]);
      setActiveOperation(null);
      setEpcDetailSelection(null);
      setHasPendingScanAttemptState(false);
      setPendingCompletionSuccess(null);
      setPendingNavigationGuard(null);
    }
  }, [activeWarehouseId]);

  const setManualRoom = useCallback((roomId: string | null) => {
    setSelectedRoomId(roomId);
    setSelectedShelfId(null);
    setSelectedBinId(null);
    setDestinationLocationId(null);
    setDestinationLocationPath(null);
    // Changing destination clears any stale uncompleted operation
    hasActiveResultsRef.current = false;
    setActiveOperation(null);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
  }, []);

  const setManualShelf = useCallback((shelfId: string | null) => {
    setSelectedShelfId(shelfId);
    setSelectedBinId(null);
    setDestinationLocationId(null);
    setDestinationLocationPath(null);
    hasActiveResultsRef.current = false;
    setActiveOperation(null);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
  }, []);

  const setManualBin = useCallback(
    (binId: string | null) => {
      setSelectedBinId(binId);
      hasActiveResultsRef.current = false;
      setActiveOperation(null);
      setActiveResultTab('UNSCANNED');
      setEpcDetailSelection(null);

      if (!binId || !activeWarehouseId) {
        setDestinationLocationId(null);
        setDestinationLocationPath(null);
        return;
      }

      const live = mockDomainRepository.getSnapshot();
      const validation = validateLeafDestinationLocation(
        live,
        binId,
        activeWarehouseId
      );
      if (validation.valid && validation.hierarchy) {
        setSelectedRoomId(validation.hierarchy.roomId);
        setSelectedShelfId(validation.hierarchy.shelfId);
        setSelectedBinId(validation.hierarchy.binId);
        setDestinationLocationId(validation.hierarchy.binId);
        setDestinationLocationPath(validation.hierarchy.fullPath);
      } else {
        setDestinationLocationId(null);
        setDestinationLocationPath(null);
      }
    },
    [activeWarehouseId]
  );

  const applyConfirmedQrDestination = useCallback(
    (hierarchy: ResolvedLocationHierarchy) => {
      if (!activeWarehouseId || hierarchy.warehouseId !== activeWarehouseId) {
        return;
      }
      setSelectedRoomId(hierarchy.roomId);
      setSelectedShelfId(hierarchy.shelfId);
      setSelectedBinId(hierarchy.binId);
      setDestinationLocationId(hierarchy.binId);
      setDestinationLocationPath(hierarchy.fullPath);
      hasActiveResultsRef.current = false;
      setActiveOperation(null);
      setActiveResultTab('UNSCANNED');
      setEpcDetailSelection(null);
    },
    [activeWarehouseId]
  );

  const addLocalScanSku = useCallback((skuId: string) => {
    setLocalSelectedSkuIds((prev) => {
      if (prev.includes(skuId)) return prev;
      return [...prev, skuId];
    });
  }, []);

  const removeLocalScanSku = useCallback((skuId: string) => {
    setLocalSelectedSkuIds((prev) => prev.filter((id) => id !== skuId));
  }, []);

  const prepareGlobalScan = useCallback((): boolean => {
    if (!activeWarehouseId || !destinationLocationId) return false;
    const live = mockDomainRepository.getSnapshot();
    const check = validateLeafDestinationLocation(
      live,
      destinationLocationId,
      activeWarehouseId
    );
    if (!check.valid) return false;
    setActiveScanMode(LocationScanMode.GLOBAL);
    setActiveLocalSkuId(null);
    setActiveLocalSkuCode(null);
    return true;
  }, [activeWarehouseId, destinationLocationId]);

  const prepareLocalScan = useCallback(
    (skuId: string, skuCode: string): boolean => {
      if (!activeWarehouseId || !destinationLocationId || !skuId) return false;
      const live = mockDomainRepository.getSnapshot();
      const check = validateLeafDestinationLocation(
        live,
        destinationLocationId,
        activeWarehouseId
      );
      if (!check.valid) return false;
      setActiveScanMode(LocationScanMode.LOCAL);
      setActiveLocalSkuId(skuId);
      setActiveLocalSkuCode(skuCode);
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
      const destCheck = validateLeafDestinationLocation(
        live,
        destinationLocationId,
        activeWarehouseId
      );
      if (!destCheck.valid || !destCheck.hierarchy) {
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
        destinationLocationId,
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
          destinationLocationId,
          destinationLocationPath: destCheck.hierarchy!.fullPath,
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

  const removeInvalidEpcs = useCallback((epcCodes: string[]) => {
    if (epcCodes.length === 0) return;
    const toRemove = new Set(epcCodes.map((c) => c.trim().toUpperCase()));
    setActiveOperation((prev) => {
      if (!prev) return prev;
      const nextInvalid = prev.recordedInvalidEpcs.filter(
        (e) => !toRemove.has(e.epcCode.trim().toUpperCase())
      );
      return {
        ...prev,
        recordedInvalidEpcs: nextInvalid,
        updatedAt: new Date().toISOString(),
      };
    });
  }, []);

  const discardActiveOperation = useCallback(() => {
    hasActiveResultsRef.current = false;
    hasPendingScanAttemptRef.current = false;
    setActiveOperation(null);
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
  }, []);

  const openEpcDetail = useCallback((selection: LocationEpcDetailSelection) => {
    setEpcDetailSelection(selection);
  }, []);

  const closeEpcDetail = useCallback(() => {
    setEpcDetailSelection(null);
  }, []);

  const requestGuardedNavigation = useCallback(
    (kind: Exclude<LocationNavigationBlockReason, null>, onProceed: () => void) => {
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
            ? { reason: controlledFailureReason.trim() || 'Lỗi hệ thống mô phỏng' }
            : null,
        });

        if (injectNextCompletionFailure) {
          setInjectNextCompletionFailure(false);
        }

        if (result.success && result.operationRecord) {
          hasActiveResultsRef.current = false;
          hasPendingScanAttemptRef.current = false;
          setHasPendingScanAttemptState(false);
          setEpcDetailSelection(null);
          setPendingCompletionSuccess({
            operationId: result.operationRecord.operationId,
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
    ]);

  /**
   * Post-success workflow reset (Section XXXIX — Node 2458:4175):
   * Resets destination dropdowns, Local Scan SKU list, and temporary operation ONLY.
   * Retains activeWarehouseId and ALL persisted EPC/inventory updates in shared repository.
   */
  const resetWorkflowAfterCompletion = useCallback(() => {
    hasPendingScanAttemptRef.current = false;
    hasActiveResultsRef.current = false;
    setSelectedRoomId(null);
    setSelectedShelfId(null);
    setSelectedBinId(null);
    setDestinationLocationId(null);
    setDestinationLocationPath(null);
    setLocalSelectedSkuIds([]);
    setActiveOperation(null);
    setActiveResultTab('UNSCANNED');
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
    setPendingNavigationGuard(null);
  }, []);

  const value = useMemo<LocationTransferContextValue>(
    () => ({
      dataset,
      selectedRoomId,
      selectedShelfId,
      selectedBinId,
      destinationLocationId,
      destinationLocationPath,
      setManualRoom,
      setManualShelf,
      setManualBin,
      applyConfirmedQrDestination,
      localSelectedSkuIds,
      addLocalScanSku,
      removeLocalScanSku,
      activeScanMode,
      activeLocalSkuId,
      activeLocalSkuCode,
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
      discardActiveOperation,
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
      selectedRoomId,
      selectedShelfId,
      selectedBinId,
      destinationLocationId,
      destinationLocationPath,
      setManualRoom,
      setManualShelf,
      setManualBin,
      applyConfirmedQrDestination,
      localSelectedSkuIds,
      addLocalScanSku,
      removeLocalScanSku,
      activeScanMode,
      activeLocalSkuId,
      activeLocalSkuCode,
      prepareGlobalScan,
      prepareLocalScan,
      activeOperation,
      activeResultTab,
      epcDetailSelection,
      openEpcDetail,
      closeEpcDetail,
      recordScannedBatch,
      removeInvalidEpcs,
      discardActiveOperation,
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
