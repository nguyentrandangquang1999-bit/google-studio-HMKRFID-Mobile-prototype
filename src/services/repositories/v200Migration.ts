import {
  DEFAULT_RECEIVING_LOCATION_BY_WAREHOUSE,
  INITIAL_LOCATIONS,
  INITIAL_WAREHOUSES,
} from '../../data/mock/seedData';
import {
  InventoryType,
  isValidInventoryType,
} from '../../domain/models/inventoryAccounting';
import {
  MigrationDiagnosticEntry,
  SharedDomainDataset,
  TrackingMode,
} from '../../domain/models/types';
import { deepClone } from '../utils/cloneData';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from './mockRepository';

/**
 * Non-Destructive Additive Migration (v1.9.0 -> v2.0.0) — Phase 07 R2.0
 *
 * Guarantees:
 * - Never resets localStorage or bumps schemaVersion incompatibly.
 * - Preserves all historical completed documents untouched.
 * - Preserves historical `locationId = null` on legacy EPC records.
 * - Never invents sibling pairings across legacy unrelated SKUs.
 * - Adds WH-KTT and active Default Receiving Locations (`RECEIVING-BAY-A/B/KTT`) if missing.
 * - Populates `warehouse.defaultReceivingLocationId` on WH-A, WH-B, WH-KTT when missing.
 * - Derives `inventoryType` on legacy `InventoryRecord` items where SKU `trackingMode` is unambiguous,
 *   and logs a structured diagnostic if ambiguous.
 */

export interface V200MigrationResult {
  nextDataset: SharedDomainDataset;
  changed: boolean;
  diagnosticsAdded: MigrationDiagnosticEntry[];
}

export function migrateLegacyDatasetToV200(
  input: SharedDomainDataset,
  nowIso: string = new Date().toISOString()
): V200MigrationResult {
  const next = deepClone(input);
  let changed = false;
  const diagnosticsAdded: MigrationDiagnosticEntry[] = [];

  if (!Array.isArray(next.parentProducts)) {
    next.parentProducts = [];
    changed = true;
  }
  if (!Array.isArray(next.auditEvents)) {
    next.auditEvents = [];
    changed = true;
  }
  if (!Array.isArray(next.discrepancyEvents)) {
    next.discrepancyEvents = [];
    changed = true;
  }
  if (!Array.isArray(next.notificationIntents)) {
    next.notificationIntents = [];
    changed = true;
  }
  if (!Array.isArray(next.autoFixOperations)) {
    next.autoFixOperations = [];
    changed = true;
  }
  if (!Array.isArray(next.migrationDiagnostics)) {
    next.migrationDiagnostics = [];
    changed = true;
  }
  if (!Array.isArray(next.returnAllocationConsumptions)) {
    next.returnAllocationConsumptions = [];
    changed = true;
  }

  // 1. Ensure WH-KTT exists and existing WH-A / WH-B have warehouseType
  const existingWarehouseIds = new Set(next.warehouses.map((w) => w.id));
  for (const seedWh of INITIAL_WAREHOUSES) {
    if (!existingWarehouseIds.has(seedWh.id)) {
      next.warehouses.push({ ...seedWh });
      existingWarehouseIds.add(seedWh.id);
      changed = true;
    }
  }

  // 2. Ensure Default Receiving Bay locations (and WH-KTT locations) exist
  const existingLocationIds = new Set(next.locations.map((l) => l.id));
  for (const seedLoc of INITIAL_LOCATIONS) {
    if (
      !existingLocationIds.has(seedLoc.id) &&
      existingWarehouseIds.has(seedLoc.warehouseId)
    ) {
      next.locations.push({ ...seedLoc });
      existingLocationIds.add(seedLoc.id);
      changed = true;
    }
  }

  // 3. Ensure defaultReceivingLocationId & warehouseType on WH-A, WH-B, WH-KTT
  next.warehouses = next.warehouses.map((wh) => {
    let updatedWh = wh;
    const expectedType = wh.id === 'WH-KTT' ? 'CENTRAL' : 'BRANCH';
    if (!updatedWh.warehouseType) {
      updatedWh = { ...updatedWh, warehouseType: expectedType };
      changed = true;
    }

    const expectedDefaultLoc = DEFAULT_RECEIVING_LOCATION_BY_WAREHOUSE[wh.id];
    if (
      expectedDefaultLoc &&
      updatedWh.defaultReceivingLocationId === undefined &&
      existingLocationIds.has(expectedDefaultLoc)
    ) {
      updatedWh = {
        ...updatedWh,
        defaultReceivingLocationId: expectedDefaultLoc,
      };
      changed = true;
    }
    return updatedWh;
  });

  // 4. Additively normalize legacy SKUs without inventing false parent-child sibling links
  const skuById = new Map<string, (typeof next.skus)[number]>();
  next.skus = next.skus.map((sku) => {
    let updatedSku = sku;
    const expectedRfidReq = sku.trackingMode === TrackingMode.RFID;
    if (updatedSku.rfidRequired === undefined) {
      updatedSku = { ...updatedSku, rfidRequired: expectedRfidReq };
      changed = true;
    }
    if (updatedSku.skuStatus === undefined) {
      updatedSku = { ...updatedSku, skuStatus: 'ACTIVE' };
      changed = true;
    }
    if (updatedSku.unitCost === undefined && typeof updatedSku.unitValue === 'number') {
      updatedSku = { ...updatedSku, unitCost: updatedSku.unitValue };
      changed = true;
    }
    if (
      updatedSku.weightedAverageCost === undefined &&
      updatedSku.trackingMode === TrackingMode.NON_RFID &&
      typeof (updatedSku.unitCost ?? updatedSku.unitValue) === 'number'
    ) {
      updatedSku = {
        ...updatedSku,
        weightedAverageCost: updatedSku.unitCost ?? updatedSku.unitValue ?? null,
      };
      changed = true;
    }
    skuById.set(updatedSku.id, updatedSku);
    return updatedSku;
  });

  // 5. Additively populate inventoryType on legacy InventoryRecords where unambiguous
  next.inventoryRecords = next.inventoryRecords.map((record, idx) => {
    if (isValidInventoryType(record.inventoryType)) {
      return record;
    }
    const sku = skuById.get(record.skuId);
    if (!sku) {
      const diagId = `MIG-V200-INV-${idx}-${record.warehouseId}-${record.skuId}`;
      if (!next.migrationDiagnostics!.some((d) => d.diagnosticId === diagId)) {
        const entry: MigrationDiagnosticEntry = {
          diagnosticId: diagId,
          code: 'AMBIGUOUS_INVENTORY_RECORD_SKU_NOT_FOUND',
          entityPath: `$.inventoryRecords[${idx}]`,
          message: `Không tìm thấy SKU "${record.skuId}" để suy diễn inventoryType cho bản ghi tồn kho tại "${record.warehouseId}".`,
          recordedAt: nowIso,
        };
        next.migrationDiagnostics!.push(entry);
        diagnosticsAdded.push(entry);
        changed = true;
      }
      return record;
    }

    const derivedType =
      sku.trackingMode === TrackingMode.RFID
        ? InventoryType.ACTIVE_RFID
        : InventoryType.ACTIVE_NON_RFID;
    changed = true;
    return {
      ...record,
      inventoryType: derivedType,
    };
  });

  return {
    nextDataset: next,
    changed,
    diagnosticsAdded,
  };
}

export function ensureV200DatasetMigration(repo: MockDomainRepository): {
  migrated: boolean;
  persistenceOutcome: PersistenceOutcome;
  error?: string;
} {
  const snapshot = repo.getSnapshot();
  const preview = migrateLegacyDatasetToV200(snapshot);
  if (!preview.changed) {
    return {
      migrated: false,
      persistenceOutcome: repo.getDiagnostics().persistenceOutcome,
    };
  }

  const tx = repo.commitDomainUpdateWithResult(
    (working) => migrateLegacyDatasetToV200(working).nextDataset,
    { requireDurablePersistence: true }
  );

  if (!tx.committed) {
    return {
      migrated: false,
      persistenceOutcome: tx.persistenceOutcome,
      error: tx.updaterError ?? tx.persistenceError ?? 'V2.0.0 migration failed.',
    };
  }

  return {
    migrated: true,
    persistenceOutcome: tx.persistenceOutcome,
  };
}
