/**
 * Phase 06 & Phase 07 R2.0 — P10 Pure Read Model, Cumulative Accounting,
 * Authoritative PL Line Integrity Validator (FINAL-F02), & Strict Filter Engine.
 *
 * Accounting Invariants:
 * - Only COMPLETED `PACKING_LIST_RECEIPT` documents contribute to cumulative `receivedQuantity`
 *   and `SL Phiếu Nhập` (`completedReceiptCount`).
 * - DRAFT `PACKING_LIST_RECEIPT` documents contribute 0 to Packing List totals.
 * - `remainingQuantity = Math.max(0, expectedQuantity - receivedQuantity)` (never negative).
 * - `excessQuantity = Math.max(0, receivedQuantity - expectedQuantity)` (explicit +N).
 * - Mobile operational Packing List screens show only `WAITING_RECEIPT` and `RECEIVING` PLs
 *   (hiding Web `DRAFT`, `CLOSED`, and `CANCELLED` PLs).
 * - Authoritative PL line validation (FINAL-F02) verifies 1:1 unique `packingListLineId`
 *   mapping, SKU identity, Parent/Child hierarchy, SKU active/non-deactivated status,
 *   tracking mode vs `receivingType`, positive `expectedQuantity`, authoritative `unitCost`,
 *   and `RETURN_RETAGGING` allocation provenance — never falling back to `expectedQuantity = 0`.
 */

import {
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  PackingListFilterState,
  PackingListLine,
  PackingListStatus,
  PackingListType,
  SupplierReceivingDocument,
  SupplierReceivingFilterState,
  SupplierReceivingLine,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import {
  resolveSkuRfidRequired,
  resolveSkuStatus,
} from '../../../domain/models/parentProduct';
import { validatePackingListLineReturnAllocations } from './returnAllocationLedger';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';

export interface PackingListLineAccounting {
  line: PackingListLine;
  expectedQuantity: number;
  historicalReceivedQuantity: number;
  mobileCompletedReceivedQuantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
  excessQuantity: number;
}

export interface PackingListSummary {
  packingList: PackingListDocument;
  packingListType: PackingListType;
  lineAccountings: PackingListLineAccounting[];
  lineTotals: PackingListLineAccounting[];
  lineTotalsById: Map<string, PackingListLineAccounting>;
  expectedTotal: number;
  receivedTotal: number;
  remainingTotal: number;
  excessTotal: number;
  completedReceiptCount: number;
  draftReceiptCount: number;
  cancelledReceiptCount: number;
  hasRfidLines: boolean;
  hasNonRfidLines: boolean;
  rfidLineCount: number;
  nonRfidLineCount: number;
  isEligibleForReceipt: boolean;
}

export type AuthoritativePlViolationCode =
  | 'PACKING_LIST_NOT_FOUND'
  | 'PACKING_LIST_IDENTITY_MISMATCH'
  | 'PACKING_LIST_WAREHOUSE_MISMATCH'
  | 'PACKING_LIST_STATUS_NOT_RECEIVABLE'
  | 'EMPTY_RECEIPT_LINES'
  | 'DUPLICATE_PACKING_LIST_LINE'
  | 'ORPHANED_PACKING_LIST_LINE'
  | 'INVALID_EXPECTED_QUANTITY'
  | 'SKU_IDENTITY_DRIFT'
  | 'RECEIVING_TYPE_MISMATCH'
  | 'UNIT_COST_DRIFT'
  | 'UNKNOWN_SKU_MASTER'
  | 'DEACTIVATED_SKU_BLOCKED'
  | 'SKU_TRACKING_MODE_DRIFT'
  | 'PARENT_CHILD_MISMATCH'
  | 'INVALID_RETURN_ALLOCATION_PROVENANCE';

export interface AuthoritativePlValidationViolation {
  code: AuthoritativePlViolationCode;
  packingListLineId?: string;
  skuId?: string;
  message: string;
}

export interface AuthoritativePlValidationReport {
  valid: boolean;
  packingList: PackingListDocument | null;
  packingListType: PackingListType;
  violations: AuthoritativePlValidationViolation[];
  firstErrorMessage: string | null;
}

export function normalizeVietnameseSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function extractIsoCalendarDate(
  isoOrDateString: string | null | undefined
): string | null {
  if (!isoOrDateString || typeof isoOrDateString !== 'string') return null;
  const trimmed = isoOrDateString.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : null;
}

export function formatVietnameseDate(
  isoOrDateString: string | null | undefined,
  emptyPlaceholder = '-'
): string {
  const dateOnly = extractIsoCalendarDate(isoOrDateString);
  if (!dateOnly) return emptyPlaceholder;
  const [yyyy, mm, dd] = dateOnly.split('-');
  return `${dd}/${mm}/${yyyy}`;
}

export function formatVietnameseDateTime(
  isoString: string | null | undefined,
  emptyPlaceholder = '-'
): string {
  if (!isoString) return emptyPlaceholder;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return formatVietnameseDate(isoString, emptyPlaceholder);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export const formatIsoDateShort = formatVietnameseDate;
export const formatIsoDateTimeShort = formatVietnameseDateTime;

export function getUnresolvedInvalidCount(
  line: SupplierReceivingLine
): number {
  return line.pendingInvalidObservations.filter((obs) => !obs.resolved).length;
}

export function getWorkingReceiptTotalUnits(
  receipt: SupplierReceivingDocument
): number {
  if (
    receipt.status === SupplierReceivingStatus.COMPLETED &&
    receipt.completionEvidence
  ) {
    return receipt.completionEvidence.totalReceivedUnits;
  }
  if (
    receipt.status === SupplierReceivingStatus.CANCELLED &&
    receipt.cancellationSnapshot?.frozenData
  ) {
    return (
      receipt.cancellationSnapshot.frozenData.pendingTotalUnits ??
      receipt.cancellationSnapshot.frozenData.totalPendingSessionUnits ??
      0
    );
  }
  return receipt.receiptLines.reduce((sum, line) => {
    const qty =
      receipt.receivingType === SupplierReceivingType.RFID
        ? line.pendingAcceptedEpcs.length
        : line.sessionQuantity;
    return sum + Math.max(0, qty);
  }, 0);
}

export interface CommittedReceiptLineView {
  packingListLineId: string;
  skuId: string;
  skuCode: string;
  productName: string;
  expectedQuantity: number;
  priorReceivedBeforeReceipt: number;
  committedQuantity: number;
  cumulativeAfterReceipt: number;
  excessQuantity: number;
  resultingCumulativeReceived: number;
  remainingQuantity: number;
  committedEpcs: Array<{
    epcId: string;
    canonicalEpcCode: string;
    sourceBatchCode: string;
    assignedLocationId?: string | null;
  }>;
}

function isReceiptCompletedEarlier(
  candidate: SupplierReceivingDocument,
  target: SupplierReceivingDocument
): boolean {
  const candTs = candidate.completedAt ?? candidate.updatedAt ?? candidate.createdAt;
  const targetTs = target.completedAt ?? target.updatedAt ?? target.createdAt;
  if (candTs !== targetTs) {
    return candTs < targetTs;
  }
  return candidate.id < target.id;
}

export function buildCommittedReceiptLineViews(
  receipt: SupplierReceivingDocument,
  plSummary: PackingListSummary | null,
  allReceivingDocuments?: SupplierReceivingDocument[]
): CommittedReceiptLineView[] {
  const evidence = receipt.completionEvidence;
  if (!evidence) return [];
  const excessByLineId = new Map(
    evidence.excessLinesSummary.map((ex) => [ex.packingListLineId, ex])
  );
  const snapshotByLineId = new Map(
    (evidence.lineSnapshots ?? []).map((snap) => [snap.packingListLineId, snap])
  );

  // Precompute earlier completed receipts' quantities per PL line for legacy receipts without lineSnapshots
  const earlierCompletedByLineId = new Map<string, number>();
  const hasAllReceipts = Array.isArray(allReceivingDocuments);
  if (hasAllReceipts) {
    for (const doc of allReceivingDocuments) {
      if (
        doc.id === receipt.id ||
        doc.packingListId !== receipt.packingListId ||
        doc.warehouseId !== receipt.warehouseId ||
        doc.status !== SupplierReceivingStatus.COMPLETED
      ) {
        continue;
      }
      if (!isReceiptCompletedEarlier(doc, receipt)) continue;
      for (const rLine of doc.receiptLines) {
        if (rLine.sessionQuantity > 0) {
          earlierCompletedByLineId.set(
            rLine.packingListLineId,
            (earlierCompletedByLineId.get(rLine.packingListLineId) ?? 0) +
              rLine.sessionQuantity
          );
        }
      }
    }
  }

  return receipt.receiptLines
    .filter((l) => l.sessionQuantity > 0)
    .map((line) => {
      const plAcc = plSummary?.lineTotalsById.get(line.packingListLineId);
      const ex = excessByLineId.get(line.packingListLineId);
      const snap = snapshotByLineId.get(line.packingListLineId);
      const expectedQuantity =
        snap?.expectedQuantity ?? plAcc?.expectedQuantity ?? 0;

      let priorReceivedBeforeReceipt: number;
      if (snap) {
        priorReceivedBeforeReceipt = Math.max(0, snap.priorReceivedBeforeReceipt);
      } else if (hasAllReceipts && plAcc) {
        priorReceivedBeforeReceipt =
          plAcc.historicalReceivedQuantity +
          (earlierCompletedByLineId.get(line.packingListLineId) ?? 0);
      } else if (ex && ex.remainingBeforeReceipt > 0 && expectedQuantity > 0) {
        priorReceivedBeforeReceipt = Math.max(
          0,
          expectedQuantity - ex.remainingBeforeReceipt
        );
      } else {
        priorReceivedBeforeReceipt = Math.max(
          0,
          (plAcc?.receivedQuantity ?? line.sessionQuantity) -
            line.sessionQuantity
        );
      }

      const cumulativeAfterReceipt = snap
        ? Math.max(0, snap.resultingCumulativeReceived)
        : priorReceivedBeforeReceipt + line.sessionQuantity;

      const committedEpcs = evidence.committedMappedEpcs
        .filter((e) => e.packingListLineId === line.packingListLineId)
        .map((e) => ({
          epcId: e.productEpcId,
          canonicalEpcCode: e.canonicalEpcCode,
          sourceBatchCode: e.sourceBatchCode,
          assignedLocationId: e.assignedLocationId ?? null,
        }));
      return {
        packingListLineId: line.packingListLineId,
        skuId: line.skuId,
        skuCode: line.skuCode,
        productName: line.productName,
        expectedQuantity,
        priorReceivedBeforeReceipt,
        committedQuantity: line.sessionQuantity,
        cumulativeAfterReceipt,
        excessQuantity: ex?.excessDelta ?? snap?.excessDelta ?? 0,
        resultingCumulativeReceived:
          plAcc?.receivedQuantity ?? cumulativeAfterReceipt,
        remainingQuantity: plAcc?.remainingQuantity ?? 0,
        committedEpcs,
      };
    });
}

/**
 * Formats an authoritative VND amount, or returns '-' truthfully when cost data is null/unknown.
 * Never fabricates 0đ for unknown costs.
 */
export function formatVndCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '-';
  }
  const rounded = Math.round(amount);
  return `${rounded.toLocaleString('vi-VN')} đ`;
}

export function isPackingListVisibleOnMobile(
  pl: PackingListDocument
): boolean {
  return (
    pl.status === PackingListStatus.WAITING_RECEIPT ||
    pl.status === PackingListStatus.RECEIVING
  );
}

/**
 * Returns operational Packing Lists visible on Mobile for a warehouse
 * (`WAITING_RECEIPT` and `RECEIVING` ONLY — excludes `DRAFT`, `CLOSED`, `CANCELLED`).
 */
export function getOperationalPackingListsForWarehouse(
  packingLists: PackingListDocument[],
  activeWarehouseId: string
): PackingListDocument[] {
  return packingLists.filter(
    (pl) =>
      pl.warehouseId === activeWarehouseId && isPackingListVisibleOnMobile(pl)
  );
}

export interface OperationalPackingListCounts {
  all: number;
  waiting: number;
  receiving: number;
}

/**
 * Computes Mobile Packing List screen tab counters strictly from operational
 * Packing Lists (`WAITING_RECEIPT` + `RECEIVING`) at the active warehouse (R21-F06).
 */
export function computeOperationalPackingListCounts(
  packingLists: PackingListDocument[],
  activeWarehouseId: string
): OperationalPackingListCounts {
  const operational = getOperationalPackingListsForWarehouse(
    packingLists,
    activeWarehouseId
  );
  const waiting = operational.filter(
    (p) => p.status === PackingListStatus.WAITING_RECEIPT
  ).length;
  const receiving = operational.filter(
    (p) => p.status === PackingListStatus.RECEIVING
  ).length;
  return {
    all: waiting + receiving,
    waiting,
    receiving,
  };
}

export function getPackingListsFromDataset(
  dataset: SharedDomainDataset
): PackingListDocument[] {
  return dataset.packingLists.filter(isPackingListDocument);
}

export function getSupplierReceivingDocumentsFromDataset(
  dataset: SharedDomainDataset
): SupplierReceivingDocument[] {
  return dataset.receivingDocuments.filter(isSupplierReceivingDocument);
}

/**
 * Validates every receipt line on a working/draft/completing PN 1:1 against its live
 * authoritative Packing List and SKU/Parent Master records (FINAL-F02).
 *
 * Rejects orphaned/deleted PL lines, duplicate receipt lines for the same PL line,
 * SKU identity or Parent/Child drift, deactivated SKUs, tracking-mode mismatch,
 * non-positive expectedQuantity, unitCost drift, closed/cancelled/draft PLs,
 * and invalid RETURN_RETAGGING return-allocation provenance.
 */
export function validateReceiptAgainstAuthoritativePackingList(
  dataset: SharedDomainDataset,
  workingReceipt: SupplierReceivingDocument,
  activeWarehouseId: string
): AuthoritativePlValidationReport {
  const violations: AuthoritativePlValidationViolation[] = [];
  const livePl =
    getPackingListsFromDataset(dataset).find(
      (pl) => pl.id === workingReceipt.packingListId
    ) ?? null;

  if (!livePl) {
    violations.push({
      code: 'PACKING_LIST_NOT_FOUND',
      message: `Không tìm thấy Packing List nguồn (${workingReceipt.packingListCode}) trong hệ thống.`,
    });
    return {
      valid: false,
      packingList: null,
      packingListType: 'NEW_GOODS',
      violations,
      firstErrorMessage: violations[0].message,
    };
  }

  const packingListType: PackingListType =
    livePl.packingListType ?? 'NEW_GOODS';

  if (livePl.documentCode !== workingReceipt.packingListCode) {
    violations.push({
      code: 'PACKING_LIST_IDENTITY_MISMATCH',
      message: `Mã Packing List trên phiếu nhập (${workingReceipt.packingListCode}) không khớp với dữ liệu gốc (${livePl.documentCode}).`,
    });
  }

  if (
    livePl.warehouseId !== workingReceipt.warehouseId ||
    workingReceipt.warehouseId !== activeWarehouseId
  ) {
    violations.push({
      code: 'PACKING_LIST_WAREHOUSE_MISMATCH',
      message:
        'Kho của phiếu nhập hoặc Packing List không khớp với kho đang làm việc.',
    });
  }

  if (
    livePl.status !== PackingListStatus.WAITING_RECEIPT &&
    livePl.status !== PackingListStatus.RECEIVING
  ) {
    violations.push({
      code: 'PACKING_LIST_STATUS_NOT_RECEIVABLE',
      message: `Packing List ${livePl.documentCode} đang ở trạng thái ${livePl.status}, không thể lưu hoặc hoàn thành phiếu nhập trên Mobile.`,
    });
  }

  if (!Array.isArray(workingReceipt.receiptLines) || workingReceipt.receiptLines.length === 0) {
    violations.push({
      code: 'EMPTY_RECEIPT_LINES',
      message: 'Phiếu nhập không có dòng SKU hợp lệ từ Packing List nguồn.',
    });
  }

  const plLinesById = new Map<string, PackingListLine>();
  for (const plLine of livePl.expectedLines) {
    plLinesById.set(plLine.lineId, plLine);
  }

  const skusById = new Map(dataset.skus.map((s) => [s.id, s]));
  const parentProductsById = new Map(
    (dataset.parentProducts ?? []).map((p) => [p.parentProductId, p])
  );
  const seenPlLineIds = new Set<string>();

  for (const rLine of workingReceipt.receiptLines) {
    if (seenPlLineIds.has(rLine.packingListLineId)) {
      violations.push({
        code: 'DUPLICATE_PACKING_LIST_LINE',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Dòng Packing List ${rLine.packingListLineId} (${rLine.skuCode}) bị trùng lặp trong phiếu nhập.`,
      });
      continue;
    }
    seenPlLineIds.add(rLine.packingListLineId);

    const authPlLine = plLinesById.get(rLine.packingListLineId);
    if (!authPlLine) {
      violations.push({
        code: 'ORPHANED_PACKING_LIST_LINE',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Dòng SKU ${rLine.skuCode} (${rLine.packingListLineId}) không còn tồn tại trong Packing List ${livePl.documentCode}.`,
      });
      continue;
    }

    if (
      !Number.isInteger(authPlLine.expectedQuantity) ||
      authPlLine.expectedQuantity <= 0
    ) {
      violations.push({
        code: 'INVALID_EXPECTED_QUANTITY',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Số lượng dự kiến của dòng ${authPlLine.skuCode} trên Packing List không hợp lệ (${authPlLine.expectedQuantity}).`,
      });
    }

    if (
      authPlLine.skuId !== rLine.skuId ||
      authPlLine.skuCode !== rLine.skuCode
    ) {
      violations.push({
        code: 'SKU_IDENTITY_DRIFT',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Thông tin SKU trên dòng phiếu nhập (${rLine.skuCode}) không khớp với dòng gốc Packing List (${authPlLine.skuCode}).`,
      });
    }

    if (
      authPlLine.goodsType !== workingReceipt.receivingType ||
      rLine.goodsType !== workingReceipt.receivingType
    ) {
      violations.push({
        code: 'RECEIVING_TYPE_MISMATCH',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Loại hàng của dòng ${rLine.skuCode} (${authPlLine.goodsType}) không khớp với loại phiếu nhập (${workingReceipt.receivingType}).`,
      });
    }

    const authCost = authPlLine.unitCost ?? null;
    const lineCost = rLine.unitCost ?? null;
    if (authCost !== lineCost) {
      violations.push({
        code: 'UNIT_COST_DRIFT',
        packingListLineId: rLine.packingListLineId,
        skuId: rLine.skuId,
        message: `Đơn giá nhập của SKU ${rLine.skuCode} trên phiếu nhập đã lệch so với Packing List gốc.`,
      });
    }

    const liveSku = skusById.get(authPlLine.skuId);
    if (!liveSku) {
      violations.push({
        code: 'UNKNOWN_SKU_MASTER',
        packingListLineId: rLine.packingListLineId,
        skuId: authPlLine.skuId,
        message: `SKU ${authPlLine.skuCode} không tồn tại trong danh mục sản phẩm.`,
      });
    } else {
      if (resolveSkuStatus(liveSku) === 'DEACTIVATED') {
        violations.push({
          code: 'DEACTIVATED_SKU_BLOCKED',
          packingListLineId: rLine.packingListLineId,
          skuId: liveSku.id,
          message: `SKU ${liveSku.code} đã ngưng sử dụng (DEACTIVATED), không thể tiếp tục nhập kho.`,
        });
      }

      const expectedRfidManaged =
        workingReceipt.receivingType === SupplierReceivingType.RFID;
      const skuTrackingMatches =
        resolveSkuRfidRequired(liveSku) === expectedRfidManaged &&
        (expectedRfidManaged
          ? liveSku.trackingMode === TrackingMode.RFID
          : liveSku.trackingMode === TrackingMode.NON_RFID);

      if (!skuTrackingMatches) {
        violations.push({
          code: 'SKU_TRACKING_MODE_DRIFT',
          packingListLineId: rLine.packingListLineId,
          skuId: liveSku.id,
          message: `Chế độ quản lý RFID/Non-RFID của SKU ${liveSku.code} không khớp với phiếu nhập (${workingReceipt.receivingType}).`,
        });
      }

      const skuParentId = liveSku.parentProductId ?? null;
      if (
        skuParentId &&
        parentProductsById.size > 0 &&
        !parentProductsById.has(skuParentId)
      ) {
        violations.push({
          code: 'PARENT_CHILD_MISMATCH',
          packingListLineId: rLine.packingListLineId,
          skuId: liveSku.id,
          message: `Sản phẩm Cha (${skuParentId}) của SKU ${liveSku.code} không tồn tại trong danh mục.`,
        });
      }

      if (
        authPlLine.parentProductId !== undefined &&
        authPlLine.parentProductId !== null &&
        authPlLine.parentProductId !== skuParentId
      ) {
        violations.push({
          code: 'PARENT_CHILD_MISMATCH',
          packingListLineId: rLine.packingListLineId,
          skuId: liveSku.id,
          message: `Liên kết Sản phẩm Cha/Con của SKU ${liveSku.code} trên Packing List không khớp với danh mục gốc.`,
        });
      }

      if (
        rLine.parentProductId !== undefined &&
        rLine.parentProductId !== null &&
        rLine.parentProductId !== skuParentId
      ) {
        violations.push({
          code: 'PARENT_CHILD_MISMATCH',
          packingListLineId: rLine.packingListLineId,
          skuId: liveSku.id,
          message: `Liên kết Sản phẩm Cha/Con của SKU ${liveSku.code} trên phiếu nhập không khớp với danh mục gốc.`,
        });
      }
    }

    if (packingListType === 'RETURN_RETAGGING') {
      const allocValidation = validatePackingListLineReturnAllocations(
        dataset,
        livePl,
        authPlLine
      );
      if (!allocValidation.valid) {
        violations.push({
          code: 'INVALID_RETURN_ALLOCATION_PROVENANCE',
          packingListLineId: rLine.packingListLineId,
          skuId: authPlLine.skuId,
          message:
            allocValidation.message ??
            `Dòng ${authPlLine.skuCode} thuộc PL hàng hoàn dán lại nhãn nhưng thiếu phân bổ nguồn hàng hoàn hợp lệ.`,
        });
      }
    }
  }

  return {
    valid: violations.length === 0,
    packingList: livePl,
    packingListType,
    violations,
    firstErrorMessage: violations.length > 0 ? violations[0].message : null,
  };
}

export function computePackingListSummary(
  packingList: PackingListDocument,
  allReceipts: SupplierReceivingDocument[]
): PackingListSummary {
  const plReceipts = allReceipts.filter(
    (r) =>
      r.packingListId === packingList.id &&
      r.warehouseId === packingList.warehouseId
  );

  const completedReceipts = plReceipts.filter(
    (r) => r.status === SupplierReceivingStatus.COMPLETED
  );
  const draftReceipts = plReceipts.filter(
    (r) => r.status === SupplierReceivingStatus.DRAFT
  );
  const cancelledReceipts = plReceipts.filter(
    (r) => r.status === SupplierReceivingStatus.CANCELLED
  );

  const completedQtyByPlLineId = new Map<string, number>();
  for (const receipt of completedReceipts) {
    for (const rLine of receipt.receiptLines) {
      if (rLine.sessionQuantity > 0) {
        completedQtyByPlLineId.set(
          rLine.packingListLineId,
          (completedQtyByPlLineId.get(rLine.packingListLineId) ?? 0) +
            rLine.sessionQuantity
        );
      }
    }
  }

  const lineAccountings: PackingListLineAccounting[] = [];
  const lineTotalsById = new Map<string, PackingListLineAccounting>();

  let expectedTotal = 0;
  let receivedTotal = 0;
  let remainingTotal = 0;
  let excessTotal = 0;
  let hasRfidLines = false;
  let hasNonRfidLines = false;

  let rfidLineCount = 0;
  let nonRfidLineCount = 0;

  for (const line of packingList.expectedLines) {
    if (line.goodsType === SupplierReceivingType.RFID) {
      hasRfidLines = true;
      rfidLineCount += 1;
    }
    if (line.goodsType === SupplierReceivingType.NON_RFID) {
      hasNonRfidLines = true;
      nonRfidLineCount += 1;
    }

    const expectedQuantity = Math.max(0, line.expectedQuantity);
    const historicalReceivedQuantity = Math.max(
      0,
      line.historicalReceivedQuantity
    );
    const mobileCompletedReceivedQuantity =
      completedQtyByPlLineId.get(line.lineId) ?? 0;
    const receivedQuantity =
      historicalReceivedQuantity + mobileCompletedReceivedQuantity;
    const remainingQuantity = Math.max(0, expectedQuantity - receivedQuantity);
    const excessQuantity = Math.max(0, receivedQuantity - expectedQuantity);

    const accounting: PackingListLineAccounting = {
      line,
      expectedQuantity,
      historicalReceivedQuantity,
      mobileCompletedReceivedQuantity,
      receivedQuantity,
      remainingQuantity,
      excessQuantity,
    };

    lineAccountings.push(accounting);
    lineTotalsById.set(line.lineId, accounting);

    expectedTotal += expectedQuantity;
    receivedTotal += receivedQuantity;
    remainingTotal += remainingQuantity;
    excessTotal += excessQuantity;
  }

  const plType = packingList.packingListType ?? 'NEW_GOODS';
  const isEligibleForReceipt =
    isPackingListVisibleOnMobile(packingList) &&
    (hasRfidLines || hasNonRfidLines) &&
    (plType === 'NEW_GOODS' || remainingTotal > 0);

  return {
    packingList,
    packingListType: plType,
    lineAccountings,
    lineTotals: lineAccountings,
    lineTotalsById,
    expectedTotal,
    receivedTotal,
    remainingTotal,
    excessTotal,
    completedReceiptCount: completedReceipts.length,
    draftReceiptCount: draftReceipts.length,
    cancelledReceiptCount: cancelledReceipts.length,
    hasRfidLines,
    hasNonRfidLines,
    rfidLineCount,
    nonRfidLineCount,
    isEligibleForReceipt,
  };
}

export interface PackingListFilters {
  searchQuery: string;
  receivedDateFrom: string;
  receivedDateTo: string;
  statusTab:
    | 'ALL'
    | PackingListStatus.WAITING_RECEIPT
    | PackingListStatus.RECEIVING;
  supplierId: string;
}

export interface ReceivingListFilters {
  searchQuery: string;
  dateFrom: string;
  dateTo: string;
  receivingType: 'ALL' | SupplierReceivingType;
  statusTab: 'ALL' | SupplierReceivingStatus;
  supplierId: string;
}

export const DEFAULT_PACKING_LIST_FILTERS: PackingListFilterState &
  PackingListFilters = {
  searchQuery: '',
  receivedDateFrom: '',
  receivedDateTo: '',
  status: 'ALL',
  statusTab: 'ALL',
  supplierId: '',
};

export const DEFAULT_RECEIVING_LIST_FILTERS: SupplierReceivingFilterState &
  ReceivingListFilters = {
  searchQuery: '',
  createdDateFrom: '',
  createdDateTo: '',
  dateFrom: '',
  dateTo: '',
  receivingType: 'ALL',
  status: 'ALL',
  statusTab: 'ALL',
  supplierId: '',
};

export function hasActivePackingListFilters(
  filters: PackingListFilterState | PackingListFilters
): boolean {
  const effectiveStatus =
    'status' in filters ? filters.status : filters.statusTab;
  const effectiveSupplier =
    'supplierId' in filters ? filters.supplierId.trim() : '';
  return (
    filters.receivedDateFrom.trim() !== '' ||
    filters.receivedDateTo.trim() !== '' ||
    effectiveStatus !== 'ALL' ||
    effectiveSupplier !== ''
  );
}

export function hasActiveReceivingListFilters(
  filters: SupplierReceivingFilterState | ReceivingListFilters
): boolean {
  const effectiveFrom =
    'createdDateFrom' in filters
      ? filters.createdDateFrom.trim()
      : filters.dateFrom.trim();
  const effectiveTo =
    'createdDateTo' in filters
      ? filters.createdDateTo.trim()
      : filters.dateTo.trim();
  const effectiveStatus =
    'status' in filters ? filters.status : filters.statusTab;
  const effectiveSupplier =
    'supplierId' in filters ? filters.supplierId.trim() : '';
  return (
    effectiveFrom !== '' ||
    effectiveTo !== '' ||
    filters.receivingType !== 'ALL' ||
    effectiveStatus !== 'ALL' ||
    effectiveSupplier !== ''
  );
}

/**
 * Filters Packing Lists strictly by:
 * 1. `activeWarehouseId`
 * 2. Mobile operational visibility (`WAITING_RECEIPT` and `RECEIVING` only unless `includeNonOperationalStatuses`)
 * 3. Search query across `documentCode`, `supplierName`, `supplierCode` (diacritic-insensitive)
 * 4. Status (`WAITING_RECEIPT`, `RECEIVING`, `ALL`) & optional `supplierId`
 * 5. `receivedDate` range — records with `receivedDate === null` NEVER match an active
 *    received-date filter (`createdAt` is never substituted).
 */
export function filterPackingLists(
  packingLists: PackingListDocument[],
  activeWarehouseId: string,
  filters: Partial<PackingListFilterState> & Partial<PackingListFilters>,
  options?: {
    includeNonOperationalStatuses?: boolean;
    eligibleOnly?: boolean;
  }
): PackingListDocument[] {
  const normQuery = normalizeVietnameseSearchText(filters.searchQuery ?? '');
  const fromDate = (filters.receivedDateFrom ?? '').trim();
  const toDate = (filters.receivedDateTo ?? '').trim();
  const hasDateFilter = fromDate !== '' || toDate !== '';
  const effectiveStatus = filters.statusTab ?? filters.status ?? 'ALL';
  const effectiveSupplierId = (filters.supplierId ?? '').trim();
  const includeNonOperational =
    options?.includeNonOperationalStatuses ?? false;
  const eligibleOnly = options?.eligibleOnly ?? false;

  return packingLists
    .filter((pl) => {
      if (pl.warehouseId !== activeWarehouseId) return false;
      if ((!includeNonOperational || eligibleOnly) && !isPackingListVisibleOnMobile(pl)) {
        return false;
      }
      if (eligibleOnly && (!Array.isArray(pl.expectedLines) || pl.expectedLines.length === 0)) {
        return false;
      }

      if (effectiveStatus !== 'ALL' && pl.status !== effectiveStatus) {
        return false;
      }

      if (effectiveSupplierId !== '' && pl.supplierId !== effectiveSupplierId) {
        return false;
      }

      if (hasDateFilter) {
        const plReceivedDate = extractIsoCalendarDate(pl.receivedDate);
        if (!plReceivedDate) return false;
        if (fromDate !== '' && plReceivedDate < fromDate) return false;
        if (toDate !== '' && plReceivedDate > toDate) return false;
      }

      if (normQuery !== '') {
        const haystack = normalizeVietnameseSearchText(
          `${pl.documentCode} ${pl.supplierName} ${pl.supplierCode}`
        );
        if (!haystack.includes(normQuery)) return false;
      }

      return true;
    })
    .sort((a, b) => a.documentCode.localeCompare(b.documentCode));
}

/**
 * Filters Supplier Receiving Documents (PN) strictly by:
 * 1. `activeWarehouseId`
 * 2. Optional `scopedPackingListId` (when opened via "SL Phiếu Nhập" on PL Detail)
 * 3. Search query across `documentCode`, `packingListCode`, `supplierName`
 * 4. `receivingType` (`RFID`, `NON_RFID`, `ALL`) & optional `supplierId`
 * 5. `status` (`DRAFT`, `COMPLETED`, `ALL`)
 * 6. `createdAt` calendar date range
 */
export function filterSupplierReceivingDocuments(
  receipts: SupplierReceivingDocument[],
  activeWarehouseId: string,
  filters: Partial<SupplierReceivingFilterState> & Partial<ReceivingListFilters>,
  scopedPackingListId?: string | null
): SupplierReceivingDocument[] {
  const normQuery = normalizeVietnameseSearchText(filters.searchQuery ?? '');
  const fromDate = (filters.createdDateFrom ?? filters.dateFrom ?? '').trim();
  const toDate = (filters.createdDateTo ?? filters.dateTo ?? '').trim();
  const hasDateFilter = fromDate !== '' || toDate !== '';
  const effectiveStatus = filters.statusTab ?? filters.status ?? 'ALL';
  const effectiveReceivingType = filters.receivingType ?? 'ALL';
  const effectiveSupplierId = (filters.supplierId ?? '').trim();

  return receipts
    .filter((doc) => {
      if (doc.warehouseId !== activeWarehouseId) return false;
      if (scopedPackingListId && doc.packingListId !== scopedPackingListId) {
        return false;
      }
      if (
        effectiveReceivingType !== 'ALL' &&
        doc.receivingType !== effectiveReceivingType
      ) {
        return false;
      }
      if (effectiveStatus !== 'ALL' && doc.status !== effectiveStatus) {
        return false;
      }
      if (
        effectiveSupplierId !== '' &&
        doc.supplierId !== effectiveSupplierId
      ) {
        return false;
      }
      if (hasDateFilter) {
        const createdDate = extractIsoCalendarDate(doc.createdAt);
        if (!createdDate) return false;
        if (fromDate !== '' && createdDate < fromDate) return false;
        if (toDate !== '' && createdDate > toDate) return false;
      }
      if (normQuery !== '') {
        const haystack = normalizeVietnameseSearchText(
          `${doc.documentCode} ${doc.packingListCode} ${doc.supplierName}`
        );
        if (!haystack.includes(normQuery)) return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type RfidSkuLineTabGroup = 'VALID' | 'INVALID' | 'UNSCANNED';
export type RfidReceivingSkuTab = RfidSkuLineTabGroup;

/**
 * Exclusive 3-tab classification for RFID Receiving Editor SKU lines (Section IX.4):
 * - `INVALID`: `unresolvedInvalidCount > 0` (even if valid tags also exist on that SKU line)
 * - `VALID`: `acceptedCount > 0` AND `unresolvedInvalidCount === 0`
 * - `UNSCANNED`: `acceptedCount === 0` AND `unresolvedInvalidCount === 0`
 */
export function classifyRfidSkuLine(
  line: SupplierReceivingLine
): RfidSkuLineTabGroup {
  const unresolvedInvalids = line.pendingInvalidObservations.filter(
    (obs) => !obs.resolved
  ).length;
  if (unresolvedInvalids > 0) return 'INVALID';
  if (line.pendingAcceptedEpcs.length > 0) return 'VALID';
  return 'UNSCANNED';
}

export type NonRfidSkuLineTabGroup = 'MATCHED' | 'MISMATCHED' | 'UNENTERED';
export type NonRfidReceivingSkuTab = NonRfidSkuLineTabGroup;

/**
 * Exclusive 3-tab classification for Non-RFID Receiving Editor SKU lines (Section IX.7):
 * - `UNENTERED`: `sessionQuantity === 0`
 * - `MATCHED`: `sessionQuantity > 0` AND `sessionQuantity === remainingBeforeCurrentReceipt`
 * - `MISMATCHED`: `sessionQuantity > 0` AND `sessionQuantity !== remainingBeforeCurrentReceipt`
 *   (covers both partial receipt < remaining AND excess receipt > remaining).
 */
export function classifyNonRfidSkuLine(
  line: SupplierReceivingLine,
  remainingBeforeCurrentReceipt: number
): NonRfidSkuLineTabGroup {
  if (line.sessionQuantity <= 0) return 'UNENTERED';
  if (line.sessionQuantity === remainingBeforeCurrentReceipt) return 'MATCHED';
  return 'MISMATCHED';
}

/**
 * Computes total working receipt value across positive lines.
 * Returns `null` if no lines have a positive quantity OR if any positive line lacks a known unitCost
 * (so partial/fabricated totals are never displayed).
 */
export function computeWorkingReceiptValue(
  receipt: SupplierReceivingDocument
): number | null {
  const positiveLines = receipt.receiptLines.filter(
    (l) => l.sessionQuantity > 0
  );
  if (positiveLines.length === 0) return 0;
  let sum = 0;
  for (const line of positiveLines) {
    if (line.unitCost === null || !Number.isFinite(line.unitCost)) {
      return null;
    }
    sum += line.sessionQuantity * line.unitCost;
  }
  return sum;
}

export const NON_RFID_POSITIVE_INTEGER_ERROR =
  'Số lượng phải là số nguyên dương (1 - 999999)';

export interface NonRfidQuantityValidationResult {
  valid: boolean;
  parsedQuantity: number | null;
  errorMessage: string | null;
}

/**
 * Strict positive integer validation for Non-RFID quantity entry (`1..999999`).
 * Rejects empty strings, `0`, negative numbers, decimals, scientific notation, and text.
 */
export function validateNonRfidQuantityInput(
  rawInput: string
): NonRfidQuantityValidationResult {
  const trimmed = rawInput.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return {
      valid: false,
      parsedQuantity: null,
      errorMessage: NON_RFID_POSITIVE_INTEGER_ERROR,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 999999) {
    return {
      valid: false,
      parsedQuantity: null,
      errorMessage: NON_RFID_POSITIVE_INTEGER_ERROR,
    };
  }
  return {
    valid: true,
    parsedQuantity: parsed,
    errorMessage: null,
  };
}
