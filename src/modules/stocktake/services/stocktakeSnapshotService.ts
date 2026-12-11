import {
  ExpectedSkuGroupSnapshot,
  ExpectedSnapshotEpc,
  isStocktakeDocument,
  SnapshotIntegrityIssue,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
} from '../../../domain/models/stocktake';
import {
  buildSkuLookupMap,
  InventoryType,
  resolveRecordInventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import { validateLeafDestinationLocation } from '../../location-transfer/services/locationHierarchyService';

export interface SelectedLocationsValidationResult {
  valid: boolean;
  uniqueLocationIds: string[];
  errorMessage?: string;
}

/**
 * Validates that at least one unique active leaf BIN location belonging to activeWarehouseId is selected.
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
    if (seen.has(trimmed)) continue;

    const check = validateLeafDestinationLocation(
      dataset,
      trimmed,
      activeWarehouseId
    );
    if (!check.valid) {
      return {
        valid: false,
        uniqueLocationIds: [],
        errorMessage:
          check.errorMessage ?? `Vị trí "${trimmed}" không hợp lệ cho kho hiện tại.`,
      };
    }

    seen.add(trimmed);
    uniqueIds.push(trimmed);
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
 * Captures the immutable Expected Inventory Snapshot for one selected physical leaf BIN location (Section XVII).
 * Eligibility:
 * - EPC exists in shared master
 * - RFID SKU exists
 * - lifecycleState === 'ACTIVE'
 * - warehouseId === activeWarehouseId
 * - locationId === locationId (unassigned locationId = null is NEVER included)
 * - not actively dispatched (!activeTransferId)
 *
 * Also cross-checks aggregate InventoryRecord quantities for that bin without fabricating missing EPCs.
 */
export function captureLocationExpectedSnapshot(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  locationId: string
): StocktakeLocationEntry {
  const leafCheck = validateLeafDestinationLocation(
    dataset,
    locationId,
    activeWarehouseId
  );
  if (!leafCheck.valid || !leafCheck.hierarchy) {
    throw new Error(
      leafCheck.errorMessage ?? `Vị trí "${locationId}" không hợp lệ để chụp Snapshot.`
    );
  }

  const hierarchy = leafCheck.hierarchy;
  const skuMap = new Map(dataset.skus.map((s) => [s.id, s]));

  const expectedEpcs: ExpectedSnapshotEpc[] = [];
  for (const epc of dataset.epcs) {
    if (epc.warehouseId !== activeWarehouseId) continue;
    if (epc.locationId !== locationId) continue;
    if (epc.lifecycleState !== 'ACTIVE') continue;
    if (epc.activeTransferId) continue;

    const sku = skuMap.get(epc.skuId);
    if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;

    expectedEpcs.push({
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      skuCode: sku.code,
      productName: sku.name,
      warehouseIdAtSnapshot: activeWarehouseId,
      locationIdAtSnapshot: locationId,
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

  // Compare against aggregate RFID InventoryRecord at this (warehouseId, locationId)
  // Never fabricate missing EPC identities; truthfully record any integrity discrepancy.
  const snapshotIntegrityIssues: SnapshotIntegrityIssue[] = [];
  const aggregateBySku = new Map<string, number>();
  const inventorySkuMap = buildSkuLookupMap(dataset.skus);

  for (const rec of dataset.inventoryRecords) {
    if (rec.warehouseId !== activeWarehouseId) continue;
    if (rec.locationId !== locationId) continue;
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
        locationId,
        skuId,
        skuCode: sku.code,
        expectedEpcCount: epcCount,
        aggregateInventoryQuantity: aggQty,
        message: `Chênh lệch dữ liệu Snapshot tại ${hierarchy.binName} (${sku.code}): ${epcCount} EPC định danh so với tồn kho tổng hợp ${aggQty}.`,
      });
    }
  }

  const parentLocationPath = `${hierarchy.warehouseName} > ${hierarchy.roomName} > ${hierarchy.shelfName}`;

  return {
    locationId: hierarchy.binId,
    binName: hierarchy.binName,
    parentLocationPath,
    locationPathSnapshot: hierarchy.fullPath,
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
