/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * React Context coordinating P7 workflows with the shared MockDomainRepository.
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
  DisposalReasonCode,
  EpcDisposalDocument,
  isEpcDisposalDocument,
} from '../../../domain/models/epcDisposal';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  clearRecoveryCheckpoint,
  clearRecoveryCheckpointByKey,
  DraftRecoveryCheckpoint,
  DraftSaveIndicatorStatus,
  evaluateRecoveryCompatibility,
  loadRecoveryCheckpoint,
  RecoveryCompatibilityResult,
  saveRecoveryCheckpoint,
} from '../../../services/recovery/draftRecoveryService';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { ensureP3FixturesSeeded } from '../../location-transfer/services/locationFixtureProvider';
import { ensureP1MasterFixturesSeeded } from '../../transfer-out/services/transferFixtureProvider';
import {
  completeDisposalDocument,
  CompleteDisposalResult,
} from '../services/disposalCompletionService';
import {
  appendScanToDisposalDraft,
  AppendDisposalScanResult,
  BulkRemoveDisposalDraftResult,
  cancelDisposalDraft,
  CancelDisposalDraftResult,
  createDisposalDraftFromScan,
  CreateDisposalDraftResult,
  P7CancellationWorkingPayload,
  removeEpcFromDisposalDraft,
  removeEpcsFromDisposalDraft,
  removeRejectedEpcsFromDisposalDraft,
  updateDisposalDraftReason,
  UpdateDisposalDraftResult,
} from '../services/disposalDraftService';
import { DisposalListStatusTab } from '../services/disposalSelectors';
import { P7NavigationGuardKind } from '../services/disposalNavigationGuard';

export interface P7PendingNavigationGuard {
  kind: P7NavigationGuardKind;
  onProceed: () => void;
}

export interface P7CreateReasonDraft {
  reasonCode: DisposalReasonCode | null;
  savedCustomReason: string | null;
}

interface EpcDisposalContextValue {
  dataset: SharedDomainDataset;
  disposalDocuments: EpcDisposalDocument[];
  listSearchQuery: string;
  setListSearchQuery: (q: string) => void;
  listStatusTab: DisposalListStatusTab;
  setListStatusTab: (tab: DisposalListStatusTab) => void;
  createReasonDraft: P7CreateReasonDraft;
  setCreateReasonCode: (code: DisposalReasonCode | null) => void;
  saveCreateCustomReason: (text: string) => { success: boolean; error?: string };
  resetCreateSetup: () => void;
  activeDocumentId: string | null;
  activeDocument: EpcDisposalDocument | null;
  openDisposalDocument: (disposalId: string) => EpcDisposalDocument | null;
  selectedSkuId: string | null;
  setSelectedSkuId: (skuId: string | null) => void;
  selectedSkuMode: 'VALID' | 'INVALID';
  setSelectedSkuMode: (mode: 'VALID' | 'INVALID') => void;
  detailResultTab: 'VALID' | 'INVALID';
  setDetailResultTab: (tab: 'VALID' | 'INVALID') => void;
  scannerMode: 'CREATE_NEW' | 'APPEND_ACTIVE_DRAFT';
  setScannerMode: (mode: 'CREATE_NEW' | 'APPEND_ACTIVE_DRAFT') => void;
  recordScanIntoNewDraft: (params: {
    rawScannedCodes: string[];
    expectedValidEpcIds?: string[];
    recordingRequestId?: string;
  }) => CreateDisposalDraftResult;
  appendScanToActiveDraft: (params: {
    rawScannedCodes: string[];
  }) => AppendDisposalScanResult;
  updateActiveDraftReason: (
    reasonCode: DisposalReasonCode | null,
    customReason?: string | null
  ) => UpdateDisposalDraftResult;
  removeEpcFromActiveDraft: (epcId: string) => UpdateDisposalDraftResult;
  removeEpcsFromActiveDraft: (
    epcIds: string[],
    options?: {
      expectedSelectionSignature?: string;
      strictSelectionValidation?: boolean;
    }
  ) => BulkRemoveDisposalDraftResult;
  removeRejectedEpcsFromActiveDraft: (
    epcCodes: string[]
  ) => BulkRemoveDisposalDraftResult;
  completeActiveDisposal: (params?: {
    reviewedStateSignature?: string;
    simulateFailure?: boolean;
  }) => CompleteDisposalResult;
  cancelActiveDisposalDraft: (options?: {
    workingPayload?: P7CancellationWorkingPayload;
    reviewedPayloadSignature?: string;
    expectedBaseUpdatedAt?: string;
  }) => CancelDisposalDraftResult;
  simulateNextCompletionFailure: boolean;
  setSimulateNextCompletionFailure: (next: boolean) => void;
  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  hasUnsavedCustomReason: boolean;
  setHasUnsavedCustomReason: (unsaved: boolean) => void;
  getLiveGuardState: () => {
    hasPendingScanAttempt: boolean;
    hasUnsavedCustomReason: boolean;
  };
  pendingNavigationGuard: P7PendingNavigationGuard | null;
  requestGuardedNavigation: (
    kind: P7NavigationGuardKind,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  clearToast: () => void;
  // Phase 07 R2.6 (Góp ý #8) — Save Indicator & Local Recovery
  saveIndicatorState: {
    status: DraftSaveIndicatorStatus;
    lastBusinessSavedAt: string | null;
    recoverySavedAt: string | null;
    errorMessage: string | null;
  };
  pendingRecovery: {
    checkpoint: DraftRecoveryCheckpoint<{
      reasonCode: DisposalReasonCode | null;
      customReasonText: string;
    }>;
    compatibility: RecoveryCompatibilityResult;
  } | null;
  saveDraftReasonRecovery: (payload: {
    reasonCode: DisposalReasonCode | null;
    customReasonText: string;
  }) => void;
  clearActiveDraftReasonRecovery: () => void;
  discardPendingRecovery: () => void;
  dismissRecoveryDialog: () => void;
}

const EpcDisposalContext = createContext<EpcDisposalContextValue | null>(null);

export const EpcDisposalProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { activeWarehouse } = useWarehouseContext();
  const { activeActor } = useActorPermission();
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );
  const [listSearchQuery, setListSearchQuery] = useState('');
  const [listStatusTab, setListStatusTab] =
    useState<DisposalListStatusTab>('ALL');
  const [createReasonDraft, setCreateReasonDraft] =
    useState<P7CreateReasonDraft>({
      reasonCode: null,
      savedCustomReason: null,
    });
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null);
  const [selectedSkuMode, setSelectedSkuMode] = useState<'VALID' | 'INVALID'>(
    'VALID'
  );
  const [detailResultTab, setDetailResultTab] = useState<'VALID' | 'INVALID'>(
    'VALID'
  );
  const [scannerMode, setScannerMode] = useState<
    'CREATE_NEW' | 'APPEND_ACTIVE_DRAFT'
  >('CREATE_NEW');
  const [simulateNextCompletionFailure, setSimulateNextCompletionFailure] =
    useState(false);

  const [hasPendingScanAttempt, setHasPendingScanAttemptState] =
    useState(false);
  const [hasUnsavedCustomReason, setHasUnsavedCustomReasonState] =
    useState(false);
  const pendingScanRef = useRef(false);
  const unsavedCustomReasonRef = useRef(false);

  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<P7PendingNavigationGuard | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [recoverySavedAt, setRecoverySavedAt] = useState<string | null>(null);
  const [recoverySaveError, setRecoverySaveError] = useState<string | null>(
    null
  );
  const [pendingRecovery, setPendingRecovery] = useState<{
    checkpoint: DraftRecoveryCheckpoint<{
      reasonCode: DisposalReasonCode | null;
      customReasonText: string;
    }>;
    compatibility: RecoveryCompatibilityResult;
  } | null>(null);

  // Ensure shared fixtures are available non-destructively (never resets existing persisted state)
  useEffect(() => {
    ensureP1MasterFixturesSeeded(mockDomainRepository);
    ensureP3FixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());

    const unsubscribe = mockDomainRepository.subscribe((nextSnap) => {
      setDataset(nextSnap);
    });
    return unsubscribe;
  }, []);

  // Reset volatile session pointers when active warehouse changes
  const prevWarehouseIdRef = useRef<string | null>(activeWarehouse?.id ?? null);
  useEffect(() => {
    const nextId = activeWarehouse?.id ?? null;
    if (prevWarehouseIdRef.current !== nextId) {
      prevWarehouseIdRef.current = nextId;
      setListSearchQuery('');
      setListStatusTab('ALL');
      setCreateReasonDraft({ reasonCode: null, savedCustomReason: null });
      setActiveDocumentId(null);
      setSelectedSkuId(null);
      setSelectedSkuMode('VALID');
      setDetailResultTab('VALID');
      pendingScanRef.current = false;
      unsavedCustomReasonRef.current = false;
      setHasPendingScanAttemptState(false);
      setHasUnsavedCustomReasonState(false);
      setPendingNavigationGuard(null);
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      setPendingRecovery(null);
    }
  }, [activeWarehouse?.id]);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    pendingScanRef.current = pending;
    setHasPendingScanAttemptState(pending);
  }, []);

  const setHasUnsavedCustomReason = useCallback((unsaved: boolean) => {
    unsavedCustomReasonRef.current = unsaved;
    setHasUnsavedCustomReasonState(unsaved);
  }, []);

  const getLiveGuardState = useCallback(
    () => ({
      hasPendingScanAttempt: pendingScanRef.current,
      hasUnsavedCustomReason: unsavedCustomReasonRef.current,
    }),
    []
  );

  const requestGuardedNavigation = useCallback(
    (kind: P7NavigationGuardKind, onProceed: () => void) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const clearToast = useCallback(() => {
    setToastMessage(null);
  }, []);

  const disposalDocuments = useMemo(
    () => dataset.disposalDocuments.filter(isEpcDisposalDocument),
    [dataset.disposalDocuments]
  );

  const activeDocument = useMemo(() => {
    if (!activeDocumentId || !activeWarehouse) return null;
    const found =
      disposalDocuments.find((d) => d.id === activeDocumentId) ?? null;
    if (!found || found.warehouseId !== activeWarehouse.id) return null;
    return found;
  }, [activeDocumentId, activeWarehouse, disposalDocuments]);

  const setCreateReasonCode = useCallback((code: DisposalReasonCode | null) => {
    setCreateReasonDraft((prev) => ({
      reasonCode: code,
      savedCustomReason:
        code === DisposalReasonCode.OTHER ? prev.savedCustomReason : null,
    }));
    if (code !== DisposalReasonCode.OTHER) {
      unsavedCustomReasonRef.current = false;
      setHasUnsavedCustomReasonState(false);
    }
  }, []);

  const saveCreateCustomReason = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      return { success: false, error: 'Vui lòng nhập lý do cụ thể trước khi lưu.' };
    }
    setCreateReasonDraft({
      reasonCode: DisposalReasonCode.OTHER,
      savedCustomReason: trimmed,
    });
    unsavedCustomReasonRef.current = false;
    setHasUnsavedCustomReasonState(false);
    return { success: true };
  }, []);

  const resetCreateSetup = useCallback(() => {
    setCreateReasonDraft({ reasonCode: null, savedCustomReason: null });
    unsavedCustomReasonRef.current = false;
    setHasUnsavedCustomReasonState(false);
  }, []);

  const openDisposalDocument = useCallback(
    (disposalId: string): EpcDisposalDocument | null => {
      if (!activeWarehouse) return null;
      const latest = mockDomainRepository
        .getSnapshot()
        .disposalDocuments.filter(isEpcDisposalDocument)
        .find(
          (d) => d.id === disposalId && d.warehouseId === activeWarehouse.id
        );
      if (!latest) return null;
      setActiveDocumentId(latest.id);
      setSelectedSkuId(null);
      setSelectedSkuMode('VALID');
      setDetailResultTab('VALID');
      unsavedCustomReasonRef.current = false;
      setHasUnsavedCustomReasonState(false);
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      const loaded = loadRecoveryCheckpoint<{
        reasonCode: DisposalReasonCode | null;
        customReasonText: string;
      }>({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        moduleId: 'P7',
        documentId: latest.id,
      });
      if (loaded.checkpoint) {
        const compatibility = evaluateRecoveryCompatibility(loaded.checkpoint, {
          activeActorId: activeActor.actorId,
          activeWarehouseId: activeWarehouse.id,
          liveDocumentStatus: latest.status,
          liveBaseDocumentRevision: latest.updatedAt,
        });
        setPendingRecovery({
          checkpoint: loaded.checkpoint,
          compatibility,
        });
      } else {
        setPendingRecovery(null);
      }
      return latest;
    },
    [activeActor.actorId, activeWarehouse]
  );

  const recordScanIntoNewDraft = useCallback(
    (params: {
      rawScannedCodes: string[];
      expectedValidEpcIds?: string[];
      recordingRequestId?: string;
    }): CreateDisposalDraftResult => {
      if (!activeWarehouse) {
        return {
          success: false,
          errorCode: 'INVALID_WAREHOUSE',
          errorMessage: 'Chưa chọn kho làm việc.',
        };
      }
      const res = createDisposalDraftFromScan(mockDomainRepository, {
        activeWarehouseId: activeWarehouse.id,
        rawScannedCodes: params.rawScannedCodes,
        expectedValidEpcIds: params.expectedValidEpcIds,
        reasonCode: createReasonDraft.reasonCode,
        customReason: createReasonDraft.savedCustomReason,
        recordingRequestId: params.recordingRequestId,
        allowInvalidOnlyDraft: true,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
        actor: activeActor,
      });

      if (res.success && res.document) {
        pendingScanRef.current = false;
        unsavedCustomReasonRef.current = false;
        setHasPendingScanAttemptState(false);
        setHasUnsavedCustomReasonState(false);
        setActiveDocumentId(res.document.id);
        setSelectedSkuId(null);
        setSelectedSkuMode('VALID');
        setDetailResultTab(
          (res.document.rejectedScannedEpcs?.length ?? 0) > 0 &&
            res.document.acceptedEpcLines.length === 0
            ? 'INVALID'
            : 'VALID'
        );
        setCreateReasonDraft({ reasonCode: null, savedCustomReason: null });
      }
      return res;
    },
    [activeWarehouse, createReasonDraft, activeActor]
  );

  const appendScanToActiveDraft = useCallback(
    (params: { rawScannedCodes: string[] }): AppendDisposalScanResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          addedValidCount: 0,
          addedInvalidCount: 0,
          errorCode: 'NOT_FOUND',
          errorMessage: 'Không tìm thấy phiếu xuất hủy tạm đang mở để cộng dồn.',
        };
      }
      const res = appendScanToDisposalDraft(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        rawScannedCodes: params.rawScannedCodes,
        actor: activeActor,
      });
      if (res.success && res.document) {
        pendingScanRef.current = false;
        setHasPendingScanAttemptState(false);
        setSelectedSkuId(null);
        if (res.addedInvalidCount > 0) {
          setDetailResultTab('INVALID');
        } else if (res.addedValidCount > 0) {
          setDetailResultTab('VALID');
        }
      }
      return res;
    },
    [activeWarehouse, activeDocumentId, activeActor]
  );

  const updateActiveDraftReason = useCallback(
    (
      reasonCode: DisposalReasonCode | null,
      customReason?: string | null
    ): UpdateDisposalDraftResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
        };
      }
      const res = updateDisposalDraftReason(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        reasonCode,
        customReason,
        actor: activeActor,
      });
      if (res.success) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P7',
          documentId: activeDocumentId,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        unsavedCustomReasonRef.current = false;
        setHasUnsavedCustomReasonState(false);
      }
      return res;
    },
    [activeWarehouse, activeDocumentId, activeActor]
  );

  const removeEpcFromActiveDraft = useCallback(
    (epcId: string): UpdateDisposalDraftResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
        };
      }
      return removeEpcFromDisposalDraft(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        epcId,
        actor: activeActor,
      });
    },
    [activeWarehouse, activeDocumentId, activeActor]
  );

  const removeEpcsFromActiveDraft = useCallback(
    (
      epcIds: string[],
      options?: {
        expectedSelectionSignature?: string;
        strictSelectionValidation?: boolean;
      }
    ): BulkRemoveDisposalDraftResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          removedCount: 0,
          errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
        };
      }
      return removeEpcsFromDisposalDraft(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        epcIds,
        expectedSelectionSignature: options?.expectedSelectionSignature,
        strictSelectionValidation: options?.strictSelectionValidation,
        actor: activeActor,
      });
    },
    [activeWarehouse, activeDocumentId, activeActor]
  );

  const removeRejectedEpcsFromActiveDraft = useCallback(
    (epcCodes: string[]): BulkRemoveDisposalDraftResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          removedCount: 0,
          errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
        };
      }
      const hadRejected =
        (activeDocument?.rejectedScannedEpcs?.length ?? 0) > 0;
      const res = removeRejectedEpcsFromDisposalDraft(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        epcCodes,
        actor: activeActor,
      });
      if (
        res.success &&
        hadRejected &&
        (res.document?.rejectedScannedEpcs?.length ?? 0) === 0
      ) {
        setDetailResultTab('VALID');
      }
      return res;
    },
    [
      activeWarehouse,
      activeDocumentId,
      activeActor,
      activeDocument?.rejectedScannedEpcs?.length,
    ]
  );

  const completeActiveDisposal = useCallback(
    (params?: {
      reviewedStateSignature?: string;
      simulateFailure?: boolean;
    }): CompleteDisposalResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          errorCode: 'DOCUMENT_NOT_FOUND',
          errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
        };
      }
      const shouldFail =
        params?.simulateFailure !== undefined
          ? params.simulateFailure
          : simulateNextCompletionFailure;
      if (simulateNextCompletionFailure) {
        setSimulateNextCompletionFailure(false);
      }
      const res = completeDisposalDocument(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        reviewedStateSignature: params?.reviewedStateSignature,
        simulateFailure: shouldFail,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
        actor: activeActor,
      });
      if (res.success) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P7',
          documentId: activeDocumentId,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        unsavedCustomReasonRef.current = false;
        setHasUnsavedCustomReasonState(false);
      }
      return res;
    },
    [activeWarehouse, activeDocumentId, simulateNextCompletionFailure, activeActor]
  );

  const cancelActiveDisposalDraft = useCallback(
    (options?: {
      workingPayload?: P7CancellationWorkingPayload;
      reviewedPayloadSignature?: string;
      expectedBaseUpdatedAt?: string;
    }): CancelDisposalDraftResult => {
      if (!activeWarehouse || !activeDocumentId) {
        return {
          success: false,
          errorCode: 'NOT_FOUND',
          message: 'Không tìm thấy phiếu xuất hủy đang mở để hủy.',
        };
      }
      const res = cancelDisposalDraft(mockDomainRepository, {
        disposalId: activeDocumentId,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        workingPayload: {
          ...(options?.workingPayload ?? {}),
          expectedBaseUpdatedAt:
            options?.expectedBaseUpdatedAt ??
            options?.workingPayload?.expectedBaseUpdatedAt ??
            activeDocument?.updatedAt,
        },
        reviewedPayloadSignature: options?.reviewedPayloadSignature,
      });
      if (res.success) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouse.id,
          moduleId: 'P7',
          documentId: activeDocumentId,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        unsavedCustomReasonRef.current = false;
        setHasUnsavedCustomReasonState(false);
      }
      return res;
    },
    [activeActor, activeDocument?.updatedAt, activeDocumentId, activeWarehouse]
  );

  const saveDraftReasonRecovery = useCallback(
    (payload: {
      reasonCode: DisposalReasonCode | null;
      customReasonText: string;
    }) => {
      if (!activeWarehouse || !activeDocument) return;
      const res = saveRecoveryCheckpoint({
        moduleId: 'P7',
        actorId: activeActor.actorId,
        warehouseId: activeWarehouse.id,
        documentId: activeDocument.id,
        workingSessionId: activeDocument.id,
        documentCode: activeDocument.documentCode,
        baseDocumentRevision: activeDocument.updatedAt,
        recordedWorkingPayload: payload,
        lastBusinessSavedAt: activeDocument.updatedAt,
      });
      if (res.ok && res.checkpoint) {
        setRecoverySavedAt(res.checkpoint.recoverySavedAt);
        setRecoverySaveError(null);
      } else {
        setRecoverySaveError(
          res.error ?? 'Không thể lưu dữ liệu khôi phục trên thiết bị.'
        );
      }
    },
    [activeActor.actorId, activeDocument, activeWarehouse]
  );

  const clearActiveDraftReasonRecovery = useCallback(() => {
    if (!activeWarehouse || !activeDocumentId) return;
    clearRecoveryCheckpoint({
      actorId: activeActor.actorId,
      warehouseId: activeWarehouse.id,
      moduleId: 'P7',
      documentId: activeDocumentId,
    });
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    setPendingRecovery(null);
  }, [activeActor.actorId, activeDocumentId, activeWarehouse]);

  const discardPendingRecovery = useCallback(() => {
    if (!pendingRecovery) return;
    clearRecoveryCheckpointByKey(pendingRecovery.checkpoint.recoveryId);
    setPendingRecovery(null);
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
  }, [pendingRecovery]);

  const dismissRecoveryDialog = useCallback(() => {
    setPendingRecovery(null);
  }, []);

  const saveIndicatorState = useMemo(() => {
    const lastBusinessSavedAt = activeDocument?.updatedAt ?? null;
    let status: DraftSaveIndicatorStatus = 'SAVED_DRAFT';
    if (recoverySaveError) {
      status = 'RECOVERY_FAILED';
    } else if (hasUnsavedCustomReason) {
      status = recoverySavedAt ? 'UNSAVED_WITH_RECOVERY' : 'UNSAVED';
    } else if (lastBusinessSavedAt) {
      status = 'SAVED_DRAFT';
    } else {
      status = 'UNSAVED';
    }
    return {
      status,
      lastBusinessSavedAt,
      recoverySavedAt,
      errorMessage: recoverySaveError,
    };
  }, [
    activeDocument?.updatedAt,
    hasUnsavedCustomReason,
    recoverySavedAt,
    recoverySaveError,
  ]);

  const value = useMemo<EpcDisposalContextValue>(
    () => ({
      dataset,
      disposalDocuments,
      listSearchQuery,
      setListSearchQuery,
      listStatusTab,
      setListStatusTab,
      createReasonDraft,
      setCreateReasonCode,
      saveCreateCustomReason,
      resetCreateSetup,
      activeDocumentId,
      activeDocument,
      openDisposalDocument,
      selectedSkuId,
      setSelectedSkuId,
      selectedSkuMode,
      setSelectedSkuMode,
      detailResultTab,
      setDetailResultTab,
      scannerMode,
      setScannerMode,
      recordScanIntoNewDraft,
      appendScanToActiveDraft,
      updateActiveDraftReason,
      removeEpcFromActiveDraft,
      removeEpcsFromActiveDraft,
      removeRejectedEpcsFromActiveDraft,
      completeActiveDisposal,
      cancelActiveDisposalDraft,
      simulateNextCompletionFailure,
      setSimulateNextCompletionFailure,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      hasUnsavedCustomReason,
      setHasUnsavedCustomReason,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      clearToast,
      saveIndicatorState,
      pendingRecovery,
      saveDraftReasonRecovery,
      clearActiveDraftReasonRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
    }),
    [
      dataset,
      disposalDocuments,
      listSearchQuery,
      listStatusTab,
      createReasonDraft,
      setCreateReasonCode,
      saveCreateCustomReason,
      resetCreateSetup,
      activeDocumentId,
      activeDocument,
      openDisposalDocument,
      selectedSkuId,
      selectedSkuMode,
      detailResultTab,
      scannerMode,
      recordScanIntoNewDraft,
      appendScanToActiveDraft,
      updateActiveDraftReason,
      removeEpcFromActiveDraft,
      removeEpcsFromActiveDraft,
      removeRejectedEpcsFromActiveDraft,
      completeActiveDisposal,
      cancelActiveDisposalDraft,
      simulateNextCompletionFailure,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      hasUnsavedCustomReason,
      setHasUnsavedCustomReason,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      clearToast,
      saveIndicatorState,
      pendingRecovery,
      saveDraftReasonRecovery,
      clearActiveDraftReasonRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
    ]
  );

  return (
    <EpcDisposalContext.Provider value={value}>
      {children}
    </EpcDisposalContext.Provider>
  );
};

export function useEpcDisposal(): EpcDisposalContextValue {
  const ctx = useContext(EpcDisposalContext);
  if (!ctx) {
    throw new Error('useEpcDisposal must be used within EpcDisposalProvider');
  }
  return ctx;
}
