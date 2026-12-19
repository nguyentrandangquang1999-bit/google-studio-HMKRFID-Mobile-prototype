import {
  buildWarehouseScopeLocationId,
  ExpectedSkuGroupSnapshot,
  ExpectedSnapshotEpc,
  extractWarehouseIdFromScopeLocationId,
  isStocktakeDocument,
  isWarehouseScopeLocationId,
  SnapshotIntegrityIssue,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
  StocktakeScopeLevel,
} from '../../../domain/models/stocktake';
import {
  buildSkuLookupMap,
  InventoryType,
  resolveRecordInventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  Location,
  LocationType,
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import {
  getBinsForShelf,
  getShelvesForRoom,
  resolveLeafLocationHierarchy,
} from '../../location-transfer/services/locationHierarchyService';

export interface ResolvedStocktakeLocationScope {
  valid: boolean;
  errorCode?:
    | 'LOCATION_NOT_FOUND'
    | 'WRONG_WAREHOUSE'
    | 'INACTIVE_LOCATION'
    | 'BROKEN_HIERARCHY';
  errorMessage?: string;
  scopeLevel?: StocktakeScopeLevel;
  /** Canonical scope ID stored in StocktakeLocationEntry.locationId */
  scopeId?: string;
  displayName?: string;
  parentLocationPath?: string;
  fullPath?: string;
  warehouseId?: string;
  warehouseName?: string;
  roomId?: string | null;
  roomName?: string | null;
  shelfId?: string | null;
  shelfName?: string | null;
  binId?: string | null;
  binName?: string | null;
  /** Canonical active descendant location IDs (bins / locations included in this scope) */
  descendantLocationIds?: string[];
}

export interface StocktakeQrScopeValidationResult {
  valid: boolean;
  rawQrCode: string;
  scopeId?: string;
  scope?: ResolvedStocktakeLocationScope;
  errorCode?:
    | 'INVALID_QR'
    | 'LOCATION_NOT_FOUND'
    | 'WRONG_WAREHOUSE'
    | 'INACTIVE_LOCATION'
    | 'BROKEN_HIERARCHY'
    | 'RACE_CONDITION';
  errorMessage?: string;
}

export interface SelectedLocationsValidationResult {
  valid: boolean;
  uniqueLocationIds: string[];
  errorMessage?: string;
}

export function getStocktakeScopeLevelLabel(
  scopeLevel: StocktakeScopeLevel | undefined
): string {
  switch (scopeLevel) {
    case 'WAREHOUSE':
      return 'Kho';
    case 'ROOM':
      return 'Phòng';
    case 'SHELF':
      return 'Kệ';
    case 'BIN':
    default:
      return 'Ô';
  }
}

/**
 * Resolves ANY valid stocktake scope across the 4-level hierarchy:
 * Kho (WAREHOUSE) -> Phòng (ROOM) -> Kệ (SHELF) -> Ô (BIN)
 * strictly constrained to `activeWarehouseId`.
 */
export function resolveStocktakeLocationScope(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  rawScopeId: string | null | undefined
): ResolvedStocktakeLocationScope {
  const trimmed = rawScopeId?.trim() ?? '';
  if (!trimmed) {
    return {
      valid: false,
      errorCode: 'LOCATION_NOT_FOUND',
      errorMessage: 'Không tìm thấy vị trí kiểm kê.',
    };
  }

  const activeWarehouse =
    dataset.warehouses.find((w) => w.id === activeWarehouseId) ?? null;
  if (!activeWarehouse) {
    return {
      valid: false,
      errorCode: 'WRONG_WAREHOUSE',
      errorMessage: 'Chưa chọn kho làm việc hợp lệ.',
    };
  }

  // 1. Warehouse-level scope (WH_SCOPE:{warehouseId} or direct warehouse.id)
  const extractedWhId = extractWarehouseIdFromScopeLocationId(trimmed);
  const directWarehouse =
    dataset.warehouses.find((w) => w.id === (extractedWhId ?? trimmed)) ?? null;
  if (extractedWhId !== null || directWarehouse !== null) {
    const candidateWhId = extractedWhId ?? directWarehouse!.id;
    const candidateWh = dataset.warehouses.find((w) => w.id === candidateWhId);
    if (!candidateWh) {
      return {
        valid: false,
        errorCode: 'LOCATION_NOT_FOUND',
        errorMessage: 'Không tìm thấy kho kiểm kê.',
      };
    }
    if (candidateWh.id !== activeWarehouseId) {
      return {
        valid: false,
        errorCode: 'WRONG_WAREHOUSE',
        errorMessage: 'Vị trí không thuộc kho đang làm việc.',
      };
    }

    const activeWarehouseLocationIds = Array.from(
      new Set(
        dataset.locations
          .filter((l) => l.warehouseId === candidateWh.id && l.active !== false)
          .map((l) => l.id)
      )
    );

    return {
      valid: true,
      scopeLevel: 'WAREHOUSE',
      scopeId: buildWarehouseScopeLocationId(candidateWh.id),
      displayName: candidateWh.name,
      parentLocationPath: candidateWh.code,
      fullPath: candidateWh.name,
      warehouseId: candidateWh.id,
      warehouseName: candidateWh.name,
      roomId: null,
      roomName: null,
      shelfId: null,
      shelfName: null,
      binId: null,
      binName: null,
      descendantLocationIds: activeWarehouseLocationIds,
    };
  }

  // 2. Location node inside dataset.locations (ROOM / SHELF / BIN)
  const loc = dataset.locations.find((l) => l.id === trimmed);
  if (!loc) {
    return {
      valid: false,
      errorCode: 'LOCATION_NOT_FOUND',
      errorMessage: 'Không tìm thấy vị trí.',
    };
  }

  if (loc.warehouseId !== activeWarehouseId) {
    return {
      valid: false,
      errorCode: 'WRONG_WAREHOUSE',
      errorMessage: 'Vị trí không thuộc kho đang làm việc.',
    };
  }

  if (loc.active === false) {
    return {
      valid: false,
      errorCode: 'INACTIVE_LOCATION',
      errorMessage: 'Vị trí hiện không khả dụng để kiểm kê.',
    };
  }

  // 2a. ROOM level
  if (loc.locationType === LocationType.ROOM) {
    const shelves = getShelvesForRoom(dataset, activeWarehouseId, loc.id);
    const descendantSet = new Set<string>([loc.id]);
    for (const shelf of shelves) {
      descendantSet.add(shelf.id);
      const bins = getBinsForShelf(dataset, activeWarehouseId, shelf.id);
      for (const bin of bins) {
        descendantSet.add(bin.id);
      }
    }
    // Also include any active direct child BINs if a dataset attaches a BIN directly under ROOM
    for (const candidate of dataset.locations) {
      if (
        candidate.warehouseId === activeWarehouseId &&
        candidate.parentLocationId === loc.id &&
        candidate.active !== false
      ) {
        descendantSet.add(candidate.id);
      }
    }

    return {
      valid: true,
      scopeLevel: 'ROOM',
      scopeId: loc.id,
      displayName: loc.name,
      parentLocationPath: activeWarehouse.name,
      fullPath: `${activeWarehouse.name} > ${loc.name}`,
      warehouseId: activeWarehouse.id,
      warehouseName: activeWarehouse.name,
      roomId: loc.id,
      roomName: loc.name,
      shelfId: null,
      shelfName: null,
      binId: null,
      binName: null,
      descendantLocationIds: Array.from(descendantSet),
    };
  }

  // 2b. SHELF level
  if (loc.locationType === LocationType.SHELF) {
    const parentRoom = loc.parentLocationId
      ? dataset.locations.find(
          (l) =>
            l.id === loc.parentLocationId &&
            l.warehouseId === activeWarehouseId &&
            l.locationType === LocationType.ROOM &&
            l.active !== false
        )
      : undefined;
    if (!parentRoom) {
      return {
        valid: false,
        errorCode: 'BROKEN_HIERARCHY',
        errorMessage: 'Cấu trúc phân cấp của kệ không hợp lệ.',
      };
    }

    const bins = getBinsForShelf(dataset, activeWarehouseId, loc.id);
    const descendantSet = new Set<string>([loc.id]);
    for (const bin of bins) {
      descendantSet.add(bin.id);
    }

    return {
      valid: true,
      scopeLevel: 'SHELF',
      scopeId: loc.id,
      displayName: loc.name,
      parentLocationPath: `${activeWarehouse.name} > ${parentRoom.name}`,
      fullPath: `${activeWarehouse.name} > ${parentRoom.name} > ${loc.name}`,
      warehouseId: activeWarehouse.id,
      warehouseName: activeWarehouse.name,
      roomId: parentRoom.id,
      roomName: parentRoom.name,
      shelfId: loc.id,
      shelfName: loc.name,
      binId: null,
      binName: null,
      descendantLocationIds: Array.from(descendantSet),
    };
  }

  // 2c. BIN level (leaf)
  if (loc.locationType === LocationType.BIN) {
    const hierarchy = resolveLeafLocationHierarchy(dataset, loc.id);
    if (!hierarchy || hierarchy.warehouseId !== activeWarehouseId) {
      return {
        valid: false,
        errorCode: 'BROKEN_HIERARCHY',
        errorMessage: 'Cấu trúc phân cấp của vị trí không hợp lệ.',
      };
    }

    return {
      valid: true,
      scopeLevel: 'BIN',
      scopeId: hierarchy.binId,
      displayName: hierarchy.binName,
      parentLocationPath: `${hierarchy.warehouseName} > ${hierarchy.roomName} > ${hierarchy.shelfName}`,
      fullPath: hierarchy.fullPath,
      warehouseId: hierarchy.warehouseId,
      warehouseName: hierarchy.warehouseName,
      roomId: hierarchy.roomId,
      roomName: hierarchy.roomName,
      shelfId: hierarchy.shelfId,
      shelfName: hierarchy.shelfName,
      binId: hierarchy.binId,
      binName: hierarchy.binName,
      descendantLocationIds: [hierarchy.binId],
    };
  }

  return {
    valid: false,
    errorCode: 'BROKEN_HIERARCHY',
    errorMessage: 'Loại vị trí không hỗ trợ kiểm kê.',
  };
}

/**
 * Resolves the canonical set of location IDs covered by a StocktakeLocationEntry.
 * Backwards-compatible with legacy persisted BIN entries lacking scopeLevel/scopeLocationIds.
 */
export function resolveEntryScopeLevel(
  entry: Pick<StocktakeLocationEntry, 'locationId' | 'scopeLevel'>
): StocktakeScopeLevel {
  if (entry.scopeLevel) return entry.scopeLevel;
  if (isWarehouseScopeLocationId(entry.locationId)) return 'WAREHOUSE';
  return 'BIN';
}

export function resolveEntryDescendantLocationSet(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  entry: Pick<
    StocktakeLocationEntry,
    'locationId' | 'scopeLevel' | 'scopeLocationIds'
  >
): Set<string> {
  if (entry.scopeLocationIds && entry.scopeLocationIds.length > 0) {
    return new Set(entry.scopeLocationIds);
  }
  const resolved = resolveStocktakeLocationScope(
    dataset,
    activeWarehouseId,
    entry.locationId
  );
  if (resolved.valid && resolved.descendantLocationIds) {
    return new Set(resolved.descendantLocationIds);
  }
  return new Set([entry.locationId]);
}

/**
 * Authoritative membership check: returns true when an EPC's (warehouseId, locationId)
 * belongs inside the given StocktakeLocationEntry's scope.
 * - WAREHOUSE: any eligible EPC owned by `activeWarehouseId` (both assigned bins & unassigned in warehouse)
 * - ROOM / SHELF: any eligible EPC in `activeWarehouseId` whose `locationId` is in the descendant set
 * - BIN: exact match `warehouseId === activeWarehouseId && locationId === entry.locationId`
 */
export function isEpcLocationWithinStocktakeEntryScope(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  entry: Pick<
    StocktakeLocationEntry,
    'locationId' | 'scopeLevel' | 'scopeLocationIds'
  >,
  epcWarehouseId: string | null | undefined,
  epcLocationId: string | null | undefined
): boolean {
  if (epcWarehouseId !== activeWarehouseId) return false;
  const scopeLevel = resolveEntryScopeLevel(entry);
  if (scopeLevel === 'WAREHOUSE') {
    return true;
  }
  if (!epcLocationId) {
    return false;
  }
  if (scopeLevel === 'BIN') {
    return epcLocationId === entry.locationId;
  }
  const descendantSet = resolveEntryDescendantLocationSet(
    dataset,
    activeWarehouseId,
    entry
  );
  return descendantSet.has(epcLocationId);
}

/**
 * Validates a scanned QR code string for P5 Stocktake Scope selection.
 * Supports any canonical QR-tagged location level (ROOM, SHELF, BIN) within activeWarehouseId.
 */
export function validateQrCodeForStocktakeScope(
  dataset: SharedDomainDataset,
  rawQrCode: string,
  activeWarehouseId: string,
  options?: { controlledFailureReason?: string | null }
): StocktakeQrScopeValidationResult {
  const normalized = rawQrCode.trim();

  if (options?.controlledFailureReason) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: 'RACE_CONDITION',
      errorMessage: options.controlledFailureReason,
    };
  }

  if (!normalized || normalized.length < 3) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: 'INVALID_QR',
      errorMessage: 'QR không hợp lệ.',
    };
  }

  const normalizedUpper = normalized.toUpperCase();
  const matchedLocation: Location | undefined = dataset.locations.find(
    (loc) =>
      (loc.qrCode && loc.qrCode.trim().toUpperCase() === normalizedUpper) ||
      loc.id.trim().toUpperCase() === normalizedUpper
  );

  if (!matchedLocation) {
    const matchedWarehouse = dataset.warehouses.find(
      (w) =>
        w.id.trim().toUpperCase() === normalizedUpper ||
        w.code.trim().toUpperCase() === normalizedUpper ||
        `QR-${w.id}`.toUpperCase() === normalizedUpper
    );
    if (matchedWarehouse) {
      const whScope = resolveStocktakeLocationScope(
        dataset,
        activeWarehouseId,
        buildWarehouseScopeLocationId(matchedWarehouse.id)
      );
      if (!whScope.valid || !whScope.scopeId) {
        return {
          valid: false,
          rawQrCode: normalized,
          errorCode: whScope.errorCode ?? 'WRONG_WAREHOUSE',
          errorMessage: whScope.errorMessage ?? 'Kho không hợp lệ.',
        };
      }
      return {
        valid: true,
        rawQrCode: normalized,
        scopeId: whScope.scopeId,
        scope: whScope,
      };
    }

    const looksLikeQr = normalizedUpper.startsWith('QR-');
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: looksLikeQr ? 'LOCATION_NOT_FOUND' : 'INVALID_QR',
      errorMessage: looksLikeQr ? 'Không tìm thấy vị trí.' : 'QR không hợp lệ.',
    };
  }

  const scope = resolveStocktakeLocationScope(
    dataset,
    activeWarehouseId,
    matchedLocation.id
  );
  if (!scope.valid || !scope.scopeId) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: scope.errorCode ?? 'BROKEN_HIERARCHY',
      errorMessage: scope.errorMessage ?? 'Vị trí không hợp lệ.',
    };
  }

  return {
    valid: true,
    rawQrCode: normalized,
    scopeId: scope.scopeId,
    scope,
  };
}

/**
 * Validates that at least one unique active stocktake scope (Kho / Phòng / Kệ / Ô)
 * belonging to activeWarehouseId is selected.
 */
export function validateSelectedStocktakeLocations(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  candidateLocationIds: string[]
): SelectedLocationsValidationResult {
  if (!activeWarehouseId) {
    return {
      valid: false,
      uniqueLocationIds: [],
      errorMessage: 'Chưa chọn kho làm việc hợp lệ.',
    };
  }

  const seen = new Set<string>();
  const uniqueIds: string[] = [];

  for (const rawId of candidateLocationIds) {
    const trimmed = rawId.trim();
    if (!trimmed) continue;

    const scope = resolveStocktakeLocationScope(
      dataset,
      activeWarehouseId,
      trimmed
    );
    if (!scope.valid || !scope.scopeId) {
      return {
        valid: false,
        uniqueLocationIds: [],
        errorMessage:
          scope.errorMessage ??
          `Vị trí "${trimmed}" không hợp lệ cho kho hiện tại.`,
      };
    }

    if (seen.has(scope.scopeId)) continue;
    seen.add(scope.scopeId);
    uniqueIds.push(scope.scopeId);
  }

  if (uniqueIds.length === 0) {
    return {
      valid: false,
      uniqueLocationIds: [],
      errorMessage: 'Vui lòng chọn ít nhất 01 vị trí cần kiểm.',
    };
  }

  return {
    valid: true,
    uniqueLocationIds: uniqueIds,
  };
}

/**
 * Allocates the next sequential canonical Stocktake document code (PKK-001, PKK-002, ...).
 * Inspects actual persisted stocktakeDocuments across the repository so codes remain unique.
 */
export function allocateNextStocktakeCode(dataset: SharedDomainDataset): string {
  let maxNumber = 0;
  for (const doc of dataset.stocktakeDocuments) {
    const match = /^PKK-(\d+)$/i.exec(doc.documentCode.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }
  const next = maxNumber + 1;
  return `PKK-${String(next).padStart(3, '0')}`;
}

export function allocateNextStocktakeId(dataset: SharedDomainDataset): string {
  const existingIds = new Set(dataset.stocktakeDocuments.map((d) => d.id));
  let seq = dataset.stocktakeDocuments.length + 1;
  while (existingIds.has(`STK-${String(seq).padStart(4, '0')}`)) {
    seq += 1;
  }
  return `STK-${String(seq).padStart(4, '0')}`;
}

/**
 * Captures the immutable Expected Inventory Snapshot for one selected Stocktake Scope
 * at ANY valid level (Kho -> Phòng -> Kệ -> Ô).
 *
 * Eligibility:
 * - EPC exists in shared master
 * - RFID SKU exists
 * - lifecycleState === 'ACTIVE'
 * - warehouseId === activeWarehouseId
 * - not actively dispatched (!activeTransferId)
 * - Membership rule:
 *   - WAREHOUSE: all eligible ACTIVE RFID EPCs owned by activeWarehouseId (deduplicated by epc.id)
 *   - ROOM / SHELF: all eligible ACTIVE RFID EPCs located in canonical active descendant locations (deduplicated)
 *   - BIN: exact match `locationId === bin.id` (unassigned locationId = null is NEVER included at BIN/SHELF/ROOM)
 *
 * Also cross-checks aggregate InventoryRecord quantities for the scope without fabricating missing EPCs.
 */
export function captureLocationExpectedSnapshot(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  locationId: string
): StocktakeLocationEntry {
  const scope = resolveStocktakeLocationScope(
    dataset,
    activeWarehouseId,
    locationId
  );
  if (
    !scope.valid ||
    !scope.scopeId ||
    !scope.scopeLevel ||
    !scope.displayName ||
    !scope.fullPath
  ) {
    throw new Error(
      scope.errorMessage ?? `Vị trí "${locationId}" không hợp lệ để chụp Snapshot.`
    );
  }

  const descendantIds = scope.descendantLocationIds ?? [];
  const descendantSet = new Set(descendantIds);
  const skuMap = new Map(dataset.skus.map((s) => [s.id, s]));

  const seenEpcIds = new Set<string>();
  const expectedEpcs: ExpectedSnapshotEpc[] = [];

  for (const epc of dataset.epcs) {
    if (seenEpcIds.has(epc.id)) continue;
    if (epc.warehouseId !== activeWarehouseId) continue;
    if (epc.lifecycleState !== 'ACTIVE') continue;
    if (epc.activeTransferId) continue;

    if (scope.scopeLevel === 'BIN') {
      if (epc.locationId !== scope.scopeId) continue;
    } else if (scope.scopeLevel === 'ROOM' || scope.scopeLevel === 'SHELF') {
      if (!epc.locationId || !descendantSet.has(epc.locationId)) continue;
    }
    // WAREHOUSE level includes all eligible ACTIVE RFID EPCs in activeWarehouseId

    const sku = skuMap.get(epc.skuId);
    if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;

    seenEpcIds.add(epc.id);
    expectedEpcs.push({
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      skuCode: sku.code,
      productName: sku.name,
      warehouseIdAtSnapshot: activeWarehouseId,
      locationIdAtSnapshot: epc.locationId ?? '',
      lifecycleStateAtSnapshot: epc.lifecycleState,
    });
  }

  expectedEpcs.sort((a, b) => a.epcCode.localeCompare(b.epcCode));

  // Group immutable expected EPCs by SKU
  const groupMap = new Map<string, ExpectedSkuGroupSnapshot>();
  for (const epc of expectedEpcs) {
    const existing = groupMap.get(epc.skuId);
    if (existing) {
      existing.expectedEpcIds.push(epc.epcId);
      existing.expectedCount += 1;
    } else {
      groupMap.set(epc.skuId, {
        skuId: epc.skuId,
        skuCode: epc.skuCode,
        productName: epc.productName,
        expectedEpcIds: [epc.epcId],
        expectedCount: 1,
      });
    }
  }

  const expectedSkuGroups = Array.from(groupMap.values()).sort((a, b) =>
    a.skuCode.localeCompare(b.skuCode)
  );

  // Compare against aggregate RFID InventoryRecord within this scope
  // Never fabricate missing EPC identities; truthfully record any integrity discrepancy.
  const snapshotIntegrityIssues: SnapshotIntegrityIssue[] = [];
  const aggregateBySku = new Map<string, number>();
  const inventorySkuMap = buildSkuLookupMap(dataset.skus);

  for (const rec of dataset.inventoryRecords) {
    if (rec.warehouseId !== activeWarehouseId) continue;
    if (scope.scopeLevel === 'BIN') {
      if (rec.locationId !== scope.scopeId) continue;
    } else if (scope.scopeLevel === 'ROOM' || scope.scopeLevel === 'SHELF') {
      if (!rec.locationId || !descendantSet.has(rec.locationId)) continue;
    }
    if (resolveRecordInventoryType(rec, inventorySkuMap) !== InventoryType.ACTIVE_RFID) {
      continue;
    }
    const sku = skuMap.get(rec.skuId);
    if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;
    aggregateBySku.set(rec.skuId, (aggregateBySku.get(rec.skuId) ?? 0) + rec.quantity);
  }

  const allCheckedSkuIds = new Set<string>([
    ...groupMap.keys(),
    ...aggregateBySku.keys(),
  ]);

  for (const skuId of allCheckedSkuIds) {
    const sku = skuMap.get(skuId);
    if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;
    const epcCount = groupMap.get(skuId)?.expectedCount ?? 0;
    const aggQty = aggregateBySku.get(skuId) ?? 0;
    if (epcCount !== aggQty) {
      snapshotIntegrityIssues.push({
        locationId: scope.scopeId,
        skuId,
        skuCode: sku.code,
        expectedEpcCount: epcCount,
        aggregateInventoryQuantity: aggQty,
        message: `Chênh lệch dữ liệu Snapshot tại ${scope.displayName} (${sku.code}): ${epcCount} EPC định danh so với tồn kho tổng hợp ${aggQty}.`,
      });
    }
  }

  return {
    locationId: scope.scopeId,
    binName: scope.displayName,
    parentLocationPath: scope.parentLocationPath ?? '',
    locationPathSnapshot: scope.fullPath,
    scopeLevel: scope.scopeLevel,
    scopeWarehouseId: activeWarehouseId,
    scopeLocationIds: descendantIds,
    expectedEpcs,
    expectedSkuGroups,
    snapshotIntegrityIssues,
    progressStatus: StocktakeLocationProgressStatus.NOT_SCANNED,
    confirmedResult: null,
    confirmedAt: null,
  };
}

export function getStocktakeDocumentsForWarehouse(
  dataset: SharedDomainDataset,
  warehouseId: string
) {
  return dataset.stocktakeDocuments
    .filter(isStocktakeDocument)
    .filter((doc) => doc.warehouseId === warehouseId);
}
