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
  DEFAULT_DEMO_ACTOR,
  DemoActorProfile,
  ensureActorHasCapability,
} from '../../../domain/models/permissions';
import {
  isStocktakeDocument,
  isStocktakeFinalized,
  StocktakeDocument,
  StocktakeLocationAnalysis,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { AutoFixOperationRecord } from '../../../domain/models/types';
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
  validateSelectedStocktakeLocations,
} from './stocktakeSnapshotService';

export type StocktakeActorInput =
  | (Partial<Pick<DemoActorProfile, 'id' | 'displayName' | 'actorId' | 'actorName' | 'role' | 'allowedWarehouseIds'>>)
  | null;

function resolveStocktakeActor(
  actor?: StocktakeActorInput
): {
  id: string;
  displayName: string;
  role?: DemoActorProfile['role'];
  allowedWarehouseIds?: readonly string[];
} {
  const fallback = DEFAULT_DEMO_ACTOR;
  if (!actor) {
    return {
      id: fallback.actorId,
      displayName: fallback.actorName,
      role: fallback.role,
      allowedWarehouseIds: fallback.allowedWarehouseIds,
    };
  }
  return {
    id: actor.actorId ?? actor.id ?? fallback.actorId,
    displayName: actor.actorName ?? actor.displayName ?? fallback.actorName,
    role: actor.role,
    allowedWarehouseIds: actor.allowedWarehouseIds,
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
  const actor = resolveStocktakeActor(params.actor);
  const perm = ensureActorHasCapability(
    actor,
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
    isZeroCaptureConfirmed?: boolean;
    duplicateResolution?: StocktakeDuplicateResolution;
    operationScopeKey?: string;
    analyzedAt?: string;
    injectFailureReason?: string | null;
    actor?: StocktakeActorInput;
  }
): RecordStocktakeLocationResult {
  const actor = resolveStocktakeActor(params.actor);
  const perm = ensureActorHasCapability(
    actor,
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
      errorCode: 'STOCKTAKE_NOT_DRAFT',
      errorMessage: 'Phiếu kiểm kê đã hoàn thành, không thể ghi nhận mới.',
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

  // Deduplicate raw scanned codes preserving first-occurrence order
  const uniqueCodes: string[] = [];
  const seenNormalized = new Set<string>();
  for (const raw of params.rawEpcCodes) {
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
      const localApplied: AutoFixOperationRecord[] = [];
      const autoFixedByEpcId = new Map<string, AutoFixOperationRecord>();

      for (const code of effectiveCodes) {
        const check = classifyEpcForAutoFix(draft, code, params.warehouseId, {
          targetLocationId: params.locationId,
        });
        if (!check.canAutoFix) continue;

        const afxRes = applyAutoFixItemInPlace(draft, {
          operationScopeKey: baseScopeKey,
          moduleId: 'P5',
          activeWarehouseId: params.warehouseId,
          epcCode: code,
          targetLocationId: params.locationId,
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
  const actor = resolveStocktakeActor(params.actor);
  const perm = ensureActorHasCapability(
    actor,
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
  const actor = resolveStocktakeActor(params.actor);
  const perm = ensureActorHasCapability(
    actor,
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

          const remainsActiveAtSnapshotLocation =
            liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
            !liveEpc.activeTransferId &&
            liveEpc.warehouseId === exp.warehouseIdAtSnapshot &&
            liveEpc.locationId === exp.locationIdAtSnapshot;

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
              locationId: exp.locationIdAtSnapshot,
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
