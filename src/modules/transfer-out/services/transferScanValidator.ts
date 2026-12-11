import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  P1EpcValidationOutcome,
  PendingCorrectionIntent,
  RecordedEpc,
  TransferOrigin,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import {
  ModuleScanValidatorAdapter,
  ModuleValidationInput,
  ModuleValidationResult,
  ScanValidationOutcome,
} from '../../../services/scanner/scannerContracts';

export interface P1ScanValidationContext {
  dataset: SharedDomainDataset;
  sourceWarehouseId: string;
  currentDocumentId?: string | null;
  transferOrigin?: TransferOrigin;
}

export function isValidP1Outcome(outcome: P1EpcValidationOutcome): boolean {
  return (
    outcome === P1EpcValidationOutcome.VALID_STANDARD ||
    outcome === P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION ||
    outcome === P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
  );
}

function buildWrongWarehousePrefix(
  dataset: SharedDomainDataset,
  epcWarehouseId: string | null,
  sourceWarehouseId: string
): string | null {
  if (!epcWarehouseId || epcWarehouseId === sourceWarehouseId) {
    return null;
  }
  const wh = dataset.warehouses.find((w) => w.id === epcWarehouseId);
  const whLabel = wh?.name ?? epcWarehouseId;
  return `EPC thuộc ${whLabel} (khác kho xuất)`;
}

function combineWrongWarehouseReason(
  wrongWarehousePrefix: string | null,
  lifecycleReason: string
): string {
  if (!wrongWarehousePrefix) {
    return lifecycleReason;
  }
  return `${wrongWarehousePrefix} và ${lifecycleReason}`;
}

/**
 * Classifies a scanned or recorded EPC code against the live shared domain dataset
 * and active source warehouse context without mutating any repository state.
 */
export function classifyEpcForP1(
  dataset: SharedDomainDataset,
  rawEpcCode: string,
  sourceWarehouseId: string,
  recordedAt: string = new Date().toISOString(),
  currentDocumentId?: string | null,
  transferOrigin: TransferOrigin = 'USER_CREATED'
): RecordedEpc {
  const epcCode = rawEpcCode.trim();
  const normalizedTarget = epcCode.toUpperCase();

  const epcRecord = dataset.epcs.find(
    (item) => item.epcCode.trim().toUpperCase() === normalizedTarget
  );

  if (!epcRecord) {
    let foundBatchCode: string | null = null;
    for (const rawBatch of dataset.epcBatches) {
      if (!isEpcBatchDocument(rawBatch)) continue;
      if (
        rawBatch.expectedEpcMemberships.some(
          (m) => m.canonicalEpcCode.trim().toUpperCase() === normalizedTarget
        )
      ) {
        foundBatchCode = rawBatch.documentCode;
        break;
      }
    }

    const reason = foundBatchCode
      ? `Tem EPC thuộc lô ${foundBatchCode} chưa gán sản phẩm (Unmapped Supplier Tag)`
      : 'Không tìm thấy EPC trong hệ thống';

    return {
      epcId: null,
      epcCode,
      skuId: null,
      skuCode: 'Không xác định',
      skuName: foundBatchCode
        ? `Tem lô ${foundBatchCode} chưa nhập hàng`
        : 'EPC không tồn tại trong hệ thống',
      validationOutcome: P1EpcValidationOutcome.INVALID_UNKNOWN_EPC,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: reason,
      displayBadge: 'Lỗi',
      observedWarehouseId: null,
      observedLifecycle: null,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  const skuRecord = dataset.skus.find((item) => item.id === epcRecord.skuId);

  if (!skuRecord || skuRecord.trackingMode !== TrackingMode.RFID) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord ? skuRecord.id : null,
      skuCode: skuRecord ? skuRecord.code : epcRecord.skuId,
      skuName: skuRecord ? skuRecord.name : 'SKU không thuộc loại RFID',
      validationOutcome: P1EpcValidationOutcome.INVALID_NOT_RFID,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'SKU không thuộc loại RFID',
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  if (!isSkuOperationalForTransactions(skuRecord)) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_SKU_DEACTIVATED,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: `SKU ${skuRecord.code} đã ngừng hoạt động (Deactivated)`,
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  const wrongWhPrefix = buildWrongWarehousePrefix(
    dataset,
    epcRecord.warehouseId,
    sourceWarehouseId
  );

  if (epcRecord.lifecycleState === ProductEpcLifecycleState.SOLD) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_SOLD,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineWrongWarehouseReason(wrongWhPrefix, 'Đã bán'),
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  // P7 / FRS cross-module guard: operationally cancelled / DISPOSED EPC must never be dispatched or auto-recovered
  if (isProductEpcOperationallyCancelled(epcRecord.lifecycleState)) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_UNRESOLVED,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đã xuất hủy'
      ),
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  // Customer-return EPC guard: valid ONLY on dedicated RETURN_TRANSFER from its current branch warehouse
  if (epcRecord.lifecycleState === ProductEpcLifecycleState.RETURNED) {
    if (
      transferOrigin === 'RETURN_TRANSFER' &&
      epcRecord.warehouseId === sourceWarehouseId
    ) {
      return {
        epcId: epcRecord.id,
        epcCode: epcRecord.epcCode,
        skuId: skuRecord.id,
        skuCode: skuRecord.code,
        skuName: skuRecord.name,
        validationOutcome: P1EpcValidationOutcome.VALID_STANDARD,
        sharedOutcome: ScanValidationOutcome.VALID,
        validationReason: '',
        displayBadge: 'Hợp lệ (Hàng trả)',
        observedWarehouseId: epcRecord.warehouseId,
        observedLifecycle: epcRecord.lifecycleState,
        pendingCorrectionIntent: PendingCorrectionIntent.NONE,
        recordedAt,
      };
    }

    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_RETURNED,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineWrongWarehouseReason(
        wrongWhPrefix,
        'EPC hàng trả (Returned) không thể chuyển kho bán thường'
      ),
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  if (epcRecord.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_IN_TRANSACTION,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đang bị khóa trong giao dịch khác'
      ),
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  if (
    epcRecord.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT ||
    (epcRecord.activeTransferId &&
      epcRecord.activeTransferId !== currentDocumentId)
  ) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.INVALID_ALREADY_IN_TRANSIT,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đang thuộc phiếu chuyển khác'
      ),
      displayBadge: 'Lỗi',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt,
    };
  }

  if (epcRecord.lifecycleState === ProductEpcLifecycleState.ACTIVE) {
    if (transferOrigin === 'RETURN_TRANSFER') {
      return {
        epcId: epcRecord.id,
        epcCode: epcRecord.epcCode,
        skuId: skuRecord.id,
        skuCode: skuRecord.code,
        skuName: skuRecord.name,
        validationOutcome: P1EpcValidationOutcome.INVALID_UNRESOLVED,
        sharedOutcome: ScanValidationOutcome.INVALID,
        validationReason:
          'Phiếu chuyển hàng trả chỉ chấp nhận EPC trạng thái Hàng trả (Returned)',
        displayBadge: 'Lỗi',
        observedWarehouseId: epcRecord.warehouseId,
        observedLifecycle: epcRecord.lifecycleState,
        pendingCorrectionIntent: PendingCorrectionIntent.NONE,
        recordedAt,
      };
    }

    if (epcRecord.warehouseId === sourceWarehouseId) {
      return {
        epcId: epcRecord.id,
        epcCode: epcRecord.epcCode,
        skuId: skuRecord.id,
        skuCode: skuRecord.code,
        skuName: skuRecord.name,
        validationOutcome: P1EpcValidationOutcome.VALID_STANDARD,
        sharedOutcome: ScanValidationOutcome.VALID,
        validationReason: '',
        displayBadge: 'Hợp lệ',
        observedWarehouseId: epcRecord.warehouseId,
        observedLifecycle: epcRecord.lifecycleState,
        pendingCorrectionIntent: PendingCorrectionIntent.NONE,
        recordedAt,
      };
    }

    const observedWarehouse = dataset.warehouses.find(
      (wh) => wh.id === epcRecord.warehouseId
    );
    const warehouseLabel =
      observedWarehouse?.name ?? epcRecord.warehouseId ?? 'kho khác';

    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION,
      sharedOutcome: ScanValidationOutcome.VALID,
      validationReason: `Active nhưng thuộc ${warehouseLabel}`,
      displayBadge: 'Auto-fix sai kho',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE,
      recordedAt,
    };
  }

  if (
    epcRecord.lifecycleState === ProductEpcLifecycleState.LOST &&
    transferOrigin !== 'RETURN_TRANSFER'
  ) {
    return {
      epcId: epcRecord.id,
      epcCode: epcRecord.epcCode,
      skuId: skuRecord.id,
      skuCode: skuRecord.code,
      skuName: skuRecord.name,
      validationOutcome: P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY,
      sharedOutcome: ScanValidationOutcome.VALID,
      validationReason: 'EPC Mất -> Auto cập nhật Active',
      displayBadge: 'Đã tìm thấy',
      observedWarehouseId: epcRecord.warehouseId,
      observedLifecycle: epcRecord.lifecycleState,
      pendingCorrectionIntent: PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE,
      recordedAt,
    };
  }

  return {
    epcId: epcRecord.id,
    epcCode: epcRecord.epcCode,
    skuId: skuRecord.id,
    skuCode: skuRecord.code,
    skuName: skuRecord.name,
    validationOutcome: P1EpcValidationOutcome.INVALID_UNRESOLVED,
    sharedOutcome: ScanValidationOutcome.UNRESOLVED,
    validationReason: combineWrongWarehouseReason(
      wrongWhPrefix,
      'Trạng thái EPC chưa được hỗ trợ'
    ),
    displayBadge: 'Lỗi',
    observedWarehouseId: epcRecord.warehouseId,
    observedLifecycle: epcRecord.lifecycleState,
    pendingCorrectionIntent: PendingCorrectionIntent.NONE,
    recordedAt,
  };
}

/**
 * Revalidates a list of recorded EPCs against live repository state,
 * preserving first-seen order and deduplicating by normalized EPC code.
 */
export function revalidateRecordedEpcs(
  dataset: SharedDomainDataset,
  recordedEpcs: RecordedEpc[],
  sourceWarehouseId: string,
  currentDocumentId?: string | null,
  transferOrigin: TransferOrigin = 'USER_CREATED'
): RecordedEpc[] {
  const seenCodes = new Set<string>();
  const revalidated: RecordedEpc[] = [];

  for (const item of recordedEpcs) {
    const normalized = item.epcCode.trim().toUpperCase();
    if (!normalized || seenCodes.has(normalized)) {
      continue;
    }
    seenCodes.add(normalized);
    const fresh = classifyEpcForP1(
      dataset,
      item.epcCode,
      sourceWarehouseId,
      item.recordedAt,
      currentDocumentId,
      transferOrigin
    );
    if (item.autoFixCommittedAtRecord) {
      fresh.autoFixCommittedAtRecord = true;
    }
    revalidated.push(fresh);
  }

  return revalidated;
}

/**
 * Foundation-compliant ModuleScanValidatorAdapter for P1 Outbound Transfer.
 * Strictly read-only: classifies ScanEvents without mutating inventory or EPC state.
 */
export class P1TransferScanValidator
  implements ModuleScanValidatorAdapter<P1ScanValidationContext>
{
  public readonly moduleId = 'P1';

  public validate(
    input: ModuleValidationInput<P1ScanValidationContext>
  ): ModuleValidationResult {
    const context = input.documentContext;
    if (!context || !context.dataset) {
      return {
        outcome: ScanValidationOutcome.UNRESOLVED,
        reasonCode: P1EpcValidationOutcome.INVALID_UNRESOLVED,
        message: 'Thiếu ngữ cảnh dữ liệu kho để kiểm tra EPC.',
      };
    }

    const sourceWarehouseId =
      context.sourceWarehouseId || input.warehouseContext.warehouseId;

    const classified = classifyEpcForP1(
      context.dataset,
      input.scanEvent.rawValue,
      sourceWarehouseId,
      input.scanEvent.capturedAt,
      context.currentDocumentId,
      context.transferOrigin ?? 'USER_CREATED'
    );

    return {
      outcome: classified.sharedOutcome,
      reasonCode: classified.validationOutcome,
      message: classified.validationReason || classified.displayBadge,
    };
  }
}

export const p1TransferScanValidator = new P1TransferScanValidator();
