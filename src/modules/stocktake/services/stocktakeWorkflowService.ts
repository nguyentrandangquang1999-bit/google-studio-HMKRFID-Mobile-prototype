import { ProductEpcLifecycleState } from '../../../domain/models/epcLifecycle';
import {
  appendAuditEvent,
  appendDiscrepancyEvent,
  appendNotificationIntent,
} from '../../../domain/models/evidence';
import {
  buildSkuLookupMap,
  deductInventoryBucketStrict,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  AppCapability,
  DemoActorProfile,
  ensureActorHasCapability,
} from '../../../domain/models/permissions';
import {
  CANCELLATION_NON_COMPLETION_DISCLAIMER,
  computeCanonicalPayloadSignature,
  computeCanonicalSelectionSignature,
  createStableOperationId,
  DocumentCancellationSnapshot,
  DraftCancellationBaseResult,
  R25_SOURCE_AUTHORITIES,
  R26_SOURCE_AUTHORITIES,
  ValidEpcBulkRemovalBaseResult,
} from '../../../domain/models/documentCancellation';
import {
  isStocktakeDocument,
  isStocktakeFinalized,
  StocktakeCancellationSnapshotData,
  StocktakeDocument,
  StocktakeLocationAnalysis,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import {
  AutoFixOperationRecord,
  SharedDomainDataset,
} from '../../../domain/models/types';
import {
  applyAutoFixItemInPlace,
  classifyEpcForAutoFix,
} from '../../../services/autofix/epcAutoFixService';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import { deepClone } from '../../../services/utils/cloneData';
import {
  analyzeLocationObservation,
  revalidateLocationAnalysisAgainstCurrentDomain,
} from './stocktakeDiscrepancyAnalyzer';
import {
  evaluateDocumentCompletionEligibility,
  evaluateLocationConfirmationEligibility,
  reconcileDocumentAcrossLocations,
} from './stocktakeReconciliationService';
import {
  allocateNextStocktakeCode,
  allocateNextStocktakeId,
  captureLocationExpectedSnapshot,
  resolveEntryScopeLevel,
  validateSelectedStocktakeLocations,
} from './stocktakeSnapshotService';

export type StocktakeActorInput =
  | (Partial<Pick<DemoActorProfile, 'id' | 'displayName' | 'actorId' | 'actorName' | 'role' | 'allowedWarehouseIds'>>)
  | null;

function buildVerifiedStocktakeActor(perm: {
  resolvedActorId: string;
  resolvedActorName: string;
  resolvedRole: DemoActorProfile['role'];
}): {
  id: string;
  displayName: string;
  role: DemoActorProfile['role'];
} {
  return {
    id: perm.resolvedActorId,
    displayName: perm.resolvedActorName,
    role: perm.resolvedRole,
  };
}

export interface StocktakeMutationResult {
  success: boolean;
  document?: StocktakeDocument;
  alreadyCompleted?: boolean;
  errorCode?: string;
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

export type StocktakeDuplicateResolution = 'MOVE_TO_CURRENT' | 'SKIP_CURRENT';

export interface StocktakeDuplicateConflictItem {
  epcId: string;
  epcCode: string;
  previousLocationId: string;
  previousLocationPath: string;
}

export interface RecordStocktakeLocationResult {
  success: boolean;
  analysis?: StocktakeLocationAnalysis;
  document?: StocktakeDocument;
  appliedAutoFixes?: AutoFixOperationRecord[];
  requiresDuplicateResolution?: boolean;
  duplicateConflicts?: StocktakeDuplicateConflictItem[];
  errorCode?: string;
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Creates a new DRAFT StocktakeDocument with an immutable Expected Inventory Snapshot
 * in the shared stocktakeDocuments collection (Section XVII & Phase 07 R2.0).
 * - Enforces AppCapability.STOCKTAKE and `{ requireDurablePersistence: true }`.
 * - Idempotent on creationRequestId (repeated clicks never create duplicate documents).
 */
export function createStocktakeDocument(
  repository: MockDomainRepository,
  params: {
    warehouseId: string;
    selectedLocationIds: string[];
    creationRequestId?: string;
    createdAt?: string;
    actor?: StocktakeActorInput;
  }
): StocktakeMutationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: perm.errorCode,
      errorMessage: perm.message,
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  const preSnapshot = repository.getSnapshot();

  // Idempotency check on explicit request token
  if (params.creationRequestId) {
    const existing = preSnapshot.stocktakeDocuments
      .filter(isStocktakeDocument)
      .find((d) => d.creationRequestId === params.creationRequestId);
    if (existing) {
      return {
        success: true,
        document: deepClone(existing),
        persistenceOutcome: repository.getDiagnostics().persistenceOutcome,
      };
    }
  }

  const validation = validateSelectedStocktakeLocations(
    preSnapshot,
    params.warehouseId,
    params.selectedLocationIds
  );
  if (!validation.valid) {
    return {
      success: false,
      errorCode: 'INVALID_LOCATION_SELECTION',
      errorMessage:
        validation.errorMessage ?? 'Danh sách vị trí cần kiểm không hợp lệ.',
    };
  }

  const now = params.createdAt ?? new Date().toISOString();
  let createdDocument: StocktakeDocument | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      // Re-check idempotency inside atomic transaction
      if (params.creationRequestId) {
        const existing = draft.stocktakeDocuments
          .filter(isStocktakeDocument)
          .find((d) => d.creationRequestId === params.creationRequestId);
        if (existing) {
          createdDocument = deepClone(existing);
          return draft;
        }
      }

      const docId = allocateNextStocktakeId(draft);
      const documentCode = allocateNextStocktakeCode(draft);
      const selectedLocations = validation.uniqueLocationIds.map((locId) =>
        captureLocationExpectedSnapshot(draft, params.warehouseId, locId)
      );

      const newDoc: StocktakeDocument = {
        id: docId,
        documentCode,
        documentType: 'STOCKTAKE',
        status: StocktakeStatus.DRAFT,
        warehouseId: params.warehouseId,
        createdAt: now,
        updatedAt: now,
        snapshotCapturedAt: now,
        selectedLocations,
        completedAt: null,
        finalSummary: null,
        correctionIntents: [],
        ...(params.creationRequestId
          ? { creationRequestId: params.creationRequestId }
          : {}),
      };

      draft.stocktakeDocuments.unshift(newDoc);
      appendAuditEvent(draft, {
        eventId: `AUD-P5-CREATE-${docId}`,
        eventType: 'STOCKTAKE_CREATED',
        moduleId: 'P5',
        warehouseId: params.warehouseId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: actor.role,
        entityType: 'STOCKTAKE',
        entityId: docId,
        documentCode,
        summary: `Tạo phiếu kiểm kê ${documentCode} với ${selectedLocations.length} vị trí.`,
        occurredAt: now,
      });

      createdDocument = deepClone(newDoc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !createdDocument) {
    return {
      success: false,
      errorCode:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'PERSISTENCE_FAILED'
          : commitRes.rejectionCode ?? 'CREATE_STOCKTAKE_FAILED',
      errorMessage:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'Không thể lưu bền vững phiếu kiểm kê vào bộ nhớ thiết bị.'
          : commitRes.updaterError ??
            commitRes.validationIssues?.[0]?.message ??
            'Không thể tạo phiếu kiểm kê.',
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    document: createdDocument,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Phase 07 R2.0 — Operational `Ghi nhận & Phân tích` commit boundary for P5 Stocktake
 * (`APP-M2-F3-AE-05..10`, `APP-M2-F3-AE-12`, `APP-M2-F3-AC-13`, `FINAL-F01`).
 *
 * - Enforces AppCapability.STOCKTAKE and `{ requireDurablePersistence: true }`.
 * - Detects cross-location duplicate observations against already-confirmed locations in the same document
 *   and requires explicit `duplicateResolution` (`'MOVE_TO_CURRENT' | 'SKIP_CURRENT'`).
 * - Atomically commits operational EPC Auto-Fixes at `Ghi nhận`:
 *   Case 2 (`ACTIVE_WRONG_LOCATION` / unassigned in active warehouse),
 *   Case 3 (`ACTIVE_WRONG_WAREHOUSE` + completed `AUTO_CORRECTION` transfer),
 *   Case 4/5 (`FOUND_LOST_SAME_WAREHOUSE`),
 *   Case 6 (`FOUND_LOST_OTHER_WAREHOUSE` + completed `AUTO_CORRECTION` transfer).
 * - Never mutates domain state when persistence fails (`PERSISTENCE_FAILED`).
 */
export function recordAndAnalyzeStocktakeLocation(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    locationId: string;
    rawEpcCodes: string[];
    /** When true, accumulates incoming rawEpcCodes with any existing recorded EPCs on this location */
    accumulateWithExisting?: boolean;
    isZeroCaptureConfirmed?: boolean;
    duplicateResolution?: StocktakeDuplicateResolution;
    operationScopeKey?: string;
    analyzedAt?: string;
    injectFailureReason?: string | null;
    actor?: StocktakeActorInput;
  }
): RecordStocktakeLocationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: perm.errorCode,
      errorMessage: perm.message,
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  if (params.injectFailureReason) {
    return {
      success: false,
      errorCode: 'INJECTED_FAILURE',
      errorMessage: params.injectFailureReason,
    };
  }

  const preSnapshot = repository.getSnapshot();
  const targetDoc = preSnapshot.stocktakeDocuments
    .filter(isStocktakeDocument)
    .find((d) => d.id === params.stocktakeId);

  if (!targetDoc) {
    return {
      success: false,
      errorCode: 'STOCKTAKE_NOT_FOUND',
      errorMessage: 'Không tìm thấy phiếu kiểm kê.',
    };
  }
  if (targetDoc.status !== StocktakeStatus.DRAFT) {
    return {
      success: false,
      errorCode:
        targetDoc.status === StocktakeStatus.CANCELLED
          ? 'STOCKTAKE_CANCELLED'
          : 'STOCKTAKE_NOT_DRAFT',
      errorMessage:
        targetDoc.status === StocktakeStatus.CANCELLED
          ? 'Phiếu kiểm kê đã bị hủy, không thể ghi nhận mới.'
          : 'Phiếu kiểm kê đã hoàn thành, không thể ghi nhận mới.',
    };
  }
  if (targetDoc.warehouseId !== params.warehouseId) {
    return {
      success: false,
      errorCode: 'WAREHOUSE_MISMATCH',
      errorMessage: 'Phiếu kiểm kê không thuộc kho đang làm việc.',
    };
  }

  const targetLocationEntry = targetDoc.selectedLocations.find(
    (l) => l.locationId === params.locationId
  );
  if (!targetLocationEntry) {
    return {
      success: false,
      errorCode: 'LOCATION_NOT_IN_STOCKTAKE',
      errorMessage: 'Vị trí không thuộc phiếu kiểm kê này.',
    };
  }

  // Deduplicate raw scanned codes preserving first-occurrence order (accumulating prior location scan when requested)
  const priorLocationCodes = params.accumulateWithExisting
    ? targetLocationEntry.draftWorkingResult?.rawObservedEpcCodes ??
      targetLocationEntry.confirmedResult?.rawObservedEpcCodes ??
      []
    : [];
  const combinedSourceCodes = [
    ...priorLocationCodes,
    ...params.rawEpcCodes,
  ];
  const uniqueCodes: string[] = [];
  const seenNormalized = new Set<string>();
  for (const raw of combinedSourceCodes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = trimmed.toUpperCase();
    if (seenNormalized.has(norm)) continue;
    seenNormalized.add(norm);
    uniqueCodes.push(trimmed);
  }

  // Build map of EPCs already confirmed at OTHER locations in THIS stocktake document
  const confirmedInOtherLocationByEpcId = new Map<
    string,
    { locationId: string; locationPath: string }
  >();
  for (const loc of targetDoc.selectedLocations) {
    if (loc.locationId === params.locationId) continue;
    if (
      loc.progressStatus === StocktakeLocationProgressStatus.CONFIRMED &&
      loc.confirmedResult
    ) {
      for (const acceptedId of loc.confirmedResult.acceptedEpcIds) {
        if (!confirmedInOtherLocationByEpcId.has(acceptedId)) {
          confirmedInOtherLocationByEpcId.set(acceptedId, {
            locationId: loc.locationId,
            locationPath: loc.locationPathSnapshot,
          });
        }
      }
    }
  }

  const duplicateConflicts: StocktakeDuplicateConflictItem[] = [];
  for (const code of uniqueCodes) {
    const norm = code.toUpperCase();
    const epc = preSnapshot.epcs.find(
      (e) => e.epcCode.trim().toUpperCase() === norm
    );
    if (!epc) continue;
    const prevConfirmed = confirmedInOtherLocationByEpcId.get(epc.id);
    if (prevConfirmed) {
      duplicateConflicts.push({
        epcId: epc.id,
        epcCode: epc.epcCode,
        previousLocationId: prevConfirmed.locationId,
        previousLocationPath: prevConfirmed.locationPath,
      });
    }
  }

  if (duplicateConflicts.length > 0 && !params.duplicateResolution) {
    const sample = duplicateConflicts[0];
    return {
      success: false,
      requiresDuplicateResolution: true,
      duplicateConflicts,
      errorCode: 'CROSS_LOCATION_DUPLICATE_REQUIRES_CHOICE',
      errorMessage: `EPC ${sample.epcCode} đã được xác nhận trước đó tại ${sample.previousLocationPath}. Vui lòng chọn "Chuyển sang vị trí này" hoặc "Bỏ qua ở vị trí này".`,
    };
  }

  const skippedEpcNormSet =
    params.duplicateResolution === 'SKIP_CURRENT'
      ? new Set(duplicateConflicts.map((c) => c.epcCode.trim().toUpperCase()))
      : new Set<string>();

  const effectiveCodes = uniqueCodes.filter(
    (code) => !skippedEpcNormSet.has(code.toUpperCase())
  );

  const now = params.analyzedAt ?? new Date().toISOString();
  const baseScopeKey =
    params.operationScopeKey ??
    `P5:${params.stocktakeId}:${params.locationId}:${now}`;

  let computedAnalysis: StocktakeLocationAnalysis | undefined;
  let updatedDocument: StocktakeDocument | undefined;
  let appliedAutoFixes: AutoFixOperationRecord[] = [];
  let txErrorCode: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const docIdx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (docIdx === -1) {
        txErrorCode = 'STOCKTAKE_NOT_FOUND';
        throw new Error('Không tìm thấy phiếu kiểm kê.');
      }

      const doc = draft.stocktakeDocuments[docIdx] as StocktakeDocument;
      if (doc.status !== StocktakeStatus.DRAFT) {
        txErrorCode = 'STOCKTAKE_NOT_DRAFT';
        throw new Error('Phiếu kiểm kê đã hoàn thành, không thể ghi nhận mới.');
      }

      const locIdx = doc.selectedLocations.findIndex(
        (l) => l.locationId === params.locationId
      );
      if (locIdx === -1) {
        txErrorCode = 'LOCATION_NOT_IN_STOCKTAKE';
        throw new Error('Vị trí không thuộc phiếu kiểm kê này.');
      }

      // 1. Handle explicit MOVE_TO_CURRENT duplicate resolution across confirmed locations
      if (
        params.duplicateResolution === 'MOVE_TO_CURRENT' &&
        duplicateConflicts.length > 0
      ) {
        const movedNormSet = new Set(
          duplicateConflicts.map((c) => c.epcCode.trim().toUpperCase())
        );
        doc.selectedLocations = doc.selectedLocations.map((loc) => {
          if (
            loc.locationId === params.locationId ||
            loc.progressStatus !== StocktakeLocationProgressStatus.CONFIRMED ||
            !loc.confirmedResult
          ) {
            return loc;
          }
          const remainingCodes = loc.confirmedResult.rawObservedEpcCodes.filter(
            (c) => !movedNormSet.has(c.trim().toUpperCase())
          );
          if (
            remainingCodes.length ===
            loc.confirmedResult.rawObservedEpcCodes.length
          ) {
            return loc;
          }
          const refreshedOther = analyzeLocationObservation(
            draft,
            doc,
            loc,
            remainingCodes,
            {
              isZeroCaptureConfirmed:
                remainingCodes.length === 0 ||
                loc.confirmedResult.isZeroCaptureConfirmed,
              emptyAfterInvalidRemovalConfirmed:
                loc.confirmedResult.emptyAfterInvalidRemovalConfirmed,
              analyzedAt: now,
            }
          );
          return {
            ...loc,
            confirmedResult: deepClone(refreshedOther),
            confirmedAt: now,
          };
        });
      }

      // 2. Commit operational Auto-Fix for eligible EPCs (Cases 2, 3, 4, 5, 6) at Ghi nhận
      // Only leaf BIN scopes pass targetLocationId so parent scopes (Kho/Phòng/Kệ) never assign non-leaf IDs to EPC.locationId
      const isLeafBinScope =
        resolveEntryScopeLevel(doc.selectedLocations[locIdx]) === 'BIN';
      const autoFixTargetLocationId = isLeafBinScope
        ? params.locationId
        : undefined;
      const localApplied: AutoFixOperationRecord[] = [];
      const autoFixedByEpcId = new Map<string, AutoFixOperationRecord>();

      for (const code of effectiveCodes) {
        const check = classifyEpcForAutoFix(draft, code, params.warehouseId, {
          targetLocationId: autoFixTargetLocationId,
        });
        if (!check.canAutoFix) continue;

        const afxRes = applyAutoFixItemInPlace(draft, {
          operationScopeKey: baseScopeKey,
          moduleId: 'P5',
          activeWarehouseId: params.warehouseId,
          epcCode: code,
          targetLocationId: autoFixTargetLocationId,
          relatedDocumentId: doc.id,
          relatedDocumentCode: doc.documentCode,
          actorId: actor.id,
          actorName: actor.displayName,
          actorRole: actor.role,
          nowIso: now,
        });
        if (!afxRes.ok) {
          txErrorCode = afxRes.errorCode;
          throw new Error(afxRes.message);
        }
        localApplied.push(afxRes.record);
        autoFixedByEpcId.set(afxRes.record.epcId, afxRes.record);
      }

      const freshLocEntry = doc.selectedLocations[locIdx];
      computedAnalysis = analyzeLocationObservation(
        draft,
        doc,
        freshLocEntry,
        effectiveCodes,
        {
          isZeroCaptureConfirmed:
            Boolean(params.isZeroCaptureConfirmed) ||
            (params.duplicateResolution === 'SKIP_CURRENT' &&
              uniqueCodes.length > 0 &&
              effectiveCodes.length === 0),
          analyzedAt: now,
          autoFixedByEpcId,
        }
      );

      // Immediately persist recorded scan result on the location entry at Ghi nhận (REQ-1 Auto-Save)
      doc.selectedLocations[locIdx] = {
        ...freshLocEntry,
        draftWorkingResult: deepClone(computedAnalysis),
        draftRecordedAt: now,
      };

      doc.correctionIntents = reconcileDocumentAcrossLocations(
        draft,
        doc
      ).reconciledCorrectionIntents;
      doc.updatedAt = now;

      appliedAutoFixes = localApplied;
      updatedDocument = deepClone(doc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !computedAnalysis) {
    return {
      success: false,
      errorCode:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'PERSISTENCE_FAILED'
          : txErrorCode ?? commitRes.rejectionCode ?? 'STOCKTAKE_RECORD_FAILED',
      errorMessage:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'Không thể lưu bền vững kết quả Ghi nhận & Phân tích vào bộ nhớ thiết bị. Dữ liệu chưa bị thay đổi.'
          : commitRes.updaterError ??
            commitRes.validationIssues?.[0]?.message ??
            'Không thể ghi nhận & phân tích kết quả kiểm kê.',
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    analysis: computedAnalysis,
    document: updatedDocument,
    appliedAutoFixes,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Keeps the auto-persisted `draftWorkingResult` on a DRAFT stocktake location synchronized
 * whenever the user removes invalid or valid EPCs on StocktakeResultScreen before explicit confirmation.
 */
export function persistStocktakeDraftWorkingAnalysis(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    locationId: string;
    analysis: StocktakeLocationAnalysis | null;
    actor?: StocktakeActorInput;
  }
): StocktakeMutationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: perm.errorCode,
      errorMessage: perm.message,
    };
  }

  const now = new Date().toISOString();
  let updatedDoc: StocktakeDocument | undefined;
  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const idx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (idx === -1) return draft;
      const doc = draft.stocktakeDocuments[idx] as StocktakeDocument;
      if (doc.status !== StocktakeStatus.DRAFT || doc.warehouseId !== params.warehouseId) {
        return draft;
      }
      const locIdx = doc.selectedLocations.findIndex(
        (l) => l.locationId === params.locationId
      );
      if (locIdx === -1) return draft;
      const existingLoc = doc.selectedLocations[locIdx];
      doc.selectedLocations[locIdx] = {
        ...existingLoc,
        draftWorkingResult: params.analysis ? deepClone(params.analysis) : null,
        draftRecordedAt: params.analysis ? now : null,
      };
      doc.updatedAt = now;
      updatedDoc = deepClone(doc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  return {
    success: commitRes.committed,
    document: updatedDoc,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Confirms a single location's analyzed scan result inside a DRAFT stocktake document (Section XXXVI).
 * - Enforces AppCapability.STOCKTAKE and `{ requireDurablePersistence: true }`.
 * - Replaces any prior confirmed result for that location on rescan (never duplicates EPCs).
 * - Preserves the original immutable expected snapshot.
 * - Keeps document in DRAFT status.
 */
export function confirmStocktakeLocation(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    locationId: string;
    analysis: StocktakeLocationAnalysis;
    /** P5-F03: Explicit confirmation when all scanned EPCs were invalid and removed */
    confirmEmptyAfterInvalidRemoval?: boolean;
    confirmedAt?: string;
    injectFailureReason?: string | null;
    actor?: StocktakeActorInput;
  }
): StocktakeMutationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: perm.errorCode,
      errorMessage: perm.message,
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  if (params.injectFailureReason) {
    return {
      success: false,
      errorCode: 'INJECTED_FAILURE',
      errorMessage: params.injectFailureReason,
    };
  }

  const preSnapshot = repository.getSnapshot();
  const targetDoc = preSnapshot.stocktakeDocuments
    .filter(isStocktakeDocument)
    .find((d) => d.id === params.stocktakeId);

  const candidateAnalysis: StocktakeLocationAnalysis =
    params.confirmEmptyAfterInvalidRemoval &&
    params.analysis.hadInvalidOnlyRemoval
      ? {
          ...deepClone(params.analysis),
          emptyAfterInvalidRemovalConfirmed: true,
        }
      : deepClone(params.analysis);

  const eligibility = evaluateLocationConfirmationEligibility(
    preSnapshot,
    targetDoc,
    params.locationId,
    params.warehouseId,
    candidateAnalysis,
    {
      confirmEmptyAfterInvalidRemoval: params.confirmEmptyAfterInvalidRemoval,
    }
  );

  if (!eligibility.allowed) {
    return {
      success: false,
      errorCode: 'LOCATION_CONFIRMATION_INELIGIBLE',
      errorMessage: eligibility.reason ?? 'Không đủ điều kiện xác nhận vị trí.',
    };
  }

  const now = params.confirmedAt ?? new Date().toISOString();
  let updatedDoc: StocktakeDocument | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const idx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (idx === -1) {
        throw new Error('Không tìm thấy phiếu kiểm kê.');
      }

      const doc = draft.stocktakeDocuments[idx] as StocktakeDocument;
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new Error('Phiếu kiểm kê đã hoàn thành, không thể cập nhật.');
      }
      if (doc.warehouseId !== params.warehouseId) {
        throw new Error('Phiếu kiểm kê không thuộc kho hiện tại.');
      }

      const locIdx = doc.selectedLocations.findIndex(
        (l) => l.locationId === params.locationId
      );
      if (locIdx === -1) {
        throw new Error('Vị trí không thuộc phiếu kiểm kê này.');
      }

      const existingLoc = doc.selectedLocations[locIdx];

      // P5-F04 atomic re-check inside transaction
      if (existingLoc.snapshotIntegrityIssues.length > 0) {
        throw new Error(
          `Không thể xác nhận vị trí do dữ liệu Snapshot không nhất quán: ${existingLoc.snapshotIntegrityIssues[0].message}`
        );
      }

      // P5-F01: Revalidate correction eligibility against current live domain data right before persisting!
      const revalidatedAnalysis = revalidateLocationAnalysisAgainstCurrentDomain(
        draft,
        doc,
        existingLoc,
        candidateAnalysis
      );

      if (
        revalidatedAnalysis.blockingInconsistencies &&
        revalidatedAnalysis.blockingInconsistencies.length > 0
      ) {
        throw new Error(revalidatedAnalysis.blockingInconsistencies[0]);
      }

      doc.selectedLocations[locIdx] = {
        ...existingLoc,
        progressStatus: StocktakeLocationProgressStatus.CONFIRMED,
        confirmedResult: deepClone(revalidatedAnalysis),
        confirmedAt: now,
        draftWorkingResult: null,
        draftRecordedAt: null,
      };

      const reconciled = reconcileDocumentAcrossLocations(draft, doc);
      if (reconciled.crossLocationConflicts.length > 0) {
        const locConflict = reconciled.crossLocationConflicts.find((c) =>
          c.observedLocationIds.includes(params.locationId)
        );
        if (locConflict) {
          throw new Error(locConflict.message);
        }
      }
      doc.correctionIntents = reconciled.reconciledCorrectionIntents;
      doc.updatedAt = now;

      updatedDoc = deepClone(doc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !updatedDoc) {
    return {
      success: false,
      errorCode:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'PERSISTENCE_FAILED'
          : commitRes.rejectionCode ?? 'CONFIRM_LOCATION_FAILED',
      errorMessage:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'Không thể lưu bền vững kết quả xác nhận vị trí kiểm kê vào bộ nhớ thiết bị.'
          : commitRes.updaterError ??
            commitRes.validationIssues?.[0]?.message ??
            'Không thể xác nhận kết quả kiểm kê vị trí.',
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    document: updatedDoc,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Submits / completes a DRAFT stocktake document once all selected locations are confirmed and valid
 * (`APP-M2-F3-AE-11`, `WEB-M2-F2`, `FINAL-F01`).
 * - Enforces AppCapability.STOCKTAKE and `{ requireDurablePersistence: true }`.
 * - Marks still-ACTIVE unobserved expected EPCs at their snapshot `(warehouseId, locationId)`
 *   (and not observed at any other checked location in this document) as `LOST`, deducting `-1`
 *   from `InventoryType.ACTIVE_RFID` and recording `SHORTAGE` `DiscrepancyEvent` + `AuditEvent`.
 * - Transitions document to `StocktakeStatus.SUBMITTED_FOR_APPROVAL` (`Gửi duyệt`) and emits
 *   `STOCKTAKE_SUBMITTED_FOR_APPROVAL` `NotificationIntent`.
 * - Strictly idempotent on already finalized (`SUBMITTED_FOR_APPROVAL` or `COMPLETED`) documents.
 */
export function completeStocktakeDocument(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    completedAt?: string;
    injectFailureReason?: string | null;
    actor?: StocktakeActorInput;
  }
): StocktakeMutationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: perm.errorCode,
      errorMessage: perm.message,
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  if (params.injectFailureReason) {
    return {
      success: false,
      errorCode: 'INJECTED_FAILURE',
      errorMessage: params.injectFailureReason,
    };
  }

  const preSnapshot = repository.getSnapshot();
  const existingDoc = preSnapshot.stocktakeDocuments
    .filter(isStocktakeDocument)
    .find((d) => d.id === params.stocktakeId);

  if (!existingDoc) {
    return {
      success: false,
      errorCode: 'STOCKTAKE_NOT_FOUND',
      errorMessage: 'Không tìm thấy phiếu kiểm kê.',
    };
  }

  if (existingDoc.warehouseId !== params.warehouseId) {
    return {
      success: false,
      errorCode: 'WAREHOUSE_MISMATCH',
      errorMessage: 'Phiếu kiểm kê không thuộc kho đang làm việc.',
    };
  }

  if (existingDoc.status === StocktakeStatus.CANCELLED) {
    return {
      success: false,
      errorCode: 'STOCKTAKE_CANCELLED',
      errorMessage: 'Phiếu kiểm kê đã bị hủy và không thể hoàn thành hoặc gửi duyệt.',
    };
  }

  // Strict idempotency: already finalized -> return frozen document untouched
  if (isStocktakeFinalized(existingDoc.status)) {
    return {
      success: true,
      alreadyCompleted: true,
      document: deepClone(existingDoc),
      persistenceOutcome: repository.getDiagnostics().persistenceOutcome,
    };
  }

  const eligibility = evaluateDocumentCompletionEligibility(
    preSnapshot,
    existingDoc,
    params.warehouseId
  );
  if (!eligibility.allowed) {
    return {
      success: false,
      errorCode: 'COMPLETION_INELIGIBLE',
      errorMessage:
        eligibility.reason ?? 'Chưa đủ điều kiện hoàn thành phiếu kiểm kê.',
    };
  }

  const now = params.completedAt ?? new Date().toISOString();
  let completedDoc: StocktakeDocument | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const idx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (idx === -1) {
        throw new Error('Không tìm thấy phiếu kiểm kê.');
      }

      const doc = draft.stocktakeDocuments[idx] as StocktakeDocument;
      if (isStocktakeFinalized(doc.status)) {
        completedDoc = deepClone(doc);
        return draft;
      }

      // P5-F04 atomic re-check inside transaction
      const integrityIssues = doc.selectedLocations.flatMap(
        (loc) => loc.snapshotIntegrityIssues
      );
      if (integrityIssues.length > 0) {
        throw new Error(
          `Không thể hoàn thành phiếu do phát hiện sai lệch dữ liệu Snapshot: ${integrityIssues[0].message}`
        );
      }

      // P5-F01: Revalidate every confirmed location's correction eligibility against current live domain data
      doc.selectedLocations = doc.selectedLocations.map((loc) => {
        if (!loc.confirmedResult) return loc;
        const revalidated = revalidateLocationAnalysisAgainstCurrentDomain(
          draft,
          doc,
          loc,
          loc.confirmedResult
        );
        if (
          revalidated.blockingInconsistencies &&
          revalidated.blockingInconsistencies.length > 0
        ) {
          throw new Error(revalidated.blockingInconsistencies[0]);
        }
        return {
          ...loc,
          confirmedResult: deepClone(revalidated),
        };
      });

      const finalSummary = reconcileDocumentAcrossLocations(draft, doc);
      if (finalSummary.crossLocationConflicts.length > 0) {
        throw new Error(finalSummary.crossLocationConflicts[0].message);
      }

      // Collect all EPC IDs physically observed at ANY confirmed location in this document
      const observedAnywhereInDoc = new Set<string>();
      for (const loc of doc.selectedLocations) {
        if (!loc.confirmedResult) continue;
        for (const obs of loc.confirmedResult.observedEpcs) {
          if (obs.isValid && obs.epcId) {
            observedAnywhereInDoc.add(obs.epcId);
          }
        }
      }

      // Phase 07 R2.0 (APP-M2-F3-AE-11): Mark still-ACTIVE unobserved expected EPCs as LOST (-1 ACTIVE_RFID)
      const skuMap = buildSkuLookupMap(draft.skus);
      const markedLostEpcIds = new Set<string>();

      for (const loc of doc.selectedLocations) {
        if (!loc.confirmedResult) continue;
        const expectedById = new Map(
          loc.expectedEpcs.map((e) => [e.epcId, e])
        );
        for (const missingId of loc.confirmedResult.missingEpcIds) {
          if (observedAnywhereInDoc.has(missingId)) continue;
          if (markedLostEpcIds.has(missingId)) continue;

          const exp = expectedById.get(missingId);
          if (!exp) continue;

          const liveEpc = draft.epcs.find((e) => e.id === missingId);
          if (!liveEpc) continue;

          const expectedSnapshotLoc = exp.locationIdAtSnapshot || null;
          const remainsActiveAtSnapshotLocation =
            liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
            !liveEpc.activeTransferId &&
            liveEpc.warehouseId === exp.warehouseIdAtSnapshot &&
            (liveEpc.locationId ?? null) === expectedSnapshotLoc;

          if (!remainsActiveAtSnapshotLocation) {
            continue;
          }

          const deductRes = deductInventoryBucketStrict(
            draft.inventoryRecords,
            {
              warehouseId: exp.warehouseIdAtSnapshot,
              skuId: exp.skuId,
              inventoryType: InventoryType.ACTIVE_RFID,
              delta: 1,
              locationId: expectedSnapshotLoc,
              allowWarehouseLevelFallback: true,
            },
            skuMap
          );
          if (!deductRes.ok) {
            throw new Error(deductRes.message);
          }
          draft.inventoryRecords = deductRes.nextRecords;

          const prevWarehouseId = liveEpc.warehouseId;
          const prevLocationId = liveEpc.locationId;
          liveEpc.lifecycleState = ProductEpcLifecycleState.LOST;
          liveEpc.lastKnownSourceWarehouseId = exp.warehouseIdAtSnapshot;
          liveEpc.warehouseId = null;
          liveEpc.locationId = null;
          markedLostEpcIds.add(missingId);

          appendDiscrepancyEvent(draft, {
            discrepancyId: `DSC-P5-LOST-${doc.id}-${liveEpc.id}`,
            category: 'SHORTAGE',
            moduleId: 'P5',
            warehouseId: doc.warehouseId,
            documentId: doc.id,
            documentCode: doc.documentCode,
            epcCode: liveEpc.epcCode,
            skuId: exp.skuId,
            expectedValue: exp.locationIdAtSnapshot,
            observedValue: 'UNOBSERVED_MARKED_LOST',
            deltaQuantity: -1,
            resolutionStatus: 'OPEN',
            summary: `Thiếu EPC ${liveEpc.epcCode} (${exp.skuCode}) tại ${loc.binName} khi gửi duyệt phiếu kiểm kê ${doc.documentCode} — chuyển sang trạng thái Mất.`,
            actorId: actor.id,
            occurredAt: now,
          });

          appendAuditEvent(draft, {
            eventId: `AUD-P5-LOST-${doc.id}-${liveEpc.id}`,
            eventType: 'STOCKTAKE_MISSING_MARKED_LOST',
            moduleId: 'P5',
            warehouseId: doc.warehouseId,
            actorId: actor.id,
            actorName: actor.displayName,
            actorRole: actor.role,
            entityType: 'EPC',
            entityId: liveEpc.id,
            documentCode: doc.documentCode,
            epcCode: liveEpc.epcCode,
            skuId: exp.skuId,
            beforeState: {
              lifecycleState: ProductEpcLifecycleState.ACTIVE,
              warehouseId: prevWarehouseId,
              locationId: prevLocationId,
            },
            afterState: {
              lifecycleState: ProductEpcLifecycleState.LOST,
              warehouseId: null,
              locationId: null,
              lastKnownSourceWarehouseId: exp.warehouseIdAtSnapshot,
            },
            summary: `Đánh dấu Mất EPC ${liveEpc.epcCode} không quét thấy tại ${loc.binName} trên phiếu ${doc.documentCode}.`,
            occurredAt: now,
          });
        }
      }

      doc.status = StocktakeStatus.SUBMITTED_FOR_APPROVAL;
      doc.completedAt = now;
      doc.updatedAt = now;
      doc.finalSummary = deepClone(finalSummary);
      doc.correctionIntents = deepClone(finalSummary.reconciledCorrectionIntents);

      appendAuditEvent(draft, {
        eventId: `AUD-P5-SUBMIT-${doc.id}`,
        eventType: 'STOCKTAKE_SUBMITTED_FOR_APPROVAL',
        moduleId: 'P5',
        warehouseId: doc.warehouseId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: actor.role,
        entityType: 'STOCKTAKE',
        entityId: doc.id,
        documentCode: doc.documentCode,
        afterState: {
          status: doc.status,
          markedLostCount: markedLostEpcIds.size,
        },
        summary: `Gửi duyệt phiếu kiểm kê ${doc.documentCode} (EPC đánh dấu Mất: ${markedLostEpcIds.size}).`,
        occurredAt: now,
      });

      appendNotificationIntent(draft, {
        notificationId: `NTF-P5-SUBMIT-${doc.id}`,
        channel: 'IN_APP_ALERT',
        recipientRole: 'APPROVER',
        targetWarehouseId: doc.warehouseId,
        moduleId: 'P5',
        triggerType: 'STOCKTAKE_SUBMITTED_FOR_APPROVAL',
        relatedDocumentId: doc.id,
        relatedDocumentCode: doc.documentCode,
        title: `Phiếu kiểm kê ${doc.documentCode} chờ phê duyệt`,
        message: `Phiếu kiểm kê ${doc.documentCode} đã được gửi duyệt (${finalSummary.confirmedLocations}/${finalSummary.totalLocations} vị trí, EPC đánh dấu Mất: ${markedLostEpcIds.size}).`,
        deliveryStatus: 'SIMULATED_NOTIFICATION',
        createdAt: now,
      });

      completedDoc = deepClone(doc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !completedDoc) {
    return {
      success: false,
      errorCode:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'PERSISTENCE_FAILED'
          : commitRes.rejectionCode ?? 'COMPLETE_STOCKTAKE_FAILED',
      errorMessage:
        commitRes.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'Không thể lưu bền vững kết quả gửi duyệt phiếu kiểm kê vào bộ nhớ thiết bị.'
          : commitRes.updaterError ??
            commitRes.validationIssues?.[0]?.message ??
            'Không thể hoàn thành phiếu kiểm kê.',
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    alreadyCompleted: false,
    document: completedDoc,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

export interface P5ValidEpcBulkRemovalResult extends ValidEpcBulkRemovalBaseResult {
  document?: StocktakeDocument;
  analysis?: StocktakeLocationAnalysis | null;
  revertedToNotScanned?: boolean;
  persistenceOutcome?: PersistenceOutcome;
}

export interface P5DraftCancellationResult extends DraftCancellationBaseResult {
  document?: StocktakeDocument;
  snapshot?: DocumentCancellationSnapshot<StocktakeCancellationSnapshotData>;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Pure working-analysis helper for P5 Valid EPC bulk removal (Phase 07 R2.5).
 * Removes selected canonical valid EPC codes from a location's working analysis and
 * re-analyzes against the immutable Expected Inventory Snapshot (`locationEntry.expectedEpcs`).
 * - Removing expected EPCs creates shortage; removing excess EPCs reduces excess without false shortage.
 * - Removing ALL observed EPCs preserves expected SKU & Snapshot and sets `isZeroCaptureConfirmed = false`
 *   so unscanned vs explicitly confirmed zero is never conflated.
 * - Zero `LOST` transition, zero EPC Master or InventoryRecord mutation.
 */
export function removeValidEpcsFromWorkingAnalysis(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  locationEntry: StocktakeLocationEntry,
  workingAnalysis: StocktakeLocationAnalysis,
  epcCodes: readonly string[],
  options?: { analyzedAt?: string }
): {
  analysis: StocktakeLocationAnalysis;
  removedCount: number;
  removedEpcCodes: string[];
} {
  if (doc.status !== StocktakeStatus.DRAFT) {
    return { analysis: workingAnalysis, removedCount: 0, removedEpcCodes: [] };
  }

  const targetCodes = new Set(
    epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );
  if (targetCodes.size === 0) {
    return { analysis: workingAnalysis, removedCount: 0, removedEpcCodes: [] };
  }

  const validObservedNormSet = new Set(
    workingAnalysis.observedEpcs
      .filter((o) => o.isValid)
      .map((o) => o.epcCode.trim().toUpperCase())
  );

  const removedEpcCodes: string[] = [];
  const remainingCodes = workingAnalysis.rawObservedEpcCodes.filter((raw) => {
    const norm = raw.trim().toUpperCase();
    if (targetCodes.has(norm) && validObservedNormSet.has(norm)) {
      removedEpcCodes.push(raw);
      return false;
    }
    return true;
  });

  if (removedEpcCodes.length === 0) {
    return { analysis: workingAnalysis, removedCount: 0, removedEpcCodes: [] };
  }

  const nextAnalysis = analyzeLocationObservation(
    dataset,
    doc,
    locationEntry,
    remainingCodes,
    {
      isZeroCaptureConfirmed: false,
      emptyAfterInvalidRemovalConfirmed: false,
      analyzedAt: options?.analyzedAt ?? new Date().toISOString(),
    }
  );

  return {
    analysis: nextAnalysis,
    removedCount: removedEpcCodes.length,
    removedEpcCodes,
  };
}

/**
 * Phase 07 R2.5 — Atomically removes selected VALID observed EPCs from a CONFIRMED location
 * inside a persisted P5 DRAFT stocktake document.
 * - Authority: HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0.
 * - Preserves immutable Expected Inventory Snapshot (`locationEntry.expectedEpcs`).
 * - If all observed EPCs are removed, reverts location to `NOT_SCANNED` (never silently confirms empty/zero!).
 * - Zero `LOST` transition, zero EPC Master or InventoryRecord mutation.
 * - Rejects SUBMITTED_FOR_APPROVAL, COMPLETED, CANCELLED documents and stale selections.
 */
export function removeValidEpcsFromStocktakeLocation(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    locationId: string;
    epcCodes: readonly string[];
    operationId?: string;
    expectedSelectionSignature?: string;
    actor?: StocktakeActorInput;
    updatedAt?: string;
  }
): P5ValidEpcBulkRemovalResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền thực hiện thao tác kiểm kê.',
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  const uniqueTargetCodes = Array.from(
    new Set(params.epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))
  );
  if (uniqueTargetCodes.length === 0) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'EMPTY_SELECTION',
      message: 'Vui lòng chọn ít nhất 1 EPC hợp lệ để xóa.',
    };
  }

  const opId = params.operationId?.trim() || createStableOperationId('P5-REM');
  const auditEventId = `AUD-P5-BULK-REM-${opId}`;
  const preSnap = repository.getSnapshot();
  const replayEvent = (preSnap.auditEvents ?? []).find(
    (ev) => ev.eventId === auditEventId
  );
  if (replayEvent) {
    const liveDoc = preSnap.stocktakeDocuments
      .filter(isStocktakeDocument)
      .find((d) => d.id === params.stocktakeId);
    const replayCodes = Array.isArray(replayEvent.afterState?.removedEpcCodes)
      ? (replayEvent.afterState.removedEpcCodes as string[])
      : [];
    const liveLoc = liveDoc?.selectedLocations.find(
      (l) => l.locationId === params.locationId
    );
    return {
      success: true,
      idempotentReplay: true,
      removedCount: replayCodes.length,
      removedIds: replayCodes,
      removedEpcCodes: replayCodes,
      document: liveDoc ? deepClone(liveDoc) : undefined,
      analysis: liveLoc?.confirmedResult ?? null,
      revertedToNotScanned:
        liveLoc?.progressStatus === StocktakeLocationProgressStatus.NOT_SCANNED,
      operationId: opId,
      message: `Đã xử lý xóa ${replayCodes.length} EPC hợp lệ khỏi vị trí kiểm kê trước đó.`,
    };
  }

  const now = params.updatedAt ?? new Date().toISOString();
  let updatedDoc: StocktakeDocument | undefined;
  let updatedAnalysis: StocktakeLocationAnalysis | null = null;
  let revertedToNotScanned = false;
  let removedCodes: string[] = [];
  let failCode: ValidEpcBulkRemovalBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const idx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (idx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu kiểm kê.';
        throw new Error(failMsg);
      }

      const doc = draft.stocktakeDocuments[idx] as StocktakeDocument;
      if (doc.warehouseId !== params.warehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Phiếu kiểm kê không thuộc kho đang làm việc.';
        throw new Error(failMsg);
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        failCode = 'INVALID_STATUS';
        failMsg =
          doc.status === StocktakeStatus.CANCELLED
            ? `Phiếu kiểm kê ${doc.documentCode} đã bị hủy, không thể xóa EPC.`
            : `Phiếu kiểm kê ${doc.documentCode} không ở trạng thái Tạm, không thể xóa EPC.`;
        throw new Error(failMsg);
      }

      const locIdx = doc.selectedLocations.findIndex(
        (l) => l.locationId === params.locationId
      );
      if (locIdx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Vị trí không thuộc phiếu kiểm kê này.';
        throw new Error(failMsg);
      }

      const locEntry = doc.selectedLocations[locIdx];
      if (
        locEntry.progressStatus !== StocktakeLocationProgressStatus.CONFIRMED ||
        !locEntry.confirmedResult
      ) {
        failCode = 'INVALID_STATUS';
        failMsg = 'Vị trí chưa có kết quả xác nhận để xóa EPC.';
        throw new Error(failMsg);
      }

      const validObservedByNorm = new Map<string, string>();
      for (const obs of locEntry.confirmedResult.observedEpcs) {
        if (obs.isValid) {
          validObservedByNorm.set(obs.epcCode.trim().toUpperCase(), obs.epcCode);
        }
      }

      const matchedCodes: string[] = [];
      for (const code of uniqueTargetCodes) {
        const canonical = validObservedByNorm.get(code);
        if (!canonical) {
          failCode = 'INELIGIBLE_SELECTION';
          failMsg = `EPC ${code} không còn nằm trong danh sách EPC hợp lệ của vị trí ${locEntry.binName}. Giao dịch đã bị hủy bỏ nguyên vẹn.`;
          throw new Error(failMsg);
        }
        matchedCodes.push(canonical);
      }

      if (params.expectedSelectionSignature !== undefined) {
        const actualSig = computeCanonicalSelectionSignature(
          matchedCodes.map((c) => c.trim().toUpperCase())
        );
        if (actualSig !== params.expectedSelectionSignature.trim()) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Danh sách EPC đã thay đổi sau khi mở xác nhận. Vui lòng rà soát lại.';
          throw new Error(failMsg);
        }
      }

      const targetSet = new Set(uniqueTargetCodes);
      const remainingCodes =
        locEntry.confirmedResult.rawObservedEpcCodes.filter(
          (raw) => !targetSet.has(raw.trim().toUpperCase())
        );

      if (remainingCodes.length === 0) {
        // Removing all actual EPCs preserves immutable expected snapshot and invalidates confirmation
        // instead of silently confirming an empty zero-capture scan.
        doc.selectedLocations[locIdx] = {
          ...locEntry,
          progressStatus: StocktakeLocationProgressStatus.NOT_SCANNED,
          confirmedResult: null,
          confirmedAt: null,
        };
        updatedAnalysis = null;
        revertedToNotScanned = true;
      } else {
        const refreshed = analyzeLocationObservation(
          draft,
          doc,
          locEntry,
          remainingCodes,
          {
            isZeroCaptureConfirmed: false,
            emptyAfterInvalidRemovalConfirmed: false,
            analyzedAt: now,
          }
        );
        doc.selectedLocations[locIdx] = {
          ...locEntry,
          progressStatus: StocktakeLocationProgressStatus.CONFIRMED,
          confirmedResult: deepClone(refreshed),
          confirmedAt: now,
        };
        updatedAnalysis = deepClone(refreshed);
        revertedToNotScanned = false;
      }

      doc.correctionIntents = reconcileDocumentAcrossLocations(
        draft,
        doc
      ).reconciledCorrectionIntents;
      doc.updatedAt = now;

      removedCodes = matchedCodes;
      appendAuditEvent(draft, {
        eventId: auditEventId,
        eventType: 'STOCKTAKE_VALID_EPCS_BULK_REMOVED',
        moduleId: 'P5',
        warehouseId: doc.warehouseId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: actor.role,
        entityType: 'STOCKTAKE',
        entityId: doc.id,
        documentCode: doc.documentCode,
        afterState: {
          authority: R25_SOURCE_AUTHORITIES.VALID_EPC_BULK_REMOVAL,
          locationId: locEntry.locationId,
          removedCount: removedCodes.length,
          removedEpcCodes: removedCodes,
          revertedToNotScanned,
        },
        summary: `Xóa ${removedCodes.length} EPC hợp lệ khỏi vị trí ${locEntry.binName} trên phiếu kiểm kê ${doc.documentCode}.`,
        occurredAt: now,
      });

      updatedDoc = deepClone(doc);
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !updatedDoc) {
    const isPersistFail =
      !failCode && commitRes.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thay đổi xóa EPC khỏi phiếu kiểm kê.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể xóa EPC hợp lệ khỏi vị trí kiểm kê.',
      operationId: opId,
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    removedCount: removedCodes.length,
    removedIds: removedCodes,
    removedEpcCodes: removedCodes,
    document: updatedDoc,
    analysis: updatedAnalysis,
    revertedToNotScanned,
    operationId: opId,
    message: revertedToNotScanned
      ? `Đã xóa ${removedCodes.length} EPC hợp lệ. Vị trí chuyển về Chưa quét để quét lại hoặc xác nhận kiểm kê rỗng.`
      : `Đã xóa ${removedCodes.length} EPC hợp lệ và cập nhật chênh lệch kiểm kê.`,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Phase 07 R2.5 — Atomically cancels a persisted P5 DRAFT stocktake document (`DRAFT -> CANCELLED`).
 * - Authority: HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0.
 * - Permanently freezes DocumentCancellationSnapshot with immutable Expected Snapshot & observed results.
 * - ZERO `LOST` transitions, ZERO approval handoff (`NotificationIntent`), ZERO inventory mutations.
 * - Preserves committed Auto-Fix references without reversing them.
 * - Rejects SUBMITTED_FOR_APPROVAL, COMPLETED, and already CANCELLED documents (idempotent on same opId).
 */
export function buildP5CancellationReviewSignature(doc: StocktakeDocument): string {
  const locParts = doc.selectedLocations
    .map((l) => {
      const obsValid = l.confirmedResult?.acceptedEpcIds.length ?? 0;
      const obsInv = l.confirmedResult?.invalidEpcCodes.length ?? 0;
      return `LOC:${l.locationId}:${l.progressStatus}:V=${obsValid}:I=${obsInv}`;
    })
    .sort();
  return computeCanonicalPayloadSignature([
    `P5-CANCEL:${doc.id}`,
    `REV:${doc.updatedAt}`,
    ...locParts,
  ]);
}

export function cancelStocktakeDocument(
  repository: MockDomainRepository,
  params: {
    stocktakeId: string;
    warehouseId: string;
    expectedBaseUpdatedAt?: string | null;
    reviewedPayloadSignature?: string;
    cancellationOperationId?: string;
    actor?: StocktakeActorInput;
    nowIso?: string;
  }
): P5DraftCancellationResult {
  const perm = ensureActorHasCapability(
    params.actor,
    AppCapability.STOCKTAKE,
    params.warehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền hủy phiếu kiểm kê.',
    };
  }
  const actor = buildVerifiedStocktakeActor(perm);

  const opId =
    params.cancellationOperationId?.trim() ||
    createStableOperationId('CANCEL-P5');
  const now = params.nowIso ?? new Date().toISOString();

  const preSnap = repository.getSnapshot();
  const preDoc = preSnap.stocktakeDocuments
    .filter(isStocktakeDocument)
    .find((d) => d.id === params.stocktakeId);

  if (
    preDoc &&
    preDoc.status === StocktakeStatus.CANCELLED &&
    preDoc.cancellationOperationId === opId
  ) {
    return {
      success: true,
      idempotentReplay: true,
      document: deepClone(preDoc),
      snapshot: preDoc.cancellationSnapshot ?? undefined,
      cancellationOperationId: opId,
      message: `Phiếu kiểm kê ${preDoc.documentCode} đã được hủy trước đó.`,
    };
  }

  let cancelledDoc: StocktakeDocument | undefined;
  let frozenSnapshot:
    | DocumentCancellationSnapshot<StocktakeCancellationSnapshotData>
    | undefined;
  let failCode: DraftCancellationBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (draft) => {
      const idx = draft.stocktakeDocuments.findIndex(
        (d) => d.id === params.stocktakeId && isStocktakeDocument(d)
      );
      if (idx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu kiểm kê cần hủy.';
        throw new Error(failMsg);
      }

      const doc = draft.stocktakeDocuments[idx] as StocktakeDocument;
      if (doc.warehouseId !== params.warehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Phiếu kiểm kê không thuộc kho đang làm việc.';
        throw new Error(failMsg);
      }

      if (
        doc.status === StocktakeStatus.CANCELLED &&
        doc.cancellationOperationId === opId
      ) {
        cancelledDoc = deepClone(doc);
        frozenSnapshot = doc.cancellationSnapshot ?? undefined;
        return draft;
      }

      if (doc.status !== StocktakeStatus.DRAFT) {
        failCode = 'INVALID_STATUS';
        failMsg =
          doc.status === StocktakeStatus.CANCELLED
            ? `Phiếu kiểm kê ${doc.documentCode} đã bị hủy trước đó.`
            : `Chỉ có thể hủy phiếu kiểm kê ở trạng thái Tạm. Phiếu ${doc.documentCode} đã hoàn thành hoặc đã gửi duyệt.`;
        throw new Error(failMsg);
      }

      if (
        params.expectedBaseUpdatedAt &&
        doc.updatedAt !== params.expectedBaseUpdatedAt
      ) {
        failCode = 'STALE_CONFIRMATION';
        failMsg =
          'Phiếu kiểm kê đã được cập nhật trước khi xác nhận hủy. Vui lòng xem lại dữ liệu mới nhất.';
        throw new Error(failMsg);
      }

      if (params.reviewedPayloadSignature) {
        const expectedSig = buildP5CancellationReviewSignature(doc);
        if (expectedSig !== params.reviewedPayloadSignature) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Dữ liệu kiểm kê đã thay đổi sau khi mở xác nhận hủy. Vui lòng xác nhận lại.';
          throw new Error(failMsg);
        }
      }

      const hasAnyConfirmed = doc.selectedLocations.some(
        (l) => l.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
      );
      const summaryAtCancellation = hasAnyConfirmed
        ? reconcileDocumentAcrossLocations(draft, doc)
        : null;

      const preservedAutoFixIds = (draft.autoFixOperations ?? [])
        .filter((op) => op.relatedDocumentId === doc.id)
        .map((op) => op.autoFixId);

      const snapshot: DocumentCancellationSnapshot<StocktakeCancellationSnapshotData> =
        {
          cancellationOperationId: opId,
          documentId: doc.id,
          documentCode: doc.documentCode,
          documentType: 'STOCKTAKE',
          warehouseId: doc.warehouseId,
          previousStatus: StocktakeStatus.DRAFT,
          resultingStatus: 'CANCELLED',
          cancelledAt: now,
          cancelledById: actor.id,
          cancelledByName: actor.displayName,
          sourceDocumentReferences: {
            warehouseId: doc.warehouseId,
          },
          preservedAutoFixIds,
          nonCompletionDisclaimer: CANCELLATION_NON_COMPLETION_DISCLAIMER,
          frozenData: {
            snapshotCapturedAt: doc.snapshotCapturedAt,
            selectedLocations: deepClone(doc.selectedLocations),
            correctionIntents: deepClone(doc.correctionIntents),
            summaryAtCancellation: summaryAtCancellation
              ? deepClone(summaryAtCancellation)
              : null,
          },
        };

      doc.status = StocktakeStatus.CANCELLED;
      doc.updatedAt = now;
      doc.cancelledAt = now;
      doc.cancelledById = actor.id;
      doc.cancelledByName = actor.displayName;
      doc.cancellationOperationId = opId;
      doc.cancellationSnapshot = snapshot;

      appendAuditEvent(draft, {
        eventId: `AUD-P5-CANCEL-${opId}`,
        eventType: 'STOCKTAKE_DRAFT_CANCELLED',
        moduleId: 'P5',
        warehouseId: doc.warehouseId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: actor.role,
        entityType: 'STOCKTAKE',
        entityId: doc.id,
        documentCode: doc.documentCode,
        beforeState: { status: StocktakeStatus.DRAFT },
        afterState: {
          status: StocktakeStatus.CANCELLED,
          authority: R25_SOURCE_AUTHORITIES.DRAFT_DOCUMENT_CANCELLATION,
          cancellationOperationId: opId,
          preservedAutoFixCount: preservedAutoFixIds.length,
        },
        summary: `Hủy phiếu kiểm kê tạm ${doc.documentCode} (${doc.selectedLocations.length} vị trí).`,
        occurredAt: now,
      });

      cancelledDoc = deepClone(doc);
      frozenSnapshot = snapshot;
      return draft;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !cancelledDoc) {
    const isPersistFail =
      !failCode && commitRes.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thao tác hủy phiếu kiểm kê.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể hủy phiếu kiểm kê tạm.',
      cancellationOperationId: opId,
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    idempotentReplay: false,
    document: cancelledDoc,
    snapshot: frozenSnapshot,
    cancellationOperationId: opId,
    message: `Đã hủy phiếu kiểm kê ${cancelledDoc.documentCode}.`,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

