import { isEpcBatchDocument } from '../../domain/models/epcBatch';
import {
  getProductEpcLifecycleLabel,
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../domain/models/epcLifecycle';
import {
  appendAuditEvent,
  appendDiscrepancyEvent,
  appendNotificationIntent,
} from '../../domain/models/evidence';
import {
  buildSkuLookupMap,
  creditInventoryBucketStrict,
  deductInventoryBucketStrict,
  InventoryType,
} from '../../domain/models/inventoryAccounting';
import { resolveSkuStatus } from '../../domain/models/parentProduct';
import {
  AutoCorrectionTransferKind,
  isTransferDocument,
  PendingCorrectionIntent,
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../domain/models/transfer';
import {
  AutoFixOperationRecord,
  EPC,
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../domain/models/types';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../repositories/mockRepository';
import { ScanValidationOutcome } from '../scanner/scannerContracts';

/**
 * Shared EPC Auto-Fix Domain Service — Phase 07 R2.0
 * Authority: RFID High level v1.5, APP-M2-F1/F2/F3, APP-M3-F1, APP-M1-F2, WEB-M6-F3, WEB-M7-F3
 *
 * Supported Operational Auto-Fix Scenarios (committed durably at `Ghi nhận`):
 * 1. FOUND_LOST_SAME_WAREHOUSE  ("Tự động — Tìm thấy hàng mất")
 * 2. FOUND_LOST_OTHER_WAREHOUSE ("Tự động — Tìm thấy hàng mất" + AUTO_CORRECTION transfer)
 * 3. ACTIVE_WRONG_WAREHOUSE     ("Tự động — Điều chuyển do sai kho" + AUTO_CORRECTION transfer)
 * 4. ACTIVE_WRONG_LOCATION      (Internal location reconciliation + MISPLACED discrepancy)
 *
 * Invalid lifecycles (SOLD, CANCELLED_OPERATIONAL / DISPOSED, RETURNED, IN_TRANSIT,
 * IN_TRANSACTION, unmapped supplier tags, unknown tags, DEACTIVATED SKUs) NEVER auto-fix.
 * When wrong-warehouse co-occurs with an invalid lifecycle, BOTH error reasons are surfaced.
 */

export type EpcAutoFixKind =
  | 'FOUND_LOST_SAME_WAREHOUSE'
  | 'FOUND_LOST_OTHER_WAREHOUSE'
  | 'ACTIVE_WRONG_WAREHOUSE'
  | 'ACTIVE_WRONG_LOCATION';

export type EpcAutoFixRejectionReasonCode =
  | 'UNKNOWN_EPC'
  | 'UNMAPPED_SUPPLIER_TAG'
  | 'NOT_RFID_SKU'
  | 'DEACTIVATED_SKU'
  | 'WRONG_WAREHOUSE'
  | 'LIFECYCLE_SOLD'
  | 'LIFECYCLE_OPERATIONALLY_CANCELLED'
  | 'LIFECYCLE_RETURNED'
  | 'LIFECYCLE_IN_TRANSIT'
  | 'LIFECYCLE_IN_TRANSACTION'
  | 'UNSUPPORTED_LIFECYCLE';

export const AUTO_CORRECTION_REASON_LABELS: Readonly<
  Record<AutoCorrectionTransferKind, string>
> = {
  FOUND_LOST: 'Tự động — Tìm thấy hàng mất',
  WRONG_WAREHOUSE: 'Tự động — Điều chuyển do sai kho',
};

export interface EpcAutoFixClassification {
  normalizedEpcCode: string;
  epc: EPC | null;
  sku: SKU | null;
  isAlreadyCompliant: boolean;
  canAutoFix: boolean;
  autoFixKind: EpcAutoFixKind | null;
  autoCorrectionLabel: string | null;
  rejectionCodes: EpcAutoFixRejectionReasonCode[];
  rejectionReasons: string[];
  combinedMessage: string;
}

export function classifyEpcForAutoFix(
  dataset: SharedDomainDataset,
  rawEpcCode: string,
  activeWarehouseId: string,
  options?: {
    /** When provided (e.g. P3 / P5), checks ACTIVE_WRONG_LOCATION against this target location */
    targetLocationId?: string | null;
    /** When true (e.g. P3), allows RETURNED EPCs in the same warehouse as compliant without Auto-Fix */
    allowSameWarehouseReturnedWithoutAutoFix?: boolean;
  }
): EpcAutoFixClassification {
  const normalizedEpcCode = rawEpcCode.trim().toUpperCase();
  if (!normalizedEpcCode) {
    return {
      normalizedEpcCode: '',
      epc: null,
      sku: null,
      isAlreadyCompliant: false,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: ['UNKNOWN_EPC'],
      rejectionReasons: ['Mã EPC rỗng hoặc không hợp lệ.'],
      combinedMessage: 'Mã EPC rỗng hoặc không hợp lệ.',
    };
  }

  const epc =
    dataset.epcs.find((e) => e.epcCode.toUpperCase() === normalizedEpcCode) ??
    null;

  if (!epc) {
    // Distinguish unmapped supplier batch tags from completely unknown tags
    let foundInBatchCode: string | null = null;
    for (const rawBatch of dataset.epcBatches) {
      if (!isEpcBatchDocument(rawBatch)) continue;
      const hit = rawBatch.expectedEpcMemberships.find(
        (m) => m.canonicalEpcCode.toUpperCase() === normalizedEpcCode
      );
      if (hit) {
        foundInBatchCode = rawBatch.documentCode;
        break;
      }
    }

    if (foundInBatchCode) {
      const msg = `Tem EPC thuộc lô "${foundInBatchCode}" nhưng chưa được nhập hàng gán sản phẩm (Unmapped Supplier Tag).`;
      return {
        normalizedEpcCode,
        epc: null,
        sku: null,
        isAlreadyCompliant: false,
        canAutoFix: false,
        autoFixKind: null,
        autoCorrectionLabel: null,
        rejectionCodes: ['UNMAPPED_SUPPLIER_TAG'],
        rejectionReasons: [msg],
        combinedMessage: msg,
      };
    }

    const msg = 'Mã EPC không tồn tại trong hệ thống.';
    return {
      normalizedEpcCode,
      epc: null,
      sku: null,
      isAlreadyCompliant: false,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: ['UNKNOWN_EPC'],
      rejectionReasons: [msg],
      combinedMessage: msg,
    };
  }

  const sku = dataset.skus.find((s) => s.id === epc.skuId) ?? null;
  if (!sku || sku.trackingMode !== TrackingMode.RFID) {
    const msg = 'SKU gắn với EPC không tồn tại hoặc không phải hàng quản lý RFID.';
    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: false,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: ['NOT_RFID_SKU'],
      rejectionReasons: [msg],
      combinedMessage: msg,
    };
  }

  if (resolveSkuStatus(sku) === 'DEACTIVATED') {
    const msg = `SKU "${sku.code}" đã ngừng hoạt động (Deactivated) — không thể tự động điều chỉnh.`;
    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: false,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: ['DEACTIVATED_SKU'],
      rejectionReasons: [msg],
      combinedMessage: msg,
    };
  }

  const warehouseNameMap = new Map(
    dataset.warehouses.map((w) => [w.id, w.name] as const)
  );
  const activeWarehouseName =
    warehouseNameMap.get(activeWarehouseId) ?? activeWarehouseId;
  const epcOriginWarehouseId =
    epc.warehouseId ?? epc.lastKnownSourceWarehouseId ?? null;
  const isForeignWarehouse =
    epcOriginWarehouseId !== null && epcOriginWarehouseId !== activeWarehouseId;
  const foreignWarehouseLabel = epcOriginWarehouseId
    ? warehouseNameMap.get(epcOriginWarehouseId) ?? epcOriginWarehouseId
    : 'Kho khác';

  // Special case for P3 internal location moves of RETURNED stock within the SAME warehouse
  if (
    epc.lifecycleState === ProductEpcLifecycleState.RETURNED &&
    !isForeignWarehouse &&
    options?.allowSameWarehouseReturnedWithoutAutoFix
  ) {
    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: true,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: [],
      rejectionReasons: [],
      combinedMessage: 'EPC hàng trả hợp lệ để chuyển vị trí nội bộ trong cùng kho.',
    };
  }

  // Invalid operational lifecycles -> surface BOTH wrong-warehouse AND lifecycle conflict when co-occurring
  const rejectionCodes: EpcAutoFixRejectionReasonCode[] = [];
  const rejectionReasons: string[] = [];

  const checkInvalidLifecycle = (): boolean => {
    if (epc.lifecycleState === ProductEpcLifecycleState.SOLD) {
      rejectionCodes.push('LIFECYCLE_SOLD');
      rejectionReasons.push('EPC đã bán (Sold) không thể tự động khôi phục hoặc điều chuyển');
      return true;
    }
    if (isProductEpcOperationallyCancelled(epc.lifecycleState)) {
      rejectionCodes.push('LIFECYCLE_OPERATIONALLY_CANCELLED');
      rejectionReasons.push('EPC đã hủy tác nghiệp không thể tự động khôi phục');
      return true;
    }
    if (epc.lifecycleState === ProductEpcLifecycleState.RETURNED) {
      rejectionCodes.push('LIFECYCLE_RETURNED');
      rejectionReasons.push('EPC đang ở trạng thái Hàng trả (Returned) chờ xử lý riêng');
      return true;
    }
    if (epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT) {
      rejectionCodes.push('LIFECYCLE_IN_TRANSIT');
      rejectionReasons.push(
        epc.activeTransferId
          ? `EPC đang vận chuyển trên phiếu "${epc.activeTransferId}"`
          : 'EPC đang vận chuyển (In Transit)'
      );
      return true;
    }
    if (epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
      rejectionCodes.push('LIFECYCLE_IN_TRANSACTION');
      rejectionReasons.push('EPC đang bị khóa trong giao dịch khác (In Transaction)');
      return true;
    }
    if (
      epc.lifecycleState !== ProductEpcLifecycleState.ACTIVE &&
      epc.lifecycleState !== ProductEpcLifecycleState.LOST
    ) {
      rejectionCodes.push('UNSUPPORTED_LIFECYCLE');
      rejectionReasons.push(
        `Trạng thái EPC "${getProductEpcLifecycleLabel(epc.lifecycleState)}" không hợp lệ`
      );
      return true;
    }
    return false;
  };

  if (checkInvalidLifecycle()) {
    if (isForeignWarehouse) {
      rejectionCodes.unshift('WRONG_WAREHOUSE');
      rejectionReasons.unshift(
        `EPC thuộc ${foreignWarehouseLabel} (khác ${activeWarehouseName})`
      );
    }
    const combinedMessage = `${rejectionReasons.join(' và ')}.`;
    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: false,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes,
      rejectionReasons,
      combinedMessage,
    };
  }

  // Eligible ACTIVE states
  if (epc.lifecycleState === ProductEpcLifecycleState.ACTIVE) {
    if (isForeignWarehouse) {
      const label = AUTO_CORRECTION_REASON_LABELS.WRONG_WAREHOUSE;
      return {
        normalizedEpcCode,
        epc,
        sku,
        isAlreadyCompliant: false,
        canAutoFix: true,
        autoFixKind: 'ACTIVE_WRONG_WAREHOUSE',
        autoCorrectionLabel: label,
        rejectionCodes: [],
        rejectionReasons: [],
        combinedMessage: `${label} (${foreignWarehouseLabel} → ${activeWarehouseName}).`,
      };
    }

    if (
      options?.targetLocationId !== undefined &&
      options.targetLocationId !== null &&
      (epc.locationId ?? null) !== options.targetLocationId
    ) {
      return {
        normalizedEpcCode,
        epc,
        sku,
        isAlreadyCompliant: false,
        canAutoFix: true,
        autoFixKind: 'ACTIVE_WRONG_LOCATION',
        autoCorrectionLabel: 'Tự động — Cập nhật vị trí thực tế',
        rejectionCodes: [],
        rejectionReasons: [],
        combinedMessage: `EPC thuộc ${activeWarehouseName} nhưng lệch vị trí — tự động cập nhật về vị trí quét thực tế.`,
      };
    }

    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: true,
      canAutoFix: false,
      autoFixKind: null,
      autoCorrectionLabel: null,
      rejectionCodes: [],
      rejectionReasons: [],
      combinedMessage: 'EPC đang Active hợp lệ tại kho hiện tại.',
    };
  }

  // Eligible LOST states (ACTIVE or LOST Exhausted above -> must be LOST)
  const label = AUTO_CORRECTION_REASON_LABELS.FOUND_LOST;
  if (isForeignWarehouse) {
    return {
      normalizedEpcCode,
      epc,
      sku,
      isAlreadyCompliant: false,
      canAutoFix: true,
      autoFixKind: 'FOUND_LOST_OTHER_WAREHOUSE',
      autoCorrectionLabel: label,
      rejectionCodes: [],
      rejectionReasons: [],
      combinedMessage: `${label} (${foreignWarehouseLabel} → ${activeWarehouseName}) và khôi phục Active.`,
    };
  }

  return {
    normalizedEpcCode,
    epc,
    sku,
    isAlreadyCompliant: false,
    canAutoFix: true,
    autoFixKind: 'FOUND_LOST_SAME_WAREHOUSE',
    autoCorrectionLabel: label,
    rejectionCodes: [],
    rejectionReasons: [],
    combinedMessage: `${label} tại ${activeWarehouseName} và khôi phục Active.`,
  };
}

function generateNextAutoTransferCode(dataset: SharedDomainDataset): {
  id: string;
  documentCode: string;
} {
  let maxSeq = 0;
  for (const doc of dataset.transferDocuments) {
    const match = /^PC-AUTO-(\d+)$/i.exec(doc.documentCode.trim());
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  const nextSeq = maxSeq + 1;
  const padded = String(nextSeq).padStart(4, '0');
  return {
    id: `TRF-AUTO-${padded}`,
    documentCode: `PC-AUTO-${padded}`,
  };
}

export interface ApplyAutoFixInPlaceParams {
  operationScopeKey: string;
  moduleId: 'P1' | 'P2' | 'P3' | 'P5' | 'P10';
  activeWarehouseId: string;
  epcCode: string;
  /** Optional explicit destination location (e.g. P5 stocktake location or P3 destination); falls back to warehouse.defaultReceivingLocationId when appropriate */
  targetLocationId?: string | null;
  relatedDocumentId?: string | null;
  relatedDocumentCode?: string | null;
  actorId: string;
  actorName: string;
  actorRole?: string;
  nowIso: string;
}

export type ApplyAutoFixInPlaceOutcome =
  | {
      ok: true;
      alreadyApplied: boolean;
      record: AutoFixOperationRecord;
    }
  | {
      ok: false;
      errorCode: string;
      message: string;
    };

/**
 * Mutates a detached working dataset inside a `commitDomainUpdateWithResult(..., { requireDurablePersistence: true })`
 * updater to execute one operational EPC Auto-Fix atomically and idempotently.
 */
export function applyAutoFixItemInPlace(
  working: SharedDomainDataset,
  params: ApplyAutoFixInPlaceParams
): ApplyAutoFixInPlaceOutcome {
  if (!Array.isArray(working.autoFixOperations)) {
    working.autoFixOperations = [];
  }

  const normalizedCode = params.epcCode.trim().toUpperCase();
  const existingForScope = working.autoFixOperations.find(
    (op) =>
      op.operationScopeKey === params.operationScopeKey &&
      op.epcCode.toUpperCase() === normalizedCode
  );
  if (existingForScope) {
    return {
      ok: true,
      alreadyApplied: true,
      record: { ...existingForScope },
    };
  }

  const classification = classifyEpcForAutoFix(
    working,
    normalizedCode,
    params.activeWarehouseId,
    { targetLocationId: params.targetLocationId }
  );

  if (!classification.canAutoFix || !classification.autoFixKind || !classification.epc || !classification.sku) {
    return {
      ok: false,
      errorCode: classification.rejectionCodes[0] ?? 'AUTO_FIX_NOT_ELIGIBLE',
      message: classification.combinedMessage,
    };
  }

  const liveEpcIdx = working.epcs.findIndex((e) => e.id === classification.epc!.id);
  if (liveEpcIdx < 0) {
    return {
      ok: false,
      errorCode: 'UNKNOWN_EPC',
      message: `Không tìm thấy EPC "${normalizedCode}" khi ghi nhận Auto-Fix.`,
    };
  }

  const liveEpc = working.epcs[liveEpcIdx];
  const sku = classification.sku;
  const skuMap = buildSkuLookupMap(working.skus);
  const activeWh =
    working.warehouses.find((w) => w.id === params.activeWarehouseId) ?? null;

  const prevLifecycle = liveEpc.lifecycleState;
  const prevWarehouseId = liveEpc.warehouseId;
  const prevLocationId = liveEpc.locationId;
  const originWarehouseId =
    liveEpc.warehouseId ?? liveEpc.lastKnownSourceWarehouseId ?? null;

  const defaultReceivingLoc = activeWh?.defaultReceivingLocationId ?? null;
  let resultingLocationId: string | null = prevLocationId;

  if (params.targetLocationId !== undefined) {
    resultingLocationId = params.targetLocationId;
  } else if (
    classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE' ||
    classification.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE'
  ) {
    resultingLocationId = defaultReceivingLoc;
  } else if (classification.autoFixKind === 'FOUND_LOST_SAME_WAREHOUSE') {
    resultingLocationId = prevLocationId ?? defaultReceivingLoc;
  }

  let autoTransferId: string | null = null;
  let autoTransferCode: string | null = null;

  // 1. Inventory Accounting Bucket Updates
  if (classification.autoFixKind === 'ACTIVE_WRONG_LOCATION') {
    if ((prevLocationId ?? null) !== (resultingLocationId ?? null)) {
      const deductRes = deductInventoryBucketStrict(
        working.inventoryRecords,
        {
          warehouseId: params.activeWarehouseId,
          skuId: sku.id,
          inventoryType: InventoryType.ACTIVE_RFID,
          delta: 1,
          locationId: prevLocationId,
          allowWarehouseLevelFallback: true,
        },
        skuMap
      );
      if (!deductRes.ok) {
        return {
          ok: false,
          errorCode: deductRes.errorCode,
          message: deductRes.message,
        };
      }
      working.inventoryRecords = creditInventoryBucketStrict(
        deductRes.nextRecords,
        {
          warehouseId: params.activeWarehouseId,
          skuId: sku.id,
          inventoryType: InventoryType.ACTIVE_RFID,
          delta: 1,
          locationId: resultingLocationId,
          sourceReferenceId: params.relatedDocumentId ?? params.operationScopeKey,
        },
        skuMap
      );
    }
  } else if (classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE') {
    if (!originWarehouseId) {
      return {
        ok: false,
        errorCode: 'MISSING_ORIGIN_WAREHOUSE',
        message: `EPC "${normalizedCode}" không có kho nguồn xác định để điều chuyển tự động.`,
      };
    }
    const deductRes = deductInventoryBucketStrict(
      working.inventoryRecords,
      {
        warehouseId: originWarehouseId,
        skuId: sku.id,
        inventoryType: InventoryType.ACTIVE_RFID,
        delta: 1,
        locationId: prevLocationId,
        allowWarehouseLevelFallback: true,
      },
      skuMap
    );
    if (!deductRes.ok) {
      return {
        ok: false,
        errorCode: deductRes.errorCode,
        message: deductRes.message,
      };
    }
    working.inventoryRecords = creditInventoryBucketStrict(
      deductRes.nextRecords,
      {
        warehouseId: params.activeWarehouseId,
        skuId: sku.id,
        inventoryType: InventoryType.ACTIVE_RFID,
        delta: 1,
        locationId: resultingLocationId,
        sourceReferenceId: params.relatedDocumentId ?? params.operationScopeKey,
      },
      skuMap
    );
  } else {
    // FOUND_LOST_SAME_WAREHOUSE or FOUND_LOST_OTHER_WAREHOUSE -> credit +1 ACTIVE_RFID at activeWarehouseId
    working.inventoryRecords = creditInventoryBucketStrict(
      working.inventoryRecords,
      {
        warehouseId: params.activeWarehouseId,
        skuId: sku.id,
        inventoryType: InventoryType.ACTIVE_RFID,
        delta: 1,
        locationId: resultingLocationId,
        sourceReferenceId: params.relatedDocumentId ?? params.operationScopeKey,
      },
      skuMap
    );
  }

  // 2. Create completed AUTO_CORRECTION TransferDocument for cross-warehouse cases (excluded from P2 pending list)
  if (
    (classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE' ||
      classification.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE') &&
    originWarehouseId &&
    originWarehouseId !== params.activeWarehouseId
  ) {
    const generated = generateNextAutoTransferCode(working);
    autoTransferId = generated.id;
    autoTransferCode = generated.documentCode;

    const autoKind: AutoCorrectionTransferKind =
      classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE'
        ? 'WRONG_WAREHOUSE'
        : 'FOUND_LOST';
    const reasonLabel = AUTO_CORRECTION_REASON_LABELS[autoKind];

    const autoTransferDoc: TransferDocument = {
      id: autoTransferId,
      documentCode: autoTransferCode,
      documentType: 'TRANSFER',
      operationId: `AUTO-FIX-${params.operationScopeKey}-${liveEpc.id}`,
      transferOrigin: 'AUTO_CORRECTION',
      autoCorrectionKind: autoKind,
      autoCorrectionReasonLabel: reasonLabel,
      warehouseId: originWarehouseId,
      sourceWarehouseId: originWarehouseId,
      destinationWarehouseId: params.activeWarehouseId,
      goodsType: TransferGoodsType.RFID,
      status: TransferStatus.COMPLETED,
      createdById: params.actorId,
      createdByName: params.actorName,
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
      outboundCompletedAt: params.nowIso,
      receivedById: params.actorId,
      receivedByName: params.actorName,
      receivedAt: params.nowIso,
      rfidLines: [
        {
          skuId: sku.id,
          skuCode: sku.code,
          skuName: sku.name,
          recordedEpcs: [
            {
              epcId: liveEpc.id,
              epcCode: liveEpc.epcCode,
              skuId: sku.id,
              skuCode: sku.code,
              skuName: sku.name,
              validationOutcome:
                autoKind === 'WRONG_WAREHOUSE'
                  ? ('VALID_WITH_WAREHOUSE_CORRECTION' as never)
                  : ('VALID_WITH_LOST_RECOVERY' as never),
              sharedOutcome: ScanValidationOutcome.VALID,
              validationReason: reasonLabel,
              displayBadge: reasonLabel,
              observedWarehouseId: originWarehouseId,
              observedLifecycle: prevLifecycle,
              pendingCorrectionIntent:
                autoKind === 'WRONG_WAREHOUSE'
                  ? PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
                  : PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE,
              autoFixCommittedAtRecord: true,
              recordedAt: params.nowIso,
            },
          ],
        },
      ],
      nonRfidLines: [],
      totalValue: sku.unitValue ?? sku.unitCost ?? 0,
      dispatchReference: reasonLabel,
      handoff: {
        transferId: autoTransferId,
        documentCode: autoTransferCode,
        sourceWarehouseId: originWarehouseId,
        destinationWarehouseId: params.activeWarehouseId,
        goodsType: TransferGoodsType.RFID,
        outboundCompletedAt: params.nowIso,
        status: TransferStatus.COMPLETED,
        dispatchedEpcs: [
          {
            epcId: liveEpc.id,
            epcCode: liveEpc.epcCode,
            skuId: sku.id,
            skuCode: sku.code,
            skuName: sku.name,
            correctionApplied:
              autoKind === 'WRONG_WAREHOUSE'
                ? PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
                : PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE,
            originalObservedWarehouseId: originWarehouseId,
          },
        ],
        dispatchedNonRfidLines: [],
        pendingReceipt: false,
      },
      receipt: null,
    };

    if (!working.transferDocuments.some((d) => isTransferDocument(d) && d.id === autoTransferId)) {
      working.transferDocuments.push(autoTransferDoc);
    }
  }

  // 3. Mutate live EPC state atomically
  working.epcs[liveEpcIdx] = {
    ...liveEpc,
    lifecycleState: ProductEpcLifecycleState.ACTIVE,
    warehouseId: params.activeWarehouseId,
    locationId: resultingLocationId,
    activeTransferId: null,
    ...(originWarehouseId ? { lastKnownSourceWarehouseId: originWarehouseId } : {}),
    ...(autoTransferId ? { lastCompletedTransferId: autoTransferId } : {}),
  };

  // 4. Record AutoFixOperationRecord + Audit + Discrepancy + NotificationIntent
  const seq = working.autoFixOperations.length + 1;
  const autoFixRecord: AutoFixOperationRecord = {
    autoFixId: `AFX-${String(seq).padStart(5, '0')}`,
    operationScopeKey: params.operationScopeKey,
    moduleId: params.moduleId,
    epcId: liveEpc.id,
    epcCode: liveEpc.epcCode,
    skuId: sku.id,
    autoFixKind: classification.autoFixKind,
    previousLifecycleState: prevLifecycle,
    previousWarehouseId: prevWarehouseId,
    previousLocationId: prevLocationId,
    resultingLifecycleState: ProductEpcLifecycleState.ACTIVE,
    resultingWarehouseId: params.activeWarehouseId,
    resultingLocationId,
    autoTransferDocumentId: autoTransferId,
    autoTransferDocumentCode: autoTransferCode,
    relatedDocumentId: params.relatedDocumentId ?? null,
    actorId: params.actorId,
    committedAt: params.nowIso,
  };
  working.autoFixOperations.push(autoFixRecord);

  appendAuditEvent(working, {
    eventId: `AUD-AFX-${autoFixRecord.autoFixId}`,
    eventType: `AUTO_FIX_${classification.autoFixKind}`,
    moduleId: params.moduleId,
    warehouseId: params.activeWarehouseId,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    entityType: 'EPC',
    entityId: liveEpc.id,
    documentCode: autoTransferCode ?? params.relatedDocumentCode ?? null,
    epcCode: liveEpc.epcCode,
    skuId: sku.id,
    beforeState: {
      lifecycleState: prevLifecycle,
      warehouseId: prevWarehouseId,
      locationId: prevLocationId,
    },
    afterState: {
      lifecycleState: ProductEpcLifecycleState.ACTIVE,
      warehouseId: params.activeWarehouseId,
      locationId: resultingLocationId,
    },
    summary: classification.combinedMessage,
    occurredAt: params.nowIso,
  });

  const discrepancyCategory =
    classification.autoFixKind === 'ACTIVE_WRONG_LOCATION'
      ? 'MISPLACED'
      : classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE'
        ? 'WRONG_WAREHOUSE'
        : 'FOUND_LOST';

  appendDiscrepancyEvent(working, {
    discrepancyId: `DSC-AFX-${autoFixRecord.autoFixId}`,
    category: discrepancyCategory,
    moduleId: params.moduleId,
    warehouseId: params.activeWarehouseId,
    relatedWarehouseId:
      originWarehouseId && originWarehouseId !== params.activeWarehouseId
        ? originWarehouseId
        : null,
    documentId: autoTransferId ?? params.relatedDocumentId ?? null,
    documentCode: autoTransferCode ?? params.relatedDocumentCode ?? null,
    epcCode: liveEpc.epcCode,
    skuId: sku.id,
    expectedValue:
      classification.autoFixKind === 'ACTIVE_WRONG_LOCATION'
        ? prevLocationId ?? 'UNLOCATED'
        : originWarehouseId ?? prevLifecycle,
    observedValue:
      classification.autoFixKind === 'ACTIVE_WRONG_LOCATION'
        ? resultingLocationId ?? 'UNLOCATED'
        : params.activeWarehouseId,
    deltaQuantity:
      classification.autoFixKind === 'ACTIVE_WRONG_LOCATION' ? 0 : 1,
    resolutionStatus: 'AUTO_RESOLVED',
    summary: classification.combinedMessage,
    actorId: params.actorId,
    occurredAt: params.nowIso,
  });

  if (classification.autoFixKind !== 'ACTIVE_WRONG_LOCATION') {
    appendNotificationIntent(working, {
      notificationId: `NTF-AFX-${autoFixRecord.autoFixId}`,
      channel: 'IN_APP_ALERT',
      recipientRole:
        classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE' ||
        classification.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE'
          ? 'SOURCE_WAREHOUSE_MANAGER'
          : 'WAREHOUSE_MANAGER',
      targetWarehouseId: originWarehouseId ?? params.activeWarehouseId,
      moduleId: params.moduleId,
      triggerType:
        classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE'
          ? 'AUTO_FIX_WRONG_WAREHOUSE'
          : 'AUTO_FIX_FOUND_LOST',
      relatedDocumentId: autoTransferId ?? params.relatedDocumentId ?? null,
      relatedDocumentCode: autoTransferCode ?? params.relatedDocumentCode ?? null,
      relatedEpcCode: liveEpc.epcCode,
      title:
        classification.autoCorrectionLabel ?? 'Tự động điều chỉnh trạng thái EPC',
      message: classification.combinedMessage,
      deliveryStatus: 'SIMULATED_NOTIFICATION',
      createdAt: params.nowIso,
    });
  }

  return {
    ok: true,
    alreadyApplied: false,
    record: autoFixRecord,
  };
}

export interface CommitAutoFixBatchResult {
  success: boolean;
  errorCode?: string;
  message: string;
  persistenceOutcome: PersistenceOutcome;
  appliedRecords: AutoFixOperationRecord[];
}

/**
 * Standalone durable `Ghi nhận` Auto-Fix transaction boundary (`{ requireDurablePersistence: true }`).
 * If storage fails or any EPC in the batch fails live revalidation, zero EPCs or inventory buckets mutate.
 */
export function commitAutoFixBatchAtRecordBoundary(
  repo: MockDomainRepository,
  params: {
    operationScopeKey: string;
    moduleId: 'P1' | 'P2' | 'P3' | 'P5' | 'P10';
    activeWarehouseId: string;
    items: ReadonlyArray<{
      epcCode: string;
      targetLocationId?: string | null;
    }>;
    relatedDocumentId?: string | null;
    relatedDocumentCode?: string | null;
    actorId: string;
    actorName: string;
    actorRole?: string;
    nowIso?: string;
  }
): CommitAutoFixBatchResult {
  const nowIso = params.nowIso ?? new Date().toISOString();
  if (params.items.length === 0) {
    return {
      success: true,
      message: 'Không có EPC nào cần tự động điều chỉnh.',
      persistenceOutcome: repo.getDiagnostics().persistenceOutcome,
      appliedRecords: [],
    };
  }

  let appliedRecords: AutoFixOperationRecord[] = [];
  let failureErrorCode: string | undefined;

  const tx = repo.commitDomainUpdateWithResult(
    (working) => {
      const localApplied: AutoFixOperationRecord[] = [];
      for (const item of params.items) {
        const res = applyAutoFixItemInPlace(working, {
          operationScopeKey: params.operationScopeKey,
          moduleId: params.moduleId,
          activeWarehouseId: params.activeWarehouseId,
          epcCode: item.epcCode,
          targetLocationId: item.targetLocationId,
          relatedDocumentId: params.relatedDocumentId,
          relatedDocumentCode: params.relatedDocumentCode,
          actorId: params.actorId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          nowIso,
        });
        if (!res.ok) {
          failureErrorCode = res.errorCode;
          throw new Error(res.message);
        }
        localApplied.push(res.record);
      }
      appliedRecords = localApplied;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!tx.committed) {
    const code =
      tx.rejectionCode === 'PERSISTENCE_FAILED'
        ? 'PERSISTENCE_FAILED'
        : failureErrorCode ?? tx.rejectionCode ?? 'AUTO_FIX_COMMIT_FAILED';
    return {
      success: false,
      errorCode: code,
      message:
        tx.rejectionCode === 'PERSISTENCE_FAILED'
          ? 'Không thể lưu bền vững kết quả tự động điều chỉnh EPC vào bộ nhớ thiết bị. Dữ liệu chưa bị thay đổi.'
          : tx.updaterError ?? 'Không thể thực hiện tự động điều chỉnh EPC.',
      persistenceOutcome: tx.persistenceOutcome,
      appliedRecords: [],
    };
  }

  return {
    success: true,
    message: `Đã tự động điều chỉnh bền vững ${appliedRecords.length} EPC.`,
    persistenceOutcome: tx.persistenceOutcome,
    appliedRecords,
  };
}
