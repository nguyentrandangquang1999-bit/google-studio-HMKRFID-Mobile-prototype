import {
  getActiveInventoryQuantity,
  getInventoryBucketQuantity,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import { isSkuSelectableForNewDocument } from '../../../domain/models/parentProduct';
import {
  NonRfidTransferLine,
  RecordedEpc,
  RfidTransferLine,
  TransferDocument,
  TransferGoodsType,
  TransferListFilters,
  TransferStatus,
  TransferWorkingDraft,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  SKU,
  TrackingMode,
  Warehouse,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { isValidP1Outcome } from './transferScanValidator';

export interface SkuEpcGroup {
  skuKey: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  epcs: RecordedEpc[];
  validEpcs: RecordedEpc[];
  invalidEpcs: RecordedEpc[];
  validCount: number;
  invalidCount: number;
  hasInvalid: boolean;
}

export interface GroupedEpcSummary {
  allGroups: SkuEpcGroup[];
  validGroups: SkuEpcGroup[];
  invalidGroups: SkuEpcGroup[];
  totalValidEpcCount: number;
  totalInvalidEpcCount: number;
  distinctSkuCount: number;
}

export interface EligibleNonRfidSkuItem {
  sku: SKU;
  availableStock: number;
}

export interface TransferComputedTotals {
  totalSkuCount: number;
  totalValidEpcCount: number;
  totalInvalidEpcCount: number;
  totalNonRfidQuantity: number;
  totalValue: number;
}

export type TransferListStatusTab =
  | 'ALL'
  | 'DRAFT'
  | 'IN_TRANSIT'
  | 'CANCELLED';

export interface TransferFilterValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof TransferListFilters | 'priceRange', string>>;
}

export interface TransferStatusMeta {
  status: TransferStatus;
  label: string;
  badgeClass: string;
}

/**
 * Canonical Transfer Document Status Resolver (Phase 08 Refinement #07 BUG-01):
 * Single source of truth ensuring List, Detail, Metadata, Filters, and Services never diverge.
 * - DRAFT -> "Tạm"
 * - IN_TRANSIT (outbound completed at source warehouse) -> "Đang đi"
 * - COMPLETED (receiving completed at destination warehouse in P2) -> "Hoàn thành"
 * - CANCELLED -> "Đã hủy"
 */
export function resolveTransferStatusMeta(
  status: TransferStatus
): TransferStatusMeta {
  switch (status) {
    case TransferStatus.DRAFT:
      return {
        status,
        label: 'Tạm',
        badgeClass: 'bg-[#FEF9C2] text-[#A65F00]',
      };
    case TransferStatus.IN_TRANSIT:
      return {
        status,
        label: 'Đang đi',
        badgeClass: 'bg-[#DBEAFE] text-[#1447E6]',
      };
    case TransferStatus.COMPLETED:
      return {
        status,
        label: 'Hoàn thành',
        badgeClass: 'bg-[#DCFCE7] text-[#008236]',
      };
    case TransferStatus.CANCELLED:
      return {
        status,
        label: 'Đã hủy',
        badgeClass: 'bg-[#FEE2E2] text-[#B91C1C]',
      };
  }
}

export interface FilteredTransferListResult {
  items: TransferDocument[];
  allCount: number;
  draftCount: number;
  inTransitCount: number;
  cancelledCount: number;
  activeFilterCount: number;
}

export function getSkuGroupKey(epc: RecordedEpc): string {
  return epc.skuId ?? 'UNRESOLVED::UNKNOWN';
}

/**
 * Deterministic P1 SKU-level grouping rule (Section XVI + Override V1.1):
 * - If a SKU has >= 1 invalid/unresolved EPC, it appears ONLY in `invalidGroups`
 *   while preserving both `validCount` and `invalidCount` for the Updated 29/04 red card.
 * - If a SKU has 0 invalid EPCs and >= 1 valid EPC, it appears in `validGroups`.
 * - If a SKU has 0 remaining EPCs, it is omitted completely.
 */
export function groupRecordedEpcsBySku(
  recordedEpcs: RecordedEpc[]
): GroupedEpcSummary {
  const groupsByKey = new Map<string, SkuEpcGroup>();

  for (const epc of recordedEpcs) {
    const skuKey = getSkuGroupKey(epc);
    let group = groupsByKey.get(skuKey);
    if (!group) {
      group = {
        skuKey,
        skuId: epc.skuId,
        skuCode: epc.skuCode,
        skuName: epc.skuName,
        epcs: [],
        validEpcs: [],
        invalidEpcs: [],
        validCount: 0,
        invalidCount: 0,
        hasInvalid: false,
      };
      groupsByKey.set(skuKey, group);
    }

    group.epcs.push(epc);
    if (isValidP1Outcome(epc.validationOutcome)) {
      group.validEpcs.push(epc);
      group.validCount += 1;
    } else {
      group.invalidEpcs.push(epc);
      group.invalidCount += 1;
      group.hasInvalid = true;
    }
  }

  const allGroups = Array.from(groupsByKey.values()).filter(
    (g) => g.epcs.length > 0
  );
  const validGroups = allGroups.filter(
    (g) => g.invalidCount === 0 && g.validCount > 0
  );
  const invalidGroups = allGroups.filter((g) => g.invalidCount > 0);

  let totalValidEpcCount = 0;
  let totalInvalidEpcCount = 0;
  for (const g of allGroups) {
    totalValidEpcCount += g.validCount;
    totalInvalidEpcCount += g.invalidCount;
  }

  return {
    allGroups,
    validGroups,
    invalidGroups,
    totalValidEpcCount,
    totalInvalidEpcCount,
    distinctSkuCount: allGroups.length,
  };
}

export function flattenRfidLines(rfidLines: RfidTransferLine[]): RecordedEpc[] {
  const flat: RecordedEpc[] = [];
  for (const line of rfidLines) {
    for (const epc of line.recordedEpcs) {
      flat.push(epc);
    }
  }
  return flat;
}

export function buildRfidLinesFromRecordedEpcs(
  recordedEpcs: RecordedEpc[]
): RfidTransferLine[] {
  const summary = groupRecordedEpcsBySku(recordedEpcs);
  return summary.allGroups.map((group) => ({
    skuId: group.skuId,
    skuCode: group.skuCode,
    skuName: group.skuName,
    recordedEpcs: group.epcs.map((epc) => ({ ...epc })),
  }));
}

export function getAvailableStockForSku(
  dataset: SharedDomainDataset,
  warehouseId: string,
  skuId: string,
  options?: { inventoryType?: InventoryType }
): number {
  if (options?.inventoryType) {
    return getInventoryBucketQuantity(dataset, {
      warehouseId,
      skuId,
      inventoryType: options.inventoryType,
    });
  }
  return getActiveInventoryQuantity(dataset, warehouseId, skuId);
}

/**
 * Returns selectable NON_RFID SKUs (ACTIVE or DISCONTINUED, never DEACTIVATED)
 * with availableStock > 0 in the active source warehouse, filtered diacritic-insensitively.
 */
export function getEligibleNonRfidCatalog(
  dataset: SharedDomainDataset,
  sourceWarehouseId: string,
  rawQuery = ''
): EligibleNonRfidSkuItem[] {
  const normalizedQuery = normalizeVietnameseSearchText(rawQuery);
  const items: EligibleNonRfidSkuItem[] = [];

  for (const sku of dataset.skus) {
    if (sku.trackingMode !== TrackingMode.NON_RFID) {
      continue;
    }
    if (!isSkuSelectableForNewDocument(sku)) {
      continue;
    }
    const availableStock = getAvailableStockForSku(
      dataset,
      sourceWarehouseId,
      sku.id
    );
    if (availableStock <= 0) {
      continue;
    }
    if (normalizedQuery) {
      const codeMatch = normalizeVietnameseSearchText(sku.code).includes(
        normalizedQuery
      );
      const nameMatch = normalizeVietnameseSearchText(sku.name).includes(
        normalizedQuery
      );
      if (!codeMatch && !nameMatch) {
        continue;
      }
    }
    items.push({ sku, availableStock });
  }

  return items;
}

/**
 * Computes live SKU counts, item totals, and VND valuation dynamically from
 * recorded EPCs or Non-RFID lines (never hardcoded).
 */
export function computeTransferTotals(
  input:
    | Pick<TransferWorkingDraft, 'goodsType' | 'recordedEpcs' | 'nonRfidLines'>
    | Pick<TransferDocument, 'goodsType' | 'rfidLines' | 'nonRfidLines'>,
  skus: SKU[]
): TransferComputedTotals {
  const skuMap = new Map<string, SKU>();
  for (const sku of skus) {
    skuMap.set(sku.id, sku);
  }

  if (input.goodsType === TransferGoodsType.RFID) {
    const epcs =
      'recordedEpcs' in input
        ? input.recordedEpcs
        : flattenRfidLines(input.rfidLines);
    const grouped = groupRecordedEpcsBySku(epcs);

    let totalValue = 0;
    for (const epc of epcs) {
      if (isValidP1Outcome(epc.validationOutcome) && epc.skuId) {
        const sku = skuMap.get(epc.skuId);
        totalValue += sku?.unitValue ?? 0;
      }
    }

    return {
      totalSkuCount: grouped.distinctSkuCount,
      totalValidEpcCount: grouped.totalValidEpcCount,
      totalInvalidEpcCount: grouped.totalInvalidEpcCount,
      totalNonRfidQuantity: 0,
      totalValue,
    };
  }

  const lines: NonRfidTransferLine[] = input.nonRfidLines;
  let totalNonRfidQuantity = 0;
  let totalValue = 0;

  for (const line of lines) {
    totalNonRfidQuantity += line.requestedQuantity;
    const sku = skuMap.get(line.skuId);
    const unitValue = sku?.unitValue ?? line.unitValueSnapshot ?? 0;
    totalValue += line.requestedQuantity * unitValue;
  }

  return {
    totalSkuCount: lines.length,
    totalValidEpcCount: 0,
    totalInvalidEpcCount: 0,
    totalNonRfidQuantity,
    totalValue,
  };
}

export function formatVnd(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `${new Intl.NumberFormat('en-US').format(safeAmount)} ₫`;
}

export function formatCountTwoDigits(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return String(safe).padStart(2, '0');
}

export function formatDateTimeVi(iso: string | null | undefined): string {
  if (!iso) return '(đang cập nhật)';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '(đang cập nhật)';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

/**
 * Converts an ISO timestamp to a local calendar date key `YYYY-MM-DD`.
 */
export function toLocalDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Strictly parses a `dd/mm/yyyy` calendar date string into `YYYY-MM-DD`.
 * Rejects malformed strings and invalid calendar dates such as 31/02/2026.
 */
export function parseDdMmYyyyToDateKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1970 || year > 2100) {
    return null;
  }

  const probe = new Date(year, month - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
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

export function validateTransferFilters(
  filters: TransferListFilters
): TransferFilterValidationResult {
  const errors: Partial<Record<keyof TransferListFilters | 'priceRange', string>> =
    {};

  if (filters.createdDate.trim() && !parseDdMmYyyyToDateKey(filters.createdDate)) {
    errors.createdDate = 'Ngày tạo phải đúng định dạng dd/mm/yyyy.';
  }
  if (
    filters.outboundCompletedDate.trim() &&
    !parseDdMmYyyyToDateKey(filters.outboundCompletedDate)
  ) {
    errors.outboundCompletedDate =
      'Ngày hoàn thành chuyển phải đúng định dạng dd/mm/yyyy.';
  }
  if (
    filters.receivedDate.trim() &&
    !parseDdMmYyyyToDateKey(filters.receivedDate)
  ) {
    errors.receivedDate = 'Ngày hoàn thành nhận phải đúng định dạng dd/mm/yyyy.';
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

export function countActiveFilters(filters: TransferListFilters): number {
  let count = 0;
  if (filters.creatorQuery.trim()) count += 1;
  if (filters.receiverQuery.trim()) count += 1;
  if (filters.createdDate.trim()) count += 1;
  if (filters.outboundCompletedDate.trim()) count += 1;
  if (filters.receivedDate.trim()) count += 1;
  if (filters.destinationWarehouseId.trim()) count += 1;
  if (filters.minValue.trim() || filters.maxValue.trim()) count += 1;
  return count;
}

export function filterTransferDocuments(
  docs: TransferDocument[],
  params: {
    sourceWarehouseId: string;
    searchQuery: string;
    statusTab: TransferListStatusTab;
    filters: TransferListFilters;
    warehouses: Warehouse[];
  }
): FilteredTransferListResult {
  const { sourceWarehouseId, searchQuery, statusTab, filters, warehouses } =
    params;

  const warehouseNameById = new Map<string, string>();
  for (const wh of warehouses) {
    warehouseNameById.set(wh.id, wh.name);
  }

  const normalizedSearch = normalizeVietnameseSearchText(searchQuery);
  const normalizedCreator = normalizeVietnameseSearchText(filters.creatorQuery);
  const normalizedReceiver = normalizeVietnameseSearchText(filters.receiverQuery);
  const createdDateKey = parseDdMmYyyyToDateKey(filters.createdDate);
  const outboundDateKey = parseDdMmYyyyToDateKey(filters.outboundCompletedDate);
  const receivedDateKey = parseDdMmYyyyToDateKey(filters.receivedDate);
  const minVal = parseOptionalNonNegativeNumber(filters.minValue).value;
  const maxVal = parseOptionalNonNegativeNumber(filters.maxValue).value;

  // Scope strictly to active source warehouse, exclude system AUTO_CORRECTION records, and apply search + 7 filters
  const matchedBeforeStatusTab = docs.filter((doc) => {
    if (doc.sourceWarehouseId !== sourceWarehouseId) {
      return false;
    }
    if (doc.transferOrigin === 'AUTO_CORRECTION') {
      return false;
    }

    const srcName =
      warehouseNameById.get(doc.sourceWarehouseId) ?? doc.sourceWarehouseId;
    const dstName =
      warehouseNameById.get(doc.destinationWarehouseId) ??
      doc.destinationWarehouseId;

    if (normalizedSearch) {
      const searchable = normalizeVietnameseSearchText(
        `${doc.documentCode} ${doc.createdByName} ${doc.receivedByName ?? ''} ${srcName} ${dstName}`
      );
      if (!searchable.includes(normalizedSearch)) {
        return false;
      }
    }

    if (normalizedCreator) {
      if (
        !normalizeVietnameseSearchText(doc.createdByName).includes(
          normalizedCreator
        )
      ) {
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

    if (createdDateKey) {
      if (toLocalDateKey(doc.createdAt) !== createdDateKey) {
        return false;
      }
    }

    if (outboundDateKey) {
      if (
        !doc.outboundCompletedAt ||
        toLocalDateKey(doc.outboundCompletedAt) !== outboundDateKey
      ) {
        return false;
      }
    }

    if (receivedDateKey) {
      // Missing receivedAt NEVER matches a received-date filter
      if (!doc.receivedAt || toLocalDateKey(doc.receivedAt) !== receivedDateKey) {
        return false;
      }
    }

    if (filters.destinationWarehouseId.trim()) {
      if (doc.destinationWarehouseId !== filters.destinationWarehouseId.trim()) {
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

  let draftCount = 0;
  let inTransitCount = 0;
  let cancelledCount = 0;
  for (const doc of matchedBeforeStatusTab) {
    if (doc.status === TransferStatus.DRAFT) draftCount += 1;
    if (doc.status === TransferStatus.IN_TRANSIT) inTransitCount += 1;
    if (doc.status === TransferStatus.CANCELLED) cancelledCount += 1;
  }

  const items = matchedBeforeStatusTab.filter((doc) => {
    if (statusTab === 'DRAFT') return doc.status === TransferStatus.DRAFT;
    if (statusTab === 'IN_TRANSIT')
      return doc.status === TransferStatus.IN_TRANSIT;
    if (statusTab === 'CANCELLED')
      return doc.status === TransferStatus.CANCELLED;
    return true;
  });

  return {
    items,
    allCount: matchedBeforeStatusTab.length,
    draftCount,
    inTransitCount,
    cancelledCount,
    activeFilterCount: countActiveFilters(filters),
  };
}
