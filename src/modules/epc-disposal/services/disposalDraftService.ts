/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Disposal Draft Creation, Reason Persistence, and Draft Line Removal Service
 * (Sections XIX, XX, XXV, XXVI)
 *
 * Draft operations NEVER dispose EPCs and NEVER mutate EPC Master or InventoryRecord.
 */

import {
  DisposalReasonCode,
  EpcDisposalDocument,
  EpcDisposalStatus,
  formatDisposalReasonDisplay,
  isEpcDisposalDocument,
} from '../../../domain/models/epcDisposal';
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

  if (refreshedBatch.validItems.length === 0) {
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
      errorMessage: 'Phiếu xuất hủy đã hoàn thành, không thể chỉnh sửa lý do.',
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
      errorMessage: 'Phiếu xuất hủy đã hoàn thành, không thể xóa EPC.',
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
