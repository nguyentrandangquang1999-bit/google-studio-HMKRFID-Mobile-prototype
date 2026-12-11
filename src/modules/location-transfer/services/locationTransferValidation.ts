import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import {
  LocationScanMode,
  P3EpcValidationOutcome,
  P3GroupedEpcSummary,
  P3RecordedEpc,
  P3SkuEpcGroup,
} from '../../../domain/models/locationTransfer';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';

export const UNRESOLVED_P3_SKU_KEY = 'UNRESOLVED::UNKNOWN';

export function isValidP3Outcome(outcome: P3EpcValidationOutcome): boolean {
  return outcome === P3EpcValidationOutcome.VALID_LOCATION_TRANSFER;
}

export function getP3SkuGroupKey(epc: P3RecordedEpc): string {
  return epc.skuId ?? UNRESOLVED_P3_SKU_KEY;
}

function buildP3WrongWarehousePrefix(
  dataset: SharedDomainDataset,
  epcWarehouseId: string | null,
  activeWarehouseId: string
): string | null {
  if (!epcWarehouseId || epcWarehouseId === activeWarehouseId) {
    return null;
  }
  const wh = dataset.warehouses.find((w) => w.id === epcWarehouseId);
  const whLabel = wh?.name ?? epcWarehouseId;
  return `EPC thuộc ${whLabel} (khác kho đang làm việc)`;
}

function combineP3WrongWarehouseReason(
  wrongWarehousePrefix: string | null,
  lifecycleReason: string
): string {
  if (!wrongWarehousePrefix) {
    return lifecycleReason;
  }
  return `${wrongWarehousePrefix} và ${lifecycleReason}`;
}

/**
 * Pure read-only validation of a single raw EPC code against live SharedDomainDataset for P3 internal location transfer.
 * Phase 07 R2.0 (`APP-M2-F1`):
 * - Allows internal location transfer of same-warehouse `RETURNED` EPCs without Auto-Fix or activation.
 * - Recognizes `CANCELLED_OPERATIONAL` / `DISPOSED`, `IN_TRANSACTION`, unmapped supplier tags, and `DEACTIVATED` SKUs.
 * - Surfaces dual wrong-warehouse + invalid lifecycle reasons when co-occurring.
 * - Operational Auto-Fix for `LOST` and foreign-warehouse `ACTIVE` EPCs is committed durably at `Ghi nhận` via `commitP3ScanRecordAutoFix`.
 */
export function validateScannedEpcForLocationTransfer(
  dataset: SharedDomainDataset,
  params: {
    epcCode: string;
    activeWarehouseId: string;
    destinationLocationId: string;
    scanMode: LocationScanMode;
    selectedSkuId: string | null;
    capturedAt?: string;
  }
): P3RecordedEpc {
  const normalizedCode = params.epcCode.trim();
  const lookupUpper = normalizedCode.toUpperCase();
  const capturedAt = params.capturedAt ?? new Date().toISOString();

  const epc = dataset.epcs.find(
    (e) => e.epcCode.trim().toUpperCase() === lookupUpper
  );

  if (!epc) {
    let foundBatchCode: string | null = null;
    for (const rawBatch of dataset.epcBatches) {
      if (!isEpcBatchDocument(rawBatch)) continue;
      if (
        rawBatch.expectedEpcMemberships.some(
          (m) => m.canonicalEpcCode.trim().toUpperCase() === lookupUpper
        )
      ) {
        foundBatchCode = rawBatch.documentCode;
        break;
      }
    }

    return {
      epcId: null,
      epcCode: normalizedCode,
      skuId: null,
      skuCode: 'Không xác định',
      skuName: foundBatchCode
        ? `Tem lô ${foundBatchCode} chưa nhập hàng`
        : 'EPC chưa có trong danh mục hệ thống',
      sourceLocationId: null,
      sourceWarehouseId: null,
      observedLifecycle: null,
      validationOutcome: P3EpcValidationOutcome.INVALID_UNKNOWN_EPC,
      validationReason: foundBatchCode
        ? `Tem EPC thuộc lô ${foundBatchCode} chưa gán sản phẩm`
        : 'EPC không tồn tại',
      capturedAt,
    };
  }

  const sku = dataset.skus.find((s) => s.id === epc.skuId);
  if (!sku || sku.trackingMode !== TrackingMode.RFID) {
    return {
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku?.id ?? null,
      skuCode: sku?.code ?? 'Không xác định',
      skuName: sku?.name ?? 'Không thể xác định SKU RFID hợp lệ',
      sourceLocationId: epc.locationId,
      sourceWarehouseId: epc.warehouseId,
      observedLifecycle: epc.lifecycleState,
      validationOutcome: P3EpcValidationOutcome.INVALID_UNRESOLVED,
      validationReason: 'Không thể xác thực EPC',
      capturedAt,
    };
  }

  const base: Omit<P3RecordedEpc, 'validationOutcome' | 'validationReason'> = {
    epcId: epc.id,
    epcCode: epc.epcCode,
    skuId: sku.id,
    skuCode: sku.code,
    skuName: sku.name,
    sourceLocationId: epc.locationId,
    sourceWarehouseId: epc.warehouseId,
    observedLifecycle: epc.lifecycleState,
    capturedAt,
  };

  if (!isSkuOperationalForTransactions(sku)) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_UNRESOLVED,
      validationReason: `SKU ${sku.code} đã ngừng hoạt động (Deactivated)`,
    };
  }

  const wrongWhPrefix = buildP3WrongWarehousePrefix(
    dataset,
    epc.warehouseId,
    params.activeWarehouseId
  );

  // 1. SOLD EPC (Figma-explicit invalid reason: "Đã bán", with dual wrong-warehouse prefix if co-occurring)
  if (epc.lifecycleState === ProductEpcLifecycleState.SOLD) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_SOLD,
      validationReason: combineP3WrongWarehouseReason(wrongWhPrefix, 'Đã bán'),
    };
  }

  // 2. IN_TRANSIT or bound to an active outbound transfer
  if (
    epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT ||
    Boolean(epc.activeTransferId)
  ) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_IN_TRANSIT,
      validationReason: 'EPC đang điều chuyển',
    };
  }

  // 2b. Operationally cancelled / DISPOSED EPC cannot be moved or assigned to a bin
  if (isProductEpcOperationallyCancelled(epc.lifecycleState)) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_LOST_OR_INACTIVE,
      validationReason: combineP3WrongWarehouseReason(
        wrongWhPrefix,
        'EPC đã xuất hủy'
      ),
    };
  }

  if (epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_LOST_OR_INACTIVE,
      validationReason: combineP3WrongWarehouseReason(
        wrongWhPrefix,
        'EPC đang bị khóa trong giao dịch khác'
      ),
    };
  }

  // 3. Same-warehouse RETURNED EPCs are valid for internal P3 location moves without Auto-Fix (`APP-M2-F1`)
  if (epc.lifecycleState === ProductEpcLifecycleState.RETURNED) {
    if (epc.warehouseId !== params.activeWarehouseId) {
      return {
        ...base,
        validationOutcome: P3EpcValidationOutcome.INVALID_WRONG_WAREHOUSE,
        validationReason: combineP3WrongWarehouseReason(
          wrongWhPrefix,
          'EPC đang ở trạng thái Hàng trả (Returned)'
        ),
      };
    }
  } else if (epc.lifecycleState !== ProductEpcLifecycleState.ACTIVE) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_LOST_OR_INACTIVE,
      validationReason: 'Trạng thái EPC không phù hợp',
    };
  }

  // 4. Warehouse ownership
  if (epc.warehouseId !== params.activeWarehouseId) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_WRONG_WAREHOUSE,
      validationReason: 'EPC không thuộc kho đang làm việc',
    };
  }

  // 5. Already at exact destination location (blocking non-movable)
  if (epc.locationId === params.destinationLocationId) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_ALREADY_AT_DESTINATION,
      validationReason: 'EPC đã ở vị trí đích',
    };
  }

  // 6. Local Scan SKU match policy
  if (
    params.scanMode === LocationScanMode.LOCAL &&
    params.selectedSkuId &&
    epc.skuId !== params.selectedSkuId
  ) {
    return {
      ...base,
      validationOutcome: P3EpcValidationOutcome.INVALID_SKU_MISMATCH,
      validationReason: 'Không thuộc SKU đang quét',
    };
  }

  // 7. Eligible (supports both ACTIVE and same-warehouse RETURNED, with assigned or unassigned locationId)
  return {
    ...base,
    validationOutcome: P3EpcValidationOutcome.VALID_LOCATION_TRANSFER,
    validationReason: null,
  };
}

/**
 * Validates and deduplicates a batch of raw scanned EPC codes.
 */
export function validateScannedBatchForLocationTransfer(
  dataset: SharedDomainDataset,
  params: {
    rawEpcCodes: string[];
    activeWarehouseId: string;
    destinationLocationId: string;
    scanMode: LocationScanMode;
    selectedSkuId: string | null;
    capturedAt?: string;
  }
): {
  recordedValidEpcs: P3RecordedEpc[];
  recordedInvalidEpcs: P3RecordedEpc[];
  duplicateCount: number;
} {
  const seenUpper = new Set<string>();
  const recordedValidEpcs: P3RecordedEpc[] = [];
  const recordedInvalidEpcs: P3RecordedEpc[] = [];
  let duplicateCount = 0;

  for (const raw of params.rawEpcCodes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toUpperCase();
    if (seenUpper.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seenUpper.add(key);

    const validated = validateScannedEpcForLocationTransfer(dataset, {
      epcCode: trimmed,
      activeWarehouseId: params.activeWarehouseId,
      destinationLocationId: params.destinationLocationId,
      scanMode: params.scanMode,
      selectedSkuId: params.selectedSkuId,
      capturedAt: params.capturedAt,
    });

    if (isValidP3Outcome(validated.validationOutcome)) {
      recordedValidEpcs.push(validated);
    } else {
      recordedInvalidEpcs.push(validated);
    }
  }

  return {
    recordedValidEpcs,
    recordedInvalidEpcs,
    duplicateCount,
  };
}

/**
 * Exclusive Mixed SKU Grouping (Section XXV — Updated 29/04 Master Authority 2460:2235 & 2460:2312).
 */
export function groupP3RecordedEpcsBySku(
  recordedValidEpcs: P3RecordedEpc[],
  recordedInvalidEpcs: P3RecordedEpc[]
): P3GroupedEpcSummary {
  const map = new Map<string, P3SkuEpcGroup>();

  const ensureGroup = (epc: P3RecordedEpc): P3SkuEpcGroup => {
    const skuKey = getP3SkuGroupKey(epc);
    let group = map.get(skuKey);
    if (!group) {
      group = {
        skuKey,
        skuId: epc.skuId,
        skuCode: epc.skuCode,
        skuName: epc.skuName,
        validEpcs: [],
        invalidEpcs: [],
        validCount: 0,
        invalidCount: 0,
        isUnresolved: epc.skuId === null,
      };
      map.set(skuKey, group);
    }
    return group;
  };

  for (const epc of recordedValidEpcs) {
    const g = ensureGroup(epc);
    g.validEpcs.push(epc);
    g.validCount += 1;
  }

  for (const epc of recordedInvalidEpcs) {
    const g = ensureGroup(epc);
    g.invalidEpcs.push(epc);
    g.invalidCount += 1;
  }

  const allGroups = Array.from(map.values()).filter(
    (g) => g.validCount > 0 || g.invalidCount > 0
  );
  const validGroups = allGroups.filter(
    (g) => g.invalidCount === 0 && g.validCount > 0
  );
  const invalidGroups = allGroups.filter((g) => g.invalidCount > 0);

  return {
    allGroups,
    validGroups,
    invalidGroups,
    totalValidEpcCount: recordedValidEpcs.length,
    totalInvalidEpcCount: recordedInvalidEpcs.length,
    distinctSkuCount: allGroups.length,
  };
}

export function filterP3SkuGroupsBySearch(
  groups: P3SkuEpcGroup[],
  rawQuery: string
): P3SkuEpcGroup[] {
  const norm = normalizeVietnameseSearchText(rawQuery);
  if (!norm) return groups;

  return groups.filter((group) => {
    const epcMatch = [...group.validEpcs, ...group.invalidEpcs].some((epc) =>
      normalizeVietnameseSearchText(epc.epcCode).includes(norm)
    );
    if (epcMatch) return true;

    const skuMatch =
      normalizeVietnameseSearchText(group.skuCode).includes(norm) ||
      normalizeVietnameseSearchText(group.skuName).includes(norm);
    return skuMatch;
  });
}

export interface EligibleLocalScanSkuOption {
  sku: SKU;
  activeEpcCountInWarehouse: number;
}

/**
 * Returns eligible RFID SKUs for Local Scan search (excludes NON_RFID and DEACTIVATED SKUs).
 */
export function getEligibleLocalScanSkus(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  rawQuery = '',
  excludeSkuIds: string[] = []
): EligibleLocalScanSkuOption[] {
  const excluded = new Set(excludeSkuIds);
  const norm = normalizeVietnameseSearchText(rawQuery);

  const activeCountBySku = new Map<string, number>();
  for (const epc of dataset.epcs) {
    if (
      epc.warehouseId === activeWarehouseId &&
      (epc.lifecycleState === ProductEpcLifecycleState.ACTIVE ||
        epc.lifecycleState === ProductEpcLifecycleState.RETURNED) &&
      !epc.activeTransferId
    ) {
      activeCountBySku.set(
        epc.skuId,
        (activeCountBySku.get(epc.skuId) ?? 0) + 1
      );
    }
  }

  const rfidSkus = dataset.skus.filter(
    (sku) =>
      sku.trackingMode === TrackingMode.RFID &&
      isSkuOperationalForTransactions(sku) &&
      !excluded.has(sku.id)
  );

  const filtered = norm
    ? rfidSkus.filter(
        (sku) =>
          normalizeVietnameseSearchText(sku.code).includes(norm) ||
          normalizeVietnameseSearchText(sku.name).includes(norm)
      )
    : rfidSkus;

  return filtered
    .map((sku) => ({
      sku,
      activeEpcCountInWarehouse: activeCountBySku.get(sku.id) ?? 0,
    }))
    .sort((a, b) => {
      if (b.activeEpcCountInWarehouse !== a.activeEpcCountInWarehouse) {
        return b.activeEpcCountInWarehouse - a.activeEpcCountInWarehouse;
      }
      return a.sku.code.localeCompare(b.sku.code);
    });
}
