import {
  CancelledReceivingAttemptRecord,
  deriveReceiptCodeFromTransferCode,
  DispatchedEpcHandoffItem,
  DispatchedNonRfidHandoffItem,
  isTransferDocument,
  P2RecordedEpc,
  ReceivingListFilters,
  TransferDocument,
  TransferReceiptDiscrepancyType,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  Warehouse,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import {
  parseDdMmYyyyToDateKey,
  toLocalDateKey,
} from '../../transfer-out/services/transferSelectors';
import { isValidP2Outcome } from './receivingValidation';

export type ReceivingListStatusTab =
  | 'ALL'
  | 'IN_TRANSIT'
  | 'COMPLETED'
  | 'CANCELLED';

export type ReceivingResultTabKey = 'UNSCANNED' | 'VALID' | 'INVALID';

export type ReceivingSkuGroupClassification =
  | 'INVALID_OR_MIXED'
  | 'UNSCANNED_OR_INCOMPLETE'
  | 'VALID_COMPLETE';

export interface ReceivingSkuGroup {
  skuKey: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  expectedEpcs: DispatchedEpcHandoffItem[];
  expectedEpcIds: string[];
  validReceivedEpcs: P2RecordedEpc[];
  validReceivedEpcIds: string[];
  invalidRecordedEpcs: P2RecordedEpc[];
  missingExpectedEpcIds: string[];
  expectedCount: number;
  validCount: number;
  invalidCount: number;
  missingCount: number;
  classification: ReceivingSkuGroupClassification;
}

export interface ReceivingSkuGroupSummary {
  allGroups: ReceivingSkuGroup[];
  unscannedGroups: ReceivingSkuGroup[];
  validGroups: ReceivingSkuGroup[];
  invalidGroups: ReceivingSkuGroup[];
  totalExpectedEpcCount: number;
  totalValidEpcCount: number;
  totalInvalidEpcCount: number;
  totalMissingEpcCount: number;
  distinctExpectedSkuCount: number;
}

export interface ReceivingFilterValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof ReceivingListFilters | 'priceRange', string>>;
}

export interface FilteredReceivingListResult {
  items: TransferDocument[];
  cancelledAttempts: CancelledReceivingAttemptRecord[];
  allCount: number;
  inTransitCount: number;
  completedCount: number;
  cancelledCount: number;
  activeFilterCount: number;
}

export interface NonRfidLineComparison {
  skuId: string;
  skuCode: string;
  skuName: string;
  expectedQuantity: number;
  actualQuantity: number;
  difference: number;
  status: 'MATCH' | 'SHORTAGE' | 'EXCESS';
  discrepancyType: TransferReceiptDiscrepancyType | null;
}

/**
 * Returns all inbound receiving-eligible or completed transfers scoped strictly
 * by destinationWarehouseId === activeWarehouseId.
 * P1 DRAFT transfers or transfers without a valid dispatch handoff NEVER appear in P2.
 */
export function getInboundTransfersForWarehouse(
  dataset: SharedDomainDataset,
  destinationWarehouseId: string
): TransferDocument[] {
  return dataset.transferDocuments
    .filter(isTransferDocument)
    .filter(
      (doc) =>
        doc.destinationWarehouseId === destinationWarehouseId &&
        doc.transferOrigin !== 'AUTO_CORRECTION' &&
        doc.status !== TransferStatus.DRAFT &&
        doc.status !== TransferStatus.CANCELLED &&
        doc.handoff !== null
    );
}

/**
 * Resolves the stable PN-xxxx code for a transfer document.
 */
export function getReceiptCodeForTransfer(doc: TransferDocument): string {
  return (
    doc.receipt?.receiptCode ?? deriveReceiptCodeFromTransferCode(doc.documentCode)
  );
}

function parseOptionalNonNegativeNumber(raw: string): {
  valid: boolean;
  value: number | null;
} {
  const trimmed = raw.trim().replace(/[,\s]/g, '');
  if (!trimmed) return { valid: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { valid: false, value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

/**
 * Validates the 6-field P2 Receiving Filter Sheet (Section XII, Node 2458:2568).
 */
export function validateReceivingFilters(
  filters: ReceivingListFilters
): ReceivingFilterValidationResult {
  const errors: Partial<Record<keyof ReceivingListFilters | 'priceRange', string>> =
    {};

  if (
    filters.outboundCompletedDate.trim() &&
    !parseDdMmYyyyToDateKey(filters.outboundCompletedDate)
  ) {
    errors.outboundCompletedDate =
      'Ngày bắt đầu nhận phải đúng định dạng dd/mm/yyyy hợp lệ.';
  }

  if (
    filters.receivedDate.trim() &&
    !parseDdMmYyyyToDateKey(filters.receivedDate)
  ) {
    errors.receivedDate =
      'Ngày hoàn thành nhận phải đúng định dạng dd/mm/yyyy hợp lệ.';
  }

  const parsedMin = parseOptionalNonNegativeNumber(filters.minValue);
  const parsedMax = parseOptionalNonNegativeNumber(filters.maxValue);

  if (!parsedMin.valid) {
    errors.minValue = 'Giá trị tối thiểu phải là số không âm hợp lệ.';
  }
  if (!parsedMax.valid) {
    errors.maxValue = 'Giá trị tối đa phải là số không âm hợp lệ.';
  }
  if (
    parsedMin.valid &&
    parsedMax.valid &&
    parsedMin.value !== null &&
    parsedMax.value !== null &&
    parsedMin.value > parsedMax.value
  ) {
    errors.priceRange = 'Tiền hàng tối thiểu không được lớn hơn tối đa.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function countActiveReceivingFilters(
  filters: ReceivingListFilters
): number {
  let count = 0;
  if (filters.receiverQuery.trim()) count += 1;
  if (filters.senderQuery.trim()) count += 1;
  if (filters.outboundCompletedDate.trim()) count += 1;
  if (filters.receivedDate.trim()) count += 1;
  if (filters.sourceWarehouseId.trim()) count += 1;
  if (filters.minValue.trim() || filters.maxValue.trim()) count += 1;
  return count;
}

/**
 * Filters and counts destination-scoped inbound receiving documents.
 * - Maps "Ngày bắt đầu nhận (= Hoàn thành phiếu chuyển)" strictly to `outboundCompletedAt`.
 * - Maps "Ngày hoàn thành nhận" strictly to `receivedAt` (missing receivedAt never matches).
 * - Filters "Kho chuyển" strictly by `sourceWarehouseId`.
 */
export function filterInboundTransfers(
  docs: TransferDocument[],
  params: {
    destinationWarehouseId: string;
    searchQuery: string;
    statusTab: ReceivingListStatusTab;
    filters: ReceivingListFilters;
    warehouses: Warehouse[];
  }
): FilteredReceivingListResult {
  const { destinationWarehouseId, searchQuery, statusTab, filters, warehouses } =
    params;

  const warehouseNameById = new Map<string, string>();
  for (const wh of warehouses) {
    warehouseNameById.set(wh.id, wh.name);
  }

  const normalizedSearch = normalizeVietnameseSearchText(searchQuery);
  const normalizedReceiver = normalizeVietnameseSearchText(filters.receiverQuery);
  const normalizedSender = normalizeVietnameseSearchText(filters.senderQuery);
  const outboundDateKey = parseDdMmYyyyToDateKey(filters.outboundCompletedDate);
  const receivedDateKey = parseDdMmYyyyToDateKey(filters.receivedDate);
  const minVal = parseOptionalNonNegativeNumber(filters.minValue).value;
  const maxVal = parseOptionalNonNegativeNumber(filters.maxValue).value;

  const matchedBeforeStatusTab = docs.filter((doc) => {
    if (
      doc.destinationWarehouseId !== destinationWarehouseId ||
      doc.transferOrigin === 'AUTO_CORRECTION' ||
      doc.status === TransferStatus.DRAFT ||
      doc.status === TransferStatus.CANCELLED ||
      doc.handoff === null
    ) {
      return false;
    }

    const receiptCode = getReceiptCodeForTransfer(doc);
    const srcName =
      warehouseNameById.get(doc.sourceWarehouseId) ?? doc.sourceWarehouseId;
    const dstName =
      warehouseNameById.get(doc.destinationWarehouseId) ??
      doc.destinationWarehouseId;

    if (normalizedSearch) {
      const searchable = normalizeVietnameseSearchText(
        `${receiptCode} ${doc.documentCode} ${doc.createdByName} ${doc.receivedByName ?? ''} ${srcName} ${dstName}`
      );
      if (!searchable.includes(normalizedSearch)) {
        return false;
      }
    }

    if (normalizedReceiver) {
      if (
        !doc.receivedByName ||
        !normalizeVietnameseSearchText(doc.receivedByName).includes(
          normalizedReceiver
        )
      ) {
        return false;
      }
    }

    if (normalizedSender) {
      if (
        !normalizeVietnameseSearchText(doc.createdByName).includes(
          normalizedSender
        )
      ) {
        return false;
      }
    }

    if (outboundDateKey) {
      // Strictly mapped to outboundCompletedAt (NOT createdAt)
      if (
        !doc.outboundCompletedAt ||
        toLocalDateKey(doc.outboundCompletedAt) !== outboundDateKey
      ) {
        return false;
      }
    }

    if (receivedDateKey) {
      // Missing receivedAt NEVER matches a received completion date
      if (!doc.receivedAt || toLocalDateKey(doc.receivedAt) !== receivedDateKey) {
        return false;
      }
    }

    if (filters.sourceWarehouseId.trim()) {
      if (doc.sourceWarehouseId !== filters.sourceWarehouseId.trim()) {
        return false;
      }
    }

    if (minVal !== null && doc.totalValue < minVal) {
      return false;
    }
    if (maxVal !== null && doc.totalValue > maxVal) {
      return false;
    }

    return true;
  });

  // Sort newest updatedAt first
  matchedBeforeStatusTab.sort((a, b) => {
    const tA = new Date(a.updatedAt).getTime();
    const tB = new Date(b.updatedAt).getTime();
    return tB - tA;
  });

  let inTransitCount = 0;
  let completedCount = 0;
  const allCancelledAttempts: CancelledReceivingAttemptRecord[] = [];
  for (const doc of matchedBeforeStatusTab) {
    if (doc.status === TransferStatus.IN_TRANSIT) inTransitCount += 1;
    if (doc.status === TransferStatus.COMPLETED) completedCount += 1;
    if (doc.cancelledReceivingAttempts?.length) {
      allCancelledAttempts.push(...doc.cancelledReceivingAttempts);
    }
  }
  allCancelledAttempts.sort(
    (a, b) =>
      new Date(b.cancelledAt).getTime() - new Date(a.cancelledAt).getTime()
  );

  const items = matchedBeforeStatusTab.filter((doc) => {
    if (statusTab === 'IN_TRANSIT')
      return doc.status === TransferStatus.IN_TRANSIT;
    if (statusTab === 'COMPLETED')
      return doc.status === TransferStatus.COMPLETED;
    if (statusTab === 'CANCELLED') return false;
    return true;
  });

  const cancelledAttempts =
    statusTab === 'ALL' || statusTab === 'CANCELLED'
      ? allCancelledAttempts
      : [];

  return {
    items,
    cancelledAttempts,
    allCount: matchedBeforeStatusTab.length + allCancelledAttempts.length,
    inTransitCount,
    completedCount,
    cancelledCount: allCancelledAttempts.length,
    activeFilterCount: countActiveReceivingFilters(filters),
  };
}

/**
 * Authoritative P2 Expected vs Actual SKU Grouping Engine (Section XV, Updated 29/04 Master UI).
 * - Derives expected EPC identities strictly from P1 `dispatchedEpcs`.
 * - Computes `missingCount = count(expectedEpcIds minus validReceivedEpcIds)` — never subtracts invalid scans.
 * - Exclusive primary tab precedence:
 *   1. INVALID_OR_MIXED (invalidCount > 0) -> tab "Không hợp lệ"
 *   2. VALID_COMPLETE (invalidCount === 0 && validCount > 0) -> tab "Hợp lệ"
 *   3. UNSCANNED_OR_INCOMPLETE (invalidCount === 0 && validCount === 0) -> tab "Chưa quét"
 */
export function computeReceivingSkuGroups(
  dispatchedEpcs: DispatchedEpcHandoffItem[],
  recordedValidEpcs: P2RecordedEpc[],
  recordedInvalidEpcs: P2RecordedEpc[]
): ReceivingSkuGroupSummary {
  const expectedByCode = new Map<string, DispatchedEpcHandoffItem>();
  const groupBuilder = new Map<
    string,
    {
      skuKey: string;
      skuId: string | null;
      skuCode: string;
      skuName: string;
      expectedEpcs: DispatchedEpcHandoffItem[];
      validReceivedEpcs: P2RecordedEpc[];
      invalidRecordedEpcs: P2RecordedEpc[];
    }
  >();

  // 1. Seed all expected SKU groups from immutable P1 dispatchedEpcs
  for (const item of dispatchedEpcs) {
    const codeKey = item.epcCode.trim().toUpperCase();
    if (expectedByCode.has(codeKey)) continue;
    expectedByCode.set(codeKey, item);

    const skuKey = item.skuId;
    let bucket = groupBuilder.get(skuKey);
    if (!bucket) {
      bucket = {
        skuKey,
        skuId: item.skuId,
        skuCode: item.skuCode,
        skuName: item.skuName,
        expectedEpcs: [],
        validReceivedEpcs: [],
        invalidRecordedEpcs: [],
      };
      groupBuilder.set(skuKey, bucket);
    }
    bucket.expectedEpcs.push(item);
  }

  // 2. Attach unique validly recorded expected EPCs
  const seenValidCodes = new Set<string>();
  for (const epc of recordedValidEpcs) {
    if (!isValidP2Outcome(epc.validationOutcome)) continue;
    const codeKey = epc.epcCode.trim().toUpperCase();
    if (seenValidCodes.has(codeKey)) continue;

    const expectedMatch = expectedByCode.get(codeKey);
    if (!expectedMatch) continue; // Only expected identities satisfy expected receipt

    seenValidCodes.add(codeKey);
    const bucket = groupBuilder.get(expectedMatch.skuId);
    if (bucket) {
      bucket.validReceivedEpcs.push(epc);
    }
  }

  // 3. Attach unique invalid recorded EPCs (including unresolved / non-expected SKU groups)
  const seenInvalidCodes = new Set<string>();
  for (const epc of recordedInvalidEpcs) {
    const codeKey = epc.epcCode.trim().toUpperCase();
    if (seenInvalidCodes.has(codeKey)) continue;
    seenInvalidCodes.add(codeKey);

    const skuKey = epc.skuId ?? 'UNRESOLVED::UNKNOWN';
    let bucket = groupBuilder.get(skuKey);
    if (!bucket) {
      bucket = {
        skuKey,
        skuId: epc.skuId,
        skuCode: epc.skuCode || 'SKU không xác định',
        skuName: epc.skuName || 'EPC chưa xác định',
        expectedEpcs: [],
        validReceivedEpcs: [],
        invalidRecordedEpcs: [],
      };
      groupBuilder.set(skuKey, bucket);
    }
    bucket.invalidRecordedEpcs.push(epc);
  }

  const allGroups: ReceivingSkuGroup[] = [];
  const unscannedGroups: ReceivingSkuGroup[] = [];
  const validGroups: ReceivingSkuGroup[] = [];
  const invalidGroups: ReceivingSkuGroup[] = [];

  let totalExpectedEpcCount = 0;
  let totalValidEpcCount = 0;
  let totalInvalidEpcCount = 0;
  let totalMissingEpcCount = 0;
  let distinctExpectedSkuCount = 0;

  for (const bucket of groupBuilder.values()) {
    const expectedEpcIds = bucket.expectedEpcs.map((e) => e.epcId);
    const validIdSet = new Set(
      bucket.validReceivedEpcs
        .map((e) => e.epcId)
        .filter((id): id is string => Boolean(id))
    );
    const validCodeSet = new Set(
      bucket.validReceivedEpcs.map((e) => e.epcCode.trim().toUpperCase())
    );

    const missingExpectedEpcIds = bucket.expectedEpcs
      .filter(
        (exp) =>
          !validIdSet.has(exp.epcId) &&
          !validCodeSet.has(exp.epcCode.trim().toUpperCase())
      )
      .map((exp) => exp.epcId);

    const expectedCount = expectedEpcIds.length;
    const validCount = bucket.validReceivedEpcs.length;
    const invalidCount = bucket.invalidRecordedEpcs.length;
    const missingCount = missingExpectedEpcIds.length;

    if (expectedCount === 0 && validCount === 0 && invalidCount === 0) {
      continue;
    }

    let classification: ReceivingSkuGroupClassification;
    if (invalidCount > 0) {
      classification = 'INVALID_OR_MIXED';
    } else if (validCount > 0) {
      classification = 'VALID_COMPLETE';
    } else {
      classification = 'UNSCANNED_OR_INCOMPLETE';
    }

    const group: ReceivingSkuGroup = {
      skuKey: bucket.skuKey,
      skuId: bucket.skuId,
      skuCode: bucket.skuCode,
      skuName: bucket.skuName,
      expectedEpcs: bucket.expectedEpcs,
      expectedEpcIds,
      validReceivedEpcs: bucket.validReceivedEpcs,
      validReceivedEpcIds: Array.from(validIdSet),
      invalidRecordedEpcs: bucket.invalidRecordedEpcs,
      missingExpectedEpcIds,
      expectedCount,
      validCount,
      invalidCount,
      missingCount,
      classification,
    };

    allGroups.push(group);
    if (expectedCount > 0) distinctExpectedSkuCount += 1;
    totalExpectedEpcCount += expectedCount;
    totalValidEpcCount += validCount;
    totalInvalidEpcCount += invalidCount;
    totalMissingEpcCount += missingCount;

    if (classification === 'INVALID_OR_MIXED') {
      invalidGroups.push(group);
    } else if (classification === 'UNSCANNED_OR_INCOMPLETE') {
      unscannedGroups.push(group);
    } else {
      validGroups.push(group);
    }
  }

  return {
    allGroups,
    unscannedGroups,
    validGroups,
    invalidGroups,
    totalExpectedEpcCount,
    totalValidEpcCount,
    totalInvalidEpcCount,
    totalMissingEpcCount,
    distinctExpectedSkuCount,
  };
}

/**
 * Computes Non-RFID expected vs actual comparison & discrepancy records.
 * Unentered (`null` / `undefined`) SKU quantities are NEVER silently defaulted
 * to `expectedQuantity` or `0` (Refinement #17 B01).
 */
export function computeNonRfidComparisons(
  dispatchedLines: DispatchedNonRfidHandoffItem[],
  actualQuantityBySkuId: Record<string, number | null | undefined>
): {
  lines: NonRfidLineComparison[];
  discrepantLines: NonRfidLineComparison[];
  hasDiscrepancies: boolean;
  unenteredSkuIds: string[];
} {
  const lines: NonRfidLineComparison[] = [];
  const unenteredSkuIds: string[] = [];

  for (const item of dispatchedLines) {
    const expectedQuantity = item.dispatchedQuantity;
    const rawActual = actualQuantityBySkuId[item.skuId];
    if (typeof rawActual !== 'number' || !Number.isFinite(rawActual)) {
      unenteredSkuIds.push(item.skuId);
      continue;
    }

    const actualQuantity = rawActual;
    const difference = actualQuantity - expectedQuantity;
    const status =
      difference === 0 ? 'MATCH' : difference < 0 ? 'SHORTAGE' : 'EXCESS';
    const discrepancyType =
      difference === 0
        ? null
        : difference < 0
          ? TransferReceiptDiscrepancyType.SHORTAGE
          : TransferReceiptDiscrepancyType.EXCESS;

    lines.push({
      skuId: item.skuId,
      skuCode: item.skuCode,
      skuName: item.skuName,
      expectedQuantity,
      actualQuantity,
      difference,
      status,
      discrepancyType,
    });
  }

  const discrepantLines = lines.filter((l) => l.status !== 'MATCH');
  return {
    lines,
    discrepantLines,
    hasDiscrepancies: discrepantLines.length > 0,
    unenteredSkuIds,
  };
}
