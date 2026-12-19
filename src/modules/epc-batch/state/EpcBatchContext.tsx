/**
 * Phase 05B — P8: React State Context coordinating EPC Batch Reconciliation & Completion
 * with the shared MockDomainRepository.
 */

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
  BatchScanMethod,
  EpcBatchDocument,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import {
  completeEpcBatch,
  CompleteEpcBatchResult,
} from '../services/batchCompletionService';
import { ensureP8BatchFixturesSeeded } from '../services/batchFixtureProvider';
import { P8NavigationGuardKind } from '../services/batchNavigationGuard';
import {
  BulkResolveBatchInvalidObservationsResult,
  confirmBatchTagRealtime,
  ConfirmBatchTagRealtimeResult,
  finalizeRealtimeBatchScanSession,
  recordBatchScanSession,
  RecordBatchScanSessionResult,
  resolveBatchInvalidObservation,
  ResolveBatchInvalidObservationResult,
  resolveBatchInvalidObservations,
  revokeBatchConfirmedTags,
  RevokeBatchConfirmedTagsResult,
  startBatchReconciliation,
  StartBatchReconciliationResult,
} from '../services/batchReconciliationService';
import {
  reopenCompletedEpcBatch,
  ReopenCompletedEpcBatchResult,
} from '../services/batchReopenService';
import {
  BatchListFilterCriteria,
  DEFAULT_BATCH_LIST_FILTERS,
} from '../services/batchSelectors';
import {
  SessionInvalidTagObservation,
  SessionValidTagCandidate,
} from '../services/batchTagEligibilityPolicy';

export interface P8PendingNavigationGuard {
  kind: P8NavigationGuardKind;
  onProceed: () => void;
}

export interface P8SuccessToastPayload {
  id: string;
  kind: 'COMPLETE' | 'REOPEN';
  batchCode: string;
  newlyCancelledCount: number;
}

export type P8DetailInitialTab = 'UNSCANNED' | 'VALID' | 'INVALID';

interface EpcBatchContextValue {
  dataset: SharedDomainDataset;
  batches: EpcBatchDocument[];
  listFilters: BatchListFilterCriteria;
  setListFilters: React.Dispatch<React.SetStateAction<BatchListFilterCriteria>>;
  resetListFilters: () => void;
  /** Optional isolated preview toggle to inspect 1251:29 Empty State without mutating domain data */
  previewEmptyState: boolean;
  setPreviewEmptyState: (empty: boolean) => void;
  activeBatchId: string | null;
  activeBatch: EpcBatchDocument | null;
  selectBatchId: (batchId: string | null) => void;
  detailInitialTab: P8DetailInitialTab;
  setDetailInitialTab: (tab: P8DetailInitialTab) => void;
  beginBatchReconciliation: (batchId: string) => StartBatchReconciliationResult;
  confirmActiveBatchTagRealtime: (params: {
    sessionId: string;
    scanEventId: string;
    rawCode: string;
    scanMethod: BatchScanMethod;
    explicitLogicalDuplicate?: boolean;
    expectedReconciliationRevision?: number;
  }) => ConfirmBatchTagRealtimeResult;
  finalizeActiveBatchRealtimeSession: (params: {
    sessionId: string;
    recordingRequestId: string;
    scanMethod: BatchScanMethod;
    uncommittedInvalidObservations: SessionInvalidTagObservation[];
    expectedReconciliationRevision?: number;
  }) => RecordBatchScanSessionResult;
  recordActiveBatchScan: (params: {
    sessionId: string;
    recordingRequestId: string;
    scanMethod: BatchScanMethod;
    validCandidates: SessionValidTagCandidate[];
    invalidObservations: SessionInvalidTagObservation[];
    reviewedSessionSignature?: string;
    expectedReconciliationRevision?: number;
  }) => RecordBatchScanSessionResult;
  resolveActiveBatchInvalidObservation: (
    observationId: string
  ) => ResolveBatchInvalidObservationResult;
  resolveActiveBatchInvalidObservations: (
    observationIds: string[]
  ) => BulkResolveBatchInvalidObservationsResult;
  revokeActiveBatchConfirmedTags: (
    tagIds: string[],
    expectedSelectionSignature?: string
  ) => RevokeBatchConfirmedTagsResult;
  completeActiveBatch: (params?: {
    reviewedCompletionSignature?: string;
    partialCompletionConfirmed?: boolean;
    completionRequestId?: string;
    simulateFailure?: boolean;
  }) => CompleteEpcBatchResult;
  reopenActiveBatch: (params: {
    reopenRequestId: string;
    reviewedReopenSignature?: string;
    simulateFailure?: boolean;
  }) => ReopenCompletedEpcBatchResult;
  simulateNextCompletionFailure: boolean;
  setSimulateNextCompletionFailure: (next: boolean) => void;
  simulateNextReopenFailure: boolean;
  setSimulateNextReopenFailure: (next: boolean) => void;
  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  getLiveGuardState: () => { hasPendingScanAttempt: boolean };
  pendingNavigationGuard: P8PendingNavigationGuard | null;
  requestGuardedNavigation: (
    kind: P8NavigationGuardKind,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;
  successToast: P8SuccessToastPayload | null;
  showCompletionToast: (batchCode: string, newlyCancelledCount: number) => void;
  showReopenToast: (batchCode: string) => void;
  dismissSuccessToast: () => void;
}

const EpcBatchContext = createContext<EpcBatchContextValue | null>(null);

export const EpcBatchProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { activeWarehouse } = useWarehouseContext();
  const { activeActor } = useActorPermission();
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );
  const [listFilters, setListFilters] = useState<BatchListFilterCriteria>(
    DEFAULT_BATCH_LIST_FILTERS
  );
  const [previewEmptyState, setPreviewEmptyState] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [detailInitialTab, setDetailInitialTab] =
    useState<P8DetailInitialTab>('UNSCANNED');
  const [simulateNextCompletionFailure, setSimulateNextCompletionFailure] =
    useState(false);
  const [simulateNextReopenFailure, setSimulateNextReopenFailure] =
    useState(false);
  const [hasPendingScanAttempt, setHasPendingScanAttemptState] =
    useState(false);
  const pendingScanRef = useRef(false);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<P8PendingNavigationGuard | null>(null);
  const [successToast, setSuccessToast] =
    useState<P8SuccessToastPayload | null>(null);

  // Non-destructive one-time Web-created batch fixture seeding
  useEffect(() => {
    ensureP8BatchFixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());

    const unsubscribe = mockDomainRepository.subscribe((nextSnap) => {
      setDataset(nextSnap);
    });
    return unsubscribe;
  }, []);

  // Reset volatile session pointers on warehouse switch
  const prevWarehouseIdRef = useRef<string | null>(activeWarehouse?.id ?? null);
  useEffect(() => {
    const nextId = activeWarehouse?.id ?? null;
    if (prevWarehouseIdRef.current !== nextId) {
      prevWarehouseIdRef.current = nextId;
      setListFilters(DEFAULT_BATCH_LIST_FILTERS);
      setPreviewEmptyState(false);
      setActiveBatchId(null);
      setDetailInitialTab('UNSCANNED');
      pendingScanRef.current = false;
      setHasPendingScanAttemptState(false);
      setPendingNavigationGuard(null);
      setSuccessToast(null);
    }
  }, [activeWarehouse?.id]);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    pendingScanRef.current = pending;
    setHasPendingScanAttemptState(pending);
  }, []);

  const getLiveGuardState = useCallback(
    () => ({ hasPendingScanAttempt: pendingScanRef.current }),
    []
  );

  const requestGuardedNavigation = useCallback(
    (kind: P8NavigationGuardKind, onProceed: () => void) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const resetListFilters = useCallback(() => {
    setListFilters(DEFAULT_BATCH_LIST_FILTERS);
  }, []);

  const showCompletionToast = useCallback(
    (batchCode: string, newlyCancelledCount: number) => {
      setSuccessToast({
        id: `P8-TOAST-${Date.now()}`,
        kind: 'COMPLETE',
        batchCode,
        newlyCancelledCount,
      });
    },
    []
  );

  const showReopenToast = useCallback((batchCode: string) => {
    setSuccessToast({
      id: `P9-TOAST-${Date.now()}`,
      kind: 'REOPEN',
      batchCode,
      newlyCancelledCount: 0,
    });
  }, []);

  const dismissSuccessToast = useCallback(() => {
    setSuccessToast(null);
  }, []);

  const batches = useMemo(
    () => dataset.epcBatches.filter(isEpcBatchDocument),
    [dataset.epcBatches]
  );

  const activeBatch = useMemo(() => {
    if (!activeBatchId || !activeWarehouse) return null;
    const found = batches.find((b) => b.id === activeBatchId) ?? null;
    if (!found || found.warehouseId !== activeWarehouse.id) return null;
    return found;
  }, [activeBatchId, activeWarehouse, batches]);

  const selectBatchId = useCallback((batchId: string | null) => {
    setActiveBatchId(batchId);
  }, []);

  const beginBatchReconciliation = useCallback(
    (batchId: string): StartBatchReconciliationResult => {
      if (!activeWarehouse) {
        return {
          success: false,
          errorCode: 'INVALID_WAREHOUSE',
          errorMessage: 'Chưa chọn kho làm việc.',
        };
      }
      const res = startBatchReconciliation(mockDomainRepository, {
        batchId,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
      });
      if (res.success && res.batch) {
        setActiveBatchId(res.batch.id);
      }
      return res;
    },
    [activeWarehouse, activeActor]
  );

  const confirmActiveBatchTagRealtime = useCallback(
    (params: {
      sessionId: string;
      scanEventId: string;
      rawCode: string;
      scanMethod: BatchScanMethod;
      explicitLogicalDuplicate?: boolean;
      expectedReconciliationRevision?: number;
    }): ConfirmBatchTagRealtimeResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          shouldPauseScanner: true,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      return confirmBatchTagRealtime(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        ...params,
      });
    },
    [activeWarehouse, activeBatchId, activeActor]
  );

  const finalizeActiveBatchRealtimeSession = useCallback(
    (params: {
      sessionId: string;
      recordingRequestId: string;
      scanMethod: BatchScanMethod;
      uncommittedInvalidObservations: SessionInvalidTagObservation[];
      expectedReconciliationRevision?: number;
    }): RecordBatchScanSessionResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      const res = finalizeRealtimeBatchScanSession(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        ...params,
      });
      if (res.success) {
        pendingScanRef.current = false;
        setHasPendingScanAttemptState(false);
        setDetailInitialTab(
          (res.recordedValidCount ?? 0) > 0 ? 'VALID' : 'INVALID'
        );
      }
      return res;
    },
    [activeWarehouse, activeBatchId, activeActor]
  );

  const recordActiveBatchScan = useCallback(
    (params: {
      sessionId: string;
      recordingRequestId: string;
      scanMethod: BatchScanMethod;
      validCandidates: SessionValidTagCandidate[];
      invalidObservations: SessionInvalidTagObservation[];
      reviewedSessionSignature?: string;
      expectedReconciliationRevision?: number;
    }): RecordBatchScanSessionResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      const res = recordBatchScanSession(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        ...params,
      });
      if (res.success) {
        pendingScanRef.current = false;
        setHasPendingScanAttemptState(false);
        setDetailInitialTab(
          (res.recordedValidCount ?? 0) > 0 ? 'VALID' : 'INVALID'
        );
      }
      return res;
    },
    [activeWarehouse, activeBatchId, activeActor]
  );

  const resolveActiveBatchInvalidObservation = useCallback(
    (observationId: string): ResolveBatchInvalidObservationResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      const hadUnresolved =
        (activeBatch?.recordedInvalidResults.some((obs) => !obs.resolved) ??
          false);
      const res = resolveBatchInvalidObservation(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        observationId,
        actor: activeActor,
      });
      if (
        res.success &&
        hadUnresolved &&
        res.batch &&
        !res.batch.recordedInvalidResults.some((obs) => !obs.resolved)
      ) {
        setDetailInitialTab('VALID');
      }
      return res;
    },
    [activeWarehouse, activeBatchId, activeActor, activeBatch]
  );

  const resolveActiveBatchInvalidObservations = useCallback(
    (observationIds: string[]): BulkResolveBatchInvalidObservationsResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          resolvedCount: 0,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      const hadUnresolved =
        (activeBatch?.recordedInvalidResults.some((obs) => !obs.resolved) ??
          false);
      const res = resolveBatchInvalidObservations(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        observationIds,
        actor: activeActor,
      });
      if (
        res.success &&
        hadUnresolved &&
        res.batch &&
        !res.batch.recordedInvalidResults.some((obs) => !obs.resolved)
      ) {
        setDetailInitialTab('VALID');
      }
      return res;
    },
    [activeWarehouse, activeBatchId, activeActor, activeBatch]
  );

  const revokeActiveBatchConfirmedTags = useCallback(
    (
      tagIds: string[],
      expectedSelectionSignature?: string
    ): RevokeBatchConfirmedTagsResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          revokedCount: 0,
          revokedTagIds: [],
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      return revokeBatchConfirmedTags(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        tagIds,
        expectedSelectionSignature,
        actor: activeActor,
      });
    },
    [activeWarehouse, activeBatchId, activeActor]
  );

  const completeActiveBatch = useCallback(
    (params?: {
      reviewedCompletionSignature?: string;
      partialCompletionConfirmed?: boolean;
      completionRequestId?: string;
      simulateFailure?: boolean;
    }): CompleteEpcBatchResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC đang đối soát.',
        };
      }
      const shouldFail =
        params?.simulateFailure !== undefined
          ? params.simulateFailure
          : simulateNextCompletionFailure;
      if (simulateNextCompletionFailure) {
        setSimulateNextCompletionFailure(false);
      }
      return completeEpcBatch(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        reviewedCompletionSignature: params?.reviewedCompletionSignature,
        partialCompletionConfirmed: params?.partialCompletionConfirmed,
        completionRequestId: params?.completionRequestId,
        simulateFailure: shouldFail,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
        actor: activeActor,
      });
    },
    [activeWarehouse, activeBatchId, simulateNextCompletionFailure, activeActor]
  );

  const reopenActiveBatch = useCallback(
    (params: {
      reopenRequestId: string;
      reviewedReopenSignature?: string;
      simulateFailure?: boolean;
    }): ReopenCompletedEpcBatchResult => {
      if (!activeWarehouse || !activeBatchId) {
        return {
          success: false,
          errorCode: 'BATCH_NOT_FOUND',
          errorMessage: 'Không tìm thấy lô EPC cần mở lại.',
        };
      }
      const shouldFail =
        params.simulateFailure !== undefined
          ? params.simulateFailure
          : simulateNextReopenFailure;
      if (simulateNextReopenFailure) {
        setSimulateNextReopenFailure(false);
      }
      const res = reopenCompletedEpcBatch(mockDomainRepository, {
        batchId: activeBatchId,
        activeWarehouseId: activeWarehouse.id,
        reopenRequestId: params.reopenRequestId,
        reviewedReopenSignature: params.reviewedReopenSignature,
        simulateFailure: shouldFail,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
        actor: activeActor,
      });
      if (res.success) {
        // Usability policy (Section XXII): if current status filter hides the reopened RECONCILING batch,
        // clear the conflicting COMPLETED filter so the operator immediately sees the updated card.
        setListFilters((prev) =>
          prev.statusFilter === EpcBatchStatus.COMPLETED
            ? { ...prev, statusFilter: 'ALL' }
            : prev
        );
        setDetailInitialTab('VALID');
      }
      return res;
    },
    [activeWarehouse, activeBatchId, simulateNextReopenFailure, activeActor]
  );

  const value = useMemo<EpcBatchContextValue>(
    () => ({
      dataset,
      batches,
      listFilters,
      setListFilters,
      resetListFilters,
      previewEmptyState,
      setPreviewEmptyState,
      activeBatchId,
      activeBatch,
      selectBatchId,
      detailInitialTab,
      setDetailInitialTab,
      beginBatchReconciliation,
      confirmActiveBatchTagRealtime,
      finalizeActiveBatchRealtimeSession,
      recordActiveBatchScan,
      resolveActiveBatchInvalidObservation,
      resolveActiveBatchInvalidObservations,
      revokeActiveBatchConfirmedTags,
      completeActiveBatch,
      reopenActiveBatch,
      simulateNextCompletionFailure,
      setSimulateNextCompletionFailure,
      simulateNextReopenFailure,
      setSimulateNextReopenFailure,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      successToast,
      showCompletionToast,
      showReopenToast,
      dismissSuccessToast,
    }),
    [
      dataset,
      batches,
      listFilters,
      resetListFilters,
      previewEmptyState,
      activeBatchId,
      activeBatch,
      selectBatchId,
      detailInitialTab,
      beginBatchReconciliation,
      confirmActiveBatchTagRealtime,
      finalizeActiveBatchRealtimeSession,
      recordActiveBatchScan,
      resolveActiveBatchInvalidObservation,
      resolveActiveBatchInvalidObservations,
      revokeActiveBatchConfirmedTags,
      completeActiveBatch,
      reopenActiveBatch,
      simulateNextCompletionFailure,
      simulateNextReopenFailure,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      successToast,
      showCompletionToast,
      showReopenToast,
      dismissSuccessToast,
    ]
  );

  return (
    <EpcBatchContext.Provider value={value}>
      {children}
    </EpcBatchContext.Provider>
  );
};

export function useEpcBatch(): EpcBatchContextValue {
  const ctx = useContext(EpcBatchContext);
  if (!ctx) {
    throw new Error('useEpcBatch must be used within EpcBatchProvider');
  }
  return ctx;
}
