import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import {
  LocationScanMode,
  LocationTransferOperation,
  P3DestinationScopeSnapshot,
  P3EpcValidationOutcome,
  P3GroupedEpcSummary,
  P3LocationScopeLevel,
  P3MovableExpectedEpcItem,
  P3MovableWarehouseSkuItem,
  P3RecordedEpc,
  P3ScopeSnapshotEpcItem,
  P3ScopeSnapshotSkuItem,
  P3SkuEpcGroup,
  P3UnscannedLocalSkuItem,
  P3WarehouseMovableSkuCatalog,
} from '../../../domain/models/locationTransfer';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import {
  resolveP3DestinationScope,
  resolveP3EpcCurrentLocationPresentation,
} from './locationHierarchyService';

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

  // 5. Already at exact destination scope (blocking non-movable across all 4 levels: Kho/Phòng/Kệ/Ô)
  const resolvedDest = resolveP3DestinationScope(
    dataset,
    params.activeWarehouseId,
    params.destinationLocationId
  );
  const targetPhysicalLocationId =
    resolvedDest.valid && resolvedDest.scope
      ? resolvedDest.scope.targetPhysicalLocationId
      : params.destinationLocationId;

  if (epc.locationId === targetPhysicalLocationId) {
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
 * Summarizes actual current stored locations across a set of recorded P3 EPCs.
 * - Single distinct location bucket -> inlineDisplayLabel (e.g. 'Kho A > Phòng 2 > Kệ 1 > Ô 1.1' or 'Kho A · Chưa gán vị trí cụ thể')
 * - Multiple distinct location buckets -> '{NN} vị trí' (e.g. '04 vị trí')
 */
export function summarizeP3RecordedEpcCurrentLocations(
  dataset: SharedDomainDataset,
  epcs: readonly P3RecordedEpc[],
  fallbackWarehouseId?: string | null
): {
  distinctCurrentLocationCount: number;
  currentLocationSummary: string | null;
} {
  if (epcs.length === 0) {
    return {
      distinctCurrentLocationCount: 0,
      currentLocationSummary: null,
    };
  }

  const distinctBuckets = new Map<string, string>();
  for (const epc of epcs) {
    const presentation = resolveP3EpcCurrentLocationPresentation(
      dataset,
      epc.sourceWarehouseId ?? fallbackWarehouseId ?? null,
      epc.sourceLocationId
    );
    if (!distinctBuckets.has(presentation.locationBucketKey)) {
      distinctBuckets.set(
        presentation.locationBucketKey,
        presentation.inlineDisplayLabel
      );
    }
  }

  if (distinctBuckets.size === 1) {
    const singleLabel = Array.from(distinctBuckets.values())[0] ?? null;
    return {
      distinctCurrentLocationCount: 1,
      currentLocationSummary: singleLabel,
    };
  }

  return {
    distinctCurrentLocationCount: distinctBuckets.size,
    currentLocationSummary: `${String(distinctBuckets.size).padStart(2, '0')} vị trí`,
  };
}

/**
 * Exclusive Mixed SKU Grouping (Section XXV — Updated 29/04 Master Authority 2460:2235 & 2460:2312).
 */
export function groupP3RecordedEpcsBySku(
  recordedValidEpcs: P3RecordedEpc[],
  recordedInvalidEpcs: P3RecordedEpc[],
  options?: {
    dataset?: SharedDomainDataset;
    activeWarehouseId?: string | null;
  }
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
        validDistinctLocationCount: 0,
        validCurrentLocationSummary: null,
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

  if (options?.dataset) {
    for (const group of allGroups) {
      const locSummary = summarizeP3RecordedEpcCurrentLocations(
        options.dataset,
        group.validEpcs,
        options.activeWarehouseId
      );
      group.validDistinctLocationCount = locSummary.distinctCurrentLocationCount;
      group.validCurrentLocationSummary = locSummary.currentLocationSummary;
    }
  }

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

/**
 * Phase 08 Refinement #13 (REQ-02):
 * Computes the canonical Destination-Scoped SKU/EPC Snapshot for any selected 4-level scope
 * (`WAREHOUSE`, `ROOM`, `SHELF`, `BIN`) strictly from live SharedDomainDataset.
 * - Deduplicates EPCs strictly by `epc.id` (zero double counting across nested levels).
 * - Only includes operational RFID SKUs and active/returned non-in-transit EPCs inside the scope.
 * - Never fabricates SKUs or EPCs and never mutates live domain state.
 */
export function buildP3LocationScopeSnapshot(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  rawScopeId: string | null | undefined
): P3DestinationScopeSnapshot | null {
  if (!rawScopeId) return null;
  const resolved = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    rawScopeId
  );
  if (!resolved.valid || !resolved.scope) {
    return null;
  }

  const scope = resolved.scope;
  const descendantSet = new Set(scope.descendantLocationIds);
  const skuById = new Map(dataset.skus.map((s) => [s.id, s]));
  const seenEpcIds = new Set<string>();
  const epcsBySkuId = new Map<string, P3ScopeSnapshotEpcItem[]>();

  for (const epc of dataset.epcs) {
    if (seenEpcIds.has(epc.id)) continue;
    if (epc.warehouseId !== activeWarehouseId) continue;
    if (
      epc.lifecycleState !== ProductEpcLifecycleState.ACTIVE &&
      epc.lifecycleState !== ProductEpcLifecycleState.RETURNED
    ) {
      continue;
    }
    if (epc.activeTransferId) continue;

    const sku = skuById.get(epc.skuId);
    if (
      !sku ||
      sku.trackingMode !== TrackingMode.RFID ||
      !isSkuOperationalForTransactions(sku)
    ) {
      continue;
    }

    const inScope =
      scope.scopeLevel === 'WAREHOUSE'
        ? true
        : epc.locationId !== null && descendantSet.has(epc.locationId);

    if (!inScope) continue;

    seenEpcIds.add(epc.id);
    const list = epcsBySkuId.get(sku.id) ?? [];
    list.push({
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      locationId: epc.locationId,
      lifecycleState: epc.lifecycleState,
    });
    epcsBySkuId.set(sku.id, list);
  }

  const skuItems: P3ScopeSnapshotSkuItem[] = [];
  for (const [skuId, epcs] of epcsBySkuId.entries()) {
    const sku = skuById.get(skuId);
    if (!sku) continue;
    epcs.sort((a, b) => a.epcCode.localeCompare(b.epcCode));
    skuItems.push({
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      epcs,
      epcCount: epcs.length,
    });
  }

  skuItems.sort((a, b) => a.skuCode.localeCompare(b.skuCode));

  return {
    scopeId: scope.scopeId,
    scopeLevel: scope.scopeLevel,
    fullPath: scope.fullPath,
    skuItems,
    totalEpcCount: seenEpcIds.size,
  };
}

function summarizeMovableEpcCurrentLocations(
  epcs: readonly P3MovableExpectedEpcItem[]
): {
  distinctCurrentLocationCount: number;
  currentLocationSummary: string;
} {
  if (epcs.length === 0) {
    return {
      distinctCurrentLocationCount: 0,
      currentLocationSummary: 'Không có EPC khả dụng để chuyển',
    };
  }
  const distinctBuckets = new Set<string>();
  for (const item of epcs) {
    distinctBuckets.add(item.currentLocation.locationBucketKey);
  }
  if (distinctBuckets.size === 1) {
    return {
      distinctCurrentLocationCount: 1,
      currentLocationSummary: epcs[0].currentLocation.inlineDisplayLabel,
    };
  }
  return {
    distinctCurrentLocationCount: distinctBuckets.size,
    currentLocationSummary: `${String(distinctBuckets.size).padStart(2, '0')} vị trí`,
  };
}

/**
 * Phase 08 Refinement #17 (A01, A02, A03, A04):
 * Builds the warehouse-wide movable SKU & expected movable EPC catalog for a valid P3 storage destination (`ROOM`, `SHELF`, or `BIN`).
 * - Allows selecting SKUs across the ENTIRE Current Working Warehouse (`activeWarehouseId`), even if the chosen destination currently holds 0 EPCs.
 * - Includes only operational RFID SKUs with eligible movable EPCs (`ACTIVE` or same-warehouse `RETURNED`, unlocked, and NOT already at `targetPhysicalLocationId`).
 * - Resolves each EPC's real stored current location hierarchy (`resolveP3EpcCurrentLocationPresentation`) without ever fabricating locations or substituting the destination.
 */
export function buildP3WarehouseMovableSkuCatalog(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  rawDestinationScopeId: string | null | undefined
): P3WarehouseMovableSkuCatalog | null {
  if (!rawDestinationScopeId) return null;
  const resolved = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    rawDestinationScopeId
  );
  if (
    !resolved.valid ||
    !resolved.scope ||
    !resolved.scope.targetPhysicalLocationId
  ) {
    return null;
  }

  const scope = resolved.scope;
  const targetPhysicalLocationId = scope.targetPhysicalLocationId;
  if (!targetPhysicalLocationId) {
    return null;
  }
  const skuById = new Map(dataset.skus.map((s) => [s.id, s]));
  const seenEpcIds = new Set<string>();
  const epcsBySkuId = new Map<string, P3MovableExpectedEpcItem[]>();

  for (const epc of dataset.epcs) {
    if (seenEpcIds.has(epc.id)) continue;
    if (epc.warehouseId !== activeWarehouseId) continue;
    if (
      epc.lifecycleState !== ProductEpcLifecycleState.ACTIVE &&
      epc.lifecycleState !== ProductEpcLifecycleState.RETURNED
    ) {
      continue;
    }
    if (epc.activeTransferId) continue;
    if (epc.locationId === targetPhysicalLocationId) continue;

    const sku = skuById.get(epc.skuId);
    if (
      !sku ||
      sku.trackingMode !== TrackingMode.RFID ||
      !isSkuOperationalForTransactions(sku)
    ) {
      continue;
    }

    seenEpcIds.add(epc.id);
    const list = epcsBySkuId.get(sku.id) ?? [];
    list.push({
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      warehouseId: epc.warehouseId,
      locationId: epc.locationId ?? null,
      lifecycleState: epc.lifecycleState,
      currentLocation: resolveP3EpcCurrentLocationPresentation(
        dataset,
        epc.warehouseId,
        epc.locationId ?? null
      ),
    });
    epcsBySkuId.set(sku.id, list);
  }

  const skuItems: P3MovableWarehouseSkuItem[] = [];
  for (const [skuId, epcs] of epcsBySkuId.entries()) {
    const sku = skuById.get(skuId);
    if (!sku) continue;
    epcs.sort((a, b) => a.epcCode.localeCompare(b.epcCode));
    const { distinctCurrentLocationCount, currentLocationSummary } =
      summarizeMovableEpcCurrentLocations(epcs);
    skuItems.push({
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      epcs,
      epcCount: epcs.length,
      distinctCurrentLocationCount,
      currentLocationSummary,
    });
  }

  skuItems.sort((a, b) => a.skuCode.localeCompare(b.skuCode));

  return {
    warehouseId: scope.warehouseId,
    warehouseName: scope.warehouseName,
    destinationScopeId: scope.scopeId,
    destinationScopeLevel: scope.scopeLevel,
    destinationFullPath: scope.fullPath,
    targetPhysicalLocationId,
    skuItems,
    totalMovableEpcCount: seenEpcIds.size,
  };
}

/**
 * Phase 07 R2.2 (`HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0`):
 * Merges a newly recorded Global or Local RFID scan batch into the active P3 working operation
 * for the same warehouse and destination without losing prior scans or duplicating canonical EPCs.
 */
export function mergeP3ScanBatchIntoOperation(
  existing: LocationTransferOperation | null,
  incoming: {
    operationId: string;
    activeWarehouseId: string;
    destinationLocationId: string;
    destinationLocationPath: string;
    destinationScopeLevel?: P3LocationScopeLevel;
    scanMode: LocationScanMode;
    selectedSkuId: string | null;
    selectedSkuCode: string | null;
    recordedValidEpcs: P3RecordedEpc[];
    recordedInvalidEpcs: P3RecordedEpc[];
    nowIso: string;
  }
): LocationTransferOperation {
  const canMerge =
    existing !== null &&
    existing.activeWarehouseId === incoming.activeWarehouseId &&
    existing.destinationLocationId === incoming.destinationLocationId;

  if (!canMerge) {
    return {
      operationId: incoming.operationId,
      activeWarehouseId: incoming.activeWarehouseId,
      destinationLocationId: incoming.destinationLocationId,
      destinationLocationPath: incoming.destinationLocationPath,
      destinationScopeLevel: incoming.destinationScopeLevel,
      scanMode: incoming.scanMode,
      selectedSkuId:
        incoming.scanMode === LocationScanMode.LOCAL
          ? incoming.selectedSkuId
          : null,
      selectedSkuCode:
        incoming.scanMode === LocationScanMode.LOCAL
          ? incoming.selectedSkuCode
          : null,
      recordedValidEpcs: [...incoming.recordedValidEpcs],
      recordedInvalidEpcs: [...incoming.recordedInvalidEpcs],
      createdAt: incoming.nowIso,
      updatedAt: incoming.nowIso,
    };
  }

  const validMap = new Map<string, P3RecordedEpc>();
  const invalidMap = new Map<string, P3RecordedEpc>();

  for (const item of existing.recordedValidEpcs) {
    validMap.set(item.epcCode.trim().toUpperCase(), item);
  }
  for (const item of existing.recordedInvalidEpcs) {
    invalidMap.set(item.epcCode.trim().toUpperCase(), item);
  }

  // Incoming latest classification overrides stale entries cleanly without duplicates
  for (const item of incoming.recordedValidEpcs) {
    const key = item.epcCode.trim().toUpperCase();
    invalidMap.delete(key);
    validMap.set(key, item);
  }
  for (const item of incoming.recordedInvalidEpcs) {
    const key = item.epcCode.trim().toUpperCase();
    // Preserve an already-valid EPC from a prior Global/matching Local scan instead of
    // downgrading it due to an unrelated Local SKU scan mismatch
    if (
      validMap.has(key) &&
      item.validationOutcome === P3EpcValidationOutcome.INVALID_SKU_MISMATCH
    ) {
      continue;
    }
    validMap.delete(key);
    invalidMap.set(key, item);
  }

  const staysSingleLocalSku =
    existing.scanMode === LocationScanMode.LOCAL &&
    incoming.scanMode === LocationScanMode.LOCAL &&
    existing.selectedSkuId !== null &&
    existing.selectedSkuId === incoming.selectedSkuId;

  return {
    operationId: existing.operationId,
    activeWarehouseId: incoming.activeWarehouseId,
    destinationLocationId: incoming.destinationLocationId,
    destinationLocationPath: incoming.destinationLocationPath,
    destinationScopeLevel:
      incoming.destinationScopeLevel ?? existing.destinationScopeLevel,
    scanMode: staysSingleLocalSku
      ? LocationScanMode.LOCAL
      : LocationScanMode.GLOBAL,
    selectedSkuId: staysSingleLocalSku ? existing.selectedSkuId : null,
    selectedSkuCode: staysSingleLocalSku ? existing.selectedSkuCode : null,
    recordedValidEpcs: Array.from(validMap.values()),
    recordedInvalidEpcs: Array.from(invalidMap.values()),
    createdAt: existing.createdAt,
    updatedAt: incoming.nowIso,
  };
}

/**
 * Computes the presentation-only "Chưa quét" SKU scope for P3 Location Transfer.
 * - Never fabricates expected EPC identities or auto-moves unscanned EPCs.
 * - Only lists SKUs explicitly added to the transfer session that do not yet have any scanned EPCs.
 * - Populates expected movable EPC count, current location summary, and drill-down EPC items
 *   from the live warehouse movable catalog (`Refinement #17 A02–A04`).
 */
export function computeP3UnscannedLocalSkus(
  dataset: SharedDomainDataset,
  localSelectedSkuIds: readonly string[],
  grouping: P3GroupedEpcSummary,
  snapshot?: P3DestinationScopeSnapshot | null,
  movableCatalog?: P3WarehouseMovableSkuCatalog | null
): P3UnscannedLocalSkuItem[] {
  if (localSelectedSkuIds.length === 0) {
    return [];
  }
  const scannedSkuIds = new Set<string>();
  for (const group of grouping.allGroups) {
    if (group.skuId && (group.validCount > 0 || group.invalidCount > 0)) {
      scannedSkuIds.add(group.skuId);
    }
  }

  const snapshotCountBySku = new Map<string, number>();
  if (snapshot) {
    for (const item of snapshot.skuItems) {
      snapshotCountBySku.set(item.skuId, item.epcCount);
    }
  }

  const movableBySku = new Map<string, P3MovableWarehouseSkuItem>();
  if (movableCatalog) {
    for (const item of movableCatalog.skuItems) {
      movableBySku.set(item.skuId, item);
    }
  }

  const result: P3UnscannedLocalSkuItem[] = [];
  for (const skuId of localSelectedSkuIds) {
    if (scannedSkuIds.has(skuId)) continue;
    const sku = dataset.skus.find((s) => s.id === skuId);
    if (!sku) continue;
    const movableItem = movableBySku.get(sku.id);
    const expectedMovableEpcs = movableItem?.epcs ?? [];
    const expectedMovableEpcCount = movableItem?.epcCount ?? 0;
    const distinctCurrentLocationCount =
      movableItem?.distinctCurrentLocationCount ?? 0;
    const currentLocationSummary =
      movableItem?.currentLocationSummary ?? 'Không có EPC khả dụng để chuyển';

    result.push({
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      snapshotEpcCount: snapshotCountBySku.get(sku.id),
      expectedMovableEpcCount,
      expectedMovableEpcs,
      distinctCurrentLocationCount,
      currentLocationSummary,
    });
  }
  return result;
}

/**
 * Phase 08 Refinement #13 (REQ-03):
 * Removes all recorded EPCs (valid and invalid) belonging to the specified SKU IDs
 * from an active P3 working operation when the operator confirms removing those SKUs.
 * Never mutates EPC Master or inventory.
 */
export function removeSkusFromP3Operation(
  operation: LocationTransferOperation,
  skuIds: readonly string[]
): {
  operation: LocationTransferOperation;
  removedValidCount: number;
  removedInvalidCount: number;
} {
  const targetSkuIds = new Set(skuIds.filter(Boolean));
  if (targetSkuIds.size === 0) {
    return { operation, removedValidCount: 0, removedInvalidCount: 0 };
  }

  const nextValid = operation.recordedValidEpcs.filter(
    (e) => !e.skuId || !targetSkuIds.has(e.skuId)
  );
  const nextInvalid = operation.recordedInvalidEpcs.filter(
    (e) => !e.skuId || !targetSkuIds.has(e.skuId)
  );
  const removedValidCount = operation.recordedValidEpcs.length - nextValid.length;
  const removedInvalidCount =
    operation.recordedInvalidEpcs.length - nextInvalid.length;

  if (removedValidCount === 0 && removedInvalidCount === 0) {
    return { operation, removedValidCount: 0, removedInvalidCount: 0 };
  }

  return {
    operation: {
      ...operation,
      recordedValidEpcs: nextValid,
      recordedInvalidEpcs: nextInvalid,
      updatedAt: new Date().toISOString(),
    },
    removedValidCount,
    removedInvalidCount,
  };
}

/**
 * Phase 08 Refinement #09 (REQ-02):
 * Removes selected canonical VALID EPC codes from an active P3 Location Transfer operation.
 * - Acts strictly on canonical EPC IDs (never positional array index).
 * - Preserves all remaining valid & invalid EPCs untouched.
 * - ZERO mutation to EPC Master or inventory; removed EPCs can be explicitly rescanned
 *   with fresh live domain revalidation.
 */
export function removeValidEpcsFromP3Operation(
  operation: LocationTransferOperation,
  epcCodes: readonly string[]
): {
  operation: LocationTransferOperation;
  removedCount: number;
  removedEpcCodes: string[];
} {
  const targetCodes = new Set(
    epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );
  if (targetCodes.size === 0) {
    return { operation, removedCount: 0, removedEpcCodes: [] };
  }

  const removedEpcCodes: string[] = [];
  const nextValid = operation.recordedValidEpcs.filter((item) => {
    const norm = item.epcCode.trim().toUpperCase();
    if (targetCodes.has(norm)) {
      removedEpcCodes.push(item.epcCode);
      return false;
    }
    return true;
  });

  if (removedEpcCodes.length === 0) {
    return { operation, removedCount: 0, removedEpcCodes: [] };
  }

  return {
    operation: {
      ...operation,
      recordedValidEpcs: nextValid,
      updatedAt: new Date().toISOString(),
    },
    removedCount: removedEpcCodes.length,
    removedEpcCodes,
  };
}


