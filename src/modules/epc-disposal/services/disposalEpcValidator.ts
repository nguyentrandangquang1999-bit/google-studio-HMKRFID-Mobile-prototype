/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Disposal EPC Validator & Live Draft Revalidator (Sections VIII, XVII, XXIX)
 *
 * Strictly read-only: never mutates EPC Master, SKU Master, Location, or Inventory records.
 */

import {
  BatchTagReceiptState,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import {
  DisposalAcceptedEpcLine,
  DisposalDraftRevalidationSummary,
  DisposalLineRevalidationItem,
  DisposalScannedEpc,
  EpcDisposalDocument,
  ForeignWarehouseDisposalImpact,
  P7EpcValidationOutcome,
} from '../../../domain/models/epcDisposal';
import { isProductEpcOperationallyCancelled } from '../../../domain/models/epcLifecycle';
import { resolveSkuStatus } from '../../../domain/models/parentProduct';
import {
  EPC,
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidP7Outcome(outcome: P7EpcValidationOutcome): boolean {
  return (
    outcome === P7EpcValidationOutcome.VALID_ACTIVE_CURRENT_WAREHOUSE ||
    outcome === P7EpcValidationOutcome.VALID_LOST
  );
}

export function getDisposalLifecycleLabel(
  lifecycleState: string | null | undefined
): string {
  switch (lifecycleState) {
    case 'ACTIVE':
      return 'Active';
    case 'LOST':
      return 'Mất';
    case 'SOLD':
      return 'Đã bán';
    case 'RETURNED':
      return 'Đã trả hàng';
    case 'IN_TRANSACTION':
      return 'Đang trong giao dịch';
    case 'IN_TRANSIT':
      return 'Đang điều chuyển';
    case 'CANCELLED_OPERATIONAL':
    case 'DISPOSED':
      return 'Hủy (Tác nghiệp)';
    case 'CREATED':
      return 'Đã tạo';
    case 'CANCELLED_BY_BATCH':
      return 'Hủy (Lô)';
    case 'RECEIPT_CONFIRMED':
      return 'Xác nhận nhận';
    case 'SENT_TO_SUPPLIER':
    case 'RETURNED_TO_SUPPLIER':
      return 'Gửi NCC';
    default:
      return lifecycleState ?? 'Không xác định';
  }
}

export function resolveWarehouseName(
  dataset: SharedDomainDataset,
  warehouseId: string | null | undefined
): string | null {
  if (!warehouseId) return null;
  const wh = dataset.warehouses.find((w) => w.id === warehouseId);
  return wh ? wh.name : warehouseId;
}

export function resolveLocationName(
  dataset: SharedDomainDataset,
  locationId: string | null | undefined
): string | null {
  if (!locationId) return null;
  const loc = dataset.locations.find((l) => l.id === locationId);
  return loc ? loc.name : locationId;
}

function resolveObservedWarehouseForDisplay(
  dataset: SharedDomainDataset,
  epc: EPC
): { warehouseId: string | null; warehouseName: string | null } {
  const whId =
    epc.warehouseId ??
    epc.returnedAtWarehouseId ??
    epc.lastKnownSourceWarehouseId ??
    null;
  return {
    warehouseId: whId,
    warehouseName: resolveWarehouseName(dataset, whId),
  };
}

function findUnmappedSupplierBatchForCode(
  dataset: SharedDomainDataset,
  normalizedCode: string
): {
  batchCode: string;
  batchStatus: EpcBatchStatus;
  receiptState: BatchTagReceiptState;
  warehouseId: string;
} | null {
  for (const rawBatch of dataset.epcBatches ?? []) {
    if (!isEpcBatchDocument(rawBatch)) continue;
    const matched = rawBatch.expectedEpcMemberships.find(
      (m) => normalizeCode(m.canonicalEpcCode) === normalizedCode
    );
    if (matched) {
      return {
        batchCode: rawBatch.documentCode,
        batchStatus: rawBatch.status,
        receiptState: matched.receiptState,
        warehouseId: rawBatch.warehouseId,
      };
    }
  }
  return null;
}

/**
 * Classifies one raw EPC code against live SharedDomainDataset under the FRS APP-M4-F3
 * P7 Eligibility Policy (Phase 07 R2.0 — CONFLICT-09):
 * - Valid ONLY when belonging to current working warehouse AND lifecycle is ACTIVE or LOST.
 * - NO Auto-Fix in P7.
 * - Foreign-warehouse ACTIVE and foreign-warehouse LOST EPCs are strictly rejected.
 * - Co-occurring foreign warehouse + invalid lifecycle surfaces BOTH reasons.
 */
export function validateEpcForDisposal(
  dataset: SharedDomainDataset,
  rawEpcCode: string,
  activeWarehouseId: string,
  capturedAt: string = new Date().toISOString()
): DisposalScannedEpc {
  const trimmed = rawEpcCode.trim();
  const normalized = normalizeCode(trimmed);

  const epc = dataset.epcs.find(
    (item) => normalizeCode(item.epcCode) === normalized
  );
  if (!epc) {
    const supplierBatch = findUnmappedSupplierBatchForCode(dataset, normalized);
    if (supplierBatch) {
      const observedWhName = resolveWarehouseName(
        dataset,
        supplierBatch.warehouseId
      );
      let observedLifecycle: string = supplierBatch.receiptState;
      let statusReason: string;

      switch (supplierBatch.receiptState) {
        case BatchTagReceiptState.CANCELLED_BY_BATCH:
          observedLifecycle = 'CANCELLED_BY_BATCH';
          statusReason = `Trạng thái Hủy (Lô) thuộc ${supplierBatch.batchCode} — không được phép xuất hủy`;
          break;
        case BatchTagReceiptState.RECEIPT_CONFIRMED:
          observedLifecycle = 'RECEIPT_CONFIRMED';
          statusReason = `Trạng thái Xác nhận nhận thuộc ${supplierBatch.batchCode} — tem lô chưa gắn sản phẩm`;
          break;
        case BatchTagReceiptState.CANCELLED_OPERATIONAL:
          observedLifecycle = 'CANCELLED_OPERATIONAL';
          statusReason = `Trạng thái Hủy (Tác nghiệp) thuộc ${supplierBatch.batchCode} — không được phép xuất hủy`;
          break;
        case BatchTagReceiptState.CREATED:
          if (supplierBatch.batchStatus === EpcBatchStatus.SENT_TO_SUPPLIER) {
            observedLifecycle = 'SENT_TO_SUPPLIER';
            statusReason = `Trạng thái Gửi NCC thuộc ${supplierBatch.batchCode} — không được phép xuất hủy`;
          } else {
            observedLifecycle = 'CREATED';
            statusReason = `Trạng thái Đã tạo thuộc ${supplierBatch.batchCode} — tem lô chưa gắn sản phẩm`;
          }
          break;
        default:
          statusReason = `EPC là tem nhà cung cấp (${getDisposalLifecycleLabel(supplierBatch.receiptState)}) thuộc ${supplierBatch.batchCode} chưa gắn sản phẩm`;
          break;
      }

      const isForeignBatchWh =
        Boolean(supplierBatch.warehouseId) &&
        supplierBatch.warehouseId !== activeWarehouseId;
      const validationReason =
        isForeignBatchWh && observedWhName
          ? `EPC thuộc ${observedWhName} (sai kho hiện tại) và ${statusReason}`
          : statusReason;

      return {
        epcId: null,
        epcCode: trimmed,
        skuId: null,
        skuCode: null,
        productName: null,
        observedWarehouseId: supplierBatch.warehouseId,
        observedWarehouseName: observedWhName,
        observedLocationId: null,
        observedLocationName: null,
        observedLifecycle,
        validationOutcome: P7EpcValidationOutcome.INVALID_UNMAPPED_SUPPLIER_TAG,
        isValid: false,
        validationReason,
        capturedAt,
      };
    }

    return {
      epcId: null,
      epcCode: trimmed,
      skuId: null,
      skuCode: null,
      productName: null,
      observedWarehouseId: null,
      observedWarehouseName: null,
      observedLocationId: null,
      observedLocationName: null,
      observedLifecycle: null,
      validationOutcome: P7EpcValidationOutcome.INVALID_UNKNOWN_EPC,
      isValid: false,
      validationReason: 'EPC không tồn tại trong hệ thống',
      capturedAt,
    };
  }

  // Non-RFID or inconsistent SKU master (never fabricate SKU identity)
  const sku = dataset.skus.find((s) => s.id === epc.skuId) ?? null;
  const observedWh = resolveObservedWarehouseForDisplay(dataset, epc);
  const observedLocName = resolveLocationName(dataset, epc.locationId);

  if (!sku || sku.trackingMode !== TrackingMode.RFID) {
    return {
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku?.id ?? null,
      skuCode: sku?.code ?? null,
      productName: sku?.name ?? null,
      observedWarehouseId: observedWh.warehouseId,
      observedWarehouseName: observedWh.warehouseName,
      observedLocationId: epc.locationId,
      observedLocationName: observedLocName,
      observedLifecycle: epc.lifecycleState,
      validationOutcome: P7EpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      validationReason: sku
        ? 'SKU không thuộc loại RFID'
        : 'Không thể xác thực thông tin SKU của EPC',
      capturedAt,
    };
  }

  const originWhId = observedWh.warehouseId;
  const isForeignWarehouse = Boolean(
    originWhId && originWhId !== activeWarehouseId
  );
  const foreignWhName = isForeignWarehouse
    ? (resolveWarehouseName(dataset, originWhId) ?? originWhId)
    : null;

  const withDualForeignReason = (primaryReason: string): string => {
    if (isForeignWarehouse && foreignWhName) {
      return `EPC thuộc ${foreignWhName} (khác kho xuất hủy) và ${primaryReason}`;
    }
    return primaryReason;
  };

  const base = {
    epcId: epc.id,
    epcCode: epc.epcCode,
    skuId: sku.id,
    skuCode: sku.code,
    productName: sku.name,
    observedWarehouseId: observedWh.warehouseId,
    observedWarehouseName: observedWh.warehouseName,
    observedLocationId: epc.locationId,
    observedLocationName: observedLocName,
    observedLifecycle: epc.lifecycleState,
    capturedAt,
  };

  if (resolveSkuStatus(sku) === 'DEACTIVATED') {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_DEACTIVATED_SKU,
      isValid: false,
      validationReason: withDualForeignReason(
        'SKU đã ngừng hoạt động (Deactivated)'
      ),
    };
  }

  // Operational cancellation / Already disposed EPC
  if (isProductEpcOperationallyCancelled(epc.lifecycleState)) {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_ALREADY_DISPOSED,
      isValid: false,
      validationReason: withDualForeignReason('EPC đã xuất hủy'),
    };
  }

  // SOLD EPC
  if (epc.lifecycleState === 'SOLD') {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_SOLD,
      isValid: false,
      validationReason: withDualForeignReason('Đã bán'),
    };
  }

  // RETURNED EPC (belongs to TEMP_BRANCH / TEMP_CENTRAL, cannot be disposed via P7)
  if (epc.lifecycleState === 'RETURNED') {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_RETURNED,
      isValid: false,
      validationReason: withDualForeignReason(
        'EPC đang ở trạng thái Đã trả hàng (tồn kho tạm)'
      ),
    };
  }

  // IN_TRANSACTION EPC
  if (epc.lifecycleState === 'IN_TRANSACTION') {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_IN_TRANSACTION,
      isValid: false,
      validationReason: withDualForeignReason('EPC đang trong giao dịch khác'),
    };
  }

  // IN_TRANSIT EPC
  if (epc.lifecycleState === 'IN_TRANSIT') {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_IN_TRANSIT,
      isValid: false,
      validationReason: withDualForeignReason('EPC đang điều chuyển'),
    };
  }

  // Associated with active transfer
  if (Boolean(epc.activeTransferId)) {
    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.INVALID_ACTIVE_TRANSFER,
      isValid: false,
      validationReason: withDualForeignReason(
        'EPC đang thuộc phiếu chuyển khác'
      ),
    };
  }

  // LOST EPC — allowed ONLY when belonging to activeWarehouseId (or unattributed legacy LOST);
  // foreign-warehouse LOST is rejected because P7 performs NO cross-warehouse Auto-Fix (APP-M4-F3)
  if (epc.lifecycleState === 'LOST') {
    if (isForeignWarehouse) {
      return {
        ...base,
        validationOutcome: P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE,
        isValid: false,
        validationReason: `EPC Mất thuộc ${foreignWhName} (khác kho xuất hủy — không thực hiện Auto-Fix trong Xuất hủy)`,
      };
    }

    return {
      ...base,
      validationOutcome: P7EpcValidationOutcome.VALID_LOST,
      isValid: true,
      validationReason: null,
    };
  }

  // ACTIVE EPC — must belong to activeWarehouseId (FRS APP-M4-F3: NO foreign-warehouse disposal / Auto-Fix)
  if (epc.lifecycleState === 'ACTIVE') {
    const validWarehouseExists =
      Boolean(epc.warehouseId) &&
      dataset.warehouses.some((w) => w.id === epc.warehouseId);

    if (!validWarehouseExists) {
      return {
        ...base,
        validationOutcome: P7EpcValidationOutcome.INVALID_UNRESOLVED,
        isValid: false,
        validationReason: 'EPC chưa xác định kho sở hữu hợp lệ',
      };
    }

    if (epc.warehouseId !== activeWarehouseId) {
      const ownerName =
        resolveWarehouseName(dataset, epc.warehouseId) ?? epc.warehouseId;
      return {
        ...base,
        observedWarehouseId: epc.warehouseId,
        observedWarehouseName: ownerName,
        validationOutcome: P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE,
        isValid: false,
        validationReason: `EPC thuộc ${ownerName} (khác kho xuất hủy — không thực hiện Auto-Fix trong Xuất hủy)`,
      };
    }

    return {
      ...base,
      observedWarehouseId: epc.warehouseId,
      observedWarehouseName: resolveWarehouseName(dataset, epc.warehouseId),
      validationOutcome: P7EpcValidationOutcome.VALID_ACTIVE_CURRENT_WAREHOUSE,
      isValid: true,
      validationReason: null,
    };
  }

  // Unspecified / unsupported lifecycle
  return {
    ...base,
    validationOutcome: P7EpcValidationOutcome.INVALID_UNSUPPORTED_LIFECYCLE,
    isValid: false,
    validationReason: withDualForeignReason(
      `Trạng thái EPC (${epc.lifecycleState}) chưa được hỗ trợ xuất hủy`
    ),
  };
}

export interface DisposalScanBatchValidationResult {
  items: DisposalScannedEpc[];
  validItems: DisposalScannedEpc[];
  invalidItems: DisposalScannedEpc[];
  totalCapturedCount: number;
  validCount: number;
  invalidCount: number;
}

/**
 * Validates and deduplicates a list of raw scanned EPC codes in first-seen order.
 * Deduplicates by both normalized epcCode AND canonical epcId.
 */
export function validateDisposalScanBatch(
  dataset: SharedDomainDataset,
  rawEpcCodes: string[],
  activeWarehouseId: string,
  capturedAt: string = new Date().toISOString()
): DisposalScanBatchValidationResult {
  const seenCodes = new Set<string>();
  const seenEpcIds = new Set<string>();
  const items: DisposalScannedEpc[] = [];

  for (const raw of rawEpcCodes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeCode(trimmed);
    if (seenCodes.has(norm)) continue;

    const classified = validateEpcForDisposal(
      dataset,
      trimmed,
      activeWarehouseId,
      capturedAt
    );

    if (classified.epcId && seenEpcIds.has(classified.epcId)) {
      continue;
    }

    seenCodes.add(norm);
    if (classified.epcId) {
      seenEpcIds.add(classified.epcId);
    }
    items.push(classified);
  }

  const validItems = items.filter((item) => item.isValid);
  const invalidItems = items.filter((item) => !item.isValid);

  return {
    items,
    validItems,
    invalidItems,
    totalCapturedCount: items.length,
    validCount: validItems.length,
    invalidCount: invalidItems.length,
  };
}

export function buildAcceptedLineFromScannedEpc(
  scanned: DisposalScannedEpc,
  recordedAt: string = new Date().toISOString()
): DisposalAcceptedEpcLine {
  if (!scanned.isValid || !scanned.epcId || !scanned.skuId || !scanned.skuCode) {
    throw new Error(
      `Cannot build accepted disposal line from invalid EPC "${scanned.epcCode}".`
    );
  }
  return {
    epcId: scanned.epcId,
    epcCode: scanned.epcCode,
    skuId: scanned.skuId,
    skuCode: scanned.skuCode,
    productName: scanned.productName ?? scanned.skuCode,
    observedWarehouseId: scanned.observedWarehouseId,
    observedWarehouseName:
      scanned.observedWarehouseName ?? 'Chưa xác định kho',
    observedLocationId: scanned.observedLocationId,
    observedLocationName: scanned.observedLocationName,
    observedLifecycle: scanned.observedLifecycle ?? 'ACTIVE',
    validationOutcome: scanned.validationOutcome,
    recordedAt,
  };
}

/**
 * Revalidates every accepted EPC line in a DRAFT disposal document against the CURRENT shared domain state
 * (Sections XXVII & XXIX).
 *
 * Detects:
 * 1. Blocking invalidations (EPC became SOLD, IN_TRANSIT, DISPOSED, active transfer, unknown, unsupported).
 * 2. Material ownership/location/lifecycle changes since Ghi nhận (e.g., ACTIVE at Bin A -> Bin B,
 *    ACTIVE at Kho A -> Kho B, ACTIVE -> LOST, LOST -> ACTIVE).
 * 3. Cross-warehouse stock impact breakdown and expected ACTIVE vs LOST deductions.
 */
export function revalidateDraftDisposalDocument(
  dataset: SharedDomainDataset,
  doc: EpcDisposalDocument
): DisposalDraftRevalidationSummary {
  const items: DisposalLineRevalidationItem[] = [];
  const blockingReasons: string[] = [];
  const materialChangeWarnings: string[] = [];
  const foreignImpactMap = new Map<string, ForeignWarehouseDisposalImpact>();
  const stockDeductionPlanBuckets = new Map<string, number>();
  let totalActiveDeductions = 0;
  let totalLostZeroDeductions = 0;
  const signatureParts: string[] = [];

  for (const line of doc.acceptedEpcLines) {
    const liveEpc =
      dataset.epcs.find((e) => e.id === line.epcId) ??
      dataset.epcs.find(
        (e) => normalizeCode(e.epcCode) === normalizeCode(line.epcCode)
      ) ??
      null;

    const revalidated = validateEpcForDisposal(
      dataset,
      liveEpc ? liveEpc.epcCode : line.epcCode,
      doc.warehouseId
    );

    const currentWarehouseId = liveEpc?.warehouseId ?? null;
    const currentWarehouseName = resolveWarehouseName(
      dataset,
      currentWarehouseId
    );
    const currentLocationId = liveEpc?.locationId ?? null;
    const currentLocationName = resolveLocationName(dataset, currentLocationId);
    const currentLifecycle = liveEpc?.lifecycleState ?? null;
    const currentSkuId = liveEpc?.skuId ?? null;

    // Verify SKU identity consistency too
    const skuChanged = Boolean(liveEpc && liveEpc.skuId !== line.skuId);

    const isStillValid = revalidated.isValid && !skuChanged;
    const invalidReason = skuChanged
      ? 'Thông tin SKU của EPC đã thay đổi trên hệ thống'
      : revalidated.validationReason;

    let hasMaterialChange = false;
    let changeDescription: string | null = null;

    if (!isStillValid) {
      const reasonText = invalidReason ?? 'EPC không còn đủ điều kiện xuất hủy';
      blockingReasons.push(
        `EPC ${line.epcCode} (${line.skuCode}): ${reasonText}. Vui lòng xóa khỏi phiếu tạm trước khi hoàn thành.`
      );
    } else {
      const changes: string[] = [];
      if (currentLifecycle !== line.observedLifecycle) {
        changes.push(
          `trạng thái ${getDisposalLifecycleLabel(line.observedLifecycle)} → ${getDisposalLifecycleLabel(currentLifecycle)}`
        );
      }
      const effectiveObservedWhId = line.observedWarehouseId ?? null;
      const effectiveLiveWhId =
        currentLifecycle === 'LOST'
          ? (liveEpc?.warehouseId ?? liveEpc?.lastKnownSourceWarehouseId ?? null)
          : currentWarehouseId;
      if (effectiveLiveWhId !== effectiveObservedWhId) {
        changes.push(
          `kho ${line.observedWarehouseName} → ${resolveWarehouseName(dataset, effectiveLiveWhId) ?? 'Chưa xác định'}`
        );
      }
      if (currentLocationId !== line.observedLocationId) {
        changes.push(
          `vị trí ${line.observedLocationName ?? 'Chưa gán vị trí'} → ${currentLocationName ?? 'Chưa gán vị trí'}`
        );
      }

      if (changes.length > 0) {
        hasMaterialChange = true;
        changeDescription = `Thay đổi sau khi ghi nhận: ${changes.join(', ')}`;
        materialChangeWarnings.push(
          `EPC ${line.epcCode} (${line.skuCode}): ${changeDescription}.`
        );
      }

      if (currentLifecycle === 'ACTIVE' && currentWarehouseId) {
        totalActiveDeductions += 1;
        const planBucketKey = `${currentWarehouseId}::${currentLocationId ?? '__UNASSIGNED__'}::${currentSkuId ?? line.skuId}`;
        stockDeductionPlanBuckets.set(
          planBucketKey,
          (stockDeductionPlanBuckets.get(planBucketKey) ?? 0) + 1
        );
        if (currentWarehouseId !== doc.warehouseId) {
          const whName = currentWarehouseName ?? currentWarehouseId;
          const existing = foreignImpactMap.get(currentWarehouseId);
          if (existing) {
            existing.activeDeductionCount += 1;
          } else {
            foreignImpactMap.set(currentWarehouseId, {
              warehouseId: currentWarehouseId,
              warehouseName: whName,
              activeDeductionCount: 1,
            });
          }
        }
      } else if (currentLifecycle === 'LOST') {
        totalLostZeroDeductions += 1;
      }
    }

    const expectedInventoryDeduction =
      isStillValid && currentLifecycle === 'ACTIVE' ? 1 : 0;

    signatureParts.push(
      `EPC:${line.epcId}|SKU:${currentSkuId ?? 'NONE'}|LINE_SKU:${line.skuId}|LIFE:${currentLifecycle ?? 'NONE'}|WH:${currentWarehouseId ?? 'NONE'}|LOC:${currentLocationId ?? 'NONE'}|XFER:${liveEpc?.activeTransferId ?? 'NONE'}|VALID:${isStillValid ? '1' : '0'}|DEDUCT:${expectedInventoryDeduction}`
    );

    items.push({
      epcId: line.epcId,
      epcCode: line.epcCode,
      line,
      currentOutcome: skuChanged
        ? P7EpcValidationOutcome.INVALID_UNRESOLVED
        : revalidated.validationOutcome,
      isStillValid,
      invalidReason,
      hasMaterialChange,
      changeDescription,
      currentWarehouseId,
      currentWarehouseName,
      currentLocationId,
      currentLocationName,
      currentLifecycle,
      expectedInventoryDeduction,
    });
  }

  const headerSignature = `DOC:${doc.id}|${doc.documentCode}|WH:${doc.warehouseId}|REASON:${doc.reasonCode ?? 'NONE'}|CUSTOM:${encodeURIComponent((doc.customReason ?? '').trim())}|COUNT:${doc.acceptedEpcLines.length}`;
  const planSignature = `PLAN:ACTIVE=${totalActiveDeductions},LOST=${totalLostZeroDeductions}|BUCKETS:${Array.from(
    stockDeductionPlanBuckets.entries()
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucketKey, qty]) => `${bucketKey}=${qty}`)
    .join(',')}`;
  const fullStateSignature = `${headerSignature}||${signatureParts.sort().join(';')}||${planSignature}`;

  return {
    allStillValid: blockingReasons.length === 0,
    hasBlockingInvalidLines: blockingReasons.length > 0,
    hasMaterialStateChanges: materialChangeWarnings.length > 0,
    blockingReasons,
    materialChangeWarnings,
    affectedForeignWarehouses: Array.from(foreignImpactMap.values()),
    totalActiveDeductions,
    totalLostZeroDeductions,
    items,
    stateSignature: fullStateSignature,
  };
}
