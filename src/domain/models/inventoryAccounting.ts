import {
  InventoryRecord,
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from './types';

/**
 * Four Explicit Inventory Accounting Buckets — Phase 07 R2.0
 * Authority: WEB-M6-F2, RFID High level v1.5
 *
 * 1. ACTIVE_RFID: Operational active RFID stock (1:1 coherent with ACTIVE product EPCs).
 * 2. ACTIVE_NON_RFID: Operational active Non-RFID stock.
 * 3. TEMP_BRANCH: Temporary customer-return / pending stock at branch warehouses (excluded from active stock).
 * 4. TEMP_CENTRAL: Temporary return / pending re-tagging pool at central warehouse WH-KTT (excluded from active stock).
 *
 * Note: IN_TRANSIT is modeled as outbound/inbound TransferDocument & EPC shipment custody evidence,
 * never mixed into active warehouse inventory balances.
 */

export enum InventoryType {
  ACTIVE_RFID = 'ACTIVE_RFID',
  ACTIVE_NON_RFID = 'ACTIVE_NON_RFID',
  TEMP_BRANCH = 'TEMP_BRANCH',
  TEMP_CENTRAL = 'TEMP_CENTRAL',
}

export const ALL_INVENTORY_TYPES: readonly InventoryType[] = [
  InventoryType.ACTIVE_RFID,
  InventoryType.ACTIVE_NON_RFID,
  InventoryType.TEMP_BRANCH,
  InventoryType.TEMP_CENTRAL,
];

export function isValidInventoryType(value: unknown): value is InventoryType {
  return (
    value === InventoryType.ACTIVE_RFID ||
    value === InventoryType.ACTIVE_NON_RFID ||
    value === InventoryType.TEMP_BRANCH ||
    value === InventoryType.TEMP_CENTRAL
  );
}

export function getInventoryTypeLabel(type: InventoryType): string {
  switch (type) {
    case InventoryType.ACTIVE_RFID:
      return 'Tồn kho Active (RFID)';
    case InventoryType.ACTIVE_NON_RFID:
      return 'Tồn kho Active (Non-RFID)';
    case InventoryType.TEMP_BRANCH:
      return 'Tồn tạm Chi nhánh';
    case InventoryType.TEMP_CENTRAL:
      return 'Tồn tạm Kho Trung Tâm';
  }
}

export function buildSkuLookupMap(
  skus: readonly SKU[]
): Map<string, SKU> {
  const map = new Map<string, SKU>();
  for (const sku of skus) {
    map.set(sku.id, sku);
  }
  return map;
}

/**
 * Resolves the effective InventoryType for a record, non-destructively deriving
 * ACTIVE_RFID or ACTIVE_NON_RFID from SKU trackingMode for legacy v1.9.0 records
 * without an explicit `inventoryType`.
 */
export function resolveEffectiveInventoryType(
  record: Pick<InventoryRecord, 'skuId' | 'inventoryType'>,
  skuMap: ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
): InventoryType {
  if (isValidInventoryType(record.inventoryType)) {
    return record.inventoryType;
  }
  const sku = skuMap.get(record.skuId);
  if (sku?.trackingMode === TrackingMode.RFID) {
    return InventoryType.ACTIVE_RFID;
  }
  return InventoryType.ACTIVE_NON_RFID;
}

export const resolveRecordInventoryType = resolveEffectiveInventoryType;

export function isActiveInventoryRecord(
  record: Pick<InventoryRecord, 'skuId' | 'inventoryType'>,
  skuMap: ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
): boolean {
  const effective = resolveEffectiveInventoryType(record, skuMap);
  return (
    effective === InventoryType.ACTIVE_RFID ||
    effective === InventoryType.ACTIVE_NON_RFID
  );
}

export function getInventoryBucketQuantity(
  recordsOrDataset:
    | readonly InventoryRecord[]
    | Pick<SharedDomainDataset, 'inventoryRecords' | 'skus'>,
  params: {
    warehouseId: string;
    skuId: string;
    inventoryType: InventoryType;
    /** If provided (string or null), filters exact locationId; if undefined, sums across all locations in warehouse */
    locationId?: string | null;
    /** If provided (string or null), filters exact sourceReferenceId provenance; if undefined, sums across all sources */
    sourceReferenceId?: string | null;
  },
  skuMap?: ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
): number {
  const records = Array.isArray(recordsOrDataset)
    ? recordsOrDataset
    : (recordsOrDataset as Pick<SharedDomainDataset, 'inventoryRecords' | 'skus'>)
        .inventoryRecords;
  const effectiveSkuMap =
    skuMap ??
    buildSkuLookupMap(
      Array.isArray(recordsOrDataset)
        ? []
        : (
            recordsOrDataset as Pick<
              SharedDomainDataset,
              'inventoryRecords' | 'skus'
            >
          ).skus
    );

  let total = 0;
  for (const r of records) {
    if (r.warehouseId !== params.warehouseId || r.skuId !== params.skuId) {
      continue;
    }
    if (
      resolveEffectiveInventoryType(r, effectiveSkuMap) !==
      params.inventoryType
    ) {
      continue;
    }
    if (params.locationId !== undefined) {
      const normalizedRecordLoc = r.locationId ?? null;
      const normalizedTargetLoc = params.locationId ?? null;
      if (normalizedRecordLoc !== normalizedTargetLoc) {
        continue;
      }
    }
    if (params.sourceReferenceId !== undefined) {
      const normalizedRecordRef =
        r.sourceReferenceId && r.sourceReferenceId.trim().length > 0
          ? r.sourceReferenceId.trim()
          : null;
      const normalizedTargetRef =
        params.sourceReferenceId && params.sourceReferenceId.trim().length > 0
          ? params.sourceReferenceId.trim()
          : null;
      if (normalizedRecordRef !== normalizedTargetRef) {
        continue;
      }
    }
    total += r.quantity;
  }
  return total;
}

/**
 * Computes strictly ACTIVE operational inventory for an SKU in a warehouse
 * (never counting TEMP_BRANCH or TEMP_CENTRAL).
 */
export function getActiveInventoryQuantity(
  recordsOrDataset:
    | readonly InventoryRecord[]
    | Pick<SharedDomainDataset, 'inventoryRecords' | 'skus'>,
  warehouseId: string,
  skuId: string,
  skuMapOrLocationId?:
    | ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
    | string
    | null,
  locationIdArg?: string | null
): number {
  const isDataset = !Array.isArray(recordsOrDataset);
  const effectiveSkuMap = isDataset
    ? buildSkuLookupMap(
        (recordsOrDataset as Pick<SharedDomainDataset, 'inventoryRecords' | 'skus'>)
          .skus
      )
    : (skuMapOrLocationId as ReadonlyMap<string, Pick<SKU, 'trackingMode'>>) ??
      new Map<string, Pick<SKU, 'trackingMode'>>();
  const effectiveLocationId = isDataset
    ? (skuMapOrLocationId as string | null | undefined)
    : locationIdArg;

  const sku = effectiveSkuMap.get(skuId);
  const expectedActiveType =
    sku?.trackingMode === TrackingMode.RFID
      ? InventoryType.ACTIVE_RFID
      : InventoryType.ACTIVE_NON_RFID;
  return getInventoryBucketQuantity(
    recordsOrDataset,
    {
      warehouseId,
      skuId,
      inventoryType: expectedActiveType,
      locationId: effectiveLocationId,
    },
    effectiveSkuMap
  );
}

/**
 * Credits a strict inventory bucket without adding an illegal `id` field.
 */
export function creditInventoryBucketStrict(
  records: readonly InventoryRecord[],
  params: {
    warehouseId: string;
    skuId: string;
    inventoryType: InventoryType;
    delta: number;
    locationId?: string | null;
    sourceReferenceId?: string | null;
  },
  skuMap: ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
): InventoryRecord[] {
  if (!Number.isInteger(params.delta) || params.delta < 0) {
    throw new Error(
      `Invalid inventory credit delta (${String(params.delta)}) for SKU "${params.skuId}".`
    );
  }
  if (params.delta === 0) {
    return records.map((r) => ({ ...r }));
  }

  const normalizedTargetLoc =
    params.locationId && params.locationId.trim().length > 0
      ? params.locationId
      : undefined;
  const normalizedTargetRef =
    params.sourceReferenceId && params.sourceReferenceId.trim().length > 0
      ? params.sourceReferenceId.trim()
      : null;
  const isProvenancePartitionedBucket =
    params.inventoryType === InventoryType.TEMP_CENTRAL ||
    params.inventoryType === InventoryType.TEMP_BRANCH;

  const next = records.map((r) => ({ ...r }));
  const matchIdx = next.findIndex((r) => {
    const recordLoc =
      r.locationId && r.locationId.trim().length > 0 ? r.locationId : undefined;
    if (
      r.warehouseId !== params.warehouseId ||
      r.skuId !== params.skuId ||
      recordLoc !== normalizedTargetLoc ||
      resolveEffectiveInventoryType(r, skuMap) !== params.inventoryType
    ) {
      return false;
    }
    if (isProvenancePartitionedBucket) {
      const recordRef =
        r.sourceReferenceId && r.sourceReferenceId.trim().length > 0
          ? r.sourceReferenceId.trim()
          : null;
      return recordRef === normalizedTargetRef;
    }
    return true;
  });

  if (matchIdx >= 0) {
    next[matchIdx] = {
      ...next[matchIdx],
      inventoryType: params.inventoryType,
      quantity: next[matchIdx].quantity + params.delta,
      ...(isProvenancePartitionedBucket
        ? normalizedTargetRef
          ? { sourceReferenceId: normalizedTargetRef }
          : {}
        : params.sourceReferenceId !== undefined
          ? { sourceReferenceId: params.sourceReferenceId }
          : {}),
    };
  } else {
    const created: InventoryRecord = {
      warehouseId: params.warehouseId,
      ...(normalizedTargetLoc ? { locationId: normalizedTargetLoc } : {}),
      skuId: params.skuId,
      quantity: params.delta,
      inventoryType: params.inventoryType,
      ...(normalizedTargetRef
        ? { sourceReferenceId: normalizedTargetRef }
        : {}),
    };
    next.push(created);
  }

  return next;
}

export type StrictInventoryDeductionResult =
  | {
      ok: true;
      nextRecords: InventoryRecord[];
      deductedLocationId: string | undefined;
    }
  | {
      ok: false;
      errorCode: 'INSUFFICIENT_INVENTORY_BUCKET';
      message: string;
      available: number;
    };

/**
 * Deducts strictly from a matching InventoryType bucket without ever allowing
 * negative balances or silent clamping to zero, and never crossing InventoryType boundaries.
 */
export function deductInventoryBucketStrict(
  records: readonly InventoryRecord[],
  params: {
    warehouseId: string;
    skuId: string;
    inventoryType: InventoryType;
    delta: number;
    locationId?: string | null;
    /**
     * When provided, strictly restricts deduction to buckets matching this exact
     * sourceReferenceId provenance (never falling back to unrelated sources).
     */
    sourceReferenceId?: string | null;
    /**
     * When true, if an exact located bucket is unavailable, allows deducting from
     * an unlocated warehouse-level bucket of the SAME inventoryType (or split across
     * same-type warehouse buckets when locationId is omitted).
     */
    allowWarehouseLevelFallback?: boolean;
  },
  skuMap: ReadonlyMap<string, Pick<SKU, 'trackingMode'>>
): StrictInventoryDeductionResult {
  if (!Number.isInteger(params.delta) || params.delta < 0) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_INVENTORY_BUCKET',
      message: `Số lượng trừ tồn không hợp lệ (${String(params.delta)}).`,
      available: 0,
    };
  }
  if (params.delta === 0) {
    return {
      ok: true,
      nextRecords: records.map((r) => ({ ...r })),
      deductedLocationId: params.locationId ?? undefined,
    };
  }

  const next = records.map((r) => ({ ...r }));
  const normalizedTargetLoc =
    params.locationId && params.locationId.trim().length > 0
      ? params.locationId
      : undefined;
  const filterBySourceRef = params.sourceReferenceId !== undefined;
  const normalizedTargetRef =
    params.sourceReferenceId && params.sourceReferenceId.trim().length > 0
      ? params.sourceReferenceId.trim()
      : null;

  const matchesSourceRef = (r: InventoryRecord): boolean => {
    if (!filterBySourceRef) return true;
    const recordRef =
      r.sourceReferenceId && r.sourceReferenceId.trim().length > 0
        ? r.sourceReferenceId.trim()
        : null;
    return recordRef === normalizedTargetRef;
  };

  // 1. Exact (warehouseId, skuId, locationId, inventoryType[, sourceReferenceId]) bucket
  const exactIdx = next.findIndex((r) => {
    const recordLoc =
      r.locationId && r.locationId.trim().length > 0 ? r.locationId : undefined;
    return (
      r.warehouseId === params.warehouseId &&
      r.skuId === params.skuId &&
      recordLoc === normalizedTargetLoc &&
      resolveEffectiveInventoryType(r, skuMap) === params.inventoryType &&
      matchesSourceRef(r) &&
      r.quantity >= params.delta
    );
  });

  if (exactIdx >= 0) {
    next[exactIdx] = {
      ...next[exactIdx],
      inventoryType: params.inventoryType,
      quantity: next[exactIdx].quantity - params.delta,
    };
    return {
      ok: true,
      nextRecords: next,
      deductedLocationId: normalizedTargetLoc,
    };
  }

  // 2. Fallback within the SAME warehouse & SAME inventoryType (and SAME sourceReferenceId if constrained)
  if (params.allowWarehouseLevelFallback) {
    // Prefer unlocated bucket first
    const unlocatedIdx = next.findIndex((r) => {
      const recordLoc =
        r.locationId && r.locationId.trim().length > 0 ? r.locationId : undefined;
      return (
        r.warehouseId === params.warehouseId &&
        r.skuId === params.skuId &&
        recordLoc === undefined &&
        resolveEffectiveInventoryType(r, skuMap) === params.inventoryType &&
        matchesSourceRef(r) &&
        r.quantity >= params.delta
      );
    });

    if (unlocatedIdx >= 0) {
      next[unlocatedIdx] = {
        ...next[unlocatedIdx],
        inventoryType: params.inventoryType,
        quantity: next[unlocatedIdx].quantity - params.delta,
      };
      return {
        ok: true,
        nextRecords: next,
        deductedLocationId: undefined,
      };
    }

    // Otherwise check total available across same-warehouse buckets of the SAME inventoryType (+ sourceReferenceId)
    let totalSameType = 0;
    const candidateIndices: number[] = [];
    next.forEach((r, idx) => {
      if (
        r.warehouseId === params.warehouseId &&
        r.skuId === params.skuId &&
        resolveEffectiveInventoryType(r, skuMap) === params.inventoryType &&
        matchesSourceRef(r) &&
        r.quantity > 0
      ) {
        totalSameType += r.quantity;
        candidateIndices.push(idx);
      }
    });

    if (totalSameType >= params.delta) {
      let remaining = params.delta;
      let firstDeductedLoc: string | undefined;
      for (const idx of candidateIndices) {
        if (remaining <= 0) break;
        const take = Math.min(next[idx].quantity, remaining);
        next[idx] = {
          ...next[idx],
          inventoryType: params.inventoryType,
          quantity: next[idx].quantity - take,
        };
        if (firstDeductedLoc === undefined) {
          firstDeductedLoc = next[idx].locationId;
        }
        remaining -= take;
      }
      return {
        ok: true,
        nextRecords: next,
        deductedLocationId: firstDeductedLoc,
      };
    }

    const refHint = filterBySourceRef
      ? ` (nguồn "${normalizedTargetRef ?? 'NONE'}")`
      : '';
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_INVENTORY_BUCKET',
      message: `Tồn kho ${getInventoryTypeLabel(params.inventoryType)}${refHint} của SKU "${params.skuId}" tại kho "${params.warehouseId}" không đủ (cần ${params.delta}, hiện có ${totalSameType}).`,
      available: totalSameType,
    };
  }

  const exactAvailable = getInventoryBucketQuantity(
    next,
    {
      warehouseId: params.warehouseId,
      skuId: params.skuId,
      inventoryType: params.inventoryType,
      locationId: normalizedTargetLoc ?? null,
      ...(filterBySourceRef ? { sourceReferenceId: normalizedTargetRef } : {}),
    },
    skuMap
  );

  const refHint = filterBySourceRef
    ? ` (nguồn "${normalizedTargetRef ?? 'NONE'}")`
    : '';
  return {
    ok: false,
    errorCode: 'INSUFFICIENT_INVENTORY_BUCKET',
    message: `Tồn kho ${getInventoryTypeLabel(params.inventoryType)}${refHint} tại vị trí "${normalizedTargetLoc ?? 'UNLOCATED'}" của SKU "${params.skuId}" không đủ (cần ${params.delta}, hiện có ${exactAvailable}).`,
    available: exactAvailable,
  };
}

export interface ActiveRfidCoherenceMismatch {
  warehouseId: string;
  skuId: string;
  activeEpcCount: number;
  activeRfidInventoryQty: number;
}

/**
 * Verifies that for every RFID SKU in every warehouse, total ACTIVE_RFID inventory
 * equals the exact count of ACTIVE product EPCs in that warehouse.
 */
export function verifyActiveRfidCoherence(
  dataset: Pick<
    SharedDomainDataset,
    'warehouses' | 'skus' | 'epcs' | 'inventoryRecords'
  >
): {
  coherent: boolean;
  mismatches: ActiveRfidCoherenceMismatch[];
} {
  const skuMap = buildSkuLookupMap(dataset.skus);
  const rfidSkus = dataset.skus.filter(
    (s) => s.trackingMode === TrackingMode.RFID
  );
  const mismatches: ActiveRfidCoherenceMismatch[] = [];

  for (const wh of dataset.warehouses) {
    for (const sku of rfidSkus) {
      const activeEpcCount = dataset.epcs.filter(
        (e) =>
          e.warehouseId === wh.id &&
          e.skuId === sku.id &&
          e.lifecycleState === 'ACTIVE'
      ).length;

      const activeRfidInventoryQty = getInventoryBucketQuantity(
        dataset.inventoryRecords,
        {
          warehouseId: wh.id,
          skuId: sku.id,
          inventoryType: InventoryType.ACTIVE_RFID,
        },
        skuMap
      );

      if (activeEpcCount !== activeRfidInventoryQty) {
        mismatches.push({
          warehouseId: wh.id,
          skuId: sku.id,
          activeEpcCount,
          activeRfidInventoryQty,
        });
      }
    }
  }

  return {
    coherent: mismatches.length === 0,
    mismatches,
  };
}

/**
 * Computes weighted average cost (bình quân gia quyền) for Non-RFID SKU receiving (WEB-M6-F2).
 */
export function computeWeightedAverageCost(params: {
  existingQuantity: number;
  existingAverageCost: number | null | undefined;
  incomingQuantity: number;
  incomingUnitCost: number | null | undefined;
}): number | null {
  const {
    existingQuantity,
    existingAverageCost,
    incomingQuantity,
    incomingUnitCost,
  } = params;

  if (
    incomingUnitCost === null ||
    incomingUnitCost === undefined ||
    !Number.isFinite(incomingUnitCost) ||
    incomingQuantity <= 0
  ) {
    return existingAverageCost ?? null;
  }

  const safeExistingQty = Math.max(0, existingQuantity);
  if (
    safeExistingQty === 0 ||
    existingAverageCost === null ||
    existingAverageCost === undefined ||
    !Number.isFinite(existingAverageCost)
  ) {
    return Math.round(incomingUnitCost);
  }

  const totalQty = safeExistingQty + incomingQuantity;
  if (totalQty <= 0) {
    return Math.round(incomingUnitCost);
  }

  const totalCost =
    safeExistingQty * existingAverageCost + incomingQuantity * incomingUnitCost;
  return Math.round(totalCost / totalQty);
}

