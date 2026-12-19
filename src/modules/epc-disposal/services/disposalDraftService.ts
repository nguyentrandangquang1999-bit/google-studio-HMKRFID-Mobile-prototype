/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Disposal Draft Creation, Reason Persistence, and Draft Line Removal Service
 * (Sections XIX, XX, XXV, XXVI)
 *
 * Draft operations NEVER dispose EPCs and NEVER mutate EPC Master or InventoryRecord.
 */

import {
  CANCELLATION_NON_COMPLETION_DISCLAIMER,
  computeCanonicalPayloadSignature,
  computeCanonicalSelectionSignature,
  createStableOperationId,
  DocumentCancellationSnapshot,
  DraftCancellationBaseResult,
  R25_SOURCE_AUTHORITIES,
  R26_SOURCE_AUTHORITIES,
} from '../../../domain/models/documentCancellation';
import {
  DisposalAcceptedEpcLine,
  DisposalReasonCode,
  EpcDisposalCancellationSnapshotData,
  EpcDisposalDocument,
  EpcDisposalStatus,
  formatDisposalReasonDisplay,
  isEpcDisposalDocument,
} from '../../../domain/models/epcDisposal';
import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import {
  buildAcceptedLineFromScannedEpc,
  DisposalScanBatchValidationResult,
  validateDisposalScanBatch,
} from './disposalEpcValidator';

export const DEFAULT_DISPOSAL_ACTOR = {
  id: 'USR-DEMO-HMK-01',
  name: 'Nhân viên kho (Demo)',
} as const;

export function allocateNextDisposalCode(
  dataset: SharedDomainDataset
): string {
  let maxSeq = 0;
  for (const doc of dataset.disposalDocuments) {
    const match = /^PXH-(\d+)$/i.exec(doc.documentCode.trim());
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  return `PXH-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function allocateNextDisposalId(dataset: SharedDomainDataset): string {
  const existing = new Set(dataset.disposalDocuments.map((d) => d.id));
  let seq = dataset.disposalDocuments.length + 1;
  while (existing.has(`DISP-${String(seq).padStart(4, '0')}`)) {
    seq += 1;
  }
  return `DISP-${String(seq).padStart(4, '0')}`;
}

export interface CreateDisposalDraftParams {
  activeWarehouseId: string;
  rawScannedCodes: string[];
  /** Previously expected valid epcIds shown in Scanner; used to detect live eligibility drift before recording */
  expectedValidEpcIds?: string[];
  reasonCode?: DisposalReasonCode | null;
  customReason?: string | null;
  recordingRequestId?: string;
  /** When true (UI raw-scan Ghi nhận), persists DRAFT even when batch contains only invalid EPCs so user can review tab Không hợp lệ */
  allowInvalidOnlyDraft?: boolean;
  actorId?: string;
  actorName?: string;
  actor?: PermissionCheckInputActor;
}

export interface CreateDisposalDraftResult {
  success: boolean;
  document?: EpcDisposalDocument;
  alreadyRecorded?: boolean;
  eligibilityChanged?: boolean;
  refreshedBatch?: DisposalScanBatchValidationResult;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'INVALID_WAREHOUSE'
    | 'NO_VALID_EPCS'
    | 'ELIGIBILITY_CHANGED'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Records accepted unique valid EPCs from Scanner into ONE new persisted DRAFT disposal document.
 *
 * Guarantees:
 * - Enforces APP-M4-F3-AC-11 capability & warehouse-scope authorization.
 * - Revalidates against latest shared data right before recording (Section XVII).
 * - If previously valid EPCs became invalid since capture, aborts and returns refreshed batch for review.
 * - Excludes invalid EPCs from document lines (valid-only recording boundary).
 * - Never creates an empty draft when 0 valid EPCs exist.
 * - Idempotent on repeated recordingRequestId (no duplicate draft).
 * - Never mutates EPC lifecycle or InventoryRecord.
 * - Rejects navigation if persistence fails (returns PERSISTENCE_FAILED cleanly).
 */
export function createDisposalDraftFromScan(
  repo: MockDomainRepository,
  params: CreateDisposalDraftParams
): CreateDisposalDraftResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const liveSnapshot = repo.getSnapshot();
  const warehouse = liveSnapshot.warehouses.find(
    (w) => w.id === params.activeWarehouseId
  );
  if (!warehouse) {
    return {
      success: false,
      errorCode: 'INVALID_WAREHOUSE',
      errorMessage: 'Không tìm thấy kho đang làm việc hợp lệ.',
    };
  }

  // Idempotency guard against duplicate Ghi nhận submissions
  if (params.recordingRequestId) {
    const existing = liveSnapshot.disposalDocuments
      .filter(isEpcDisposalDocument)
      .find((d) => d.recordingRequestId === params.recordingRequestId);
    if (existing) {
      return {
        success: true,
        document: existing,
        alreadyRecorded: true,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const refreshedBatch = validateDisposalScanBatch(
    liveSnapshot,
    params.rawScannedCodes,
    params.activeWarehouseId,
    nowIso
  );

  // Detect live eligibility drift between scanner display and Ghi nhận click (Section XVII)
  if (params.expectedValidEpcIds) {
    const currentValidIds = new Set(
      refreshedBatch.validItems
        .map((item) => item.epcId)
        .filter((id): id is string => Boolean(id))
    );
    const anyLostEligibility = params.expectedValidEpcIds.some(
      (id) => !currentValidIds.has(id)
    );
    const anyCountDrift =
      currentValidIds.size !== new Set(params.expectedValidEpcIds).size;
    if (anyLostEligibility || anyCountDrift) {
      return {
        success: false,
        eligibilityChanged: true,
        refreshedBatch,
        errorCode: 'ELIGIBILITY_CHANGED',
        errorMessage:
          'Trạng thái một số EPC đã thay đổi kể từ lúc quét. Vui lòng kiểm tra lại danh sách EPC trước khi ghi nhận.',
      };
    }
  }

  if (
    refreshedBatch.validItems.length === 0 &&
    (!params.allowInvalidOnlyDraft || refreshedBatch.invalidItems.length === 0)
  ) {
    return {
      success: false,
      refreshedBatch,
      errorCode: 'NO_VALID_EPCS',
      errorMessage: 'Không có EPC hợp lệ để tạo phiếu xuất hủy.',
    };
  }

  const acceptedEpcLines = refreshedBatch.validItems.map((item) =>
    buildAcceptedLineFromScannedEpc(item, nowIso)
  );

  // Preserve reason if selected prior to scanning; never carry stale customReason for non-OTHER
  const normalizedReasonCode = params.reasonCode ?? null;
  const normalizedCustomReason =
    normalizedReasonCode === DisposalReasonCode.OTHER
      ? (params.customReason ?? '').trim() || null
      : null;
  const reasonDisplay = formatDisposalReasonDisplay(
    normalizedReasonCode,
    normalizedCustomReason
  );

  let createdDoc: EpcDisposalDocument | undefined;
  const actorId = params.actorId ?? params.actor?.actorId ?? DEFAULT_DISPOSAL_ACTOR.id;
  const actorName = params.actorName ?? params.actor?.actorName ?? DEFAULT_DISPOSAL_ACTOR.name;

  const commitResult = repo.commitDomainUpdateWithResult((working) => {
    if (params.recordingRequestId) {
      const existingInTx = working.disposalDocuments
        .filter(isEpcDisposalDocument)
        .find((d) => d.recordingRequestId === params.recordingRequestId);
      if (existingInTx) {
        createdDoc = existingInTx;
        return working;
      }
    }

    const doc: EpcDisposalDocument = {
      id: allocateNextDisposalId(working),
      documentCode: allocateNextDisposalCode(working),
      documentType: 'EPC_DISPOSAL',
      status: EpcDisposalStatus.DRAFT,
      warehouseId: params.activeWarehouseId,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdById: actorId,
      createdByName: actorName,
      reasonCode: normalizedReasonCode,
      customReason: normalizedCustomReason,
      reasonDisplay,
      acceptedEpcLines,
      rejectedScannedEpcs: refreshedBatch.invalidItems.map((item) => ({
        ...item,
      })),
      completedAt: null,
      completedById: null,
      completedByName: null,
      finalDisposalEvidence: [],
      ...(params.recordingRequestId
        ? { recordingRequestId: params.recordingRequestId }
        : {}),
    };

    createdDoc = doc;
    working.disposalDocuments.push(doc);
    return working;
  }, { requireDurablePersistence: true });

  if (!commitResult.committed || !createdDoc) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;
    return {
      success: false,
      errorCode: isPersistenceFailure ? 'PERSISTENCE_FAILED' : 'COMMIT_FAILED',
      errorMessage: isPersistenceFailure
        ? (commitResult.persistenceError ??
          'Không thể lưu phiếu tạm vào bộ nhớ trình duyệt. Kết quả quét được giữ lại để thử lại.')
        : (commitResult.updaterError ??
          'Không thể tạo phiếu xuất hủy tạm. Vui lòng thử lại.'),
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  if (commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED) {
    return {
      success: false,
      errorCode: 'PERSISTENCE_FAILED',
      errorMessage:
        commitResult.persistenceError ??
        'Không thể lưu phiếu tạm vào bộ nhớ trình duyệt. Kết quả quét được giữ lại để thử lại.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const persisted = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === createdDoc!.id);

  return {
    success: true,
    document: persisted ?? createdDoc,
    refreshedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface AppendDisposalScanParams {
  disposalId: string;
  activeWarehouseId: string;
  rawScannedCodes: string[];
  actor?: PermissionCheckInputActor;
}

export interface AppendDisposalScanResult {
  success: boolean;
  document?: EpcDisposalDocument;
  addedValidCount: number;
  addedInvalidCount: number;
  refreshedBatch?: DisposalScanBatchValidationResult;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'NOT_FOUND'
    | 'NOT_DRAFT'
    | 'WAREHOUSE_MISMATCH'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Accumulates (`cộng dồn`) a 2nd+ raw scan batch into an existing DRAFT disposal document,
 * classifying newly scanned valid EPCs into `acceptedEpcLines` (`Hợp lệ`) and newly scanned
 * invalid EPCs into `rejectedScannedEpcs` (`Không hợp lệ`), deduplicating canonical EPC codes
 * and immediately persisting to the repository.
 */
export function appendScanToDisposalDraft(
  repo: MockDomainRepository,
  params: AppendDisposalScanParams
): AppendDisposalScanResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      addedValidCount: 0,
      addedInvalidCount: 0,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const liveSnapshot = repo.getSnapshot();
  const target = liveSnapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!target) {
    return {
      success: false,
      addedValidCount: 0,
      addedInvalidCount: 0,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Không tìm thấy phiếu xuất hủy đang mở.',
    };
  }
  if (target.status !== EpcDisposalStatus.DRAFT) {
    return {
      success: false,
      addedValidCount: 0,
      addedInvalidCount: 0,
      errorCode: 'NOT_DRAFT',
      errorMessage: 'Chỉ có thể quét bổ sung vào phiếu xuất hủy ở trạng thái Tạm.',
    };
  }
  if (target.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      addedValidCount: 0,
      addedInvalidCount: 0,
      errorCode: 'WAREHOUSE_MISMATCH',
      errorMessage: 'Kho đang thao tác không khớp với kho của phiếu xuất hủy.',
    };
  }

  const nowIso = new Date().toISOString();
  const refreshedBatch = validateDisposalScanBatch(
    liveSnapshot,
    params.rawScannedCodes,
    params.activeWarehouseId,
    nowIso
  );

  let updatedDoc: EpcDisposalDocument | undefined;
  let addedValidCount = 0;
  let addedInvalidCount = 0;

  const commitResult = repo.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.disposalDocuments.findIndex(
        (d) => isEpcDisposalDocument(d) && d.id === params.disposalId
      );
      if (idx < 0) {
        throw new Error('Không tìm thấy phiếu xuất hủy.');
      }
      const doc = working.disposalDocuments[idx] as EpcDisposalDocument;
      if (doc.status !== EpcDisposalStatus.DRAFT) {
        throw new Error('Phiếu xuất hủy không còn ở trạng thái Tạm.');
      }

      const existingValidCodes = new Set(
        doc.acceptedEpcLines.map((l) => l.epcCode.trim().toUpperCase())
      );
      const existingValidIds = new Set(
        doc.acceptedEpcLines.map((l) => l.epcId).filter(Boolean)
      );
      const nextAccepted: DisposalAcceptedEpcLine[] = doc.acceptedEpcLines.map(
        (l) => ({ ...l })
      );

      for (const validItem of refreshedBatch.validItems) {
        const normCode = validItem.epcCode.trim().toUpperCase();
        if (
          existingValidCodes.has(normCode) ||
          (validItem.epcId && existingValidIds.has(validItem.epcId))
        ) {
          continue;
        }
        existingValidCodes.add(normCode);
        if (validItem.epcId) existingValidIds.add(validItem.epcId);
        nextAccepted.push(buildAcceptedLineFromScannedEpc(validItem, nowIso));
        addedValidCount += 1;
      }

      const existingRejected = (doc.rejectedScannedEpcs ?? []).filter(
        (r) => !existingValidCodes.has(r.epcCode.trim().toUpperCase())
      );
      const existingRejectedCodes = new Set(
        existingRejected.map((r) => r.epcCode.trim().toUpperCase())
      );
      const nextRejected = existingRejected.map((r) => ({ ...r }));

      for (const invalidItem of refreshedBatch.invalidItems) {
        const normCode = invalidItem.epcCode.trim().toUpperCase();
        if (
          existingValidCodes.has(normCode) ||
          existingRejectedCodes.has(normCode)
        ) {
          continue;
        }
        existingRejectedCodes.add(normCode);
        nextRejected.push({ ...invalidItem });
        addedInvalidCount += 1;
      }

      const mergedDoc: EpcDisposalDocument = {
        ...doc,
        updatedAt: nowIso,
        acceptedEpcLines: nextAccepted,
        rejectedScannedEpcs: nextRejected,
      };
      working.disposalDocuments[idx] = mergedDoc;
      updatedDoc = mergedDoc;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedDoc) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;
    return {
      success: false,
      addedValidCount: 0,
      addedInvalidCount: 0,
      errorCode: isPersistenceFailure ? 'PERSISTENCE_FAILED' : 'COMMIT_FAILED',
      errorMessage:
        commitResult.persistenceError ??
        commitResult.updaterError ??
        'Không thể lưu bổ sung kết quả quét vào phiếu xuất hủy tạm.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    document: updatedDoc,
    addedValidCount,
    addedInvalidCount,
    refreshedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface UpdateDisposalReasonParams {
  disposalId: string;
  activeWarehouseId: string;
  reasonCode: DisposalReasonCode | null;
  customReason?: string | null;
  actor?: PermissionCheckInputActor;
}

export interface UpdateDisposalDraftResult {
  success: boolean;
  document?: EpcDisposalDocument;
  errorCode?: 'PERMISSION_DENIED' | 'PERSISTENCE_FAILED' | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Persists disposal reason selection (including saved OTHER custom reason) into an open DRAFT.
 * Never alters COMPLETED documents, EPC Master, or inventory.
 */
export function updateDisposalDraftReason(
  repo: MockDomainRepository,
  params: UpdateDisposalReasonParams
): UpdateDisposalDraftResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const snap = repo.getSnapshot();
  const target = snap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!target) {
    return { success: false, errorMessage: 'Không tìm thấy phiếu xuất hủy.' };
  }
  if (target.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      errorMessage: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
    };
  }
  if (target.status !== EpcDisposalStatus.DRAFT) {
    return {
      success: false,
      errorMessage:
        target.status === EpcDisposalStatus.CANCELLED
          ? 'Phiếu xuất hủy đã bị hủy, không thể chỉnh sửa lý do.'
          : 'Phiếu xuất hủy đã hoàn thành, không thể chỉnh sửa lý do.',
    };
  }

  const normalizedCustom =
    params.reasonCode === DisposalReasonCode.OTHER
      ? (params.customReason ?? '').trim() || null
      : null;

  // When OTHER is explicitly saved with text, reject blank text if caller passed customReason string
  if (
    params.reasonCode === DisposalReasonCode.OTHER &&
    params.customReason !== undefined &&
    params.customReason !== null &&
    params.customReason.trim().length === 0
  ) {
    return {
      success: false,
      errorMessage: 'Vui lòng nhập lý do cụ thể trước khi lưu.',
    };
  }

  const reasonDisplay = formatDisposalReasonDisplay(
    params.reasonCode,
    normalizedCustom
  );
  const nowIso = new Date().toISOString();

  const commitResult = repo.commitDomainUpdateWithResult((working) => {
    const idx = working.disposalDocuments.findIndex(
      (d) => d.id === params.disposalId
    );
    if (idx < 0) {
      throw new Error('Không tìm thấy phiếu xuất hủy.');
    }
    const current = working.disposalDocuments[idx];
    if (!isEpcDisposalDocument(current) || current.status !== EpcDisposalStatus.DRAFT) {
      throw new Error('Chỉ được chỉnh sửa lý do khi phiếu đang ở trạng thái Tạm.');
    }

    const updatedDoc: EpcDisposalDocument = {
      ...current,
      reasonCode: params.reasonCode,
      customReason: normalizedCustom,
      reasonDisplay,
      updatedAt: nowIso,
    };
    working.disposalDocuments[idx] = updatedDoc;
    return working;
  }, { requireDurablePersistence: true });

  if (!commitResult.committed) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;
    return {
      success: false,
      errorCode: isPersistenceFailure ? 'PERSISTENCE_FAILED' : 'COMMIT_FAILED',
      errorMessage: isPersistenceFailure
        ? (commitResult.persistenceError ??
          'Không thể lưu thay đổi lý do xuất hủy vào bộ nhớ trình duyệt. Dữ liệu cũ vẫn được giữ nguyên.')
        : (commitResult.updaterError ?? 'Không thể cập nhật lý do xuất hủy.'),
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const updated = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  return {
    success: true,
    document: updated,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface RemoveEpcFromDraftParams {
  disposalId: string;
  activeWarehouseId: string;
  epcId: string;
  actor?: PermissionCheckInputActor;
}

/**
 * Removes ONE accepted EPC line from an open DRAFT disposal document (Section XXV).
 * - Never modifies EPC Master, lifecycleState, warehouseId, locationId, or InventoryRecord.
 * - Preserves empty DRAFT if the last EPC is removed (Hoàn thành becomes disabled).
 * - Rejects edits on COMPLETED documents.
 */
export function removeEpcFromDisposalDraft(
  repo: MockDomainRepository,
  params: RemoveEpcFromDraftParams
): UpdateDisposalDraftResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const snap = repo.getSnapshot();
  const target = snap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!target) {
    return { success: false, errorMessage: 'Không tìm thấy phiếu xuất hủy.' };
  }
  if (target.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      errorMessage: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
    };
  }
  if (target.status !== EpcDisposalStatus.DRAFT) {
    return {
      success: false,
      errorMessage:
        target.status === EpcDisposalStatus.CANCELLED
          ? 'Phiếu xuất hủy đã bị hủy, không thể xóa EPC.'
          : 'Phiếu xuất hủy đã hoàn thành, không thể xóa EPC.',
    };
  }

  const existsInDraft = target.acceptedEpcLines.some(
    (line) => line.epcId === params.epcId
  );
  if (!existsInDraft) {
    return {
      success: true,
      document: target,
    };
  }

  const nowIso = new Date().toISOString();

  const commitResult = repo.commitDomainUpdateWithResult((working) => {
    const idx = working.disposalDocuments.findIndex(
      (d) => d.id === params.disposalId
    );
    if (idx < 0) {
      throw new Error('Không tìm thấy phiếu xuất hủy.');
    }
    const current = working.disposalDocuments[idx];
    if (!isEpcDisposalDocument(current) || current.status !== EpcDisposalStatus.DRAFT) {
      throw new Error('Chỉ được xóa EPC khi phiếu đang ở trạng thái Tạm.');
    }

    const updatedDoc: EpcDisposalDocument = {
      ...current,
      acceptedEpcLines: current.acceptedEpcLines.filter(
        (line) => line.epcId !== params.epcId
      ),
      updatedAt: nowIso,
    };
    working.disposalDocuments[idx] = updatedDoc;
    return working;
  }, { requireDurablePersistence: true });

  if (!commitResult.committed) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;
    return {
      success: false,
      errorCode: isPersistenceFailure ? 'PERSISTENCE_FAILED' : 'COMMIT_FAILED',
      errorMessage: isPersistenceFailure
        ? (commitResult.persistenceError ??
          'Không thể lưu thay đổi danh sách EPC vào bộ nhớ trình duyệt. Dữ liệu cũ vẫn được giữ nguyên.')
        : (commitResult.updaterError ?? 'Không thể xóa EPC khỏi phiếu tạm.'),
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const updated = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  return {
    success: true,
    document: updated,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface RemoveEpcsFromDraftParams {
  disposalId: string;
  activeWarehouseId: string;
  epcIds: string[];
  operationId?: string;
  expectedSelectionSignature?: string;
  strictSelectionValidation?: boolean;
  actor?: PermissionCheckInputActor;
}

export interface BulkRemoveDisposalDraftResult extends UpdateDisposalDraftResult {
  removedCount: number;
  removedIds?: string[];
  idempotentReplay?: boolean;
  operationId?: string;
}

/**
 * Atomically removes multiple EPC lines (valid or drifted/invalid) from an open DRAFT disposal document in ONE transaction.
 * Used by Phase 07 R2.2 invalid cleanup and Phase 07 R2.5 valid EPC bulk removal (HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0).
 * - Strictly rejects COMPLETED and CANCELLED documents, wrong warehouse, or unauthorized actors.
 * - Supports optional idempotency (`operationId`) and stale-selection guard (`expectedSelectionSignature`).
 * - Never modifies EPC Master, lifecycleState, warehouseId, locationId, or InventoryRecord.
 * - Rolls back atomically if durable persistence fails (AC-21).
 */
export function removeEpcsFromDisposalDraft(
  repo: MockDomainRepository,
  params: RemoveEpcsFromDraftParams
): BulkRemoveDisposalDraftResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      removedCount: 0,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const uniqueTargetIds = new Set(
    params.epcIds.map((id) => id.trim()).filter(Boolean)
  );
  if (uniqueTargetIds.size === 0) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Chưa chọn EPC nào để xóa.',
    };
  }

  const opId = params.operationId?.trim() || createStableOperationId('P7-REM');
  const auditEventId = `AUD-P7-BULK-REM-${opId}`;
  const snap = repo.getSnapshot();
  const replayEvent = (snap.auditEvents ?? []).find(
    (ev) => ev.eventId === auditEventId
  );
  if (replayEvent) {
    const live = snap.disposalDocuments
      .filter(isEpcDisposalDocument)
      .find((d) => d.id === params.disposalId);
    const replayIds = Array.isArray(replayEvent.afterState?.removedIds)
      ? (replayEvent.afterState.removedIds as string[])
      : [];
    return {
      success: true,
      idempotentReplay: true,
      removedCount: replayIds.length,
      removedIds: replayIds,
      operationId: opId,
      document: live,
    };
  }

  const target = snap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!target) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Không tìm thấy phiếu xuất hủy.',
    };
  }
  if (target.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
    };
  }
  if (target.status !== EpcDisposalStatus.DRAFT) {
    return {
      success: false,
      removedCount: 0,
      errorMessage:
        target.status === EpcDisposalStatus.CANCELLED
          ? 'Phiếu xuất hủy đã bị hủy, không thể xóa EPC.'
          : 'Phiếu xuất hủy đã hoàn thành, không thể xóa EPC.',
    };
  }

  const matchedLines = target.acceptedEpcLines.filter((line) =>
    uniqueTargetIds.has(line.epcId)
  );

  if (
    params.strictSelectionValidation &&
    matchedLines.length !== uniqueTargetIds.size
  ) {
    return {
      success: false,
      removedCount: 0,
      errorMessage:
        'Một số EPC đã chọn không còn tồn tại trên phiếu xuất hủy tạm. Giao dịch đã bị hủy bỏ nguyên vẹn.',
    };
  }

  if (params.expectedSelectionSignature !== undefined) {
    const actualSig = computeCanonicalSelectionSignature(
      matchedLines.map((l) => l.epcId)
    );
    if (actualSig !== params.expectedSelectionSignature.trim()) {
      return {
        success: false,
        removedCount: 0,
        errorMessage:
          'Danh sách EPC đã thay đổi sau khi mở xác nhận. Vui lòng rà soát lại.',
      };
    }
  }

  if (matchedLines.length === 0) {
    return {
      success: true,
      removedCount: 0,
      removedIds: [],
      operationId: opId,
      document: target,
    };
  }

  const nowIso = new Date().toISOString();
  let actualRemovedCount = 0;
  let removedIds: string[] = [];

  const commitResult = repo.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.disposalDocuments.findIndex(
        (d) => d.id === params.disposalId
      );
      if (idx < 0) {
        throw new Error('Không tìm thấy phiếu xuất hủy.');
      }
      const current = working.disposalDocuments[idx];
      if (
        !isEpcDisposalDocument(current) ||
        current.status !== EpcDisposalStatus.DRAFT
      ) {
        throw new Error('Chỉ được xóa EPC khi phiếu đang ở trạng thái Tạm.');
      }

      const txMatched = current.acceptedEpcLines.filter((line) =>
        uniqueTargetIds.has(line.epcId)
      );
      if (
        params.strictSelectionValidation &&
        txMatched.length !== uniqueTargetIds.size
      ) {
        throw new Error(
          'Một số EPC đã chọn không còn tồn tại trên phiếu xuất hủy tạm.'
        );
      }

      if (params.expectedSelectionSignature !== undefined) {
        const txSig = computeCanonicalSelectionSignature(
          txMatched.map((l) => l.epcId)
        );
        if (txSig !== params.expectedSelectionSignature.trim()) {
          throw new Error(
            'Danh sách EPC đã thay đổi trong lúc xác nhận. Vui lòng rà soát lại.'
          );
        }
      }

      const nextLines = current.acceptedEpcLines.filter(
        (line) => !uniqueTargetIds.has(line.epcId)
      );
      actualRemovedCount = current.acceptedEpcLines.length - nextLines.length;
      removedIds = txMatched.map((l) => l.epcId);

      const updatedDoc: EpcDisposalDocument = {
        ...current,
        acceptedEpcLines: nextLines,
        updatedAt: nowIso,
      };
      working.disposalDocuments[idx] = updatedDoc;

      appendAuditEvent(working, {
        eventId: auditEventId,
        eventType: 'EPC_DISPOSAL_DRAFT_EPCS_BULK_REMOVED',
        moduleId: 'P7',
        warehouseId: current.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'DISPOSAL_DOCUMENT',
        entityId: current.id,
        documentCode: current.documentCode,
        afterState: {
          authority: R25_SOURCE_AUTHORITIES.VALID_EPC_BULK_REMOVAL,
          removedCount: actualRemovedCount,
          removedIds,
          remainingLineCount: nextLines.length,
        },
        summary: `Xóa ${actualRemovedCount} EPC khỏi phiếu xuất hủy tạm ${current.documentCode}.`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;
    return {
      success: false,
      removedCount: 0,
      errorCode: isPersistenceFailure ? 'PERSISTENCE_FAILED' : 'COMMIT_FAILED',
      errorMessage: isPersistenceFailure
        ? (commitResult.persistenceError ??
          'Không thể lưu thay đổi danh sách EPC vào bộ nhớ trình duyệt. Dữ liệu cũ vẫn được giữ nguyên.')
        : (commitResult.updaterError ?? 'Không thể xóa các EPC đã chọn khỏi phiếu tạm.'),
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const updated = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  return {
    success: true,
    removedCount: actualRemovedCount,
    removedIds,
    operationId: opId,
    document: updated,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface P7DraftCancellationResult extends DraftCancellationBaseResult {
  document?: EpcDisposalDocument;
  snapshot?: DocumentCancellationSnapshot<EpcDisposalCancellationSnapshotData>;
  persistenceOutcome?: PersistenceOutcome;
}

export type CancelDisposalDraftResult = P7DraftCancellationResult;

/**
 * Phase 07 R2.5 — Atomically cancels a persisted P7 DRAFT EPC Disposal document (`DRAFT -> CANCELLED`).
 * - Authority: HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0.
 * - Permanently freezes DocumentCancellationSnapshot; NEVER hard-deletes or reopens.
 * - ZERO EPC operational cancellation, ZERO inventory deduction, ZERO accounting write-off handoff.
 * - Rejects COMPLETED and already CANCELLED documents (idempotent on same cancellationOperationId).
 */
export interface P7CancellationWorkingPayload {
  reasonCode?: DisposalReasonCode | null;
  customReason?: string | null;
  acceptedEpcLines?: DisposalAcceptedEpcLine[];
  expectedBaseUpdatedAt?: string | null;
}

export function buildP7CancellationReviewSignature(params: {
  disposalId: string;
  baseUpdatedAt?: string | null;
  reasonCode: DisposalReasonCode | null;
  customReason: string | null;
  acceptedEpcLines: readonly DisposalAcceptedEpcLine[];
}): string {
  const lineParts = params.acceptedEpcLines
    .map((l) => `E:${l.epcId}:${l.epcCode.trim().toUpperCase()}`)
    .sort();
  return computeCanonicalPayloadSignature([
    `P7-CANCEL:${params.disposalId}`,
    `REV:${params.baseUpdatedAt ?? 'ANY'}`,
    `REASON:${params.reasonCode ?? 'NONE'}:${(params.customReason ?? '').trim()}`,
    ...lineParts,
  ]);
}

export function cancelDisposalDraft(
  repo: MockDomainRepository,
  params: {
    disposalId: string;
    activeWarehouseId: string;
    workingPayload?: P7CancellationWorkingPayload;
    reviewedPayloadSignature?: string;
    cancellationOperationId?: string;
    actor?: PermissionCheckInputActor;
    nowIso?: string;
  }
): P7DraftCancellationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền thực hiện thao tác hủy phiếu xuất hủy.',
    };
  }

  const opId =
    params.cancellationOperationId?.trim() ||
    createStableOperationId('CANCEL-P7');
  const nowIso = params.nowIso ?? new Date().toISOString();

  const preSnap = repo.getSnapshot();
  const preDoc = preSnap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (
    preDoc &&
    preDoc.status === EpcDisposalStatus.CANCELLED &&
    preDoc.cancellationOperationId === opId
  ) {
    return {
      success: true,
      idempotentReplay: true,
      document: preDoc,
      snapshot: preDoc.cancellationSnapshot ?? undefined,
      cancellationOperationId: opId,
      message: `Phiếu xuất hủy ${preDoc.documentCode} đã được hủy trước đó.`,
    };
  }

  let cancelledDoc: EpcDisposalDocument | undefined;
  let frozenSnapshot:
    | DocumentCancellationSnapshot<EpcDisposalCancellationSnapshotData>
    | undefined;
  let failCode: DraftCancellationBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repo.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.disposalDocuments.findIndex(
        (d) => d.id === params.disposalId && isEpcDisposalDocument(d)
      );
      if (idx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu xuất hủy cần hủy.';
        throw new Error(failMsg);
      }

      const current = working.disposalDocuments[idx] as EpcDisposalDocument;
      if (current.warehouseId !== params.activeWarehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Phiếu xuất hủy không thuộc kho đang làm việc.';
        throw new Error(failMsg);
      }

      if (
        current.status === EpcDisposalStatus.CANCELLED &&
        current.cancellationOperationId === opId
      ) {
        cancelledDoc = current;
        frozenSnapshot = current.cancellationSnapshot ?? undefined;
        return working;
      }

      if (current.status !== EpcDisposalStatus.DRAFT) {
        failCode = 'INVALID_STATUS';
        failMsg =
          current.status === EpcDisposalStatus.CANCELLED
            ? `Phiếu xuất hủy ${current.documentCode} đã bị hủy trước đó.`
            : `Chỉ có thể hủy phiếu xuất hủy ở trạng thái Tạm. Phiếu ${current.documentCode} đã hoàn thành.`;
        throw new Error(failMsg);
      }

      if (
        params.workingPayload?.expectedBaseUpdatedAt &&
        current.updatedAt !== params.workingPayload.expectedBaseUpdatedAt
      ) {
        failCode = 'STALE_CONFIRMATION';
        failMsg =
          'Phiếu xuất hủy tạm đã thay đổi trước khi xác nhận hủy. Vui lòng kiểm tra lại.';
        throw new Error(failMsg);
      }

      const effectiveReasonCode =
        params.workingPayload?.reasonCode !== undefined
          ? params.workingPayload.reasonCode
          : current.reasonCode;
      const effectiveCustomReason =
        params.workingPayload?.customReason !== undefined
          ? params.workingPayload.customReason
          : current.customReason;
      const effectiveReasonDisplay = formatDisposalReasonDisplay(
        effectiveReasonCode,
        effectiveCustomReason
      );
      const effectiveLines: DisposalAcceptedEpcLine[] =
        params.workingPayload?.acceptedEpcLines !== undefined
          ? JSON.parse(JSON.stringify(params.workingPayload.acceptedEpcLines))
          : JSON.parse(JSON.stringify(current.acceptedEpcLines));

      if (params.reviewedPayloadSignature) {
        const expectedSig = buildP7CancellationReviewSignature({
          disposalId: current.id,
          baseUpdatedAt:
            params.workingPayload?.expectedBaseUpdatedAt ?? current.updatedAt,
          reasonCode: effectiveReasonCode,
          customReason: effectiveCustomReason,
          acceptedEpcLines: effectiveLines,
        });
        if (expectedSig !== params.reviewedPayloadSignature) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Dữ liệu phiếu xuất hủy đã thay đổi sau khi mở xác nhận hủy. Vui lòng kiểm tra và xác nhận lại.';
          throw new Error(failMsg);
        }
      }

      const preservedAutoFixIds = (working.autoFixOperations ?? [])
        .filter((op) => op.relatedDocumentId === current.id)
        .map((op) => op.autoFixId);

      const snapshot: DocumentCancellationSnapshot<EpcDisposalCancellationSnapshotData> =
        {
          cancellationOperationId: opId,
          documentId: current.id,
          documentCode: current.documentCode,
          documentType: 'EPC_DISPOSAL',
          warehouseId: current.warehouseId,
          previousStatus: EpcDisposalStatus.DRAFT,
          resultingStatus: 'CANCELLED',
          cancelledAt: nowIso,
          cancelledById: perm.resolvedActorId,
          cancelledByName: perm.resolvedActorName,
          sourceDocumentReferences: {
            warehouseId: current.warehouseId,
          },
          preservedAutoFixIds,
          nonCompletionDisclaimer: CANCELLATION_NON_COMPLETION_DISCLAIMER,
          frozenData: {
            reasonCode: effectiveReasonCode,
            customReason: effectiveCustomReason,
            reasonDisplay: effectiveReasonDisplay,
            acceptedEpcLines: effectiveLines,
            createdById: current.createdById,
            createdByName: current.createdByName,
            createdAt: current.createdAt,
            totalAcceptedEpcs: effectiveLines.length,
          },
        };

      const updatedDoc: EpcDisposalDocument = {
        ...current,
        reasonCode: effectiveReasonCode,
        customReason: effectiveCustomReason,
        reasonDisplay: effectiveReasonDisplay,
        acceptedEpcLines: effectiveLines,
        status: EpcDisposalStatus.CANCELLED,
        updatedAt: nowIso,
        cancelledAt: nowIso,
        cancelledById: perm.resolvedActorId,
        cancelledByName: perm.resolvedActorName,
        cancellationOperationId: opId,
        cancellationSnapshot: snapshot,
      };

      working.disposalDocuments[idx] = updatedDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P7-CANCEL-${opId}`,
        eventType: 'EPC_DISPOSAL_DRAFT_CANCELLED',
        moduleId: 'P7',
        warehouseId: current.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'DISPOSAL_DOCUMENT',
        entityId: current.id,
        documentCode: current.documentCode,
        beforeState: { status: EpcDisposalStatus.DRAFT },
        afterState: {
          status: EpcDisposalStatus.CANCELLED,
          authority: R25_SOURCE_AUTHORITIES.DRAFT_DOCUMENT_CANCELLATION,
          cancellationOperationId: opId,
          frozenLineCount: current.acceptedEpcLines.length,
        },
        summary: `Hủy phiếu xuất hủy tạm ${current.documentCode} (${current.acceptedEpcLines.length} EPC chưa hủy tác nghiệp).`,
        occurredAt: nowIso,
      });

      cancelledDoc = updatedDoc;
      frozenSnapshot = snapshot;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !cancelledDoc) {
    const isPersistFail =
      !failCode &&
      (commitRes.rejectionCode === 'PERSISTENCE_FAILED' ||
        commitRes.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED);
    return {
      success: false,
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thao tác hủy phiếu xuất hủy.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể hủy phiếu xuất hủy tạm.',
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
    message: `Đã hủy phiếu xuất hủy ${cancelledDoc.documentCode}.`,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

export interface RemoveRejectedEpcsFromDraftParams {
  disposalId: string;
  activeWarehouseId: string;
  epcCodes: string[];
  actor?: PermissionCheckInputActor;
}

/**
 * Removes dismissed invalid EPC entries from a DRAFT disposal document's
 * post-record `rejectedScannedEpcs` review list.
 * Never mutates `acceptedEpcLines`, EPC Master, or InventoryRecord.
 */
export function removeRejectedEpcsFromDisposalDraft(
  repo: MockDomainRepository,
  params: RemoveRejectedEpcsFromDraftParams
): BulkRemoveDisposalDraftResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      removedCount: 0,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const targetCodeSet = new Set(
    params.epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );
  if (targetCodeSet.size === 0) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Chưa chọn EPC không hợp lệ nào để xóa.',
    };
  }

  const snap = repo.getSnapshot();
  const target = snap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!target) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Không tìm thấy phiếu xuất hủy.',
    };
  }
  if (target.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
    };
  }
  if (target.status !== EpcDisposalStatus.DRAFT) {
    return {
      success: false,
      removedCount: 0,
      errorMessage: 'Chỉ có thể xóa danh sách EPC không hợp lệ khi phiếu đang ở trạng thái Tạm.',
    };
  }

  const nowIso = new Date().toISOString();
  let removedCount = 0;

  const commitResult = repo.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.disposalDocuments.findIndex(
        (d) => d.id === params.disposalId
      );
      if (idx < 0) {
        throw new Error('Không tìm thấy phiếu xuất hủy.');
      }
      const current = working.disposalDocuments[idx];
      if (
        !isEpcDisposalDocument(current) ||
        current.status !== EpcDisposalStatus.DRAFT
      ) {
        throw new Error('Chỉ được xóa EPC không hợp lệ khi phiếu đang ở trạng thái Tạm.');
      }
      const existingRejected = current.rejectedScannedEpcs ?? [];
      const nextRejected = existingRejected.filter(
        (item) => !targetCodeSet.has(item.epcCode.trim().toUpperCase())
      );
      removedCount = existingRejected.length - nextRejected.length;
      const updatedDoc: EpcDisposalDocument = {
        ...current,
        rejectedScannedEpcs: nextRejected,
        updatedAt: nowIso,
      };
      working.disposalDocuments[idx] = updatedDoc;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed) {
    return {
      success: false,
      removedCount: 0,
      errorCode:
        commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED
          ? 'PERSISTENCE_FAILED'
          : 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ?? 'Không thể xóa EPC không hợp lệ đã chọn.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const updated = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  return {
    success: true,
    removedCount,
    document: updated,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}



