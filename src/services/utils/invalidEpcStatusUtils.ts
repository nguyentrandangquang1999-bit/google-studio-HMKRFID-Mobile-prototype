import {
  BatchTagReceiptState,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../../domain/models/epcBatch';
import { isProductEpcOperationallyCancelled } from '../../domain/models/epcLifecycle';
import { SharedDomainDataset } from '../../domain/models/types';

export interface InvalidEpcSnapshotOverrides {
  observedLifecycle?: string | null;
  observedWarehouseId?: string | null;
  observedWarehouseName?: string | null;
  observedLocationId?: string | null;
  observedLocationName?: string | null;
  includeLocationInContext?: boolean;
}

export interface InvalidEpcStatusMeta {
  statusLabel: string;
  contextLabel: string | null;
}

function normalizeEpcCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function resolveWarehouseNameFromDataset(
  dataset: SharedDomainDataset | null | undefined,
  warehouseId: string | null | undefined
): string | null {
  if (!warehouseId) return null;
  const wh = dataset?.warehouses.find((w) => w.id === warehouseId);
  return wh ? wh.name : warehouseId;
}

function resolveLocationNameFromDataset(
  dataset: SharedDomainDataset | null | undefined,
  locationId: string | null | undefined
): string | null {
  if (!locationId) return null;
  const loc = dataset?.locations.find((l) => l.id === locationId);
  return loc ? loc.name : locationId;
}

/**
 * Formats a raw domain lifecycle or supplier-batch tag state into its canonical
 * Vietnamese status badge label (never returns generic tab labels like "Lỗi" or "Không hợp lệ").
 */
export function formatInvalidEpcLifecycleStatusLabel(
  lifecycleState: string | null | undefined
): string | null {
  if (!lifecycleState) return null;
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
    case 'UNKNOWN':
    case 'NOT_FOUND':
      return 'Không tồn tại';
    default: {
      const trimmed = lifecycleState.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }
}

/**
 * Resolves the current lifecycle status label and warehouse/batch context for an invalid EPC
 * across all operational modules (P1, P2, P3, P5, P7, P8/P9, P10).
 *
 * Resolution precedence:
 * 1. Product EPC Master (`dataset.epcs`) merged with optional scan-time snapshot overrides
 * 2. Supplier EPC Batch Membership (`dataset.epcBatches`) when tag is an unmapped supplier tag
 * 3. Unknown / unregistered EPC fallback -> `Không tồn tại`
 */
export function resolveInvalidEpcStatusMeta(
  dataset: SharedDomainDataset | null | undefined,
  rawEpcCode: string,
  overrides?: InvalidEpcSnapshotOverrides
): InvalidEpcStatusMeta {
  const normalized = normalizeEpcCode(rawEpcCode);

  const productEpc = dataset?.epcs.find(
    (item) => normalizeEpcCode(item.epcCode) === normalized
  );

  if (productEpc) {
    const statusLabel =
      !overrides?.observedLifecycle &&
      isProductEpcOperationallyCancelled(productEpc.lifecycleState)
        ? 'Hủy (Tác nghiệp)'
        : formatInvalidEpcLifecycleStatusLabel(
            overrides?.observedLifecycle ?? productEpc.lifecycleState
          ) ?? 'Không xác định';

    const whName =
      overrides?.observedWarehouseName ??
      resolveWarehouseNameFromDataset(
        dataset,
        overrides?.observedWarehouseId ??
          productEpc.warehouseId ??
          productEpc.returnedAtWarehouseId ??
          productEpc.lastKnownSourceWarehouseId
      );

    if (overrides?.includeLocationInContext) {
      const locName =
        overrides.observedLocationName ??
        resolveLocationNameFromDataset(
          dataset,
          overrides.observedLocationId ?? productEpc.locationId
        );
      const contextParts = [whName, locName].filter(Boolean);
      return {
        statusLabel,
        contextLabel: contextParts.length > 0 ? contextParts.join(' • ') : null,
      };
    }

    return {
      statusLabel,
      contextLabel: whName ?? null,
    };
  }

  // Check Supplier EPC Batches
  const matchingBatches: Array<{
    batchCode: string;
    batchStatus: EpcBatchStatus;
    warehouseId: string;
    receiptState: BatchTagReceiptState;
  }> = [];

  for (const rawBatch of dataset?.epcBatches ?? []) {
    if (!isEpcBatchDocument(rawBatch)) continue;
    const matched = rawBatch.expectedEpcMemberships.find(
      (m) => normalizeEpcCode(m.canonicalEpcCode) === normalized
    );
    if (matched) {
      matchingBatches.push({
        batchCode: rawBatch.documentCode,
        batchStatus: rawBatch.status,
        warehouseId: rawBatch.warehouseId,
        receiptState: matched.receiptState,
      });
    }
  }

  if (matchingBatches.length > 0) {
    const primary = matchingBatches[0];
    let rawBatchState: string =
      overrides?.observedLifecycle ?? primary.receiptState;
    if (
      !overrides?.observedLifecycle &&
      primary.receiptState === BatchTagReceiptState.CREATED &&
      primary.batchStatus === EpcBatchStatus.SENT_TO_SUPPLIER
    ) {
      rawBatchState = 'SENT_TO_SUPPLIER';
    }

    const statusLabel =
      formatInvalidEpcLifecycleStatusLabel(rawBatchState) ?? 'Đã tạo';
    const whName =
      overrides?.observedWarehouseName ??
      resolveWarehouseNameFromDataset(
        dataset,
        overrides?.observedWarehouseId ?? primary.warehouseId
      );
    const batchLabel =
      matchingBatches.length > 1
        ? matchingBatches.map((b) => b.batchCode).join(', ')
        : primary.batchCode;
    const contextParts = [batchLabel, whName].filter(Boolean);

    return {
      statusLabel,
      contextLabel: contextParts.length > 0 ? contextParts.join(' • ') : null,
    };
  }

  // Unregistered / Unknown EPC
  const fallbackStatus =
    formatInvalidEpcLifecycleStatusLabel(overrides?.observedLifecycle) ??
    'Không tồn tại';
  const fallbackWhName =
    overrides?.observedWarehouseName ??
    resolveWarehouseNameFromDataset(dataset, overrides?.observedWarehouseId);

  return {
    statusLabel: fallbackStatus,
    contextLabel: fallbackWhName ?? null,
  };
}
