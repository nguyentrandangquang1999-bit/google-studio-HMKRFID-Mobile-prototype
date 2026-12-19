/**
 * Phase 06 & Phase 07 R2.0 — P10: Packing List & Supplier Receiving State Provider
 * Manages reactive SharedDomainDataset subscription, one-time non-destructive P10 & Phase 07 seeding,
 * working receipt edits (RFID & Non-RFID), durable LOST Auto-Fix at Ghi nhận, draft save/reload,
 * atomic completion, navigation guard state (FINAL-F05), PL Detail origin routing (FINAL-F06),
 * contextual P4 Radar UI state preservation, and transient toast notifications.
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
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  clearRecoveryCheckpoint,
  clearRecoveryCheckpointByKey,
  DraftRecoveryCheckpoint,
  DraftSaveIndicatorStatus,
  evaluateRecoveryCompatibility,
  listModuleRecoveryCheckpoints,
  loadRecoveryCheckpoint,
  RecoveryCompatibilityResult,
  saveRecoveryCheckpoint,
} from '../../../services/recovery/draftRecoveryService';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import {
  classifyRfidSkuLine,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
  RfidReceivingSkuTab,
} from '../services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../services/packingReceivingFixtureProvider';
import { P10NavigationGuardReason } from '../services/receivingNavigationGuard';
import { EvaluatedReceivingScanResult } from '../services/receivingTagEligibilityPolicy';
import {
  CompleteSupplierReceivingResult,
  completeSupplierReceivingDocument,
} from '../services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  cancelSupplierReceivingDraft,
  CommitReceivingScanWithAutoFixResult,
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  P10DraftCancellationResult,
  resolveInvalidObservationInWorkingReceipt,
  resolveInvalidObservationsAcrossLinesInWorkingReceipt,
  resolveInvalidObservationsInWorkingReceipt,
  SaveSupplierReceivingDraftResult,
  saveSupplierReceivingDraft,
  setNonRfidLineQuantityInWorkingReceipt,
  unassignAcceptedEpcFromWorkingReceipt,
  unassignAcceptedEpcsFromWorkingReceipt,
} from '../services/supplierReceivingDraftService';

export interface P10PendingNavigationGuard {
  kind: P10NavigationGuardReason;
  onProceed: () => void;
}

export interface P10ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'info' | 'error';
}

export type P10ReceiptEntryOrigin = 'PL_DETAIL' | 'RECEIVING_LIST';
export type P10PlDetailBackOrigin = 'PACKING_LISTS' | 'RECEIVING_LIST';
export type P10SelectPlBackOrigin = 'RECEIVING_LIST' | 'PACKING_LISTS';

export interface P10LiveGuardState {
  hasDirtyReceipt: boolean;
  hasPendingScanAttempt: boolean;
  hasPendingQuantityEdit: boolean;
}

export interface P10EpcDetailUiState {
  lineId: string | null;
  activeTab: 'VALID' | 'INVALID';
  searchQuery: string;
  strictEditSnapshot: SupplierReceivingDocument | null;
}

const DEFAULT_EPC_DETAIL_UI_STATE: P10EpcDetailUiState = {
  lineId: null,
  activeTab: 'VALID',
  searchQuery: '',
  strictEditSnapshot: null,
};

function computeDefaultP10RfidTab(
  receipt: SupplierReceivingDocument | null
): RfidReceivingSkuTab {
  if (!receipt || receipt.receivingType !== SupplierReceivingType.RFID) {
    return 'UNSCANNED';
  }
  let hasInvalid = false;
  let hasValid = false;
  for (const line of receipt.receiptLines) {
    const cls = classifyRfidSkuLine(line);
    if (cls === 'INVALID') {
      hasInvalid = true;
    } else if (cls === 'VALID') {
      hasValid = true;
    }
  }
  if (hasInvalid) return 'INVALID';
  if (hasValid) return 'VALID';
  return 'UNSCANNED';
}

function hasAnyUnresolvedP10Invalid(
  receipt: SupplierReceivingDocument | null
): boolean {
  if (!receipt) return false;
  return receipt.receiptLines.some((line) =>
    line.pendingInvalidObservations.some((obs) => !obs.resolved)
  );
}

interface PackingReceivingContextValue {
  dataset: SharedDomainDataset;
  packingLists: PackingListDocument[];
  receivingDocuments: SupplierReceivingDocument[];
  selectedPackingListId: string | null;
  selectedPackingList: PackingListDocument | null;
  scopedReceivingPlId: string | null;
  plDetailBackOrigin: P10PlDetailBackOrigin;
  setPlDetailBackOrigin: (origin: P10PlDetailBackOrigin) => void;
  selectPlBackOrigin: P10SelectPlBackOrigin;
  setSelectPlBackOrigin: (origin: P10SelectPlBackOrigin) => void;
  workingReceipt: SupplierReceivingDocument | null;
  workingReceiptDirty: boolean;
  isWorkingReceiptPersistedDraft: boolean;
  activeReceiptLineId: string | null;
  receiptEntryOrigin: P10ReceiptEntryOrigin;
  epcDetailStrictEditMode: boolean;
  setEpcDetailStrictEditMode: (enabled: boolean) => void;
  epcDetailUiState: P10EpcDetailUiState;
  setEpcDetailUiState: React.Dispatch<React.SetStateAction<P10EpcDetailUiState>>;
  editorRfidTab: RfidReceivingSkuTab;
  setEditorRfidTab: React.Dispatch<React.SetStateAction<RfidReceivingSkuTab>>;
  simulateNextCommitFailure: boolean;
  setSimulateNextCommitFailure: (enabled: boolean) => void;
  toast: P10ToastMessage | null;
  showToast: (text: string, tone?: 'success' | 'info' | 'error') => void;
  dismissToast: () => void;
  pendingNavigationGuard: P10PendingNavigationGuard | null;
  getLiveGuardState: () => P10LiveGuardState;
  setHasPendingScanAttempt: (pending: boolean) => void;
  setHasPendingQuantityEdit: (pending: boolean) => void;
  requestGuardedNavigation: (
    kind: P10NavigationGuardReason,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;
  selectPackingList: (plId: string | null) => void;
  setScopedReceivingPlId: (plId: string | null) => void;
  openNewReceiptFromPackingList: (
    pl: PackingListDocument,
    receivingType: SupplierReceivingType,
    origin: P10ReceiptEntryOrigin
  ) => SupplierReceivingDocument;
  openExistingReceipt: (
    receiptId: string,
    origin?: P10ReceiptEntryOrigin
  ) => SupplierReceivingDocument | null;
  selectActiveReceiptLine: (
    packingListLineId: string | null,
    initialTab?: 'VALID' | 'INVALID'
  ) => void;
  applyScanToActiveLine: (params: {
    packingListLineId: string;
    evaluation: EvaluatedReceivingScanResult;
    sessionId: string;
    rawCount: number;
  }) => void;
  commitScanToActiveLine: (params: {
    packingListLineId: string;
    evaluation: EvaluatedReceivingScanResult;
    sessionId: string;
    rawCount: number;
    rawValues?: string[];
  }) => CommitReceivingScanWithAutoFixResult;
  unassignEpcCandidate: (
    packingListLineId: string,
    candidateId: string
  ) => void;
  unassignEpcCandidates: (
    packingListLineId: string,
    candidateIds: string[]
  ) => number;
  resolveInvalidObservation: (
    packingListLineId: string,
    observationId: string
  ) => void;
  resolveInvalidObservations: (
    packingListLineId: string,
    observationIds: string[]
  ) => number;
  resolveInvalidObservationsAcrossLines: (
    targets: ReadonlyArray<{
      packingListLineId: string;
      observationIds: readonly string[];
    }>
  ) => number;
  restoreWorkingReceiptSnapshot: (snapshot: SupplierReceivingDocument) => void;
  setNonRfidQuantity: (packingListLineId: string, quantity: number) => void;
  saveCurrentDraft: () => SaveSupplierReceivingDraftResult;
  cancelCurrentDraftReceipt: (options?: {
    reviewedPayloadSignature?: string;
    expectedBaseUpdatedAt?: string;
  }) => P10DraftCancellationResult;
  completeCurrentReceipt: (params: {
    completionOperationId: string;
    reviewedCompletionSignature: string;
  }) => CompleteSupplierReceivingResult;
  discardWorkingEdits: () => void;
  // Phase 07 R2.6 (Góp ý #8) — Save Indicator & Durable Draft Recovery
  saveIndicatorState: {
    status: DraftSaveIndicatorStatus;
    lastBusinessSavedAt: string | null;
    recoverySavedAt: string | null;
    errorMessage: string | null;
  };
  pendingRecovery: {
    checkpoint: DraftRecoveryCheckpoint<SupplierReceivingDocument>;
    compatibility: RecoveryCompatibilityResult;
  } | null;
  unsavedNewRecoveries: DraftRecoveryCheckpoint<SupplierReceivingDocument>[];
  restorePendingRecovery: () => boolean;
  discardPendingRecovery: () => void;
  dismissRecoveryDialog: () => void;
  retrySaveRecovery: () => void;
  resumeUnsavedNewRecovery: (recoveryId: string) => boolean;
  discardUnsavedNewRecovery: (recoveryId: string) => void;
}

const PackingReceivingContext =
  createContext<PackingReceivingContextValue | null>(null);

export const PackingReceivingProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { activeWarehouse } = useWarehouseContext();
  const { activeActor } = useActorPermission();

  const [dataset, setDataset] = useState<SharedDomainDataset>(() => {
    ensureP10FixturesSeeded(mockDomainRepository);
    return mockDomainRepository.getSnapshot();
  });

  useEffect(() => {
    ensureP10FixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());
    const unsub = mockDomainRepository.subscribe((next) => {
      setDataset(next);
    });
    return unsub;
  }, []);

  const [selectedPackingListId, setSelectedPackingListId] = useState<
    string | null
  >(null);
  const [scopedReceivingPlId, setScopedReceivingPlId] = useState<string | null>(
    null
  );
  const [plDetailBackOrigin, setPlDetailBackOrigin] =
    useState<P10PlDetailBackOrigin>('PACKING_LISTS');
  const [selectPlBackOrigin, setSelectPlBackOrigin] =
    useState<P10SelectPlBackOrigin>('RECEIVING_LIST');
  const [workingReceipt, setWorkingReceipt] =
    useState<SupplierReceivingDocument | null>(null);
  const [workingReceiptDirty, setWorkingReceiptDirty] = useState(false);
  const [activeReceiptLineId, setActiveReceiptLineId] = useState<string | null>(
    null
  );
  const [receiptEntryOrigin, setReceiptEntryOrigin] =
    useState<P10ReceiptEntryOrigin>('RECEIVING_LIST');
  const [epcDetailStrictEditMode, setEpcDetailStrictEditMode] = useState(false);
  const [epcDetailUiState, setEpcDetailUiState] =
    useState<P10EpcDetailUiState>(DEFAULT_EPC_DETAIL_UI_STATE);
  const [editorRfidTab, setEditorRfidTab] =
    useState<RfidReceivingSkuTab>('UNSCANNED');
  const [simulateNextCommitFailure, setSimulateNextCommitFailure] =
    useState(false);
  const [toast, setToast] = useState<P10ToastMessage | null>(null);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<P10PendingNavigationGuard | null>(null);
  const [recoverySavedAt, setRecoverySavedAt] = useState<string | null>(null);
  const [recoverySaveError, setRecoverySaveError] = useState<string | null>(
    null
  );
  const [pendingRecovery, setPendingRecovery] = useState<{
    checkpoint: DraftRecoveryCheckpoint<SupplierReceivingDocument>;
    compatibility: RecoveryCompatibilityResult;
  } | null>(null);
  const [recoveryTick, setRecoveryTick] = useState(0);

  const dirtyRef = useRef(false);
  const pendingScanRef = useRef(false);
  const pendingQtyEditRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSeqRef = useRef(0);

  const setDirtySync = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
    setWorkingReceiptDirty(dirty);
  }, []);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    pendingScanRef.current = pending;
  }, []);

  const setHasPendingQuantityEdit = useCallback((pending: boolean) => {
    pendingQtyEditRef.current = pending;
  }, []);

  const getLiveGuardState = useCallback<() => P10LiveGuardState>(
    () => ({
      hasDirtyReceipt: dirtyRef.current,
      hasPendingScanAttempt: pendingScanRef.current,
      hasPendingQuantityEdit: pendingQtyEditRef.current,
    }),
    []
  );

  const showToast = useCallback(
    (text: string, tone: 'success' | 'info' | 'error' = 'success') => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastSeqRef.current += 1;
      setToast({ id: toastSeqRef.current, text, tone });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 3600);
    },
    []
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Reset transient P10 working state when active warehouse switches
  const prevWarehouseRef = useRef<string | null>(activeWarehouse?.id ?? null);
  useEffect(() => {
    const nextWh = activeWarehouse?.id ?? null;
    if (prevWarehouseRef.current !== nextWh) {
      prevWarehouseRef.current = nextWh;
      setSelectedPackingListId(null);
      setScopedReceivingPlId(null);
      setPlDetailBackOrigin('PACKING_LISTS');
      setSelectPlBackOrigin('RECEIVING_LIST');
      setWorkingReceipt(null);
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      setPendingNavigationGuard(null);
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      setPendingRecovery(null);
      setRecoveryTick((t) => t + 1);
    }
  }, [
    activeWarehouse?.id,
    setDirtySync,
    setHasPendingScanAttempt,
    setHasPendingQuantityEdit,
  ]);

  const packingLists = useMemo(
    () => getPackingListsFromDataset(dataset),
    [dataset]
  );

  const receivingDocuments = useMemo(
    () => getSupplierReceivingDocumentsFromDataset(dataset),
    [dataset]
  );

  const isWorkingReceiptPersistedDraft = useMemo(() => {
    if (
      !workingReceipt ||
      workingReceipt.status !== SupplierReceivingStatus.DRAFT
    ) {
      return false;
    }
    return receivingDocuments.some(
      (doc) =>
        doc.id === workingReceipt.id &&
        doc.status === SupplierReceivingStatus.DRAFT
    );
  }, [workingReceipt, receivingDocuments]);

  const persistWorkingReceiptRecovery = useCallback(
    (receipt: SupplierReceivingDocument | null, isPersisted: boolean) => {
      if (
        !receipt ||
        receipt.status !== SupplierReceivingStatus.DRAFT ||
        !activeWarehouse
      ) {
        return;
      }
      const persistedDoc = isPersisted
        ? receivingDocuments.find((d) => d.id === receipt.id) ?? null
        : null;
      const liveSnap = mockDomainRepository.getSnapshot();
      const autoFixIds = (liveSnap.autoFixOperations ?? [])
        .filter((op) => op.moduleId === 'P10')
        .map((op) => op.autoFixId);
      const res = saveRecoveryCheckpoint<SupplierReceivingDocument>({
        moduleId: 'P10',
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        documentId: isPersisted ? receipt.id : null,
        workingSessionId: receipt.id,
        sourceDocumentId: receipt.packingListId,
        documentCode: receipt.documentCode,
        baseDocumentRevision: persistedDoc?.updatedAt ?? null,
        receivingType: receipt.receivingType,
        recordedWorkingPayload: receipt,
        referencedCommittedOperationIds: autoFixIds,
        lastBusinessSavedAt: persistedDoc?.updatedAt ?? null,
      });
      if (res.ok && res.checkpoint) {
        setRecoverySavedAt(res.checkpoint.recoverySavedAt);
        setRecoverySaveError(null);
        setRecoveryTick((t) => t + 1);
      } else {
        setRecoverySaveError(
          res.error ?? 'Không thể lưu dữ liệu khôi phục trên thiết bị.'
        );
      }
    },
    [activeActor.actorId, activeWarehouse, receivingDocuments]
  );

  useEffect(() => {
    if (
      workingReceipt &&
      workingReceiptDirty &&
      workingReceipt.status === SupplierReceivingStatus.DRAFT
    ) {
      persistWorkingReceiptRecovery(
        workingReceipt,
        isWorkingReceiptPersistedDraft
      );
    }
  }, [
    workingReceipt,
    workingReceiptDirty,
    isWorkingReceiptPersistedDraft,
    persistWorkingReceiptRecovery,
  ]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !workingReceipt ||
      !workingReceiptDirty ||
      workingReceipt.status !== SupplierReceivingStatus.DRAFT
    ) {
      return;
    }
    const flush = () =>
      persistWorkingReceiptRecovery(
        workingReceipt,
        isWorkingReceiptPersistedDraft
      );
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    workingReceipt,
    workingReceiptDirty,
    isWorkingReceiptPersistedDraft,
    persistWorkingReceiptRecovery,
  ]);

  const unsavedNewRecoveries = useMemo(() => {
    if (!activeWarehouse) return [];
    void recoveryTick;
    return listModuleRecoveryCheckpoints<SupplierReceivingDocument>({
      actorId: activeActor.actorId,
      warehouseId: activeWarehouse.id,
      moduleId: 'P10',
      onlyUnsavedNew: true,
    });
  }, [activeActor.actorId, activeWarehouse, recoveryTick]);

  const selectedPackingList = useMemo(() => {
    if (!selectedPackingListId) return null;
    const found = dataset.packingLists.find(
      (doc) => isPackingListDocument(doc) && doc.id === selectedPackingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, selectedPackingListId]);

  const requestGuardedNavigation = useCallback(
    (kind: P10NavigationGuardReason, onProceed: () => void) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const selectActiveReceiptLine = useCallback(
    (
      packingListLineId: string | null,
      initialTab?: 'VALID' | 'INVALID'
    ) => {
      setActiveReceiptLineId(packingListLineId);
      setEpcDetailUiState((prev) =>
        prev.lineId === packingListLineId && !initialTab
          ? prev
          : {
              lineId: packingListLineId,
              activeTab: initialTab ?? 'VALID',
              searchQuery:
                prev.lineId === packingListLineId ? prev.searchQuery : '',
              strictEditSnapshot:
                prev.lineId === packingListLineId
                  ? prev.strictEditSnapshot
                  : null,
            }
      );
    },
    []
  );

  const openNewReceiptFromPackingList = useCallback(
    (
      pl: PackingListDocument,
      receivingType: SupplierReceivingType,
      origin: P10ReceiptEntryOrigin
    ): SupplierReceivingDocument => {
      const existing = getSupplierReceivingDocumentsFromDataset(
        mockDomainRepository.getSnapshot()
      );
      const fresh = createWorkingReceivingDocument({
        packingList: pl,
        receivingType,
        existingReceipts: existing,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
      });
      setSelectedPackingListId(pl.id);
      setReceiptEntryOrigin(origin);
      setWorkingReceipt(fresh);
      setEditorRfidTab('UNSCANNED');
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      return fresh;
    },
    [
      activeActor.actorId,
      activeActor.actorName,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  const openExistingReceipt = useCallback(
    (
      receiptId: string,
      origin: P10ReceiptEntryOrigin = 'RECEIVING_LIST'
    ): SupplierReceivingDocument | null => {
      const latest = mockDomainRepository.getSnapshot();
      const found = latest.receivingDocuments.find(
        (doc) => isSupplierReceivingDocument(doc) && doc.id === receiptId
      );
      if (!found || !isSupplierReceivingDocument(found)) {
        return null;
      }
      setSelectedPackingListId(found.packingListId);
      setReceiptEntryOrigin(origin);
      setWorkingReceipt(found);
      setEditorRfidTab(computeDefaultP10RfidTab(found));
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      setRecoverySavedAt(null);
      setRecoverySaveError(null);

      if (activeWarehouse) {
        const loaded = loadRecoveryCheckpoint<SupplierReceivingDocument>({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: found.id,
        });
        if (loaded.checkpoint) {
          const sourcePl = latest.packingLists.find(
            (p) => isPackingListDocument(p) && p.id === found.packingListId
          );
          const plEligible = Boolean(
            sourcePl &&
              isPackingListDocument(sourcePl) &&
              sourcePl.status !== PackingListStatus.CLOSED &&
              sourcePl.status !== PackingListStatus.CANCELLED
          );
          const committedOps = (latest.autoFixOperations ?? []).map(
            (l) => l.autoFixId
          );
          const compatibility = evaluateRecoveryCompatibility(
            loaded.checkpoint,
            {
              activeActorId: activeActor.actorId,
              activeWarehouseId: activeWarehouse.id,
              liveDocumentStatus: found.status,
              liveBaseDocumentRevision: found.updatedAt,
              sourceDocumentEligible: plEligible,
              sourceConflictReason:
                'Phiếu đóng gói nguồn đã hoàn thành hoặc đã hủy nên không thể áp dụng bản khôi phục.',
              committedOperationIds: committedOps,
            }
          );
          setPendingRecovery({
            checkpoint: loaded.checkpoint,
            compatibility,
          });
        } else {
          setPendingRecovery(null);
        }
      }
      return found;
    },
    [
      activeActor.actorId,
      activeWarehouse,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  const applyScanToActiveLine = useCallback(
    (params: {
      packingListLineId: string;
      evaluation: EvaluatedReceivingScanResult;
      sessionId: string;
      rawCount: number;
    }) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        const next = applyScanCaptureToWorkingReceipt({
          receipt: prev,
          packingListLineId: params.packingListLineId,
          evaluation: params.evaluation,
          sessionId: params.sessionId,
          rawCount: params.rawCount,
        });
        setEditorRfidTab(computeDefaultP10RfidTab(next));
        return next;
      });
      setDirtySync(true);
      setHasPendingScanAttempt(false);
    },
    [setDirtySync, setHasPendingScanAttempt]
  );

  const persistReceiptAutoSync = useCallback(
    (nextReceipt: SupplierReceivingDocument): SupplierReceivingDocument => {
      if (
        !activeWarehouse ||
        nextReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        setWorkingReceipt(nextReceipt);
        setDirtySync(true);
        return nextReceipt;
      }

      const saveRes = saveSupplierReceivingDraft(mockDomainRepository, {
        workingReceipt: nextReceipt,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
      });

      if (saveRes.success && saveRes.document) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: isWorkingReceiptPersistedDraft ? nextReceipt.id : null,
          workingSessionId: nextReceipt.id,
        });
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: saveRes.document.id,
          workingSessionId: saveRes.document.id,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        setRecoveryTick((t) => t + 1);
        setWorkingReceipt(saveRes.document);
        setDirtySync(false);
        return saveRes.document;
      }

      setWorkingReceipt(nextReceipt);
      setDirtySync(true);
      return nextReceipt;
    },
    [
      activeWarehouse,
      activeActor,
      isWorkingReceiptPersistedDraft,
      setDirtySync,
    ]
  );

  const commitScanToActiveLine = useCallback(
    (params: {
      packingListLineId: string;
      evaluation: EvaluatedReceivingScanResult;
      sessionId: string;
      rawCount: number;
      rawValues?: string[];
    }): CommitReceivingScanWithAutoFixResult => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT ||
        !activeWarehouse
      ) {
        return {
          success: false,
          updatedReceipt: workingReceipt as SupplierReceivingDocument,
          acceptedCount: 0,
          newlyInvalidCount: 0,
          autoFixedCount: 0,
          errorCode: 'NO_ACTIVE_RECEIPT',
          errorMessage: 'Không có phiếu nhập nháp đang mở để ghi nhận.',
        };
      }

      const res = commitReceivingScanCaptureWithAutoFix(mockDomainRepository, {
        workingReceipt,
        packingListLineId: params.packingListLineId,
        evaluation: params.evaluation,
        sessionId: params.sessionId,
        rawCount: params.rawCount,
        rawValues: params.rawValues,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
      });

      if (res.success) {
        setHasPendingScanAttempt(false);
        if (!res.emptySession) {
          const persisted = persistReceiptAutoSync(res.updatedReceipt);
          setEditorRfidTab(computeDefaultP10RfidTab(persisted));
          return {
            ...res,
            updatedReceipt: persisted,
          };
        }
      }
      return res;
    },
    [
      workingReceipt,
      activeWarehouse,
      activeActor,
      persistReceiptAutoSync,
      setHasPendingScanAttempt,
    ]
  );

  const unassignEpcCandidate = useCallback(
    (packingListLineId: string, candidateId: string) => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        return;
      }
      const next = unassignAcceptedEpcFromWorkingReceipt(
        workingReceipt,
        packingListLineId,
        candidateId
      );
      if (isWorkingReceiptPersistedDraft) {
        persistReceiptAutoSync(next);
      } else {
        setWorkingReceipt(next);
        setDirtySync(true);
      }
    },
    [
      workingReceipt,
      isWorkingReceiptPersistedDraft,
      persistReceiptAutoSync,
      setDirtySync,
    ]
  );

  const unassignEpcCandidates = useCallback(
    (packingListLineId: string, candidateIds: string[]): number => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        return 0;
      }
      const res = unassignAcceptedEpcsFromWorkingReceipt(
        workingReceipt,
        packingListLineId,
        candidateIds
      );
      if (res.removedCount > 0) {
        if (isWorkingReceiptPersistedDraft) {
          persistReceiptAutoSync(res.receipt);
        } else {
          setWorkingReceipt(res.receipt);
          setDirtySync(true);
        }
      }
      return res.removedCount;
    },
    [
      workingReceipt,
      isWorkingReceiptPersistedDraft,
      persistReceiptAutoSync,
      setDirtySync,
    ]
  );

  const resolveInvalidObservation = useCallback(
    (packingListLineId: string, observationId: string) => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        return;
      }
      const hadInvalid = hasAnyUnresolvedP10Invalid(workingReceipt);
      const next = resolveInvalidObservationInWorkingReceipt(
        workingReceipt,
        packingListLineId,
        observationId
      );
      if (isWorkingReceiptPersistedDraft) {
        persistReceiptAutoSync(next);
      } else {
        setWorkingReceipt(next);
        setDirtySync(true);
      }
      if (hadInvalid && !hasAnyUnresolvedP10Invalid(next)) {
        setEditorRfidTab('VALID');
      }
    },
    [
      workingReceipt,
      isWorkingReceiptPersistedDraft,
      persistReceiptAutoSync,
      setDirtySync,
    ]
  );

  const resolveInvalidObservations = useCallback(
    (packingListLineId: string, observationIds: string[]): number => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        return 0;
      }
      const hadInvalid = hasAnyUnresolvedP10Invalid(workingReceipt);
      const res = resolveInvalidObservationsInWorkingReceipt(
        workingReceipt,
        packingListLineId,
        observationIds
      );
      if (res.resolvedCount > 0) {
        if (isWorkingReceiptPersistedDraft) {
          persistReceiptAutoSync(res.receipt);
        } else {
          setWorkingReceipt(res.receipt);
          setDirtySync(true);
        }
        if (hadInvalid && !hasAnyUnresolvedP10Invalid(res.receipt)) {
          setEditorRfidTab('VALID');
        }
      }
      return res.resolvedCount;
    },
    [
      workingReceipt,
      isWorkingReceiptPersistedDraft,
      persistReceiptAutoSync,
      setDirtySync,
    ]
  );

  const resolveInvalidObservationsAcrossLines = useCallback(
    (
      targets: ReadonlyArray<{
        packingListLineId: string;
        observationIds: readonly string[];
      }>
    ): number => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT
      ) {
        return 0;
      }
      const hadInvalid = hasAnyUnresolvedP10Invalid(workingReceipt);
      const res = resolveInvalidObservationsAcrossLinesInWorkingReceipt(
        workingReceipt,
        targets
      );
      if (res.resolvedCount > 0) {
        if (isWorkingReceiptPersistedDraft) {
          persistReceiptAutoSync(res.receipt);
        } else {
          setWorkingReceipt(res.receipt);
          setDirtySync(true);
        }
        if (hadInvalid && !hasAnyUnresolvedP10Invalid(res.receipt)) {
          setEditorRfidTab('VALID');
        }
      }
      return res.resolvedCount;
    },
    [
      workingReceipt,
      isWorkingReceiptPersistedDraft,
      persistReceiptAutoSync,
      setDirtySync,
    ]
  );

  const restoreWorkingReceiptSnapshot = useCallback(
    (snapshot: SupplierReceivingDocument) => {
      setWorkingReceipt(snapshot);
    },
    []
  );

  const setNonRfidQuantity = useCallback(
    (packingListLineId: string, quantity: number) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        return setNonRfidLineQuantityInWorkingReceipt(
          prev,
          packingListLineId,
          quantity
        );
      });
      setDirtySync(true);
      setHasPendingQuantityEdit(false);
    },
    [setDirtySync, setHasPendingQuantityEdit]
  );

  const saveCurrentDraft = useCallback((): SaveSupplierReceivingDraftResult => {
    if (!workingReceipt || !activeWarehouse) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage: 'Không có phiếu nhập đang mở để lưu tạm.',
      };
    }

    const res = saveSupplierReceivingDraft(mockDomainRepository, {
      workingReceipt,
      activeWarehouseId: activeWarehouse.id,
      actor: activeActor,
    });

    if (res.success && res.document) {
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        moduleId: 'P10',
        documentId: isWorkingReceiptPersistedDraft ? workingReceipt.id : null,
        workingSessionId: workingReceipt.id,
      });
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        moduleId: 'P10',
        documentId: res.document.id,
        workingSessionId: res.document.id,
      });
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      setPendingRecovery(null);
      setRecoveryTick((t) => t + 1);
      setWorkingReceipt(res.document);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
    }
    return res;
  }, [
    workingReceipt,
    activeWarehouse,
    activeActor,
    isWorkingReceiptPersistedDraft,
    setDirtySync,
    setHasPendingScanAttempt,
    setHasPendingQuantityEdit,
  ]);

  const cancelCurrentDraftReceipt = useCallback(
    (options?: {
      reviewedPayloadSignature?: string;
      expectedBaseUpdatedAt?: string;
    }): P10DraftCancellationResult => {
      if (!workingReceipt || !activeWarehouse) {
        return {
          success: false,
          errorCode: 'NOT_FOUND',
          message: 'Không có phiếu nhập tạm đang mở để hủy.',
        };
      }

      const res = cancelSupplierReceivingDraft(mockDomainRepository, {
        receiptId: workingReceipt.id,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        workingPayload: {
          receiptLines: workingReceipt.receiptLines,
          recordedScanEvidence: workingReceipt.recordedScanEvidence,
        },
        expectedBaseUpdatedAt:
          options?.expectedBaseUpdatedAt ?? workingReceipt.updatedAt,
        reviewedPayloadSignature: options?.reviewedPayloadSignature,
      });

      if (res.success && res.document) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: workingReceipt.id,
          workingSessionId: workingReceipt.id,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        setRecoveryTick((t) => t + 1);
        setWorkingReceipt(res.document);
        setDirtySync(false);
        setHasPendingScanAttempt(false);
        setHasPendingQuantityEdit(false);
      }
      return res;
    },
    [
      workingReceipt,
      activeWarehouse,
      activeActor,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  const completeCurrentReceipt = useCallback(
    (params: {
      completionOperationId: string;
      reviewedCompletionSignature: string;
    }): CompleteSupplierReceivingResult => {
      if (!workingReceipt || !activeWarehouse) {
        return {
          success: false,
          errorCode: 'PERSISTENCE_FAILED',
          errorMessage: 'Không có phiếu nhập đang mở để hoàn thành.',
        };
      }

      const res = completeSupplierReceivingDocument(mockDomainRepository, {
        workingReceipt,
        activeWarehouseId: activeWarehouse.id,
        completionOperationId: params.completionOperationId,
        reviewedCompletionSignature: params.reviewedCompletionSignature,
        actor: activeActor,
        simulateFailure: simulateNextCommitFailure,
      });

      if (simulateNextCommitFailure) {
        setSimulateNextCommitFailure(false);
      }

      if (res.success && res.document) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: isWorkingReceiptPersistedDraft ? workingReceipt.id : null,
          workingSessionId: workingReceipt.id,
        });
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P10',
          documentId: res.document.id,
          workingSessionId: res.document.id,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        setRecoveryTick((t) => t + 1);
        setWorkingReceipt(res.document);
        setDirtySync(false);
        setHasPendingScanAttempt(false);
        setHasPendingQuantityEdit(false);
      }
      return res;
    },
    [
      workingReceipt,
      activeWarehouse,
      activeActor,
      isWorkingReceiptPersistedDraft,
      simulateNextCommitFailure,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  // FINAL-F05: Discarding working edits only clears in-memory React state & local recovery;
  // it NEVER deletes persisted DRAFT records or reverses durable Auto-Fix commits.
  const discardWorkingEdits = useCallback(() => {
    if (workingReceipt && activeWarehouse) {
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        moduleId: 'P10',
        documentId: isWorkingReceiptPersistedDraft ? workingReceipt.id : null,
        workingSessionId: workingReceipt.id,
      });
      setRecoveryTick((t) => t + 1);
    }
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    setPendingRecovery(null);
    setDirtySync(false);
    setHasPendingScanAttempt(false);
    setHasPendingQuantityEdit(false);
    setWorkingReceipt(null);
    setEditorRfidTab('UNSCANNED');
    setActiveReceiptLineId(null);
    setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
  }, [
    workingReceipt,
    activeWarehouse,
    activeActor.actorId,
    isWorkingReceiptPersistedDraft,
    setDirtySync,
    setHasPendingScanAttempt,
    setHasPendingQuantityEdit,
  ]);

  const restorePendingRecovery = useCallback((): boolean => {
    if (!pendingRecovery || !pendingRecovery.compatibility.compatible) {
      return false;
    }
    const restored = pendingRecovery.checkpoint.recordedWorkingPayload;
    setWorkingReceipt(restored);
    setEditorRfidTab(computeDefaultP10RfidTab(restored));
    setDirtySync(true);
    setRecoverySavedAt(pendingRecovery.checkpoint.recoverySavedAt);
    setRecoverySaveError(null);
    setPendingRecovery(null);
    showToast('Đã khôi phục dữ liệu phiếu nhập chưa lưu từ thiết bị.', 'info');
    return true;
  }, [pendingRecovery, setDirtySync, showToast]);

  const discardPendingRecovery = useCallback(() => {
    if (!pendingRecovery) return;
    clearRecoveryCheckpointByKey(pendingRecovery.checkpoint.recoveryId);
    setPendingRecovery(null);
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    setRecoveryTick((t) => t + 1);
    showToast('Đã bỏ dữ liệu khôi phục trên thiết bị.', 'info');
  }, [pendingRecovery, showToast]);

  const dismissRecoveryDialog = useCallback(() => {
    setPendingRecovery(null);
  }, []);

  const retrySaveRecovery = useCallback(() => {
    persistWorkingReceiptRecovery(
      workingReceipt,
      isWorkingReceiptPersistedDraft
    );
  }, [
    persistWorkingReceiptRecovery,
    workingReceipt,
    isWorkingReceiptPersistedDraft,
  ]);

  const resumeUnsavedNewRecovery = useCallback(
    (recoveryId: string): boolean => {
      const target = unsavedNewRecoveries.find(
        (c) => c.recoveryId === recoveryId
      );
      if (!target || !activeWarehouse) return false;
      const latest = mockDomainRepository.getSnapshot();
      const sourcePl = latest.packingLists.find(
        (p) =>
          isPackingListDocument(p) &&
          p.id === target.recordedWorkingPayload.packingListId
      );
      const plEligible = Boolean(
        sourcePl &&
          isPackingListDocument(sourcePl) &&
          sourcePl.status !== PackingListStatus.CLOSED &&
          sourcePl.status !== PackingListStatus.CANCELLED
      );
      const compat = evaluateRecoveryCompatibility(target, {
        activeActorId: activeActor.actorId,
        activeWarehouseId: activeWarehouse.id,
        sourceDocumentEligible: plEligible,
        sourceConflictReason:
          'Phiếu đóng gói nguồn đã hoàn thành hoặc đã hủy nên không thể tiếp tục bản khôi phục này.',
      });
      if (!compat.compatible) {
        showToast(compat.message, 'error');
        return false;
      }
      setSelectedPackingListId(target.recordedWorkingPayload.packingListId);
      setReceiptEntryOrigin('RECEIVING_LIST');
      setWorkingReceipt(target.recordedWorkingPayload);
      setEditorRfidTab(
        computeDefaultP10RfidTab(target.recordedWorkingPayload)
      );
      setActiveReceiptLineId(null);
      setDirtySync(true);
      setRecoverySavedAt(target.recoverySavedAt);
      setRecoverySaveError(null);
      setPendingRecovery(null);
      showToast('Đã tiếp tục phiếu nhập hàng chưa lưu.', 'info');
      return true;
    },
    [
      unsavedNewRecoveries,
      activeWarehouse,
      activeActor.actorId,
      setDirtySync,
      showToast,
    ]
  );

  const discardUnsavedNewRecovery = useCallback(
    (recoveryId: string) => {
      clearRecoveryCheckpointByKey(recoveryId);
      setRecoveryTick((t) => t + 1);
      showToast('Đã bỏ dữ liệu khôi phục trên thiết bị.', 'info');
    },
    [showToast]
  );

  const saveIndicatorState = useMemo(() => {
    const persistedDoc =
      workingReceipt && isWorkingReceiptPersistedDraft
        ? receivingDocuments.find((d) => d.id === workingReceipt.id) ?? null
        : null;
    const lastBusinessSavedAt = persistedDoc?.updatedAt ?? null;
    let status: DraftSaveIndicatorStatus = 'UNSAVED';
    if (recoverySaveError) {
      status = 'RECOVERY_FAILED';
    } else if (workingReceiptDirty) {
      status = recoverySavedAt ? 'UNSAVED_WITH_RECOVERY' : 'UNSAVED';
    } else if (lastBusinessSavedAt) {
      status = 'SAVED_DRAFT';
    } else if (recoverySavedAt) {
      status = 'LOCAL_RECOVERY_SAVED';
    }
    return {
      status,
      lastBusinessSavedAt,
      recoverySavedAt,
      errorMessage: recoverySaveError,
    };
  }, [
    workingReceipt,
    isWorkingReceiptPersistedDraft,
    receivingDocuments,
    workingReceiptDirty,
    recoverySavedAt,
    recoverySaveError,
  ]);

  const value = useMemo<PackingReceivingContextValue>(
    () => ({
      dataset,
      packingLists,
      receivingDocuments,
      selectedPackingListId,
      selectedPackingList,
      scopedReceivingPlId,
      plDetailBackOrigin,
      setPlDetailBackOrigin,
      selectPlBackOrigin,
      setSelectPlBackOrigin,
      workingReceipt,
      workingReceiptDirty,
      isWorkingReceiptPersistedDraft,
      activeReceiptLineId,
      receiptEntryOrigin,
      epcDetailStrictEditMode,
      setEpcDetailStrictEditMode,
      epcDetailUiState,
      setEpcDetailUiState,
      editorRfidTab,
      setEditorRfidTab,
      simulateNextCommitFailure,
      setSimulateNextCommitFailure,
      toast,
      showToast,
      dismissToast,
      pendingNavigationGuard,
      getLiveGuardState,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      selectPackingList: setSelectedPackingListId,
      setScopedReceivingPlId,
      openNewReceiptFromPackingList,
      openExistingReceipt,
      selectActiveReceiptLine,
      applyScanToActiveLine,
      commitScanToActiveLine,
      unassignEpcCandidate,
      unassignEpcCandidates,
      resolveInvalidObservation,
      resolveInvalidObservations,
      resolveInvalidObservationsAcrossLines,
      restoreWorkingReceiptSnapshot,
      setNonRfidQuantity,
      saveCurrentDraft,
      cancelCurrentDraftReceipt,
      completeCurrentReceipt,
      discardWorkingEdits,
      saveIndicatorState,
      pendingRecovery,
      unsavedNewRecoveries,
      restorePendingRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
      retrySaveRecovery,
      resumeUnsavedNewRecovery,
      discardUnsavedNewRecovery,
    }),
    [
      dataset,
      packingLists,
      receivingDocuments,
      selectedPackingListId,
      selectedPackingList,
      scopedReceivingPlId,
      plDetailBackOrigin,
      selectPlBackOrigin,
      workingReceipt,
      workingReceiptDirty,
      isWorkingReceiptPersistedDraft,
      activeReceiptLineId,
      receiptEntryOrigin,
      epcDetailStrictEditMode,
      epcDetailUiState,
      editorRfidTab,
      simulateNextCommitFailure,
      toast,
      showToast,
      dismissToast,
      pendingNavigationGuard,
      getLiveGuardState,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      openNewReceiptFromPackingList,
      openExistingReceipt,
      selectActiveReceiptLine,
      applyScanToActiveLine,
      commitScanToActiveLine,
      unassignEpcCandidate,
      unassignEpcCandidates,
      resolveInvalidObservation,
      resolveInvalidObservations,
      resolveInvalidObservationsAcrossLines,
      restoreWorkingReceiptSnapshot,
      setNonRfidQuantity,
      saveCurrentDraft,
      cancelCurrentDraftReceipt,
      completeCurrentReceipt,
      discardWorkingEdits,
      saveIndicatorState,
      pendingRecovery,
      unsavedNewRecoveries,
      restorePendingRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
      retrySaveRecovery,
      resumeUnsavedNewRecovery,
      discardUnsavedNewRecovery,
    ]
  );

  return (
    <PackingReceivingContext.Provider value={value}>
      {children}
    </PackingReceivingContext.Provider>
  );
};

export function usePackingReceiving(): PackingReceivingContextValue {
  const ctx = useContext(PackingReceivingContext);
  if (!ctx) {
    throw new Error(
      'usePackingReceiving must be used within PackingReceivingProvider.'
    );
  }
  return ctx;
}
