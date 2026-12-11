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
  createDisposalDraftFromScan,
  CreateDisposalDraftResult,
  removeEpcFromDisposalDraft,
  updateDisposalDraftReason,
  UpdateDisposalDraftResult,
} from '../services/disposalDraftService';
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
  createReasonDraft: P7CreateReasonDraft;
  setCreateReasonCode: (code: DisposalReasonCode | null) => void;
  saveCreateCustomReason: (text: string) => { success: boolean; error?: string };
  resetCreateSetup: () => void;
  activeDocumentId: string | null;
  activeDocument: EpcDisposalDocument | null;
  openDisposalDocument: (disposalId: string) => EpcDisposalDocument | null;
  selectedSkuId: string | null;
  setSelectedSkuId: (skuId: string | null) => void;
  recordScanIntoNewDraft: (params: {
    rawScannedCodes: string[];
    expectedValidEpcIds?: string[];
    recordingRequestId?: string;
  }) => CreateDisposalDraftResult;
  updateActiveDraftReason: (
    reasonCode: DisposalReasonCode | null,
    customReason?: string | null
  ) => UpdateDisposalDraftResult;
  removeEpcFromActiveDraft: (epcId: string) => UpdateDisposalDraftResult;
  completeActiveDisposal: (params?: {
    reviewedStateSignature?: string;
    simulateFailure?: boolean;
  }) => CompleteDisposalResult;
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
  const [createReasonDraft, setCreateReasonDraft] =
    useState<P7CreateReasonDraft>({
      reasonCode: null,
      savedCustomReason: null,
    });
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null);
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
      setCreateReasonDraft({ reasonCode: null, savedCustomReason: null });
      setActiveDocumentId(null);
      setSelectedSkuId(null);
      pendingScanRef.current = false;
      unsavedCustomReasonRef.current = false;
      setHasPendingScanAttemptState(false);
      setHasUnsavedCustomReasonState(false);
      setPendingNavigationGuard(null);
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
      unsavedCustomReasonRef.current = false;
      setHasUnsavedCustomReasonState(false);
      return latest;
    },
    [activeWarehouse]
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
        setCreateReasonDraft({ reasonCode: null, savedCustomReason: null });
      }
      return res;
    },
    [activeWarehouse, createReasonDraft, activeActor]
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
        unsavedCustomReasonRef.current = false;
        setHasUnsavedCustomReasonState(false);
      }
      return res;
    },
    [activeWarehouse, activeDocumentId, simulateNextCompletionFailure, activeActor]
  );

  const value = useMemo<EpcDisposalContextValue>(
    () => ({
      dataset,
      disposalDocuments,
      listSearchQuery,
      setListSearchQuery,
      createReasonDraft,
      setCreateReasonCode,
      saveCreateCustomReason,
      resetCreateSetup,
      activeDocumentId,
      activeDocument,
      openDisposalDocument,
      selectedSkuId,
      setSelectedSkuId,
      recordScanIntoNewDraft,
      updateActiveDraftReason,
      removeEpcFromActiveDraft,
      completeActiveDisposal,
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
    }),
    [
      dataset,
      disposalDocuments,
      listSearchQuery,
      createReasonDraft,
      setCreateReasonCode,
      saveCreateCustomReason,
      resetCreateSetup,
      activeDocumentId,
      activeDocument,
      openDisposalDocument,
      selectedSkuId,
      recordScanIntoNewDraft,
      updateActiveDraftReason,
      removeEpcFromActiveDraft,
      completeActiveDisposal,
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
