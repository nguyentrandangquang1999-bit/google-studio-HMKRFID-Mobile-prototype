import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  isTransferDocument,
  P2EpcValidationOutcome,
  P2RecordedEpc,
  P2ScanThreeWayCategory,
  TransferDocument,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import { ScanValidationOutcome } from '../../../services/scanner/scannerContracts';

export function isValidP2Outcome(outcome: P2EpcValidationOutcome): boolean {
  return outcome === P2EpcValidationOutcome.VALID_EXPECTED_EPC;
}

export function isUnexpectedEligibleP2Outcome(
  outcome: P2EpcValidationOutcome
): boolean {
  return (
    outcome === P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX ||
    outcome === P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_ALREADY_PRESENT
  );
}

export function resolveP2ThreeWayCategory(
  outcome: P2EpcValidationOutcome
): P2ScanThreeWayCategory {
  if (isValidP2Outcome(outcome)) {
    return 'EXPECTED_IN_TRANSFER';
  }
  if (isUnexpectedEligibleP2Outcome(outcome)) {
    return 'UNEXPECTED_ELIGIBLE';
  }
  return 'INVALID';
}

function buildDestinationWrongWarehousePrefix(
  dataset: SharedDomainDataset,
  epcWarehouseId: string | null,
  destinationWarehouseId: string
): string | null {
  if (!epcWarehouseId || epcWarehouseId === destinationWarehouseId) {
    return null;
  }
  const wh = dataset.warehouses.find((w) => w.id === epcWarehouseId);
  const whLabel = wh?.name ?? epcWarehouseId;
  return `EPC thuộc ${whLabel} (khác kho nhận)`;
}

function combineDestinationWrongWarehouseReason(
  wrongWarehousePrefix: string | null,
  lifecycleReason: string
): string {
  if (!wrongWarehousePrefix) {
    return lifecycleReason;
  }
  return `${wrongWarehousePrefix} và ${lifecycleReason}`;
}

/**
 * Read-only P2 EPC validation against the actual inbound transfer handoff and live repository state.
 * Phase 07 R2.0 (`APP-M2-F2-AE-08`):
 * - Explicit 3-way classification:
 *   1. `EXPECTED_IN_TRANSFER` (`VALID_EXPECTED_EPC`)
 *   2. `UNEXPECTED_ELIGIBLE` (`UNEXPECTED_ELIGIBLE_AUTO_FIX` for LOST / wrong-warehouse ACTIVE,
 *      or `UNEXPECTED_ELIGIBLE_ALREADY_PRESENT` for ACTIVE in destination without completed user receipt)
 *   3. `INVALID` (SOLD, operationally cancelled / DISPOSED, RETURNED on normal transfer, IN_TRANSIT on other transfer,
 *      already received on completed user transfer, unmapped supplier tag, unknown tag, DEACTIVATED SKU)
 */
export function validateScannedEpcForReceipt(
  dataset: SharedDomainDataset,
  transfer: TransferDocument,
  rawEpcCode: string,
  recordedAt: string = new Date().toISOString()
): P2RecordedEpc {
  const normalizedCode = rawEpcCode.trim().toUpperCase();
  const dispatchedEpcs = transfer.handoff?.dispatchedEpcs ?? [];
  const expectedItem = dispatchedEpcs.find(
    (item) => item.epcCode.trim().toUpperCase() === normalizedCode
  );

  const liveEpc = dataset.epcs.find(
    (e) => e.epcCode.trim().toUpperCase() === normalizedCode
  );
  const liveSku = liveEpc
    ? dataset.skus.find((s) => s.id === liveEpc.skuId) ?? null
    : null;

  const resolvedSkuId = liveSku?.id ?? expectedItem?.skuId ?? null;
  const resolvedSkuCode =
    liveSku?.code ?? expectedItem?.skuCode ?? 'SKU không xác định';
  const resolvedSkuName =
    liveSku?.name ?? expectedItem?.skuName ?? 'EPC không thuộc danh mục';

  // 1. Unknown EPC or Unmapped Supplier Batch Tag
  if (!liveEpc) {
    let foundBatchCode: string | null = null;
    for (const rawBatch of dataset.epcBatches) {
      if (!isEpcBatchDocument(rawBatch)) continue;
      if (
        rawBatch.expectedEpcMemberships.some(
          (m) => m.canonicalEpcCode.trim().toUpperCase() === normalizedCode
        )
      ) {
        foundBatchCode = rawBatch.documentCode;
        break;
      }
    }

    return {
      epcId: null,
      epcCode: normalizedCode || rawEpcCode.trim(),
      skuId: expectedItem?.skuId ?? null,
      skuCode: expectedItem?.skuCode ?? 'SKU không xác định',
      skuName: foundBatchCode
        ? `Tem lô ${foundBatchCode} chưa nhập hàng`
        : expectedItem?.skuName ?? 'EPC không tồn tại trong hệ thống',
      validationOutcome: P2EpcValidationOutcome.INVALID_UNKNOWN_EPC,
      sharedOutcome: ScanValidationOutcome.UNRESOLVED,
      validationReason: foundBatchCode
        ? `Tem EPC thuộc lô ${foundBatchCode} chưa gán sản phẩm`
        : 'EPC không tồn tại',
      observedWarehouseId: null,
      observedLifecycle: null,
      observedActiveTransferId: null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 1b. Non-RFID or Deactivated SKU guard
  if (!liveSku || liveSku.trackingMode !== TrackingMode.RFID) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'SKU không thuộc loại RFID',
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  if (!isSkuOperationalForTransactions(liveSku)) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: `SKU ${liveSku.code} đã ngừng hoạt động (Deactivated)`,
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  const wrongWhPrefix =
    liveEpc.lifecycleState !== ProductEpcLifecycleState.IN_TRANSIT
      ? buildDestinationWrongWarehousePrefix(
          dataset,
          liveEpc.warehouseId,
          transfer.destinationWarehouseId
        )
      : null;

  // 2. Sold EPC (dual wrong-warehouse + SOLD reason when co-occurring)
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.SOLD) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_SOLD,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineDestinationWrongWarehouseReason(
        wrongWhPrefix,
        'Đã bán'
      ),
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 2b. Operationally cancelled / DISPOSED EPC must never satisfy receipt or reactivate
  if (isProductEpcOperationallyCancelled(liveEpc.lifecycleState)) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineDestinationWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đã xuất hủy'
      ),
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 2c. Customer-return EPC (not in transit on a RETURN_TRANSFER)
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.RETURNED) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_RETURNED,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineDestinationWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đang ở trạng thái Hàng trả (Returned)'
      ),
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  if (liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: combineDestinationWrongWarehouseReason(
        wrongWhPrefix,
        'EPC đang bị khóa trong giao dịch khác'
      ),
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 3. EPC currently in-transit under a DIFFERENT transfer
  if (
    liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT &&
    liveEpc.activeTransferId &&
    liveEpc.activeTransferId !== transfer.id
  ) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_OTHER_TRANSFER,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'Không thuộc phiếu chuyển này',
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 4. EPC already received by a completed USER_CREATED / RETURN_TRANSFER receipt
  const lastCompletedDoc = liveEpc.lastCompletedTransferId
    ? dataset.transferDocuments.find(
        (d) => isTransferDocument(d) && d.id === liveEpc.lastCompletedTransferId
      )
    : null;
  const lastCompletedWasAutoCorrection =
    lastCompletedDoc &&
    isTransferDocument(lastCompletedDoc) &&
    lastCompletedDoc.transferOrigin === 'AUTO_CORRECTION';

  const alreadyReceivedForThisOrAnother =
    liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
    Boolean(liveEpc.lastCompletedTransferId) &&
    !lastCompletedWasAutoCorrection &&
    (liveEpc.lastCompletedTransferId === transfer.id ||
      (!expectedItem &&
        liveEpc.warehouseId === transfer.destinationWarehouseId));

  if (alreadyReceivedForThisOrAnother) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_ALREADY_RECEIVED,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'EPC đã được nhận',
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 5. Unexpected EPC not belonging to this transfer's expected handoff -> 3-way FRS P2 classification
  if (!expectedItem) {
    if (
      liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
      liveEpc.warehouseId === transfer.destinationWarehouseId
    ) {
      return {
        epcId: liveEpc.id,
        epcCode: liveEpc.epcCode,
        skuId: resolvedSkuId,
        skuCode: resolvedSkuCode,
        skuName: resolvedSkuName,
        validationOutcome:
          P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_ALREADY_PRESENT,
        sharedOutcome: ScanValidationOutcome.VALID,
        validationReason:
          'EPC không thuộc phiếu chuyển nhưng đang Active hợp lệ tại kho nhận (không cộng trùng tồn kho)',
        observedWarehouseId: liveEpc.warehouseId,
        observedLifecycle: liveEpc.lifecycleState,
        observedActiveTransferId: liveEpc.activeTransferId ?? null,
        p2Classification: 'UNEXPECTED_ELIGIBLE',
        recordedAt,
      };
    }

    if (
      liveEpc.lifecycleState === ProductEpcLifecycleState.LOST ||
      (liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        liveEpc.warehouseId !== transfer.destinationWarehouseId)
    ) {
      const reason =
        liveEpc.lifecycleState === ProductEpcLifecycleState.LOST
          ? 'EPC ngoài phiếu chuyển (Mất) -> Tự động tìm thấy & nhập về kho nhận khi Ghi nhận'
          : `EPC ngoài phiếu chuyển (${
              wrongWhPrefix ?? 'Sai kho'
            }) -> Tự động điều chuyển về kho nhận khi Ghi nhận`;
      return {
        epcId: liveEpc.id,
        epcCode: liveEpc.epcCode,
        skuId: resolvedSkuId,
        skuCode: resolvedSkuCode,
        skuName: resolvedSkuName,
        validationOutcome: P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX,
        sharedOutcome: ScanValidationOutcome.VALID,
        validationReason: reason,
        observedWarehouseId: liveEpc.warehouseId,
        observedLifecycle: liveEpc.lifecycleState,
        observedActiveTransferId: liveEpc.activeTransferId ?? null,
        p2Classification: 'UNEXPECTED_ELIGIBLE',
        recordedAt,
      };
    }

    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: resolvedSkuId,
      skuCode: resolvedSkuCode,
      skuName: resolvedSkuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_NOT_IN_TRANSFER,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'Không thuộc phiếu chuyển này',
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'INVALID',
      recordedAt,
    };
  }

  // 6. Standard valid expected inbound condition
  const isTransferOpen =
    transfer.status === TransferStatus.IN_TRANSIT &&
    transfer.handoff?.pendingReceipt === true;
  const isConsistentExpectedEpc =
    isTransferOpen &&
    liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT &&
    liveEpc.activeTransferId === transfer.id &&
    liveEpc.intendedDestinationWarehouseId === transfer.destinationWarehouseId &&
    liveEpc.skuId === expectedItem.skuId;

  if (isConsistentExpectedEpc) {
    return {
      epcId: liveEpc.id,
      epcCode: liveEpc.epcCode,
      skuId: expectedItem.skuId,
      skuCode: liveSku?.code ?? expectedItem.skuCode,
      skuName: liveSku?.name ?? expectedItem.skuName,
      validationOutcome: P2EpcValidationOutcome.VALID_EXPECTED_EPC,
      sharedOutcome: ScanValidationOutcome.VALID,
      validationReason: 'EPC hợp lệ thuộc phiếu chuyển',
      observedWarehouseId: liveEpc.warehouseId,
      observedLifecycle: liveEpc.lifecycleState,
      observedActiveTransferId: liveEpc.activeTransferId ?? null,
      p2Classification: 'EXPECTED_IN_TRANSFER',
      recordedAt,
    };
  }

  // 7. Expected EPC whose live state drifted incompatibly
  return {
    epcId: liveEpc.id,
    epcCode: liveEpc.epcCode,
    skuId: resolvedSkuId,
    skuCode: resolvedSkuCode,
    skuName: resolvedSkuName,
    validationOutcome: P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE,
    sharedOutcome: ScanValidationOutcome.INVALID,
    validationReason: 'Trạng thái EPC không phù hợp',
    observedWarehouseId: liveEpc.warehouseId,
    observedLifecycle: liveEpc.lifecycleState,
    observedActiveTransferId: liveEpc.activeTransferId ?? null,
    p2Classification: 'INVALID',
    recordedAt,
  };
}

/**
 * Validates a batch of unique raw EPC codes against the live dataset and transfer handoff.
 * Deduplicates duplicate scans within the batch.
 */
export function validateScannedBatchForReceipt(
  dataset: SharedDomainDataset,
  transfer: TransferDocument,
  rawEpcCodes: string[],
  recordedAt: string = new Date().toISOString()
): P2RecordedEpc[] {
  const seen = new Set<string>();
  const validated: P2RecordedEpc[] = [];

  for (const raw of rawEpcCodes) {
    const normalized = raw.trim().toUpperCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    validated.push(
      validateScannedEpcForReceipt(dataset, transfer, normalized, recordedAt)
    );
  }

  return validated;
}

/**
 * Merges newly validated scan results into existing recorded valid, unexpected-eligible, & invalid EPC lists.
 * - Preserves all previously recorded valid expected EPCs (no duplicates).
 * - Tracks unexpected eligible EPCs separately so they never inflate expected SKU receipt counts or block completion.
 */
export function mergeP2ValidatedEpcs(
  existingValid: P2RecordedEpc[],
  existingInvalid: P2RecordedEpc[],
  incoming: P2RecordedEpc[],
  existingUnexpectedEligible: P2RecordedEpc[] = []
): {
  recordedValidEpcs: P2RecordedEpc[];
  recordedUnexpectedEligibleEpcs: P2RecordedEpc[];
  recordedInvalidEpcs: P2RecordedEpc[];
  newlyAddedValidCount: number;
  newlyAddedUnexpectedEligibleCount: number;
  newlyAddedInvalidCount: number;
  duplicateCount: number;
} {
  const validMap = new Map<string, P2RecordedEpc>();
  const unexpectedMap = new Map<string, P2RecordedEpc>();
  const invalidMap = new Map<string, P2RecordedEpc>();

  for (const epc of existingValid) {
    validMap.set(epc.epcCode.trim().toUpperCase(), epc);
  }
  for (const epc of existingUnexpectedEligible) {
    const key = epc.epcCode.trim().toUpperCase();
    if (!validMap.has(key)) {
      unexpectedMap.set(key, epc);
    }
  }
  for (const epc of existingInvalid) {
    const key = epc.epcCode.trim().toUpperCase();
    if (!validMap.has(key) && !unexpectedMap.has(key)) {
      invalidMap.set(key, epc);
    }
  }

  let newlyAddedValidCount = 0;
  let newlyAddedUnexpectedEligibleCount = 0;
  let newlyAddedInvalidCount = 0;
  let duplicateCount = 0;

  for (const item of incoming) {
    const key = item.epcCode.trim().toUpperCase();
    if (isValidP2Outcome(item.validationOutcome)) {
      if (validMap.has(key)) {
        duplicateCount += 1;
      } else {
        invalidMap.delete(key);
        unexpectedMap.delete(key);
        validMap.set(key, item);
        newlyAddedValidCount += 1;
      }
    } else if (isUnexpectedEligibleP2Outcome(item.validationOutcome)) {
      if (unexpectedMap.has(key)) {
        duplicateCount += 1;
      } else {
        invalidMap.delete(key);
        unexpectedMap.set(key, item);
        newlyAddedUnexpectedEligibleCount += 1;
      }
    } else {
      if (validMap.has(key)) {
        validMap.delete(key);
        invalidMap.set(key, item);
        newlyAddedInvalidCount += 1;
      } else if (unexpectedMap.has(key)) {
        unexpectedMap.delete(key);
        invalidMap.set(key, item);
        newlyAddedInvalidCount += 1;
      } else if (invalidMap.has(key)) {
        duplicateCount += 1;
        invalidMap.set(key, item);
      } else {
        invalidMap.set(key, item);
        newlyAddedInvalidCount += 1;
      }
    }
  }

  return {
    recordedValidEpcs: Array.from(validMap.values()),
    recordedUnexpectedEligibleEpcs: Array.from(unexpectedMap.values()),
    recordedInvalidEpcs: Array.from(invalidMap.values()),
    newlyAddedValidCount,
    newlyAddedUnexpectedEligibleCount,
    newlyAddedInvalidCount,
    duplicateCount,
  };
}

export type NonRfidQuantityInvalidReasonKind =
  | 'EMPTY'
  | 'NON_INTEGER_OR_NEGATIVE'
  | null;

export interface NonRfidQuantityValidationResult {
  valid: boolean;
  parsedValue: number | null;
  reasonKind: NonRfidQuantityInvalidReasonKind;
  errorMessage: string | null;
}

/**
 * Validates Non-RFID actual received quantity input (`APP-M2-F2-AE-05` / Phase 07 R2.0 / Phase 08 Refinement #17 B01):
 * - Allows non-negative safe integers (`>= 0`, including explicit `actualQuantity = 0` for full line shortage).
 * - Strictly distinguishes empty/unset input (`""` / whitespace -> `reasonKind: 'EMPTY'`, `'Vui lòng nhập số lượng thực nhận.'`)
 *   from malformed non-empty values (`-1`, `1.5`, `abc`, `01` -> `reasonKind: 'NON_INTEGER_OR_NEGATIVE'`, `'Số lượng phải là số nguyên không âm'`).
 */
export function validateNonRfidActualQuantityInput(
  rawInput: string | number | null | undefined
): NonRfidQuantityValidationResult {
  if (rawInput === null || rawInput === undefined) {
    return {
      valid: false,
      parsedValue: null,
      reasonKind: 'EMPTY',
      errorMessage: 'Vui lòng nhập số lượng thực nhận.',
    };
  }

  if (typeof rawInput === 'number') {
    if (
      !Number.isFinite(rawInput) ||
      !Number.isSafeInteger(rawInput) ||
      rawInput < 0
    ) {
      return {
        valid: false,
        parsedValue: null,
        reasonKind: 'NON_INTEGER_OR_NEGATIVE',
        errorMessage: 'Số lượng phải là số nguyên không âm',
      };
    }
    return {
      valid: true,
      parsedValue: rawInput,
      reasonKind: null,
      errorMessage: null,
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      parsedValue: null,
      reasonKind: 'EMPTY',
      errorMessage: 'Vui lòng nhập số lượng thực nhận.',
    };
  }

  if (!/^(0|[1-9]\d*)$/.test(trimmed)) {
    return {
      valid: false,
      parsedValue: null,
      reasonKind: 'NON_INTEGER_OR_NEGATIVE',
      errorMessage: 'Số lượng phải là số nguyên không âm',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return {
      valid: false,
      parsedValue: null,
      reasonKind: 'NON_INTEGER_OR_NEGATIVE',
      errorMessage: 'Số lượng phải là số nguyên không âm',
    };
  }

  return {
    valid: true,
    parsedValue: parsed,
    reasonKind: null,
    errorMessage: null,
  };
}

export type NonRfidQuantityVisualStateKind =
  | 'EMPTY'
  | 'INVALID'
  | 'EXCESS'
  | 'SHORTAGE'
  | 'MATCH';

export interface NonRfidQuantityVisualState {
  state: NonRfidQuantityVisualStateKind;
  isEmptyUnset: boolean;
  validation: NonRfidQuantityValidationResult;
  shortageCount: number;
  excessCount: number;
}

/**
 * Deterministic visual state resolver for P2 Non-RFID Receiving SKU inputs
 * (Phase 08 Refinement #10 REQ-05 + Refinement #17 B01).
 * 5 strictly separated states:
 * 1. EMPTY (empty/whitespace input) -> Unset state (never counted as SHORTAGE, never fallback to expected or 0)
 * 2. INVALID (non-integer, negative, decimal, leading-zero text, non-numeric) -> Red error
 * 3. EXCESS (valid actual > expected) -> Amber/Yellow warning
 * 4. SHORTAGE (valid 0 <= actual < expected, including explicit 0) -> Purple semantic feedback
 * 5. MATCH (valid actual === expected) -> Neutral default
 */
export function resolveNonRfidQuantityVisualState(
  expectedQuantity: number,
  rawInput: string | number
): NonRfidQuantityVisualState {
  const isEmptyUnset =
    typeof rawInput === 'string' ? rawInput.trim() === '' : false;
  const validation = validateNonRfidActualQuantityInput(rawInput);

  if (isEmptyUnset) {
    return {
      state: 'EMPTY',
      isEmptyUnset: true,
      validation,
      shortageCount: 0,
      excessCount: 0,
    };
  }

  if (!validation.valid || validation.parsedValue === null) {
    return {
      state: 'INVALID',
      isEmptyUnset: false,
      validation,
      shortageCount: 0,
      excessCount: 0,
    };
  }

  if (validation.parsedValue > expectedQuantity) {
    return {
      state: 'EXCESS',
      isEmptyUnset: false,
      validation,
      shortageCount: 0,
      excessCount: validation.parsedValue - expectedQuantity,
    };
  }

  if (validation.parsedValue < expectedQuantity) {
    return {
      state: 'SHORTAGE',
      isEmptyUnset: false,
      validation,
      shortageCount: expectedQuantity - validation.parsedValue,
      excessCount: 0,
    };
  }

  return {
    state: 'MATCH',
    isEmptyUnset: false,
    validation,
    shortageCount: 0,
    excessCount: 0,
  };
}

