import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  buildSkuLookupMap,
  deductInventoryBucketStrict,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import {
  DispatchedEpcHandoffItem,
  DispatchedNonRfidHandoffItem,
  isTransferDocument,
  isValidTransferGoodsType,
  MaterialEpcChange,
  P1EpcValidationOutcome,
  PendingCorrectionIntent,
  RecordedEpc,
  TransferDocument,
  TransferGoodsType,
  TransferOrigin,
  TransferP2Handoff,
  TransferStatus,
  TransferWorkingDraft,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import { applyAutoFixItemInPlace } from '../../../services/autofix/epcAutoFixService';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import { DEFAULT_P1_ACTOR } from './transferFixtureProvider';
import {
  classifyEpcForP1,
  isValidP1Outcome,
  revalidateRecordedEpcs,
} from './transferScanValidator';
import {
  buildRfidLinesFromRecordedEpcs,
  computeTransferTotals,
  flattenRfidLines,
  getAvailableStockForSku,
  groupRecordedEpcsBySku,
} from './transferSelectors';

export type TransferErrorCode =
  | 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
  | 'PERSISTENCE_FAILED'
  | 'PERMISSION_DENIED'
  | 'INVALID_SOURCE_WAREHOUSE'
  | 'INVALID_DESTINATION_WAREHOUSE'
  | 'SAME_SOURCE_AND_DESTINATION'
  | 'INVALID_GOODS_TYPE'
  | 'INVALID_MIXED_BRANCH_PAYLOAD'
  | 'INVALID_DRAFT_STRUCTURE'
  | 'EXISTING_DRAFT_NOT_FOUND'
  | 'EXISTING_DRAFT_WAREHOUSE_MISMATCH'
  | 'READ_ONLY_TRANSFER_MUTATION_NOT_ALLOWED'
  | 'TRANSFER_ALREADY_DISPATCHED'
  | 'PENDING_SCAN_ATTEMPT_ACTIVE'
  | 'NO_VALID_ITEMS'
  | 'HAS_INVALID_EPCS'
  | 'STALE_EPC_VALIDATION_REQUIRES_REVIEW'
  | 'DUPLICATE_NON_RFID_SKU'
  | 'INVALID_NON_RFID_SKU'
  | 'INVALID_NON_RFID_QUANTITY'
  | 'INSUFFICIENT_INVENTORY'
  | 'EPC_NOT_FOUND_AT_COMMIT'
  | 'TRANSACTION_FAILED';

export interface SetupValidationResult {
  valid: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
}

export interface QuantityValidationResult {
  valid: boolean;
  parsedQuantity?: number;
  errorMessage?: string;
}

export interface CompletionEligibilityResult {
  eligible: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
  revalidatedEpcs?: RecordedEpc[];
  materialChanges?: MaterialEpcChange[];
}

export interface TransferMutationResult {
  success: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
  document?: TransferDocument;
  refreshedEpcs?: RecordedEpc[];
  materialChanges?: MaterialEpcChange[];
  persistenceOutcome?: PersistenceOutcome;
  persistenceError?: string;
}

export interface P1RecordScanAutoFixResult {
  success: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
  mergedRecordedEpcs: RecordedEpc[];
  autoFixedCount: number;
  persistenceOutcome?: PersistenceOutcome;
}

let workingOperationSequence = 0;

export function generateWorkingOperationId(): string {
  workingOperationSequence += 1;
  return `TRF-OP-${Date.now().toString(36)}-${String(
    workingOperationSequence
  ).padStart(4, '0')}`;
}

export function getTransferDocumentsFromDataset(
  dataset: SharedDomainDataset
): TransferDocument[] {
  return dataset.transferDocuments.filter(isTransferDocument);
}

function resolveSourceReturnInventoryType(
  dataset: SharedDomainDataset,
  sourceWarehouseId: string
): InventoryType {
  const wh = dataset.warehouses.find((w) => w.id === sourceWarehouseId);
  if (wh?.warehouseType === 'CENTRAL' || sourceWarehouseId === 'WH-KTT') {
    return InventoryType.TEMP_CENTRAL;
  }
  return InventoryType.TEMP_BRANCH;
}

export function getTransferDocumentById(
  repository: MockDomainRepository,
  documentId: string
): TransferDocument | null {
  const snapshot = repository.getSnapshot();
  const found = snapshot.transferDocuments.find((doc) => doc.id === documentId);
  if (!found || !isTransferDocument(found)) {
    return null;
  }
  return found;
}

/**
 * Service-layer immutability guard rejecting mutations on completed IN_TRANSIT documents.
 */
export function assertEditableTransfer(doc: TransferDocument): void {
  if (doc.status !== TransferStatus.DRAFT) {
    const label =
      doc.status === TransferStatus.COMPLETED ? 'Hoàn thành' : 'Đang đi';
    throw new Error(
      `Phiếu chuyển ${doc.documentCode} đang ở trạng thái ${label} (Read-only) và không thể chỉnh sửa.`
    );
  }
}

export function validateCreateSetup(
  repository: MockDomainRepository,
  sourceWarehouseId: string,
  destinationWarehouseId: string,
  goodsType: unknown
): SetupValidationResult {
  const src = repository.getWarehouseById(sourceWarehouseId);
  if (!src) {
    return {
      valid: false,
      errorCode: 'INVALID_SOURCE_WAREHOUSE',
      errorMessage: 'Kho đi không hợp lệ.',
    };
  }

  const dst = repository.getWarehouseById(destinationWarehouseId);
  if (!dst) {
    return {
      valid: false,
      errorCode: 'INVALID_DESTINATION_WAREHOUSE',
      errorMessage: 'Vui lòng chọn Kho đến hợp lệ.',
    };
  }

  if (src.id === dst.id) {
    return {
      valid: false,
      errorCode: 'SAME_SOURCE_AND_DESTINATION',
      errorMessage: 'Kho đến phải khác Kho đi.',
    };
  }

  if (!isValidTransferGoodsType(goodsType)) {
    return {
      valid: false,
      errorCode: 'INVALID_GOODS_TYPE',
      errorMessage: 'Loại hàng hóa không hợp lệ (chỉ hỗ trợ RFID hoặc Thường).',
    };
  }

  return { valid: true };
}

/**
 * Strict positive integer validation for Non-RFID transfer quantities (1..availableStock).
 */
export function validateNonRfidQuantity(
  rawValue: string | number,
  availableStock: number
): QuantityValidationResult {
  if (!Number.isInteger(availableStock) || availableStock <= 0) {
    return {
      valid: false,
      errorMessage: 'SKU hiện không còn tồn kho khả dụng tại kho đi.',
    };
  }

  const stringValue = String(rawValue).trim();
  if (!stringValue) {
    return {
      valid: false,
      errorMessage: 'Vui lòng nhập số lượng.',
    };
  }

  if (!/^\d+$/.test(stringValue)) {
    return {
      valid: false,
      errorMessage: 'Số lượng phải là số nguyên dương.',
    };
  }

  const parsed = Number(stringValue);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return {
      valid: false,
      errorMessage: 'Số lượng phải lớn hơn hoặc bằng 1.',
    };
  }

  if (parsed > availableStock) {
    return {
      valid: false,
      errorMessage: `Số lượng tối đa là ${availableStock} sản phẩm.`,
    };
  }

  return {
    valid: true,
    parsedQuantity: parsed,
  };
}

/**
 * Generates deterministic sequential transfer document codes: PC-0001, PC-0002, ...
 */
export function generateNextTransferCode(dataset: SharedDomainDataset): string {
  let maxNumber = 0;
  const existingCodes = new Set<string>();

  for (const doc of dataset.transferDocuments) {
    existingCodes.add(doc.documentCode.toUpperCase());
    const match = /^PC-(\d+)$/i.exec(doc.documentCode.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxNumber) {
        maxNumber = n;
      }
    }
  }

  let candidateNumber = maxNumber + 1;
  let candidateCode = `PC-${String(candidateNumber).padStart(4, '0')}`;
  while (existingCodes.has(candidateCode.toUpperCase())) {
    candidateNumber += 1;
    candidateCode = `PC-${String(candidateNumber).padStart(4, '0')}`;
  }
  return candidateCode;
}

export function createWorkingDraftFromSetup(
  sourceWarehouseId: string,
  destinationWarehouseId: string,
  goodsType: TransferGoodsType,
  actor: PermissionCheckInputActor = DEFAULT_P1_ACTOR,
  options?: { transferOrigin?: TransferOrigin }
): TransferWorkingDraft {
  const actorId = actor.actorId ?? actor.id ?? DEFAULT_P1_ACTOR.id;
  const actorName = actor.actorName ?? actor.name ?? DEFAULT_P1_ACTOR.name;
  return {
    workingOperationId: generateWorkingOperationId(),
    documentId: null,
    documentCode: null,
    transferOrigin: options?.transferOrigin ?? 'USER_CREATED',
    sourceWarehouseId,
    destinationWarehouseId,
    goodsType,
    status: TransferStatus.DRAFT,
    createdById: actorId,
    createdByName: actorName,
    createdAt: null,
    updatedAt: null,
    outboundCompletedAt: null,
    receivedByName: null,
    receivedAt: null,
    recordedEpcs: [],
    nonRfidLines: [],
    isDirty: false,
  };
}

/**
 * Opens an existing DRAFT transfer document into an editable working draft,
 * preserving its stable operation identity and live-revalidating recorded EPCs.
 */
export function createWorkingDraftFromDocument(
  doc: TransferDocument,
  dataset: SharedDomainDataset
): TransferWorkingDraft {
  assertEditableTransfer(doc);

  const origin = doc.transferOrigin ?? 'USER_CREATED';
  const flatEpcs = flattenRfidLines(doc.rfidLines);
  const revalidatedEpcs =
    doc.goodsType === TransferGoodsType.RFID
      ? revalidateRecordedEpcs(
          dataset,
          flatEpcs,
          doc.sourceWarehouseId,
          doc.id,
          origin
        )
      : [];

  return {
    workingOperationId: doc.operationId ?? doc.id,
    documentId: doc.id,
    documentCode: doc.documentCode,
    transferOrigin: origin,
    returnTransferEpcs: doc.returnTransferEpcs?.map((r) => ({ ...r })),
    sourceWarehouseId: doc.sourceWarehouseId,
    destinationWarehouseId: doc.destinationWarehouseId,
    goodsType: doc.goodsType,
    status: doc.status,
    createdById: doc.createdById,
    createdByName: doc.createdByName,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    outboundCompletedAt: doc.outboundCompletedAt,
    receivedByName: doc.receivedByName,
    receivedAt: doc.receivedAt,
    recordedEpcs: revalidatedEpcs,
    nonRfidLines: doc.nonRfidLines.map((line) => ({ ...line })),
    isDirty: false,
  };
}

/**
 * Durable `Ghi nhận` Auto-Fix transaction boundary for P1 Outbound Transfer (`APP-M1-F3`, `FINAL-F01`):
 * - Immediately commits operational Auto-Fixes (`ACTIVE_WRONG_WAREHOUSE`, `FOUND_LOST_*`) when operator taps `Ghi nhận`.
 * - Enforces `{ requireDurablePersistence: true }` so storage failures never mutate live EPCs or inventory.
 * - Preserves `TransferDocument` draft/completion boundary (does not dispatch the P1 transfer yet).
 */
export function commitP1ScanRecordAutoFix(
  repository: MockDomainRepository,
  params: {
    workingOperationId: string;
    sourceWarehouseId: string;
    currentDocumentId?: string | null;
    currentDocumentCode?: string | null;
    transferOrigin?: TransferOrigin;
    existingRecordedEpcs: RecordedEpc[];
    incomingEpcs: RecordedEpc[];
    actor?: PermissionCheckInputActor;
  }
): P1RecordScanAutoFixResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.CREATE_TRANSFER,
    params.sourceWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
      mergedRecordedEpcs: params.existingRecordedEpcs,
      autoFixedCount: 0,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể ghi nhận phiên quét.',
      mergedRecordedEpcs: params.existingRecordedEpcs,
      autoFixedCount: 0,
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const origin = params.transferOrigin ?? 'USER_CREATED';
  const preSnapshot = repository.getSnapshot();
  const autoFixCandidates: string[] = [];
  const seenCandidateCodes = new Set<string>();

  if (origin !== 'RETURN_TRANSFER') {
    for (const incoming of params.incomingEpcs) {
      const code = incoming.epcCode.trim().toUpperCase();
      if (!code || seenCandidateCodes.has(code)) continue;
      seenCandidateCodes.add(code);
      const liveCheck = classifyEpcForP1(
        preSnapshot,
        code,
        params.sourceWarehouseId,
        incoming.recordedAt,
        params.currentDocumentId,
        origin
      );
      if (
        liveCheck.validationOutcome ===
          P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION ||
        liveCheck.validationOutcome ===
          P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
      ) {
        autoFixCandidates.push(code);
      }
    }
  }

  let autoFixedCount = 0;
  const autoFixedCodes = new Set<string>();

  if (autoFixCandidates.length > 0) {
    const nowIso = new Date().toISOString();
    let failureMsg: string | undefined;
    const tx = repository.commitDomainUpdateWithResult(
      (working) => {
        let count = 0;
        for (const code of autoFixCandidates) {
          const fixRes = applyAutoFixItemInPlace(working, {
            operationScopeKey: `P1-REC-${params.workingOperationId}`,
            moduleId: 'P1',
            activeWarehouseId: params.sourceWarehouseId,
            epcCode: code,
            relatedDocumentId: params.currentDocumentId ?? null,
            relatedDocumentCode: params.currentDocumentCode ?? null,
            actorId: perm.resolvedActorId,
            actorName: perm.resolvedActorName,
            actorRole: perm.resolvedRole,
            nowIso,
          });
          if (!fixRes.ok) {
            failureMsg = fixRes.message;
            throw new Error(fixRes.message);
          }
          if (!fixRes.alreadyApplied) {
            count += 1;
          }
          autoFixedCodes.add(code);
        }
        autoFixedCount = count;
        return working;
      },
      { requireDurablePersistence: true }
    );

    if (!tx.committed) {
      const isPersistenceFailure = tx.rejectionCode === 'PERSISTENCE_FAILED';
      return {
        success: false,
        errorCode: isPersistenceFailure
          ? 'PERSISTENCE_FAILED'
          : 'TRANSACTION_FAILED',
        errorMessage: isPersistenceFailure
          ? 'Không thể lưu bền vững kết quả tự động điều chỉnh EPC khi ghi nhận. Vui lòng thử lại.'
          : failureMsg ??
            tx.updaterError ??
            'Không thể thực hiện tự động điều chỉnh EPC khi ghi nhận.',
        mergedRecordedEpcs: params.existingRecordedEpcs,
        autoFixedCount: 0,
        persistenceOutcome: tx.persistenceOutcome,
      };
    }
  }

  const postSnapshot = repository.getSnapshot();
  const merged = revalidateRecordedEpcs(
    postSnapshot,
    [...params.existingRecordedEpcs, ...params.incomingEpcs],
    params.sourceWarehouseId,
    params.currentDocumentId,
    origin
  ).map((item) =>
    autoFixedCodes.has(item.epcCode.trim().toUpperCase())
      ? { ...item, autoFixCommittedAtRecord: true }
      : item
  );

  return {
    success: true,
    mergedRecordedEpcs: merged,
    autoFixedCount,
    persistenceOutcome: repository.getDiagnostics().persistenceOutcome,
  };
}

/**
 * Detects material differences between the recorded EPC classification at scan/load time
 * and live repository state right before outbound completion (P1-F07).
 */
export function detectMaterialEpcChanges(
  recordedEpcs: RecordedEpc[],
  revalidatedEpcs: RecordedEpc[]
): MaterialEpcChange[] {
  const revalidatedByCode = new Map<string, RecordedEpc>();
  for (const fresh of revalidatedEpcs) {
    revalidatedByCode.set(fresh.epcCode.trim().toUpperCase(), fresh);
  }

  const changes: MaterialEpcChange[] = [];
  for (const recorded of recordedEpcs) {
    const fresh = revalidatedByCode.get(recorded.epcCode.trim().toUpperCase());
    if (!fresh) continue;

    // When Ghi nhận already committed Auto-Fix, recorded is already VALID_STANDARD with autoFixCommittedAtRecord=true
    const outcomeChanged =
      recorded.validationOutcome !== fresh.validationOutcome;
    const intentChanged =
      recorded.pendingCorrectionIntent !== fresh.pendingCorrectionIntent;
    const wrongWarehouseSourceChanged =
      fresh.pendingCorrectionIntent ===
        PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE &&
      recorded.observedWarehouseId !== fresh.observedWarehouseId;
    const skuChanged = recorded.skuId !== fresh.skuId;

    if (
      outcomeChanged ||
      intentChanged ||
      wrongWarehouseSourceChanged ||
      skuChanged
    ) {
      let reason = `EPC ${fresh.epcCode} đã thay đổi phân loại trước khi hoàn thành.`;
      if (!isValidP1Outcome(fresh.validationOutcome)) {
        reason = `EPC ${fresh.epcCode} không còn hợp lệ trước khi hoàn thành (${fresh.validationReason}).`;
      } else if (skuChanged) {
        reason = `EPC ${fresh.epcCode} đã thay đổi SKU liên kết (${recorded.skuCode} → ${fresh.skuCode}).`;
      } else if (wrongWarehouseSourceChanged) {
        reason = `EPC ${fresh.epcCode} thay đổi kho gốc sai kho (${recorded.observedWarehouseId ?? 'không xác định'} → ${fresh.observedWarehouseId ?? 'không xác định'}).`;
      } else if (
        fresh.pendingCorrectionIntent ===
        PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE
      ) {
        reason = `EPC ${fresh.epcCode} chuyển sang trạng thái Mất (cần xác nhận lại cơ chế Đã tìm thấy).`;
      } else if (
        fresh.pendingCorrectionIntent ===
        PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
      ) {
        reason = `EPC ${fresh.epcCode} chuyển sang trạng thái Auto-fix sai kho (${fresh.validationReason}).`;
      }

      changes.push({
        epcCode: fresh.epcCode,
        previousOutcome: recorded.validationOutcome,
        currentOutcome: fresh.validationOutcome,
        previousCorrectionIntent: recorded.pendingCorrectionIntent,
        currentCorrectionIntent: fresh.pendingCorrectionIntent,
        previousObservedWarehouseId: recorded.observedWarehouseId,
        currentObservedWarehouseId: fresh.observedWarehouseId,
        previousSkuId: recorded.skuId,
        currentSkuId: fresh.skuId,
        reason,
      });
    }
  }

  return changes;
}

interface ExistingTargetLookupResult {
  valid: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
  existingIndex: number;
  existingDoc: TransferDocument | null;
}

function resolveTargetDocument(
  dataset: SharedDomainDataset,
  workingDraft: TransferWorkingDraft,
  mode: 'SAVE_DRAFT' | 'COMPLETE_OUTBOUND'
): ExistingTargetLookupResult {
  if (workingDraft.documentId !== null && workingDraft.documentId !== undefined) {
    const targetId =
      typeof workingDraft.documentId === 'string'
        ? workingDraft.documentId.trim()
        : '';
    if (!targetId) {
      return {
        valid: false,
        errorCode: 'EXISTING_DRAFT_NOT_FOUND',
        errorMessage: 'Mã định danh phiếu tạm không hợp lệ.',
        existingIndex: -1,
        existingDoc: null,
      };
    }

    const idx = dataset.transferDocuments.findIndex((d) => d.id === targetId);
    if (idx < 0) {
      return {
        valid: false,
        errorCode: 'EXISTING_DRAFT_NOT_FOUND',
        errorMessage: `Không tìm thấy phiếu tạm "${targetId}" để cập nhật.`,
        existingIndex: -1,
        existingDoc: null,
      };
    }

    const rawDoc = dataset.transferDocuments[idx];
    if (!isTransferDocument(rawDoc)) {
      return {
        valid: false,
        errorCode: 'EXISTING_DRAFT_NOT_FOUND',
        errorMessage: `Chứng từ "${targetId}" không phải phiếu chuyển hàng hợp lệ.`,
        existingIndex: -1,
        existingDoc: null,
      };
    }

    if (rawDoc.status !== TransferStatus.DRAFT) {
      const statusLabel =
        rawDoc.status === TransferStatus.COMPLETED ? 'Hoàn thành' : 'Đang đi';
      return {
        valid: false,
        errorCode:
          mode === 'COMPLETE_OUTBOUND'
            ? 'TRANSFER_ALREADY_DISPATCHED'
            : 'READ_ONLY_TRANSFER_MUTATION_NOT_ALLOWED',
        errorMessage:
          mode === 'COMPLETE_OUTBOUND'
            ? rawDoc.status === TransferStatus.COMPLETED
              ? 'Phiếu chuyển này đã hoàn thành nhận hàng và không thể xuất lại.'
              : 'Phiếu chuyển này đã hoàn thành và đang vận chuyển.'
            : `Phiếu chuyển đang ở trạng thái ${statusLabel} (Read-only) và không thể lưu thay đổi.`,
        existingIndex: idx,
        existingDoc: rawDoc,
      };
    }

    if (rawDoc.sourceWarehouseId !== workingDraft.sourceWarehouseId) {
      return {
        valid: false,
        errorCode: 'EXISTING_DRAFT_WAREHOUSE_MISMATCH',
        errorMessage:
          'Kho đi của phiếu tạm không khớp với ngữ cảnh kho đang thao tác.',
        existingIndex: idx,
        existingDoc: rawDoc,
      };
    }

    if (rawDoc.goodsType !== workingDraft.goodsType) {
      return {
        valid: false,
        errorCode: 'INVALID_GOODS_TYPE',
        errorMessage:
          'Không thể thay đổi loại hàng hóa của phiếu tạm đã tồn tại.',
        existingIndex: idx,
        existingDoc: rawDoc,
      };
    }

    return {
      valid: true,
      existingIndex: idx,
      existingDoc: rawDoc,
    };
  }

  const opId =
    typeof workingDraft.workingOperationId === 'string'
      ? workingDraft.workingOperationId.trim()
      : '';
  if (opId) {
    const opIdx = dataset.transferDocuments.findIndex(
      (doc) => isTransferDocument(doc) && doc.operationId === opId
    );
    if (opIdx >= 0) {
      const matched = dataset.transferDocuments[opIdx] as TransferDocument;
      if (matched.status !== TransferStatus.DRAFT) {
        return {
          valid: false,
          errorCode:
            mode === 'COMPLETE_OUTBOUND'
              ? 'TRANSFER_ALREADY_DISPATCHED'
              : 'READ_ONLY_TRANSFER_MUTATION_NOT_ALLOWED',
          errorMessage: `Thao tác chuyển hàng này đã được hoàn thành (${matched.documentCode}).`,
          existingIndex: opIdx,
          existingDoc: matched,
        };
      }
      if (matched.sourceWarehouseId !== workingDraft.sourceWarehouseId) {
        return {
          valid: false,
          errorCode: 'EXISTING_DRAFT_WAREHOUSE_MISMATCH',
          errorMessage:
            'Kho đi không khớp với phiếu đã khởi tạo cùng thao tác.',
          existingIndex: opIdx,
          existingDoc: matched,
        };
      }
      return {
        valid: true,
        existingIndex: opIdx,
        existingDoc: matched,
      };
    }
  }

  return {
    valid: true,
    existingIndex: -1,
    existingDoc: null,
  };
}

interface StructureCheckResult {
  valid: boolean;
  errorCode?: TransferErrorCode;
  errorMessage?: string;
}

function validateWorkingDraftStructure(
  dataset: SharedDomainDataset,
  workingDraft: TransferWorkingDraft,
  requireLiveStockForNonRfid: boolean
): StructureCheckResult {
  if (!workingDraft || typeof workingDraft !== 'object') {
    return {
      valid: false,
      errorCode: 'INVALID_DRAFT_STRUCTURE',
      errorMessage: 'Dữ liệu phiếu chuyển không hợp lệ.',
    };
  }

  if (!isValidTransferGoodsType(workingDraft.goodsType)) {
    return {
      valid: false,
      errorCode: 'INVALID_GOODS_TYPE',
      errorMessage: 'Loại hàng hóa không hợp lệ (chỉ hỗ trợ RFID hoặc Thường).',
    };
  }

  if (
    !Array.isArray(workingDraft.recordedEpcs) ||
    !Array.isArray(workingDraft.nonRfidLines)
  ) {
    return {
      valid: false,
      errorCode: 'INVALID_DRAFT_STRUCTURE',
      errorMessage: 'Cấu trúc danh sách hàng hóa không hợp lệ.',
    };
  }

  const srcExists = dataset.warehouses.some(
    (w) => w.id === workingDraft.sourceWarehouseId
  );
  if (!srcExists) {
    return {
      valid: false,
      errorCode: 'INVALID_SOURCE_WAREHOUSE',
      errorMessage: 'Kho đi không tồn tại trong hệ thống.',
    };
  }

  const dstExists = dataset.warehouses.some(
    (w) => w.id === workingDraft.destinationWarehouseId
  );
  if (!dstExists) {
    return {
      valid: false,
      errorCode: 'INVALID_DESTINATION_WAREHOUSE',
      errorMessage: 'Kho đến không tồn tại trong hệ thống.',
    };
  }

  if (workingDraft.sourceWarehouseId === workingDraft.destinationWarehouseId) {
    return {
      valid: false,
      errorCode: 'SAME_SOURCE_AND_DESTINATION',
      errorMessage: 'Kho đến phải khác Kho đi.',
    };
  }

  const origin = workingDraft.transferOrigin ?? 'USER_CREATED';

  if (workingDraft.goodsType === TransferGoodsType.RFID) {
    if (workingDraft.nonRfidLines.length > 0) {
      return {
        valid: false,
        errorCode: 'INVALID_MIXED_BRANCH_PAYLOAD',
        errorMessage:
          'Phiếu chuyển loại RFID không được chứa dòng hàng Thường (Non-RFID).',
      };
    }

    if (workingDraft.recordedEpcs.length === 0) {
      return {
        valid: false,
        errorCode: 'NO_VALID_ITEMS',
        errorMessage: 'Vui lòng thêm ít nhất 1 hàng hóa.',
      };
    }

    for (const item of workingDraft.recordedEpcs) {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.epcCode !== 'string' ||
        item.epcCode.trim().length === 0
      ) {
        return {
          valid: false,
          errorCode: 'INVALID_DRAFT_STRUCTURE',
          errorMessage: 'Dữ liệu EPC ghi nhận bị thiếu hoặc sai cấu trúc.',
        };
      }
    }

    return { valid: true };
  }

  if (workingDraft.recordedEpcs.length > 0) {
    return {
      valid: false,
      errorCode: 'INVALID_MIXED_BRANCH_PAYLOAD',
      errorMessage:
        'Phiếu chuyển loại Thường không được chứa dữ liệu quét EPC RFID.',
    };
  }

  if (workingDraft.nonRfidLines.length === 0) {
    return {
      valid: false,
      errorCode: 'NO_VALID_ITEMS',
      errorMessage: 'Vui lòng thêm ít nhất 1 hàng hóa.',
    };
  }

  const seenSkuIds = new Set<string>();
  const requiredInvType =
    origin === 'RETURN_TRANSFER'
      ? resolveSourceReturnInventoryType(dataset, workingDraft.sourceWarehouseId)
      : undefined;

  for (const line of workingDraft.nonRfidLines) {
    if (
      !line ||
      typeof line !== 'object' ||
      typeof line.skuId !== 'string' ||
      line.skuId.trim().length === 0 ||
      typeof line.skuCode !== 'string' ||
      line.skuCode.trim().length === 0 ||
      typeof line.skuName !== 'string' ||
      line.skuName.trim().length === 0
    ) {
      return {
        valid: false,
        errorCode: 'INVALID_DRAFT_STRUCTURE',
        errorMessage: 'Dòng sản phẩm Non-RFID bị thiếu thông tin bắt buộc.',
      };
    }

    if (seenSkuIds.has(line.skuId)) {
      return {
        valid: false,
        errorCode: 'DUPLICATE_NON_RFID_SKU',
        errorMessage: `SKU ${line.skuCode} bị trùng lặp trong phiếu chuyển.`,
      };
    }
    seenSkuIds.add(line.skuId);

    const sku = dataset.skus.find((s) => s.id === line.skuId);
    if (
      !sku ||
      sku.trackingMode !== TrackingMode.NON_RFID ||
      !isSkuOperationalForTransactions(sku)
    ) {
      return {
        valid: false,
        errorCode: 'INVALID_NON_RFID_SKU',
        errorMessage: !sku || sku.trackingMode !== TrackingMode.NON_RFID
          ? `SKU ${line.skuCode} không thuộc danh mục hàng Thường (Non-RFID).`
          : `SKU ${line.skuCode} đã ngừng hoạt động (Deactivated).`,
      };
    }

    if (
      typeof line.requestedQuantity !== 'number' ||
      !Number.isFinite(line.requestedQuantity) ||
      !Number.isSafeInteger(line.requestedQuantity) ||
      line.requestedQuantity < 1
    ) {
      return {
        valid: false,
        errorCode: 'INVALID_NON_RFID_QUANTITY',
        errorMessage: `${line.skuCode}: Số lượng phải là số nguyên dương hợp lệ.`,
      };
    }

    if (requireLiveStockForNonRfid) {
      const available = getAvailableStockForSku(
        dataset,
        workingDraft.sourceWarehouseId,
        line.skuId,
        requiredInvType ? { inventoryType: requiredInvType } : undefined
      );
      if (line.requestedQuantity > available) {
        return {
          valid: false,
          errorCode: 'INSUFFICIENT_INVENTORY',
          errorMessage: `${line.skuCode}: Số lượng tối đa là ${available} sản phẩm.`,
        };
      }
    }
  }

  return { valid: true };
}

function validateEligibilityAgainstDataset(
  dataset: SharedDomainDataset,
  workingDraft: TransferWorkingDraft,
  hasPendingScanAttempt = false
): CompletionEligibilityResult {
  if (hasPendingScanAttempt) {
    return {
      eligible: false,
      errorCode: 'PENDING_SCAN_ATTEMPT_ACTIVE',
      errorMessage:
        'Vui lòng ghi nhận hoặc hủy phiên quét đang mở trước khi hoàn thành.',
    };
  }

  const structureCheck = validateWorkingDraftStructure(
    dataset,
    workingDraft,
    true
  );
  if (!structureCheck.valid) {
    return {
      eligible: false,
      errorCode: structureCheck.errorCode,
      errorMessage: structureCheck.errorMessage,
    };
  }

  const targetLookup = resolveTargetDocument(
    dataset,
    workingDraft,
    'COMPLETE_OUTBOUND'
  );
  if (!targetLookup.valid) {
    return {
      eligible: false,
      errorCode: targetLookup.errorCode,
      errorMessage: targetLookup.errorMessage,
    };
  }

  const origin = workingDraft.transferOrigin ?? 'USER_CREATED';

  if (workingDraft.goodsType === TransferGoodsType.RFID) {
    const revalidated = revalidateRecordedEpcs(
      dataset,
      workingDraft.recordedEpcs,
      workingDraft.sourceWarehouseId,
      targetLookup.existingDoc?.id ?? workingDraft.documentId,
      origin
    );
    const grouped = groupRecordedEpcsBySku(revalidated);

    if (revalidated.length === 0) {
      return {
        eligible: false,
        errorCode: 'NO_VALID_ITEMS',
        errorMessage: 'Vui lòng thêm ít nhất 1 hàng hóa.',
        revalidatedEpcs: revalidated,
      };
    }

    const materialChanges = detectMaterialEpcChanges(
      workingDraft.recordedEpcs,
      revalidated
    );
    if (materialChanges.length > 0) {
      return {
        eligible: false,
        errorCode: 'STALE_EPC_VALIDATION_REQUIRES_REVIEW',
        errorMessage: `Trạng thái của ${materialChanges.length} EPC đã thay đổi trước khi xuất kho (${materialChanges[0].reason}). Dữ liệu đã được làm mới — vui lòng kiểm tra lại và xác nhận hoàn thành.`,
        revalidatedEpcs: revalidated,
        materialChanges,
      };
    }

    if (grouped.totalInvalidEpcCount > 0) {
      return {
        eligible: false,
        errorCode: 'HAS_INVALID_EPCS',
        errorMessage: 'Vui lòng xử lý EPC không hợp lệ để hoàn thành.',
        revalidatedEpcs: revalidated,
      };
    }

    if (grouped.totalValidEpcCount === 0) {
      return {
        eligible: false,
        errorCode: 'NO_VALID_ITEMS',
        errorMessage: 'Vui lòng thêm ít nhất 1 EPC hợp lệ.',
        revalidatedEpcs: revalidated,
      };
    }

    if (origin === 'RETURN_TRANSFER') {
      const returnInvType = resolveSourceReturnInventoryType(
        dataset,
        workingDraft.sourceWarehouseId
      );
      const requiredReturnDeductions = new Map<string, number>();
      for (const epc of revalidated) {
        if (!isValidP1Outcome(epc.validationOutcome) || !epc.skuId) {
          return {
            eligible: false,
            errorCode: 'HAS_INVALID_EPCS',
            errorMessage:
              'Tồn tại EPC không hợp lệ khi kiểm tra trước hoàn thành.',
            revalidatedEpcs: revalidated,
          };
        }
        requiredReturnDeductions.set(
          epc.skuId,
          (requiredReturnDeductions.get(epc.skuId) ?? 0) + 1
        );
      }

      for (const [skuId, count] of requiredReturnDeductions.entries()) {
        const available = getAvailableStockForSku(
          dataset,
          workingDraft.sourceWarehouseId,
          skuId,
          { inventoryType: returnInvType }
        );
        if (available < count) {
          return {
            eligible: false,
            errorCode: 'INSUFFICIENT_INVENTORY',
            errorMessage: `Tồn kho tạm hàng hoàn (${returnInvType}) không đủ cho SKU ${skuId} tại ${workingDraft.sourceWarehouseId} (cần ${count}, còn ${available}).`,
            revalidatedEpcs: revalidated,
          };
        }
      }

      return {
        eligible: true,
        revalidatedEpcs: revalidated,
      };
    }

    const requiredDeductions = new Map<
      string,
      { warehouseId: string; skuId: string; count: number }
    >();
    for (const epc of revalidated) {
      if (!isValidP1Outcome(epc.validationOutcome) || !epc.skuId) {
        return {
          eligible: false,
          errorCode: 'HAS_INVALID_EPCS',
          errorMessage:
            'Tồn tại EPC không hợp lệ khi kiểm tra trước hoàn thành.',
          revalidatedEpcs: revalidated,
        };
      }

      if (epc.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD) {
        const key = `${workingDraft.sourceWarehouseId}::${epc.skuId}`;
        const existing = requiredDeductions.get(key) ?? {
          warehouseId: workingDraft.sourceWarehouseId,
          skuId: epc.skuId,
          count: 0,
        };
        existing.count += 1;
        requiredDeductions.set(key, existing);
      } else if (
        epc.validationOutcome ===
        P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
      ) {
        if (!epc.observedWarehouseId) {
          return {
            eligible: false,
            errorCode: 'INSUFFICIENT_INVENTORY',
            errorMessage: `Không xác định được kho gốc của EPC ${epc.epcCode}.`,
            revalidatedEpcs: revalidated,
          };
        }
        const key = `${epc.observedWarehouseId}::${epc.skuId}`;
        const existing = requiredDeductions.get(key) ?? {
          warehouseId: epc.observedWarehouseId,
          skuId: epc.skuId,
          count: 0,
        };
        existing.count += 1;
        requiredDeductions.set(key, existing);
      }
    }

    for (const req of requiredDeductions.values()) {
      const available = getAvailableStockForSku(
        dataset,
        req.warehouseId,
        req.skuId
      );
      if (available < req.count) {
        return {
          eligible: false,
          errorCode: 'INSUFFICIENT_INVENTORY',
          errorMessage: `Tồn kho không đủ cho SKU ${req.skuId} tại ${req.warehouseId} (cần ${req.count}, còn ${available}).`,
          revalidatedEpcs: revalidated,
        };
      }
    }

    return {
      eligible: true,
      revalidatedEpcs: revalidated,
    };
  }

  return { eligible: true };
}

export function evaluateCompletionEligibility(
  repository: MockDomainRepository,
  workingDraft: TransferWorkingDraft,
  options?: { hasPendingScanAttempt?: boolean }
): CompletionEligibilityResult {
  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      eligible: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Kho lưu trữ đang được bảo vệ chờ khôi phục dữ liệu; không thể hoàn thành phiếu.',
    };
  }

  const snapshot = repository.getSnapshot();
  return validateEligibilityAgainstDataset(
    snapshot,
    workingDraft,
    options?.hasPendingScanAttempt ?? false
  );
}

/**
 * Saves or updates a DRAFT transfer document inside a single durable repository transaction (`FINAL-F01`).
 */
export function saveTransferDraft(
  repository: MockDomainRepository,
  workingDraft: TransferWorkingDraft,
  actor: PermissionCheckInputActor = DEFAULT_P1_ACTOR
): TransferMutationResult {
  const perm = checkActorPermission(
    actor,
    AppCapability.CREATE_TRANSFER,
    workingDraft?.sourceWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể lưu tạm vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  let savedDoc: TransferDocument | undefined;
  let failureCode: TransferErrorCode | undefined;
  let failureMessage: string | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const structureCheck = validateWorkingDraftStructure(
        dataset,
        workingDraft,
        false
      );
      if (!structureCheck.valid) {
        failureCode = structureCheck.errorCode ?? 'INVALID_DRAFT_STRUCTURE';
        failureMessage =
          structureCheck.errorMessage ?? 'Dữ liệu phiếu tạm không hợp lệ.';
        throw new Error(failureMessage);
      }

      const targetLookup = resolveTargetDocument(
        dataset,
        workingDraft,
        'SAVE_DRAFT'
      );
      if (!targetLookup.valid) {
        failureCode = targetLookup.errorCode ?? 'TRANSACTION_FAILED';
        failureMessage =
          targetLookup.errorMessage ?? 'Không thể xác định phiếu tạm cần lưu.';
        throw new Error(failureMessage);
      }

      const now = new Date().toISOString();
      const existingDoc = targetLookup.existingDoc;
      const existingIndex = targetLookup.existingIndex;
      const origin =
        existingDoc?.transferOrigin ??
        workingDraft.transferOrigin ??
        'USER_CREATED';

      const docCode =
        existingDoc?.documentCode ??
        workingDraft.documentCode ??
        generateNextTransferCode(dataset);
      const docId = existingDoc?.id ?? `TRF-${docCode}`;
      const createdAt = existingDoc?.createdAt ?? workingDraft.createdAt ?? now;
      const operationId =
        existingDoc?.operationId ??
        (workingDraft.workingOperationId?.trim() || docId);

      const revalidatedEpcs =
        workingDraft.goodsType === TransferGoodsType.RFID
          ? revalidateRecordedEpcs(
              dataset,
              workingDraft.recordedEpcs,
              workingDraft.sourceWarehouseId,
              docId,
              origin
            )
          : [];

      const rfidLines =
        workingDraft.goodsType === TransferGoodsType.RFID
          ? buildRfidLinesFromRecordedEpcs(revalidatedEpcs)
          : [];

      const nonRfidLines =
        workingDraft.goodsType === TransferGoodsType.NON_RFID
          ? workingDraft.nonRfidLines.map((line) => {
              const sku = dataset.skus.find((s) => s.id === line.skuId);
              return {
                ...line,
                skuCode: sku?.code ?? line.skuCode,
                skuName: sku?.name ?? line.skuName,
                unitValueSnapshot: sku?.unitValue ?? line.unitValueSnapshot ?? 0,
              };
            })
          : [];

      const totals = computeTransferTotals(
        {
          goodsType: workingDraft.goodsType,
          rfidLines,
          nonRfidLines,
        },
        dataset.skus
      );

      const nextDoc: TransferDocument = {
        id: docId,
        operationId,
        transferOrigin: origin,
        ...(workingDraft.returnTransferEpcs
          ? {
              returnTransferEpcs: workingDraft.returnTransferEpcs.map((r) => ({
                ...r,
              })),
            }
          : {}),
        documentCode: docCode,
        documentType: 'TRANSFER',
        warehouseId: workingDraft.sourceWarehouseId,
        sourceWarehouseId: workingDraft.sourceWarehouseId,
        destinationWarehouseId: workingDraft.destinationWarehouseId,
        goodsType: workingDraft.goodsType,
        status: TransferStatus.DRAFT,
        createdById: existingDoc
          ? existingDoc.createdById
          : workingDraft.createdById || perm.resolvedActorId,
        createdByName: existingDoc
          ? existingDoc.createdByName
          : workingDraft.createdByName || perm.resolvedActorName,
        createdAt,
        updatedAt: now,
        outboundCompletedAt: null,
        receivedById: null,
        receivedByName: null,
        receivedAt: null,
        rfidLines,
        nonRfidLines,
        totalValue: totals.totalValue,
        dispatchReference: null,
        handoff: null,
      };

      if (existingIndex >= 0) {
        dataset.transferDocuments[existingIndex] = nextDoc;
      } else {
        dataset.transferDocuments.push(nextDoc);
      }

      appendAuditEvent(dataset, {
        eventType: existingDoc ? 'TRANSFER_DRAFT_UPDATED' : 'TRANSFER_DRAFT_CREATED',
        moduleId: 'P1',
        warehouseId: workingDraft.sourceWarehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'TRANSFER_DOCUMENT',
        entityId: docId,
        documentCode: docCode,
        summary: `Lưu tạm phiếu chuyển ${docCode} (${workingDraft.sourceWarehouseId} → ${workingDraft.destinationWarehouseId}).`,
        occurredAt: now,
      });

      savedDoc = nextDoc;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !savedDoc) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững phiếu chuyển tạm vào bộ nhớ thiết bị. Vui lòng thử lại.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể lưu tạm phiếu chuyển hàng.',
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: savedDoc,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}

/**
 * Atomically completes an outbound transfer (RFID or NON_RFID) in a single durable
 * repository transaction (`FINAL-F01`).
 */
export function completeTransferOutbound(
  repository: MockDomainRepository,
  workingDraft: TransferWorkingDraft,
  actor: PermissionCheckInputActor = DEFAULT_P1_ACTOR,
  options?: { hasPendingScanAttempt?: boolean }
): TransferMutationResult {
  const perm = checkActorPermission(
    actor,
    AppCapability.CREATE_TRANSFER,
    workingDraft?.sourceWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể hoàn thành phiếu vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  let completedDoc: TransferDocument | undefined;
  let alreadyDispatchedDoc: TransferDocument | undefined;
  let failureCode: TransferErrorCode | undefined;
  let failureMessage: string | undefined;
  let refreshedEpcs: RecordedEpc[] | undefined;
  let materialChanges: MaterialEpcChange[] | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const targetLookup = resolveTargetDocument(
        dataset,
        workingDraft,
        'COMPLETE_OUTBOUND'
      );
      if (!targetLookup.valid) {
        failureCode = targetLookup.errorCode ?? 'TRANSACTION_FAILED';
        failureMessage =
          targetLookup.errorMessage ?? 'Phiếu chuyển không hợp lệ để hoàn thành.';
        if (
          targetLookup.errorCode === 'TRANSFER_ALREADY_DISPATCHED' &&
          targetLookup.existingDoc
        ) {
          alreadyDispatchedDoc = targetLookup.existingDoc;
        }
        throw new Error(failureMessage);
      }

      const eligibility = validateEligibilityAgainstDataset(
        dataset,
        workingDraft,
        options?.hasPendingScanAttempt ?? false
      );
      if (!eligibility.eligible) {
        failureCode = eligibility.errorCode ?? 'TRANSACTION_FAILED';
        failureMessage =
          eligibility.errorMessage ?? 'Phiếu chuyển chưa đủ điều kiện hoàn thành.';
        refreshedEpcs = eligibility.revalidatedEpcs;
        materialChanges = eligibility.materialChanges;
        throw new Error(failureMessage);
      }

      const now = new Date().toISOString();
      const existingIndex = targetLookup.existingIndex;
      const existingDoc = targetLookup.existingDoc;
      const origin =
        existingDoc?.transferOrigin ??
        workingDraft.transferOrigin ??
        'USER_CREATED';
      const skuMap = buildSkuLookupMap(dataset.skus);

      const docCode =
        existingDoc?.documentCode ??
        workingDraft.documentCode ??
        generateNextTransferCode(dataset);
      const docId = existingDoc?.id ?? `TRF-${docCode}`;
      const createdAt = existingDoc?.createdAt ?? workingDraft.createdAt ?? now;
      const operationId =
        existingDoc?.operationId ??
        (workingDraft.workingOperationId?.trim() || docId);

      const dispatchedEpcs: DispatchedEpcHandoffItem[] = [];
      const dispatchedNonRfidLines: DispatchedNonRfidHandoffItem[] = [];
      const returnProvenanceList = [
        ...(existingDoc?.returnTransferEpcs ??
          workingDraft.returnTransferEpcs ??
          []),
      ];
      let finalRfidLines = [] as TransferDocument['rfidLines'];
      let finalNonRfidLines = [] as TransferDocument['nonRfidLines'];

      if (workingDraft.goodsType === TransferGoodsType.RFID) {
        const revalidated = eligibility.revalidatedEpcs ?? [];

        for (const recorded of revalidated) {
          let epcEntity = dataset.epcs.find(
            (e) =>
              (recorded.epcId && e.id === recorded.epcId) ||
              e.epcCode.toUpperCase() === recorded.epcCode.toUpperCase()
          );
          if (!epcEntity || !recorded.skuId) {
            failureCode = 'EPC_NOT_FOUND_AT_COMMIT';
            failureMessage = `Không tìm thấy EPC ${recorded.epcCode} khi hoàn thành phiếu.`;
            throw new Error(failureMessage);
          }

          const originalObservedWarehouseId = epcEntity.warehouseId;

          if (origin === 'RETURN_TRANSFER') {
            // Customer-return RFID transfer: keep return provenance and deduct TEMP_BRANCH / TEMP_CENTRAL (never ACTIVE_RFID)
            if (
              !returnProvenanceList.some((p) => p.epcId === epcEntity!.id)
            ) {
              returnProvenanceList.push({
                epcId: epcEntity.id,
                epcCode: epcEntity.epcCode,
                skuId: recorded.skuId,
              });
            }
            const returnInvType = resolveSourceReturnInventoryType(
              dataset,
              workingDraft.sourceWarehouseId
            );
            const returnDeductRes = deductInventoryBucketStrict(
              dataset.inventoryRecords,
              {
                warehouseId: workingDraft.sourceWarehouseId,
                skuId: recorded.skuId,
                inventoryType: returnInvType,
                delta: 1,
                locationId: epcEntity.locationId ?? null,
                allowWarehouseLevelFallback: true,
              },
              skuMap
            );
            if (!returnDeductRes.ok) {
              failureCode = 'INSUFFICIENT_INVENTORY';
              failureMessage = `Tồn kho tạm hàng hoàn (${returnInvType}) không đủ tại ${workingDraft.sourceWarehouseId} cho SKU ${recorded.skuCode}.`;
              throw new Error(failureMessage);
            }
            dataset.inventoryRecords = returnDeductRes.nextRecords;
          } else {
            // If direct service caller did not pre-commit Auto-Fix at Ghi nhận, execute shared Auto-Fix first inside this atomic transaction
            if (
              recorded.validationOutcome ===
                P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION ||
              recorded.validationOutcome ===
                P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
            ) {
              const fixRes = applyAutoFixItemInPlace(dataset, {
                operationScopeKey: `P1-CMP-${operationId}`,
                moduleId: 'P1',
                activeWarehouseId: workingDraft.sourceWarehouseId,
                epcCode: epcEntity.epcCode,
                relatedDocumentId: docId,
                relatedDocumentCode: docCode,
                actorId: perm.resolvedActorId,
                actorName: perm.resolvedActorName,
                actorRole: perm.resolvedRole,
                nowIso: now,
              });
              if (!fixRes.ok) {
                failureCode =
                  fixRes.errorCode === 'INSUFFICIENT_INVENTORY_BUCKET'
                    ? 'INSUFFICIENT_INVENTORY'
                    : 'TRANSACTION_FAILED';
                failureMessage = fixRes.message;
                throw new Error(failureMessage);
              }
              epcEntity = dataset.epcs.find((e) => e.id === epcEntity!.id)!;
            }

            // Now EPC is guaranteed ACTIVE in sourceWarehouseId -> deduct -1 ACTIVE_RFID from sourceWarehouseId
            const deductRes = deductInventoryBucketStrict(
              dataset.inventoryRecords,
              {
                warehouseId: workingDraft.sourceWarehouseId,
                skuId: recorded.skuId,
                inventoryType: InventoryType.ACTIVE_RFID,
                delta: 1,
                locationId: epcEntity.locationId ?? null,
                allowWarehouseLevelFallback: true,
              },
              skuMap
            );
            if (!deductRes.ok) {
              failureCode = 'INSUFFICIENT_INVENTORY';
              failureMessage = `Tồn kho không đủ tại ${workingDraft.sourceWarehouseId} cho SKU ${recorded.skuCode}.`;
              throw new Error(failureMessage);
            }
            dataset.inventoryRecords = deductRes.nextRecords;
          }

          epcEntity.lifecycleState = 'IN_TRANSIT';
          epcEntity.warehouseId = null;
          epcEntity.locationId = null;
          epcEntity.activeTransferId = docId;
          epcEntity.lastKnownSourceWarehouseId = workingDraft.sourceWarehouseId;
          epcEntity.intendedDestinationWarehouseId =
            workingDraft.destinationWarehouseId;

          dispatchedEpcs.push({
            epcId: epcEntity.id,
            epcCode: epcEntity.epcCode,
            skuId: recorded.skuId,
            skuCode: recorded.skuCode,
            skuName: recorded.skuName,
            correctionApplied: recorded.pendingCorrectionIntent,
            originalObservedWarehouseId,
          });
        }

        finalRfidLines = buildRfidLinesFromRecordedEpcs(revalidated);
      } else if (workingDraft.goodsType === TransferGoodsType.NON_RFID) {
        const deductType =
          origin === 'RETURN_TRANSFER'
            ? resolveSourceReturnInventoryType(
                dataset,
                workingDraft.sourceWarehouseId
              )
            : InventoryType.ACTIVE_NON_RFID;

        finalNonRfidLines = workingDraft.nonRfidLines.map((line) => {
          const sku = dataset.skus.find((s) => s.id === line.skuId);
          const stockBeforeDispatch = getAvailableStockForSku(
            dataset,
            workingDraft.sourceWarehouseId,
            line.skuId,
            origin === 'RETURN_TRANSFER'
              ? { inventoryType: deductType }
              : undefined
          );

          const deductRes = deductInventoryBucketStrict(
            dataset.inventoryRecords,
            {
              warehouseId: workingDraft.sourceWarehouseId,
              skuId: line.skuId,
              inventoryType: deductType,
              delta: line.requestedQuantity,
              allowWarehouseLevelFallback: true,
            },
            skuMap
          );
          if (!deductRes.ok) {
            failureCode = 'INSUFFICIENT_INVENTORY';
            failureMessage = `Tồn kho không đủ cho SKU ${line.skuCode} (cần ${line.requestedQuantity}, còn ${stockBeforeDispatch}).`;
            throw new Error(failureMessage);
          }
          dataset.inventoryRecords = deductRes.nextRecords;

          dispatchedNonRfidLines.push({
            skuId: line.skuId,
            skuCode: sku?.code ?? line.skuCode,
            skuName: sku?.name ?? line.skuName,
            dispatchedQuantity: line.requestedQuantity,
            receivedQuantity: 0,
            inventorySnapshotAtDispatch: stockBeforeDispatch,
          });

          return {
            ...line,
            skuCode: sku?.code ?? line.skuCode,
            skuName: sku?.name ?? line.skuName,
            inventorySnapshotAtCreation: stockBeforeDispatch,
            unitValueSnapshot: sku?.unitValue ?? line.unitValueSnapshot ?? 0,
          };
        });
      } else {
        failureCode = 'INVALID_GOODS_TYPE';
        failureMessage = 'Loại hàng hóa không hợp lệ.';
        throw new Error(failureMessage);
      }

      const totals = computeTransferTotals(
        {
          goodsType: workingDraft.goodsType,
          rfidLines: finalRfidLines,
          nonRfidLines: finalNonRfidLines,
        },
        dataset.skus
      );

      const handoff: TransferP2Handoff = {
        transferId: docId,
        documentCode: docCode,
        sourceWarehouseId: workingDraft.sourceWarehouseId,
        destinationWarehouseId: workingDraft.destinationWarehouseId,
        goodsType: workingDraft.goodsType,
        outboundCompletedAt: now,
        status: TransferStatus.IN_TRANSIT,
        dispatchedEpcs,
        dispatchedNonRfidLines,
        pendingReceipt: true,
      };

      const nextDoc: TransferDocument = {
        id: docId,
        operationId,
        transferOrigin: origin,
        ...(returnProvenanceList.length > 0
          ? { returnTransferEpcs: returnProvenanceList }
          : {}),
        documentCode: docCode,
        documentType: 'TRANSFER',
        warehouseId: workingDraft.sourceWarehouseId,
        sourceWarehouseId: workingDraft.sourceWarehouseId,
        destinationWarehouseId: workingDraft.destinationWarehouseId,
        goodsType: workingDraft.goodsType,
        status: TransferStatus.IN_TRANSIT,
        createdById: existingDoc
          ? existingDoc.createdById
          : workingDraft.createdById || perm.resolvedActorId,
        createdByName: existingDoc
          ? existingDoc.createdByName
          : workingDraft.createdByName || perm.resolvedActorName,
        createdAt,
        updatedAt: now,
        outboundCompletedAt: now,
        receivedById: null,
        receivedByName: null,
        receivedAt: null,
        rfidLines: finalRfidLines,
        nonRfidLines: finalNonRfidLines,
        totalValue: totals.totalValue,
        dispatchReference: `DISP-${docCode}`,
        handoff,
      };

      if (existingIndex >= 0) {
        dataset.transferDocuments[existingIndex] = nextDoc;
      } else {
        dataset.transferDocuments.push(nextDoc);
      }

      appendAuditEvent(dataset, {
        eventType: 'TRANSFER_OUTBOUND_COMPLETED',
        moduleId: 'P1',
        warehouseId: workingDraft.sourceWarehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'TRANSFER_DOCUMENT',
        entityId: docId,
        documentCode: docCode,
        afterState: {
          status: TransferStatus.IN_TRANSIT,
          transferOrigin: origin,
          dispatchedEpcCount: dispatchedEpcs.length,
          dispatchedNonRfidLineCount: dispatchedNonRfidLines.length,
        },
        summary: `Hoàn thành xuất chuyển kho ${docCode} (${workingDraft.sourceWarehouseId} → ${workingDraft.destinationWarehouseId}).`,
        occurredAt: now,
      });

      completedDoc = nextDoc;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !completedDoc) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững kết quả hoàn thành phiếu chuyển vào bộ nhớ thiết bị. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể hoàn thành phiếu chuyển hàng.',
      document: alreadyDispatchedDoc,
      refreshedEpcs,
      materialChanges,
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: completedDoc,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}
