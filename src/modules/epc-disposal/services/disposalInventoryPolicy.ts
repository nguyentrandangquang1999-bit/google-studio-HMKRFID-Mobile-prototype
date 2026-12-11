/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Disposal Inventory Accounting Policy (Sections XXXI–XXXIII)
 *
 * Rules:
 * - ACTIVE EPC: deducts 1 available unit from its EXACT current owning warehouse & exact location bucket
 *   (locationId = null matches unassigned bucket). Never deducts from unrelated warehouse/location.
 * - LOST EPC: deducts 0 available inventory (assumed not included in available stock; never reactivates).
 * - Zero negative inventory, zero fabricated stock, zero partial deduction.
 */

import {
  buildSkuLookupMap,
  InventoryType,
  resolveEffectiveInventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  EPC,
  InventoryRecord,
  SharedDomainDataset,
  SKU,
} from '../../../domain/models/types';
import {
  resolveLocationName,
  resolveWarehouseName,
} from './disposalEpcValidator';

export interface DisposalInventoryBucketRequirement {
  bucketKey: string;
  warehouseId: string;
  warehouseName: string;
  locationId: string | null;
  locationName: string | null;
  skuId: string;
  skuCode: string;
  requiredDeduction: number;
  availableQuantity: number;
  matchingRecordIndex: number;
  epcIds: string[];
  epcCodes: string[];
}

export interface DisposalInventoryPlanResult {
  valid: boolean;
  requirements: DisposalInventoryBucketRequirement[];
  lostZeroDeductionEpcIds: string[];
  errors: string[];
}

export function buildInventoryBucketKey(
  warehouseId: string,
  locationId: string | null | undefined,
  skuId: string
): string {
  return `${warehouseId}::${locationId ?? '__UNASSIGNED__'}::${skuId}`;
}

export function findExactInventoryRecordIndex(
  inventoryRecords: InventoryRecord[],
  warehouseId: string,
  locationId: string | null | undefined,
  skuId: string,
  skus?: readonly SKU[]
): number {
  const normalizedTargetLoc = locationId ?? null;
  const skuMap = skus ? buildSkuLookupMap(skus) : null;
  return inventoryRecords.findIndex((rec) => {
    if (
      rec.warehouseId !== warehouseId ||
      rec.skuId !== skuId ||
      (rec.locationId ?? null) !== normalizedTargetLoc
    ) {
      return false;
    }
    if (skuMap) {
      return resolveEffectiveInventoryType(rec, skuMap) === InventoryType.ACTIVE_RFID;
    }
    return rec.inventoryType === undefined || rec.inventoryType === InventoryType.ACTIVE_RFID;
  });
}

/**
 * Computes and validates the exact ACTIVE_RFID inventory deductions required to dispose the given live EPCs.
 * Pure read-only check; never mutates the dataset and never touches TEMP_BRANCH / TEMP_CENTRAL.
 */
export function buildDisposalInventoryPlan(
  dataset: SharedDomainDataset,
  liveEpcsToDispose: EPC[]
): DisposalInventoryPlanResult {
  const grouped = new Map<string, DisposalInventoryBucketRequirement>();
  const lostZeroDeductionEpcIds: string[] = [];
  const errors: string[] = [];

  for (const epc of liveEpcsToDispose) {
    if (epc.lifecycleState === 'LOST') {
      lostZeroDeductionEpcIds.push(epc.id);
      continue;
    }

    if (epc.lifecycleState !== 'ACTIVE' || !epc.warehouseId) {
      errors.push(
        `EPC ${epc.epcCode} không ở trạng thái hợp lệ để hạch toán tồn kho xuất hủy.`
      );
      continue;
    }

    const bucketLoc = epc.locationId ?? null;
    const key = buildInventoryBucketKey(epc.warehouseId, bucketLoc, epc.skuId);
    const existing = grouped.get(key);

    if (existing) {
      existing.requiredDeduction += 1;
      existing.epcIds.push(epc.id);
      existing.epcCodes.push(epc.epcCode);
    } else {
      const recordIdx = findExactInventoryRecordIndex(
        dataset.inventoryRecords,
        epc.warehouseId,
        bucketLoc,
        epc.skuId,
        dataset.skus
      );
      const availableQuantity =
        recordIdx >= 0 ? dataset.inventoryRecords[recordIdx].quantity : 0;
      const sku = dataset.skus.find((s) => s.id === epc.skuId);

      grouped.set(key, {
        bucketKey: key,
        warehouseId: epc.warehouseId,
        warehouseName:
          resolveWarehouseName(dataset, epc.warehouseId) ?? epc.warehouseId,
        locationId: bucketLoc,
        locationName: resolveLocationName(dataset, bucketLoc),
        skuId: epc.skuId,
        skuCode: sku?.code ?? epc.skuId,
        requiredDeduction: 1,
        availableQuantity,
        matchingRecordIndex: recordIdx,
        epcIds: [epc.id],
        epcCodes: [epc.epcCode],
      });
    }
  }

  const requirements = Array.from(grouped.values());

  for (const req of requirements) {
    if (req.matchingRecordIndex < 0) {
      const locLabel = req.locationName ?? 'khu vực chưa gán vị trí';
      errors.push(
        `Không tìm thấy tồn kho Active RFID chính xác cho ${req.skuCode} tại ${req.warehouseName} (${locLabel}) để trừ ${req.requiredDeduction} đơn vị.`
      );
    } else if (req.availableQuantity < req.requiredDeduction) {
      const locLabel = req.locationName ?? 'khu vực chưa gán vị trí';
      errors.push(
        `Tồn kho Active RFID ${req.skuCode} tại ${req.warehouseName} (${locLabel}) không đủ (hiện có ${req.availableQuantity}, cần trừ ${req.requiredDeduction}).`
      );
    }
  }

  return {
    valid: errors.length === 0,
    requirements,
    lostZeroDeductionEpcIds,
    errors,
  };
}

/**
 * Applies a previously validated disposal inventory plan onto a mutable working snapshot
 * inside a repository transaction. Throws if any invariant is violated so the transaction rolls back.
 */
export function applyDisposalInventoryDeductions(
  workingDataset: SharedDomainDataset,
  plan: DisposalInventoryPlanResult
): void {
  if (!plan.valid) {
    throw new Error(plan.errors[0] ?? 'Không thể trừ tồn kho xuất hủy.');
  }

  for (const req of plan.requirements) {
    const idx = findExactInventoryRecordIndex(
      workingDataset.inventoryRecords,
      req.warehouseId,
      req.locationId,
      req.skuId,
      workingDataset.skus
    );
    if (idx < 0) {
      throw new Error(
        `Thiếu bản ghi tồn kho Active RFID nguồn cho ${req.skuCode} tại ${req.warehouseName}.`
      );
    }
    const currentQty = workingDataset.inventoryRecords[idx].quantity;
    if (currentQty < req.requiredDeduction) {
      throw new Error(
        `Tồn kho Active RFID không đủ cho ${req.skuCode} tại ${req.warehouseName} (còn ${currentQty}, cần ${req.requiredDeduction}).`
      );
    }
    workingDataset.inventoryRecords[idx] = {
      ...workingDataset.inventoryRecords[idx],
      inventoryType: InventoryType.ACTIVE_RFID,
      quantity: currentQty - req.requiredDeduction,
    };
  }
}
