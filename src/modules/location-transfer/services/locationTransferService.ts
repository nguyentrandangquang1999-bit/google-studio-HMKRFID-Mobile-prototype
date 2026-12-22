import { ProductEpcLifecycleState } from '../../../domain/models/epcLifecycle';
import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  InventoryType,
  resolveRecordInventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  LocationScanMode,
  P3RecordedEpc,
} from '../../../domain/models/locationTransfer';
import {
  AppCapability,
  checkActorPermission,
  DEFAULT_DEMO_ACTOR,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import {
  LocationTransferMovedEpcSnapshot,
  LocationTransferOperationRecord,
  SharedDomainDataset,
} from '../../../domain/models/types';
import {
  applyAutoFixItemInPlace,
  classifyEpcForAutoFix,
} from '../../../services/autofix/epcAutoFixService';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import {
  formatLocationDisplayLabel,
  resolveP3DestinationScope,
} from './locationHierarchyService';
import {
  isValidP3Outcome,
  validateScannedBatchForLocationTransfer,
  validateScannedEpcForLocationTransfer,
} from './locationTransferValidation';

export type LocationTransferErrorCode =
  | 'INVALID_WAREHOUSE'
  | 'INVALID_DESTINATION'
  | 'PENDING_SCAN_ATTEMPT'
  | 'NO_VALID_EPCS'
  | 'HAS_INVALID_EPCS'
  | 'DUPLICATE_EPC_IN_OPERATION'
  | 'EPC_STATE_DRIFTED'
  | 'SOURCE_INVENTORY_INCONSISTENT'
  | 'WAREHOUSE_TOTAL_CONSERVATION_VIOLATION'
  | 'CONTROLLED_FAILURE_INJECTED'
  | 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
  | 'PERSISTENCE_FAILED'
  | 'PERMISSION_DENIED'
  | 'TRANSACTION_FAILED';

export interface LocationTransferEligibilityResult {
  eligible: boolean;
  errorCode?: LocationTransferErrorCode;
  errorMessage?: string;
  revalidatedValidEpcs?: P3RecordedEpc[];
  revalidatedInvalidEpcs?: P3RecordedEpc[];
  driftedCodes?: string[];
}

export interface LocationTransferMutationResult {
  success: boolean;
  alreadyCompleted?: boolean;
  operationRecord?: LocationTransferOperationRecord;
  errorCode?: LocationTransferErrorCode;
  errorMessage?: string;
  refreshedValidEpcs?: P3RecordedEpc[];
  refreshedInvalidEpcs?: P3RecordedEpc[];
  persistenceOutcome?: PersistenceOutcome;
  persistenceError?: string;
}

export interface CompleteLocationTransferParams {
  operationId: string;
  activeWarehouseId: string;
  destinationLocationId: string;
  scanMode: LocationScanMode;
  selectedSkuId: string | null;
  recordedValidEpcs: P3RecordedEpc[];
  recordedInvalidEpcs: P3RecordedEpc[];
  hasPendingScanAttempt?: boolean;
  actor?: PermissionCheckInputActor;
  injectControlledFailure?: { reason: string } | null;
}

export interface P3RecordScanAutoFixResult {
  success: boolean;
  errorCode?: LocationTransferErrorCode;
  errorMessage?: string;
  recordedValidEpcs: P3RecordedEpc[];
  recordedInvalidEpcs: P3RecordedEpc[];
  autoFixedCount: number;
  duplicateCount: number;
  persistenceOutcome?: PersistenceOutcome;
}

function resolveP3EpcInventoryType(
  dataset: SharedDomainDataset,
  warehouseId: string,
  observedLifecycle: string | null
): InventoryType {
  if (observedLifecycle === ProductEpcLifecycleState.RETURNED) {
    const wh = dataset.warehouses.find((w) => w.id === warehouseId);
    return wh?.warehouseType === 'CENTRAL' || warehouseId === 'WH-KTT'
      ? InventoryType.TEMP_CENTRAL
      : InventoryType.TEMP_BRANCH;
  }
  return InventoryType.ACTIVE_RFID;
}

function recordMatchesBucketType(
  dataset: SharedDomainDataset,
  rec: SharedDomainDataset['inventoryRecords'][number],
  targetType: InventoryType
): boolean {
  const skuMap = new Map(dataset.skus.map((s) => [s.id, s]));
  const resolved = resolveRecordInventoryType(rec, skuMap);
  return resolved === targetType;
}

function getWarehouseSkuTotalByType(
  dataset: SharedDomainDataset,
  warehouseId: string,
  skuId: string,
  targetType: InventoryType
): number {
  return dataset.inventoryRecords
    .filter(
      (r) =>
        r.warehouseId === warehouseId &&
        r.skuId === skuId &&
        recordMatchesBucketType(dataset, r, targetType)
    )
    .reduce((sum, r) => sum + r.quantity, 0);
}

function getBucketKey(
  warehouseId: string,
  locationId: string | null,
  skuId: string,
  targetType: InventoryType
): string {
  return `${warehouseId}::${locationId ?? '__UNASSIGNED__'}::${skuId}::${targetType}`;
}

function getBucketQuantity(
  dataset: SharedDomainDataset,
  warehouseId: string,
  locationId: string | null,
  skuId: string,
  targetType: InventoryType,
  allowWarehouseFallbackForTemp: boolean
): number {
  const normalizedLoc = locationId ?? undefined;
  const exact = dataset.inventoryRecords
    .filter(
      (r) =>
        r.warehouseId === warehouseId &&
        (r.locationId ?? undefined) === normalizedLoc &&
        r.skuId === skuId &&
        recordMatchesBucketType(dataset, r, targetType)
    )
    .reduce((sum, r) => sum + r.quantity, 0);

  if (exact > 0 || !allowWarehouseFallbackForTemp) {
    return exact;
  }

  return getWarehouseSkuTotalByType(dataset, warehouseId, skuId, targetType);
}

function deductSourceBucketByType(
  dataset: SharedDomainDataset,
  warehouseId: string,
  sourceLocationId: string | null,
  skuId: string,
  targetType: InventoryType,
  amount: number,
  allowWarehouseFallbackForTemp: boolean
): boolean {
  const normalizedLoc = sourceLocationId ?? undefined;
  let matching = dataset.inventoryRecords.filter(
    (r) =>
      r.warehouseId === warehouseId &&
      (r.locationId ?? undefined) === normalizedLoc &&
      r.skuId === skuId &&
      recordMatchesBucketType(dataset, r, targetType)
  );
  let available = matching.reduce((sum, r) => sum + r.quantity, 0);

  if (available < amount && allowWarehouseFallbackForTemp) {
    matching = [
      ...matching,
      ...dataset.inventoryRecords.filter(
        (r) =>
          r.warehouseId === warehouseId &&
          (r.locationId ?? undefined) !== normalizedLoc &&
          r.skuId === skuId &&
          recordMatchesBucketType(dataset, r, targetType)
      ),
    ];
    available = matching.reduce((sum, r) => sum + r.quantity, 0);
  }

  if (available < amount) {
    return false;
  }

  let remaining = amount;
  for (const rec of matching) {
    if (remaining <= 0) break;
    const take = Math.min(rec.quantity, remaining);
    rec.quantity -= take;
    remaining -= take;
  }
  return remaining === 0;
}

function creditDestinationBucketByType(
  dataset: SharedDomainDataset,
  warehouseId: string,
  destinationLocationId: string | null,
  skuId: string,
  targetType: InventoryType,
  amount: number
): void {
  if (amount <= 0) return;
  const normalizedDest = destinationLocationId ?? undefined;
  const existing = dataset.inventoryRecords.find(
    (r) =>
      r.warehouseId === warehouseId &&
      (r.locationId ?? undefined) === normalizedDest &&
      r.skuId === skuId &&
      recordMatchesBucketType(dataset, r, targetType)
  );
  if (existing) {
    existing.inventoryType = targetType;
    existing.quantity += amount;
    return;
  }
  dataset.inventoryRecords.push(
    normalizedDest !== undefined
      ? {
          warehouseId,
          locationId: normalizedDest,
          skuId,
          inventoryType: targetType,
          quantity: amount,
        }
      : {
          warehouseId,
          skuId,
          inventoryType: targetType,
          quantity: amount,
        }
  );
}

/**
 * Allocates the next sequential readable Location Transfer document code (CVT-001, CVT-002, ...).
 */
export function allocateNextLocationTransferCode(
  dataset: SharedDomainDataset
): string {
  const existing = dataset.locationTransferOperations ?? [];
  let maxNumber = 0;
  for (const op of existing) {
    const match = /^CVT-(\d+)$/i.exec(op.documentCode?.trim() ?? '');
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }
  const nextNumber = Math.max(maxNumber, existing.length) + 1;
  return `CVT-${String(nextNumber).padStart(3, '0')}`;
}

/**
 * Durable `Ghi nhận` Auto-Fix transaction boundary for P3 Internal Location Transfer (`APP-M2-F1`, `FINAL-F01`):
 * - Immediately executes operational Auto-Fix for `LOST` and foreign-warehouse `ACTIVE` EPCs when operator taps `Ghi nhận`.
 * - Enforces `{ requireDurablePersistence: true }`.
 * - Preserves same-warehouse `RETURNED` EPCs without Auto-Fix or activation.
 */
export function commitP3ScanRecordAutoFix(
  repository: MockDomainRepository,
  params: {
    operationId: string;
    activeWarehouseId: string;
    destinationLocationId: string;
    scanMode: LocationScanMode;
    selectedSkuId: string | null;
    rawEpcCodes: string[];
    actor?: PermissionCheckInputActor;
    capturedAt?: string;
  }
): P3RecordScanAutoFixResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.TRANSFER_LOCATION,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
      autoFixedCount: 0,
      duplicateCount: 0,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể ghi nhận phiên quét.',
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
      autoFixedCount: 0,
      duplicateCount: 0,
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const preSnap = repository.getSnapshot();
  const destCheck = resolveP3DestinationScope(
    preSnap,
    params.activeWarehouseId,
    params.destinationLocationId
  );
  if (!destCheck.valid || !destCheck.scope) {
    return {
      success: false,
      errorCode: 'INVALID_DESTINATION',
      errorMessage: destCheck.errorMessage ?? 'Vị trí đích không hợp lệ.',
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
      autoFixedCount: 0,
      duplicateCount: 0,
    };
  }
  const destTargetPhysicalId = destCheck.scope.targetPhysicalLocationId;

  const nowIso = params.capturedAt ?? new Date().toISOString();
  const seenCodes = new Set<string>();
  const autoFixCandidates: string[] = [];

  for (const raw of params.rawEpcCodes) {
    const code = raw.trim().toUpperCase();
    if (!code || seenCodes.has(code)) continue;
    seenCodes.add(code);
    const classification = classifyEpcForAutoFix(
      preSnap,
      code,
      params.activeWarehouseId,
      { allowSameWarehouseReturnedWithoutAutoFix: true }
    );
    if (
      classification.canAutoFix &&
      (classification.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE' ||
        classification.autoFixKind === 'FOUND_LOST_SAME_WAREHOUSE' ||
        classification.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE')
    ) {
      // In LOCAL scan mode, only auto-fix tags matching the selected SKU
      if (
        params.scanMode === LocationScanMode.LOCAL &&
        params.selectedSkuId &&
        classification.sku?.id !== params.selectedSkuId
      ) {
        continue;
      }
      autoFixCandidates.push(code);
    }
  }

  let autoFixedCount = 0;
  let persistenceOutcome = diagnostics.persistenceOutcome;
  const actorId =
    params.actor?.actorId ?? params.actor?.id ?? DEFAULT_DEMO_ACTOR.actorId;
  const actorName =
    params.actor?.actorName ??
    params.actor?.name ??
    DEFAULT_DEMO_ACTOR.actorName;
  const actorRole = params.actor?.role;

  if (autoFixCandidates.length > 0) {
    let failureMessage: string | undefined;
    const tx = repository.commitDomainUpdateWithResult(
      (working) => {
        const wh = working.warehouses.find(
          (w) => w.id === params.activeWarehouseId
        );
        const defaultLoc = wh?.defaultReceivingLocationId ?? null;
        // Avoid placing at destination's physical location prior to explicit P3 completion
        let stagingLocationId: string | null =
          defaultLoc && defaultLoc !== destTargetPhysicalId
            ? defaultLoc
            : null;
        if (stagingLocationId === destTargetPhysicalId) {
          const fallbackLoc = working.locations.find(
            (l) =>
              l.warehouseId === params.activeWarehouseId &&
              l.active !== false &&
              l.id !== destTargetPhysicalId
          );
          stagingLocationId = fallbackLoc?.id ?? null;
        }
        let applied = 0;

        for (const epcCode of autoFixCandidates) {
          const afxRes = applyAutoFixItemInPlace(working, {
            operationScopeKey: `P3-REC-${params.operationId}`,
            moduleId: 'P3',
            activeWarehouseId: params.activeWarehouseId,
            epcCode,
            targetLocationId: stagingLocationId,
            relatedDocumentId: params.operationId,
            actorId,
            actorName,
            actorRole,
            nowIso,
          });
          if (!afxRes.ok) {
            failureMessage = afxRes.message;
            throw new Error(afxRes.message);
          }
          if (!afxRes.alreadyApplied) {
            applied += 1;
          }
        }
        autoFixedCount = applied;
        return working;
      },
      { requireDurablePersistence: true }
    );

    persistenceOutcome = tx.persistenceOutcome;
    if (!tx.committed) {
      const isPersistenceFailure = tx.rejectionCode === 'PERSISTENCE_FAILED';
      return {
        success: false,
        errorCode: isPersistenceFailure
          ? 'PERSISTENCE_FAILED'
          : 'TRANSACTION_FAILED',
        errorMessage: isPersistenceFailure
          ? 'Không thể lưu bền vững kết quả tự động điều chỉnh EPC khi ghi nhận chuyển vị trí. Dữ liệu chưa bị thay đổi.'
          : failureMessage ??
            tx.updaterError ??
            'Không thể tự động điều chỉnh EPC khi ghi nhận chuyển vị trí.',
        recordedValidEpcs: [],
        recordedInvalidEpcs: [],
        autoFixedCount: 0,
        duplicateCount: 0,
        persistenceOutcome: tx.persistenceOutcome,
      };
    }
  }

  const postSnap = repository.getSnapshot();
  const validated = validateScannedBatchForLocationTransfer(postSnap, {
    rawEpcCodes: params.rawEpcCodes,
    activeWarehouseId: params.activeWarehouseId,
    destinationLocationId: params.destinationLocationId,
    scanMode: params.scanMode,
    selectedSkuId: params.selectedSkuId,
    capturedAt: nowIso,
  });

  return {
    success: true,
    recordedValidEpcs: validated.recordedValidEpcs,
    recordedInvalidEpcs: validated.recordedInvalidEpcs,
    autoFixedCount,
    duplicateCount: validated.duplicateCount,
    persistenceOutcome,
  };
}

/**
 * Evaluates full P3 completion eligibility against a live dataset snapshot.
 */
export function evaluateLocationTransferEligibilityAgainstDataset(
  dataset: SharedDomainDataset,
  params: Omit<CompleteLocationTransferParams, 'injectControlledFailure'>
): LocationTransferEligibilityResult {
  const {
    activeWarehouseId,
    destinationLocationId,
    scanMode,
    selectedSkuId,
    recordedValidEpcs,
    recordedInvalidEpcs,
    hasPendingScanAttempt = false,
  } = params;

  const warehouse = dataset.warehouses.find((w) => w.id === activeWarehouseId);
  if (!warehouse) {
    return {
      eligible: false,
      errorCode: 'INVALID_WAREHOUSE',
      errorMessage: 'Kho đang làm việc không hợp lệ.',
    };
  }

  const destCheck = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    destinationLocationId
  );
  if (!destCheck.valid || !destCheck.scope) {
    return {
      eligible: false,
      errorCode: 'INVALID_DESTINATION',
      errorMessage:
        destCheck.errorMessage ?? 'Vị trí đích không hợp lệ cho kho hiện tại.',
    };
  }

  if (hasPendingScanAttempt) {
    return {
      eligible: false,
      errorCode: 'PENDING_SCAN_ATTEMPT',
      errorMessage:
        'Vui lòng ghi nhận hoặc hủy phiên quét đang mở trước khi hoàn thành.',
    };
  }

  const now = new Date().toISOString();
  const revalidatedValid: P3RecordedEpc[] = [];
  const revalidatedInvalid: P3RecordedEpc[] = [];
  const driftedCodes: string[] = [];
  const seenCodes = new Set<string>();

  for (const recorded of [...recordedValidEpcs, ...recordedInvalidEpcs]) {
    const key = recorded.epcCode.trim().toUpperCase();
    if (!key) continue;
    if (seenCodes.has(key)) {
      return {
        eligible: false,
        errorCode: 'DUPLICATE_EPC_IN_OPERATION',
        errorMessage: `Phát hiện mã EPC trùng lặp (${recorded.epcCode}) trong thao tác chuyển vị trí.`,
      };
    }
    seenCodes.add(key);

    const fresh = validateScannedEpcForLocationTransfer(dataset, {
      epcCode: recorded.epcCode,
      activeWarehouseId,
      destinationLocationId,
      scanMode,
      selectedSkuId,
      capturedAt: now,
    });

    const outcomeChanged =
      fresh.validationOutcome !== recorded.validationOutcome;
    const sourceLocationChanged =
      isValidP3Outcome(recorded.validationOutcome) &&
      fresh.sourceLocationId !== recorded.sourceLocationId;

    if (outcomeChanged || sourceLocationChanged) {
      driftedCodes.push(recorded.epcCode);
    }

    if (isValidP3Outcome(fresh.validationOutcome)) {
      revalidatedValid.push(fresh);
    } else {
      revalidatedInvalid.push(fresh);
    }
  }

  if (revalidatedInvalid.length > 0) {
    return {
      eligible: false,
      errorCode: 'HAS_INVALID_EPCS',
      errorMessage:
        'Phải xử lý tất cả EPC không hợp lệ trước khi hoàn thành phiếu chuyển vị trí.',
      revalidatedValidEpcs: revalidatedValid,
      revalidatedInvalidEpcs: revalidatedInvalid,
      driftedCodes: driftedCodes.length > 0 ? driftedCodes : undefined,
    };
  }

  if (revalidatedValid.length === 0) {
    return {
      eligible: false,
      errorCode: 'NO_VALID_EPCS',
      errorMessage: 'Cần ít nhất 1 EPC hợp lệ để thực hiện chuyển vị trí.',
      revalidatedValidEpcs: revalidatedValid,
      revalidatedInvalidEpcs: revalidatedInvalid,
    };
  }

  if (driftedCodes.length > 0) {
    return {
      eligible: false,
      errorCode: 'EPC_STATE_DRIFTED',
      errorMessage: `Trạng thái hoặc vị trí nguồn của ${driftedCodes.length} EPC đã thay đổi sau khi ghi nhận (${driftedCodes[0]}). Dữ liệu đã được cập nhật, vui lòng kiểm tra lại trước khi chuyển.`,
      revalidatedValidEpcs: revalidatedValid,
      revalidatedInvalidEpcs: revalidatedInvalid,
      driftedCodes,
    };
  }

  const requiredByBucket = new Map<
    string,
    {
      sourceLocationId: string | null;
      skuId: string;
      skuCode: string;
      targetType: InventoryType;
      isReturnedTemp: boolean;
      count: number;
    }
  >();

  for (const epc of revalidatedValid) {
    if (!epc.skuId) {
      return {
        eligible: false,
        errorCode: 'HAS_INVALID_EPCS',
        errorMessage: `Không xác định được SKU hợp lệ cho EPC ${epc.epcCode}.`,
        revalidatedValidEpcs: revalidatedValid,
        revalidatedInvalidEpcs: revalidatedInvalid,
      };
    }
    const targetType = resolveP3EpcInventoryType(
      dataset,
      activeWarehouseId,
      epc.observedLifecycle
    );
    const isReturnedTemp = targetType !== InventoryType.ACTIVE_RFID;
    const key = getBucketKey(
      activeWarehouseId,
      epc.sourceLocationId,
      epc.skuId,
      targetType
    );
    const existing = requiredByBucket.get(key) ?? {
      sourceLocationId: epc.sourceLocationId,
      skuId: epc.skuId,
      skuCode: epc.skuCode,
      targetType,
      isReturnedTemp,
      count: 0,
    };
    existing.count += 1;
    requiredByBucket.set(key, existing);
  }

  for (const req of requiredByBucket.values()) {
    const available = getBucketQuantity(
      dataset,
      activeWarehouseId,
      req.sourceLocationId,
      req.skuId,
      req.targetType,
      req.isReturnedTemp
    );
    if (available < req.count) {
      const bucketLabel = req.sourceLocationId
        ? `vị trí ${req.sourceLocationId}`
        : 'nhóm chưa gán vị trí';
      return {
        eligible: false,
        errorCode: 'SOURCE_INVENTORY_INCONSISTENT',
        errorMessage: `Tồn kho tại ${bucketLabel} cho ${req.skuCode} không khớp với dữ liệu EPC (cần ${req.count}, hiện có ${available}).`,
        revalidatedValidEpcs: revalidatedValid,
        revalidatedInvalidEpcs: revalidatedInvalid,
      };
    }
  }

  return {
    eligible: true,
    revalidatedValidEpcs: revalidatedValid,
    revalidatedInvalidEpcs: revalidatedInvalid,
  };
}

/**
 * Atomically executes P3 internal RFID location transfer with `{ requireDurablePersistence: true }` (`FINAL-F01`, `APP-M2-F1`).
 */
export function completeLocationTransfer(
  repository: MockDomainRepository,
  params: CompleteLocationTransferParams
): LocationTransferMutationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.TRANSFER_LOCATION,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể hoàn thành chuyển vị trí.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const preSnapshot = repository.getSnapshot();
  const existingPre = (preSnapshot.locationTransferOperations ?? []).find(
    (op) => op.operationId === params.operationId
  );
  if (existingPre) {
    return {
      success: true,
      alreadyCompleted: true,
      operationRecord: existingPre,
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  let completedRecord: LocationTransferOperationRecord | undefined;
  let alreadyCompleted = false;
  let failureCode: LocationTransferErrorCode | undefined;
  let failureMessage: string | undefined;
  let refreshedValidEpcs: P3RecordedEpc[] | undefined;
  let refreshedInvalidEpcs: P3RecordedEpc[] | undefined;

  const actorId =
    params.actor?.actorId ?? params.actor?.id ?? DEFAULT_DEMO_ACTOR.actorId;
  const actorName =
    params.actor?.actorName ??
    params.actor?.name ??
    DEFAULT_DEMO_ACTOR.actorName;
  const actorRole = params.actor?.role;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const existingOp = (dataset.locationTransferOperations ?? []).find(
        (op) => op.operationId === params.operationId
      );
      if (existingOp) {
        completedRecord = existingOp;
        alreadyCompleted = true;
        return dataset;
      }

      const eligibility = evaluateLocationTransferEligibilityAgainstDataset(
        dataset,
        {
          operationId: params.operationId,
          activeWarehouseId: params.activeWarehouseId,
          destinationLocationId: params.destinationLocationId,
          scanMode: params.scanMode,
          selectedSkuId: params.selectedSkuId,
          recordedValidEpcs: params.recordedValidEpcs,
          recordedInvalidEpcs: params.recordedInvalidEpcs,
          hasPendingScanAttempt: params.hasPendingScanAttempt,
          actor: params.actor,
        }
      );

      if (!eligibility.eligible) {
        failureCode = eligibility.errorCode ?? 'TRANSACTION_FAILED';
        failureMessage =
          eligibility.errorMessage ??
          'Thao tác chuyển vị trí không đủ điều kiện hoàn thành.';
        refreshedValidEpcs = eligibility.revalidatedValidEpcs;
        refreshedInvalidEpcs = eligibility.revalidatedInvalidEpcs;
        throw new Error(failureMessage);
      }

      const destCheck = resolveP3DestinationScope(
        dataset,
        params.activeWarehouseId,
        params.destinationLocationId
      );
      if (!destCheck.valid || !destCheck.scope) {
        failureCode = 'INVALID_DESTINATION';
        failureMessage = destCheck.errorMessage ?? 'Vị trí đích không hợp lệ.';
        throw new Error(failureMessage);
      }

      const destScope = destCheck.scope;
      const accepted = eligibility.revalidatedValidEpcs ?? [];
      const affectedTypeKeys = new Map<
        string,
        { skuId: string; targetType: InventoryType; before: number }
      >();

      for (const item of accepted) {
        if (!item.skuId) continue;
        const targetType = resolveP3EpcInventoryType(
          dataset,
          params.activeWarehouseId,
          item.observedLifecycle
        );
        const typeKey = `${item.skuId}::${targetType}`;
        if (!affectedTypeKeys.has(typeKey)) {
          affectedTypeKeys.set(typeKey, {
            skuId: item.skuId,
            targetType,
            before: getWarehouseSkuTotalByType(
              dataset,
              params.activeWarehouseId,
              item.skuId,
              targetType
            ),
          });
        }
      }

      if (params.injectControlledFailure) {
        failureCode = 'CONTROLLED_FAILURE_INJECTED';
        failureMessage = params.injectControlledFailure.reason;
        throw new Error(failureMessage);
      }

      const movedEpcIds: string[] = [];
      const movedEpcCodes: string[] = [];
      const movedEpcDetails: LocationTransferMovedEpcSnapshot[] = [];
      const distinctSourceLabels = new Set<string>();

      for (const item of accepted) {
        const entity = dataset.epcs.find(
          (e) =>
            (item.epcId && e.id === item.epcId) ||
            e.epcCode.toUpperCase() === item.epcCode.toUpperCase()
        );
        if (!entity || !item.skuId) {
          failureCode = 'TRANSACTION_FAILED';
          failureMessage = `Không tìm thấy EPC ${item.epcCode} khi cập nhật vị trí.`;
          throw new Error(failureMessage);
        }

        const targetType = resolveP3EpcInventoryType(
          dataset,
          params.activeWarehouseId,
          entity.lifecycleState
        );
        const isReturnedTemp = targetType !== InventoryType.ACTIVE_RFID;
        const sourceLocId = entity.locationId ?? null;
        const sourceLocPath = formatLocationDisplayLabel(
          dataset,
          sourceLocId,
          params.activeWarehouseId
        );
        distinctSourceLabels.add(sourceLocPath);

        const deducted = deductSourceBucketByType(
          dataset,
          params.activeWarehouseId,
          sourceLocId,
          item.skuId,
          targetType,
          1,
          isReturnedTemp
        );
        if (!deducted) {
          failureCode = 'SOURCE_INVENTORY_INCONSISTENT';
          failureMessage = `Không thể trừ tồn kho tại vị trí nguồn cho EPC ${entity.epcCode}.`;
          throw new Error(failureMessage);
        }

        creditDestinationBucketByType(
          dataset,
          params.activeWarehouseId,
          destScope.targetPhysicalLocationId,
          item.skuId,
          targetType,
          1
        );

        entity.locationId = destScope.targetPhysicalLocationId;
        movedEpcIds.push(entity.id);
        movedEpcCodes.push(entity.epcCode);
        movedEpcDetails.push({
          epcId: entity.id,
          epcCode: entity.epcCode,
          skuId: item.skuId,
          skuCode: item.skuCode,
          skuName: item.skuName,
          sourceLocationId: sourceLocId,
          sourceLocationPath: sourceLocPath,
          lifecycleState: entity.lifecycleState,
        });
      }

      for (const entry of affectedTypeKeys.values()) {
        const after = getWarehouseSkuTotalByType(
          dataset,
          params.activeWarehouseId,
          entry.skuId,
          entry.targetType
        );
        if (entry.before !== after) {
          failureCode = 'WAREHOUSE_TOTAL_CONSERVATION_VIOLATION';
          failureMessage = `Vi phạm bảo toàn tổng tồn kho (${entry.targetType}) cho SKU ${entry.skuId} (trước: ${entry.before}, sau: ${after}).`;
          throw new Error(failureMessage);
        }
      }

      const now = new Date().toISOString();
      const documentCode = allocateNextLocationTransferCode(dataset);
      const sourceLabelsArray = Array.from(distinctSourceLabels);
      const sourceLocationSummary =
        sourceLabelsArray.length === 1
          ? sourceLabelsArray[0]
          : sourceLabelsArray.length > 1
          ? 'Nhiều vị trí nguồn'
          : 'Không xác định';

      const opRecord: LocationTransferOperationRecord = {
        operationId: params.operationId,
        documentCode,
        warehouseId: params.activeWarehouseId,
        destinationLocationId: destScope.scopeId,
        destinationLocationPath: destScope.fullPath,
        destinationScopeLevel: destScope.scopeLevel,
        scanMode: params.scanMode,
        selectedSkuId: params.selectedSkuId,
        movedEpcIds,
        movedEpcCodes,
        movedCount: movedEpcIds.length,
        completedAt: now,
        actorId,
        actorName,
        sourceLocationSummary,
        movedEpcDetails,
      };

      if (!Array.isArray(dataset.locationTransferOperations)) {
        dataset.locationTransferOperations = [];
      }
      dataset.locationTransferOperations.push(opRecord);
      completedRecord = opRecord;

      appendAuditEvent(dataset, {
        eventId: `AUD-P3-${params.operationId}`,
        eventType: 'LOCATION_TRANSFER_COMPLETED',
        moduleId: 'P3',
        warehouseId: params.activeWarehouseId,
        actorId,
        actorName,
        actorRole,
        entityType: 'LOCATION_TRANSFER_OPERATION',
        entityId: params.operationId,
        afterState: {
          documentCode,
          destinationLocationId: destScope.scopeId,
          destinationScopeLevel: destScope.scopeLevel,
          targetPhysicalLocationId: destScope.targetPhysicalLocationId,
          movedCount: movedEpcIds.length,
        },
        summary: `Hoàn thành chuyển vị trí ${documentCode} (${movedEpcIds.length} EPC) đến ${destScope.fullPath}.`,
        occurredAt: now,
      });

      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững kết quả chuyển vị trí vào bộ nhớ trình duyệt. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể hoàn thành chuyển vị trí.',
      refreshedValidEpcs,
      refreshedInvalidEpcs,
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    alreadyCompleted,
    operationRecord: completedRecord,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}
