/**
 * Phase 07 R2.1 — R21-F01: Authoritative Return Re-tagging Source Allocation Ledger
 *
 * Enforces end-to-end provenance integrity for `RETURN_RETAGGING` Packing Lists
 * in Central Warehouse (`WH-KTT`):
 * 1. Every `returnAllocations` entry MUST resolve to an actual completed
 *    `RETURN_TRANSFER` document whose `destinationWarehouseId === packingList.warehouseId`.
 * 2. The source return transfer MUST contain an actual received line for the exact
 *    child `skuId` and matching `goodsType` (`RFID` vs `NON_RFID`), and optional
 *    `sourceTransferLineId` must match `${transfer.id}::${skuId}`.
 * 3. `allocationId` MUST be globally unique across all non-CANCELLED Packing Lists.
 * 4. Cross-PL cumulative `allocatedQuantity` across ALL non-CANCELLED Packing Lists
 *    referencing the same `(sourceTransferDocumentId, sourceTransferLineId, skuId)`
 *    MUST NOT exceed the actual received quantity on that source return transfer line
 *    (blocks double allocation across different PLs regardless of `allocationId`).
 * 5. Consumption deducts ONLY from the exact provenance `TEMP_CENTRAL` bucket
 *    (`sourceReferenceId === sourceTransferDocumentId`), never falling back to
 *    unrelated `TEMP_CENTRAL` stock.
 */

import {
  buildSkuLookupMap,
  getInventoryBucketQuantity,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  isPackingListDocument,
  PackingListDocument,
  PackingListLine,
  PackingListStatus,
  ReturnAllocationConsumptionRecord,
  ReturnAllocationReference,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import {
  isTransferDocument,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import { SharedDomainDataset } from '../../../domain/models/types';

export function buildReturnTransferLineId(
  transferId: string,
  skuId: string
): string {
  return `${transferId}::${skuId}`;
}

export interface ResolvedSourceReturnTransferLine {
  transfer: TransferDocument;
  sourceTransferDocumentId: string;
  sourceTransferLineId: string;
  skuId: string;
  goodsType: SupplierReceivingType;
  actualReceivedQuantity: number;
}

export interface ResolvedReturnAllocationEntry {
  allocation: ReturnAllocationReference;
  sourceTransferDocumentId: string;
  sourceTransferLineId: string;
  sourceTransferCode: string;
  skuId: string;
  allocatedQuantity: number;
  actualSourceReceivedQuantity: number;
  crossPlAllocatedTotal: number;
  previouslyConsumedQuantity: number;
  remainingAllocationQuantity: number;
  exactTempCentralAvailable: number;
}

export type ReturnAllocationViolationCode =
  | 'MISSING_RETURN_ALLOCATIONS'
  | 'INVALID_RETURN_ALLOCATION_FIELDS'
  | 'DUPLICATE_RETURN_ALLOCATION_ID'
  | 'INVALID_RETURN_SOURCE_TRANSFER'
  | 'INVALID_RETURN_SOURCE_ORIGIN'
  | 'RETURN_SOURCE_NOT_COMPLETED'
  | 'RETURN_SOURCE_WAREHOUSE_MISMATCH'
  | 'RETURN_SOURCE_SKU_MISMATCH'
  | 'RETURN_SOURCE_LINE_MISMATCH'
  | 'CROSS_PL_RETURN_OVER_ALLOCATION'
  | 'UNDER_ALLOCATED_RETURN_LINE';

export interface ReturnAllocationValidationResult {
  valid: boolean;
  violationCode?: ReturnAllocationViolationCode;
  message?: string;
  resolvedAllocations: ResolvedReturnAllocationEntry[];
  totalAllocatedQuantity: number;
  totalRemainingAllocationQuantity: number;
}

export interface ReturnAllocationConsumptionSlice {
  allocationId: string;
  sourceTransferDocumentId: string;
  sourceTransferLineId: string;
  quantity: number;
}

export type ReturnAllocationPlanResult =
  | {
      ok: true;
      slices: ReturnAllocationConsumptionSlice[];
      resolvedAllocations: ResolvedReturnAllocationEntry[];
    }
  | {
      ok: false;
      errorCode:
        | 'AUTHORITATIVE_PL_INTEGRITY_ERROR'
        | 'RETURN_RETAGGING_EXCESS_NOT_ALLOWED'
        | 'INSUFFICIENT_TEMP_CENTRAL_INVENTORY';
      violationCode?: ReturnAllocationViolationCode;
      message: string;
    };

/**
 * Resolves the authoritative actual received line on a completed RETURN_TRANSFER
 * for a given child SKU.
 */
export function resolveCompletedReturnTransferLine(
  transfer: TransferDocument,
  skuId: string
): ResolvedSourceReturnTransferLine | null {
  if (
    transfer.transferOrigin !== 'RETURN_TRANSFER' ||
    transfer.status !== TransferStatus.COMPLETED
  ) {
    return null;
  }

  if (
    transfer.receipt &&
    transfer.receipt.progressStatus !==
      TransferReceivingProgressStatus.COMPLETED
  ) {
    return null;
  }

  if (transfer.goodsType === TransferGoodsType.RFID) {
    let actualQty = 0;
    if (transfer.receipt) {
      actualQty = transfer.receipt.recordedValidEpcs.filter(
        (e) => e.skuId === skuId
      ).length;
    } else if (transfer.handoff) {
      actualQty = transfer.handoff.dispatchedEpcs.filter(
        (e) => e.skuId === skuId
      ).length;
    }
    if (actualQty <= 0) return null;
    return {
      transfer,
      sourceTransferDocumentId: transfer.id,
      sourceTransferLineId: buildReturnTransferLineId(transfer.id, skuId),
      skuId,
      goodsType: SupplierReceivingType.RFID,
      actualReceivedQuantity: actualQty,
    };
  }

  if (transfer.goodsType === TransferGoodsType.NON_RFID) {
    let actualQty = 0;
    if (transfer.receipt) {
      const actualLine = transfer.receipt.nonRfidActualLines.find(
        (l) => l.skuId === skuId
      );
      actualQty = actualLine ? Math.max(0, actualLine.actualQuantity) : 0;
    } else if (transfer.handoff) {
      const handoffLine = transfer.handoff.dispatchedNonRfidLines.find(
        (l) => l.skuId === skuId
      );
      actualQty = handoffLine ? Math.max(0, handoffLine.receivedQuantity) : 0;
    }
    if (actualQty <= 0) return null;
    return {
      transfer,
      sourceTransferDocumentId: transfer.id,
      sourceTransferLineId: buildReturnTransferLineId(transfer.id, skuId),
      skuId,
      goodsType: SupplierReceivingType.NON_RFID,
      actualReceivedQuantity: actualQty,
    };
  }

  return null;
}

/**
 * Validates every return allocation attached to a `RETURN_RETAGGING` Packing List line
 * against live `TransferDocument` records, cross-PL double-allocation caps, consumption
 * history, and exact provenance `TEMP_CENTRAL` inventory balances.
 */
export function validatePackingListLineReturnAllocations(
  dataset: SharedDomainDataset,
  packingList: PackingListDocument,
  plLine: PackingListLine
): ReturnAllocationValidationResult {
  const allocations = plLine.returnAllocations ?? [];
  if (allocations.length === 0) {
    return {
      valid: false,
      violationCode: 'MISSING_RETURN_ALLOCATIONS',
      message: `Dòng ${plLine.skuCode} thuộc PL hàng hoàn dán lại nhãn nhưng thiếu phân bổ nguồn phiếu chuyển hàng hoàn (returnAllocations).`,
      resolvedAllocations: [],
      totalAllocatedQuantity: 0,
      totalRemainingAllocationQuantity: 0,
    };
  }

  const transfersById = new Map<string, TransferDocument>();
  for (const doc of dataset.transferDocuments) {
    if (isTransferDocument(doc)) {
      transfersById.set(doc.id, doc);
    }
  }

  // Build global cross-PL index across ALL non-CANCELLED Packing Lists
  const allocationIdOccurrences = new Map<string, number>();
  const crossPlAllocatedBySourceLineKey = new Map<string, number>();

  for (const rawPl of dataset.packingLists) {
    if (!isPackingListDocument(rawPl)) continue;
    if (rawPl.status === PackingListStatus.CANCELLED) continue;
    if ((rawPl.packingListType ?? 'NEW_GOODS') !== 'RETURN_RETAGGING') continue;

    for (const line of rawPl.expectedLines) {
      for (const alloc of line.returnAllocations ?? []) {
        const trimmedAllocId = (alloc.allocationId ?? '').trim();
        if (trimmedAllocId.length > 0) {
          allocationIdOccurrences.set(
            trimmedAllocId,
            (allocationIdOccurrences.get(trimmedAllocId) ?? 0) + 1
          );
        }
        const srcDocId = (alloc.sourceTransferDocumentId ?? '').trim();
        if (
          srcDocId.length > 0 &&
          Number.isInteger(alloc.allocatedQuantity) &&
          alloc.allocatedQuantity > 0
        ) {
          const canonicalLineId =
            alloc.sourceTransferLineId &&
            alloc.sourceTransferLineId.trim().length > 0
              ? alloc.sourceTransferLineId.trim()
              : buildReturnTransferLineId(srcDocId, alloc.skuId);
          const key = `${srcDocId}::${canonicalLineId}::${alloc.skuId}`;
          crossPlAllocatedBySourceLineKey.set(
            key,
            (crossPlAllocatedBySourceLineKey.get(key) ?? 0) +
              alloc.allocatedQuantity
          );
        }
      }
    }
  }

  // Build previously consumed map from authoritative ledger
  const consumptions: ReturnAllocationConsumptionRecord[] =
    dataset.returnAllocationConsumptions ?? [];
  const consumedByAllocationId = new Map<string, number>();
  for (const record of consumptions) {
    if (record.consumedQuantity <= 0) continue;
    consumedByAllocationId.set(
      record.allocationId,
      (consumedByAllocationId.get(record.allocationId) ?? 0) +
        record.consumedQuantity
    );
  }

  const skuMap = buildSkuLookupMap(dataset.skus);
  const resolvedAllocations: ResolvedReturnAllocationEntry[] = [];
  let totalAllocatedQuantity = 0;
  let totalRemainingAllocationQuantity = 0;

  for (const alloc of allocations) {
    const trimmedAllocId = (alloc.allocationId ?? '').trim();
    const srcTransferId = (alloc.sourceTransferDocumentId ?? '').trim();

    if (
      !trimmedAllocId ||
      !Number.isInteger(alloc.allocatedQuantity) ||
      alloc.allocatedQuantity <= 0 ||
      alloc.skuId !== plLine.skuId
    ) {
      return {
        valid: false,
        violationCode: 'INVALID_RETURN_ALLOCATION_FIELDS',
        message: `Phân bổ hàng hoàn "${trimmedAllocId || 'N/A'}" trên dòng ${plLine.skuCode} không hợp lệ (SKU hoặc số lượng phân bổ sai).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const idOccurrences = allocationIdOccurrences.get(trimmedAllocId) ?? 0;
    if (idOccurrences > 1) {
      return {
        valid: false,
        violationCode: 'DUPLICATE_RETURN_ALLOCATION_ID',
        message: `Mã phân bổ hàng hoàn "${trimmedAllocId}" bị trùng lặp trên nhiều Packing List hoặc dòng hàng.`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    if (!srcTransferId) {
      return {
        valid: false,
        violationCode: 'INVALID_RETURN_SOURCE_TRANSFER',
        message: `Phân bổ "${trimmedAllocId}" thiếu mã phiếu chuyển hàng hoàn nguồn (sourceTransferDocumentId).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const sourceTransfer = transfersById.get(srcTransferId);
    if (!sourceTransfer) {
      return {
        valid: false,
        violationCode: 'INVALID_RETURN_SOURCE_TRANSFER',
        message: `Không tìm thấy phiếu chuyển hàng hoàn nguồn "${srcTransferId}" cho phân bổ "${trimmedAllocId}".`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    if (sourceTransfer.transferOrigin !== 'RETURN_TRANSFER') {
      return {
        valid: false,
        violationCode: 'INVALID_RETURN_SOURCE_ORIGIN',
        message: `Chứng từ "${sourceTransfer.documentCode}" không phải phiếu chuyển hàng hoàn (RETURN_TRANSFER).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    if (
      sourceTransfer.status !== TransferStatus.COMPLETED ||
      (sourceTransfer.receipt &&
        sourceTransfer.receipt.progressStatus !==
          TransferReceivingProgressStatus.COMPLETED)
    ) {
      return {
        valid: false,
        violationCode: 'RETURN_SOURCE_NOT_COMPLETED',
        message: `Phiếu chuyển hàng hoàn nguồn "${sourceTransfer.documentCode}" chưa hoàn thành nhập tại Kho Trung Tâm.`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    if (sourceTransfer.destinationWarehouseId !== packingList.warehouseId) {
      return {
        valid: false,
        violationCode: 'RETURN_SOURCE_WAREHOUSE_MISMATCH',
        message: `Kho đích của phiếu chuyển hoàn "${sourceTransfer.documentCode}" (${sourceTransfer.destinationWarehouseId}) không khớp với kho của Packing List (${packingList.warehouseId}).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const resolvedSourceLine = resolveCompletedReturnTransferLine(
      sourceTransfer,
      plLine.skuId
    );
    if (!resolvedSourceLine || resolvedSourceLine.goodsType !== plLine.goodsType) {
      return {
        valid: false,
        violationCode: 'RETURN_SOURCE_SKU_MISMATCH',
        message: `Phiếu chuyển hàng hoàn nguồn "${sourceTransfer.documentCode}" không có dòng thực nhận khớp SKU ${plLine.skuCode} (${plLine.goodsType}).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const expectedSourceLineId = resolvedSourceLine.sourceTransferLineId;
    if (
      alloc.sourceTransferLineId &&
      alloc.sourceTransferLineId.trim().length > 0 &&
      alloc.sourceTransferLineId.trim() !== expectedSourceLineId
    ) {
      return {
        valid: false,
        violationCode: 'RETURN_SOURCE_LINE_MISMATCH',
        message: `Mã dòng nguồn "${alloc.sourceTransferLineId}" không khớp dòng thực nhận "${expectedSourceLineId}" trên phiếu ${sourceTransfer.documentCode}.`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const crossPlKey = `${srcTransferId}::${expectedSourceLineId}::${plLine.skuId}`;
    const crossPlAllocatedTotal =
      crossPlAllocatedBySourceLineKey.get(crossPlKey) ??
      alloc.allocatedQuantity;

    if (crossPlAllocatedTotal > resolvedSourceLine.actualReceivedQuantity) {
      return {
        valid: false,
        violationCode: 'CROSS_PL_RETURN_OVER_ALLOCATION',
        message: `Tổng phân bổ hàng hoàn cho SKU ${plLine.skuCode} từ phiếu ${sourceTransfer.documentCode} vượt quá số lượng thực nhận (${crossPlAllocatedTotal}/${resolvedSourceLine.actualReceivedQuantity}).`,
        resolvedAllocations: [],
        totalAllocatedQuantity: 0,
        totalRemainingAllocationQuantity: 0,
      };
    }

    const previouslyConsumedQuantity =
      consumedByAllocationId.get(trimmedAllocId) ?? 0;
    const remainingAllocationQuantity = Math.max(
      0,
      alloc.allocatedQuantity - previouslyConsumedQuantity
    );

    const exactTempCentralAvailable = getInventoryBucketQuantity(
      dataset.inventoryRecords,
      {
        warehouseId: packingList.warehouseId,
        skuId: plLine.skuId,
        inventoryType: InventoryType.TEMP_CENTRAL,
        sourceReferenceId: srcTransferId,
      },
      skuMap
    );

    resolvedAllocations.push({
      allocation: alloc,
      sourceTransferDocumentId: srcTransferId,
      sourceTransferLineId: expectedSourceLineId,
      sourceTransferCode: sourceTransfer.documentCode,
      skuId: plLine.skuId,
      allocatedQuantity: alloc.allocatedQuantity,
      actualSourceReceivedQuantity: resolvedSourceLine.actualReceivedQuantity,
      crossPlAllocatedTotal,
      previouslyConsumedQuantity,
      remainingAllocationQuantity,
      exactTempCentralAvailable,
    });

    totalAllocatedQuantity += alloc.allocatedQuantity;
    totalRemainingAllocationQuantity += remainingAllocationQuantity;
  }

  if (totalAllocatedQuantity < plLine.expectedQuantity) {
    return {
      valid: false,
      violationCode: 'UNDER_ALLOCATED_RETURN_LINE',
      message: `Tổng số lượng phân bổ nguồn hàng hoàn cho dòng ${plLine.skuCode} (${totalAllocatedQuantity}) nhỏ hơn số lượng dự kiến (${plLine.expectedQuantity}).`,
      resolvedAllocations: [],
      totalAllocatedQuantity,
      totalRemainingAllocationQuantity,
    };
  }

  return {
    valid: true,
    resolvedAllocations,
    totalAllocatedQuantity,
    totalRemainingAllocationQuantity,
  };
}

/**
 * Plans exact provenance-matched consumption slices across validated allocations
 * for a requested receipt quantity on a `RETURN_RETAGGING` Packing List line.
 */
export function planReturnAllocationConsumption(
  dataset: SharedDomainDataset,
  packingList: PackingListDocument,
  plLine: PackingListLine,
  requestedQuantity: number
): ReturnAllocationPlanResult {
  const validation = validatePackingListLineReturnAllocations(
    dataset,
    packingList,
    plLine
  );
  if (!validation.valid) {
    return {
      ok: false,
      errorCode: 'AUTHORITATIVE_PL_INTEGRITY_ERROR',
      violationCode: validation.violationCode,
      message:
        validation.message ??
        `Nguồn phân bổ hàng hoàn cho SKU ${plLine.skuCode} không hợp lệ.`,
    };
  }

  if (requestedQuantity <= 0) {
    return {
      ok: true,
      slices: [],
      resolvedAllocations: validation.resolvedAllocations,
    };
  }

  if (requestedQuantity > validation.totalRemainingAllocationQuantity) {
    return {
      ok: false,
      errorCode: 'RETURN_RETAGGING_EXCESS_NOT_ALLOWED',
      message: `Số lượng nhập dán lại nhãn (${requestedQuantity}) của SKU ${plLine.skuCode} vượt quá phần phân bổ hàng hoàn còn lại (${validation.totalRemainingAllocationQuantity}).`,
    };
  }

  // Track live provenance TEMP_CENTRAL pool per sourceTransferDocumentId in case
  // two allocations on the same line reference the same source transfer.
  const remainingTempBySource = new Map<string, number>();
  for (const entry of validation.resolvedAllocations) {
    if (!remainingTempBySource.has(entry.sourceTransferDocumentId)) {
      remainingTempBySource.set(
        entry.sourceTransferDocumentId,
        entry.exactTempCentralAvailable
      );
    }
  }

  const slices: ReturnAllocationConsumptionSlice[] = [];
  let remainingToPlan = requestedQuantity;

  for (const entry of validation.resolvedAllocations) {
    if (remainingToPlan <= 0) break;
    const availAlloc = entry.remainingAllocationQuantity;
    const availTemp =
      remainingTempBySource.get(entry.sourceTransferDocumentId) ?? 0;
    const take = Math.min(remainingToPlan, availAlloc, availTemp);
    if (take > 0) {
      slices.push({
        allocationId: entry.allocation.allocationId,
        sourceTransferDocumentId: entry.sourceTransferDocumentId,
        sourceTransferLineId: entry.sourceTransferLineId,
        quantity: take,
      });
      remainingTempBySource.set(
        entry.sourceTransferDocumentId,
        availTemp - take
      );
      remainingToPlan -= take;
    }
  }

  if (remainingToPlan > 0) {
    const firstSource = validation.resolvedAllocations[0];
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_TEMP_CENTRAL_INVENTORY',
      message: `Tồn tạm Kho Trung Tâm (TEMP_CENTRAL) gắn đúng nguồn phiếu chuyển hoàn ${firstSource?.sourceTransferCode ?? ''} cho SKU ${plLine.skuCode} không đủ (thiếu ${remainingToPlan} sản phẩm).`,
    };
  }

  return {
    ok: true,
    slices,
    resolvedAllocations: validation.resolvedAllocations,
  };
}

/**
 * Deterministic signature token capturing full live return allocation & provenance state
 * so any drift between confirmation preview and commit triggers STALE_COMPLETION_PLAN.
 */
export function buildReturnAllocationSignatureToken(
  dataset: SharedDomainDataset,
  packingList: PackingListDocument,
  plLine: PackingListLine
): string {
  const validation = validatePackingListLineReturnAllocations(
    dataset,
    packingList,
    plLine
  );
  if (!validation.valid) {
    return `RETALLOC_INVALID:${validation.violationCode ?? 'ERR'}`;
  }
  const parts = validation.resolvedAllocations.map(
    (e) =>
      `${e.allocation.allocationId}@${e.sourceTransferDocumentId}:${e.sourceTransferLineId}:ALLOC=${e.allocatedQuantity}:CROSS=${e.crossPlAllocatedTotal}:CONS=${e.previouslyConsumedQuantity}:REM=${e.remainingAllocationQuantity}:TEMP=${e.exactTempCentralAvailable}`
  );
  return `RETALLOC=[${parts.join(',')}]`;
}
