/**
 * Phase 06 & Phase 07 R2.0 — P10 Domain Model Contracts:
 * M1-F1 Danh sách Packing List, M1-F2 Chi tiết Packing List,
 * M1-F4 Tạo Phiếu nhập hàng từ NCC, M1-F5 Cập nhật Tồn kho khi Nhập hàng.
 *
 * Architectural Separation Invariants:
 * 1. Packing Lists live exclusively in `SharedDomainDataset.packingLists` with
 *    `documentType === 'PACKING_LIST'`.
 * 2. Supplier Receiving Documents (PN) live in `SharedDomainDataset.receivingDocuments`
 *    with `documentType === 'PACKING_LIST_RECEIPT'`, strictly isolated from P2
 *    inter-warehouse inbound transfer receiving (`/transfers/inbound`).
 * 3. Supplier EPC Batch tags (`SharedDomainDataset.epcBatches`) remain distinct from
 *    Product EPC Master records (`SharedDomainDataset.epcs`) until atomic P10 PN completion.
 * 4. Supports both NEW_GOODS and RETURN_RETAGGING Packing Lists, Parent/Child SKU linkage,
 *    default receiving location assignment, and live batch reconciliationRevision binding.
 */

import { DocumentCancellationSnapshot } from './documentCancellation';

export enum PackingListStatus {
  /** Web-side draft — hidden on Mobile operational Packing List screens */
  DRAFT = 'DRAFT',
  /** Chờ nhập — Web-created Packing List awaiting first completed mobile receipt */
  WAITING_RECEIPT = 'WAITING_RECEIPT',
  /** Đang nhập — At least one completed PN exists (or historical prior receipts exist); remains open on Mobile */
  RECEIVING = 'RECEIVING',
  /** Web-closed Packing List — hidden on Mobile operational Packing List screens */
  CLOSED = 'CLOSED',
  /** Web-cancelled Packing List — hidden on Mobile operational Packing List screens */
  CANCELLED = 'CANCELLED',
}

export type PackingListType = 'NEW_GOODS' | 'RETURN_RETAGGING';

export enum SupplierReceivingStatus {
  /** Nháp — Saved mobile progress with zero mutation to EPC Master, Inventory, or PL status */
  DRAFT = 'DRAFT',
  /** Đã hoàn thành — Immutable completed receipt after atomic domain commit */
  COMPLETED = 'COMPLETED',
  /** Đã hủy — Permanently archived cancelled draft receipt (never mutates PL/Inventory/EPC Master) */
  CANCELLED = 'CANCELLED',
}

export enum SupplierReceivingType {
  RFID = 'RFID',
  NON_RFID = 'NON_RFID',
}

export enum P10TagValidationOutcome {
  VALID_ELIGIBLE_SUPPLIER_TAG = 'VALID_ELIGIBLE_SUPPLIER_TAG',
  DUPLICATE_IN_CURRENT_RECEIPT = 'DUPLICATE_IN_CURRENT_RECEIPT',
  INVALID_DUPLICATE_IN_RECEIPT = 'INVALID_DUPLICATE_IN_RECEIPT',
  INVALID_ASSIGNED_TO_OTHER_SKU = 'INVALID_ASSIGNED_TO_OTHER_SKU',
  INVALID_EMPTY_CODE = 'INVALID_EMPTY_CODE',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_AMBIGUOUS_BATCH_MEMBERSHIP = 'INVALID_AMBIGUOUS_BATCH_MEMBERSHIP',
  INVALID_TAG_NOT_RECEIVED = 'INVALID_TAG_NOT_RECEIVED',
  INVALID_OPERATIONALLY_CANCELLED = 'INVALID_OPERATIONALLY_CANCELLED',
  INVALID_BATCH_NOT_COMPLETED = 'INVALID_BATCH_NOT_COMPLETED',
  INVALID_BATCH_NOT_RECONCILED = 'INVALID_BATCH_NOT_RECONCILED',
  INVALID_OTHER_WAREHOUSE = 'INVALID_OTHER_WAREHOUSE',
  INVALID_ALREADY_RECEIVED = 'INVALID_ALREADY_RECEIVED',
  INVALID_ALREADY_MAPPED = 'INVALID_ALREADY_MAPPED',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_DISPOSED = 'INVALID_DISPOSED',
  INVALID_IN_TRANSIT = 'INVALID_IN_TRANSIT',
  INVALID_LOST_AUTO_FIX_REQUIRED = 'INVALID_LOST_AUTO_FIX_REQUIRED',
  INVALID_LOST_AUTO_FIXED_ACTIVE = 'INVALID_LOST_AUTO_FIXED_ACTIVE',
  INVALID_DEACTIVATED_SKU = 'INVALID_DEACTIVATED_SKU',
  INVALID_UNSUPPORTED_LIFECYCLE = 'INVALID_UNSUPPORTED_LIFECYCLE',
}

export interface ReturnAllocationReference {
  allocationId: string;
  sourceTransferDocumentId?: string | null;
  sourceTransferLineId?: string | null;
  skuId: string;
  allocatedQuantity: number;
}

/**
 * Durable ledger entry recording exact consumption of a RETURN_RETAGGING allocation
 * by a completed supplier receiving document (R21-F01).
 */
export interface ReturnAllocationConsumptionRecord {
  consumptionId: string;
  allocationId: string;
  packingListId: string;
  packingListLineId: string;
  receivingDocumentId: string;
  sourceTransferDocumentId: string;
  sourceTransferLineId: string;
  warehouseId: string;
  skuId: string;
  consumedQuantity: number;
  consumedAt: string;
}

/**
 * Authoritative expected SKU line inside a Web-created Packing List.
 * A single Packing List may contain both RFID and NON_RFID lines (hybrid PL).
 */
export interface PackingListLine {
  lineId: string;
  skuId: string;
  skuCode: string;
  productName: string;
  parentProductId?: string | null;
  goodsType: SupplierReceivingType;
  expectedQuantity: number;
  /**
   * Read-only baseline quantity received in prior Web/historical operations before
   * mobile P10 receipts. Never re-credited to inventory on app startup.
   */
  historicalReceivedQuantity: number;
  /** Authoritative VND unit cost if supplied by upstream Web PL; null when unknown */
  unitCost: number | null;
  /** Required on RETURN_RETAGGING Packing Lists to prove return allocation provenance */
  returnAllocations?: ReturnAllocationReference[];
}

export interface PackingListDocument {
  id: string;
  documentCode: string;
  documentType: 'PACKING_LIST';
  packingListType?: PackingListType;
  warehouseId: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  createdAt: string;
  updatedAt: string;
  /** YYYY-MM-DD or ISO date string when goods have a recorded receipt date; null before receipt */
  receivedDate: string | null;
  status: PackingListStatus;
  closedAt?: string | null;
  cancelledAt?: string | null;
  expectedLines: PackingListLine[];
  historicalBaselineNote?: string;
}

/**
 * Pending accepted EPC candidate assigned to an RFID SKU line inside a working/draft PN.
 * Does NOT create or mutate any Product EPC record until PN completion.
 */
export interface PendingAcceptedEpcCandidate {
  candidateId: string;
  canonicalEpcCode: string;
  sourceBatchId: string;
  sourceBatchCode: string;
  sourceBatchTagId: string;
  sourceBatchReconciliationRevision?: number;
  assignedLineId: string;
  assignedSkuId: string;
  assignedSkuCode: string;
  capturedInSessionId: string;
  capturedAt: string;
}

/**
 * Pending or resolved invalid EPC observation captured while scanning an RFID SKU line.
 * Removing an error row marks `resolved = true` so completion is unblocked while preserving
 * auditability inside the draft/working receipt.
 */
export interface PendingInvalidEpcObservation {
  observationId: string;
  rawCode: string;
  canonicalEpcCode: string;
  targetLineId: string;
  targetSkuId: string;
  validationOutcome: P10TagValidationOutcome;
  reason: string;
  capturedInSessionId: string;
  capturedAt: string;
  resolved: boolean;
  resolvedAt: string | null;
}

export interface ReceivingScanSessionEvidence {
  sessionId: string;
  targetLineId: string;
  targetSkuId: string;
  recordedAt: string;
  rawScannedCount: number;
  acceptedCount: number;
  invalidCount: number;
  coalescedDuplicateCount: number;
  autoFixedLostCount?: number;
}

export interface SupplierReceivingLine {
  lineId: string;
  packingListLineId: string;
  skuId: string;
  skuCode: string;
  productName: string;
  parentProductId?: string | null;
  goodsType: SupplierReceivingType;
  unitCost: number | null;
  /**
   * Session quantity for this PN line:
   * - RFID: derived strictly from `pendingAcceptedEpcs.length` (or `committedEpcs.length` when COMPLETED)
   * - NON_RFID: 0 when unentered, or validated positive integer entered by operator
   */
  sessionQuantity: number;
  pendingAcceptedEpcs: PendingAcceptedEpcCandidate[];
  pendingInvalidObservations: PendingInvalidEpcObservation[];
}

export interface CommittedMappedEpcEvidence {
  productEpcId: string;
  canonicalEpcCode: string;
  sourceBatchId: string;
  sourceBatchCode: string;
  sourceBatchTagId: string;
  sourceBatchReconciliationRevision?: number;
  packingListLineId: string;
  mappedSkuId: string;
  mappedSkuCode: string;
  assignedLocationId?: string | null;
  mappedAt: string;
}

export interface ReceivingInventoryMutationEvidence {
  warehouseId: string;
  locationId: string | null;
  inventoryType?: string;
  skuId: string;
  skuCode: string;
  previousQuantity: number;
  addedQuantity: number;
  resultingQuantity: number;
  tempCentralDeducted?: number;
  previousWeightedAverageCost?: number | null;
  resultingWeightedAverageCost?: number | null;
}

export interface ReceivingCompletedLineSnapshot {
  packingListLineId: string;
  skuId: string;
  skuCode: string;
  expectedQuantity: number;
  priorReceivedBeforeReceipt: number;
  receivedInThisReceipt: number;
  resultingCumulativeReceived: number;
  remainingBeforeReceipt: number;
  excessDelta: number;
}

export interface SupplierReceivingCompletionRecord {
  completionId: string;
  completionOperationId: string;
  reviewedCompletionSignature: string;
  completedAt: string;
  completedById: string;
  completedByName: string;
  totalReceivedUnits: number;
  totalPositiveSkuLines: number;
  totalReceiptValue: number | null;
  packingListPreviousStatus: PackingListStatus;
  packingListResultingStatus: PackingListStatus;
  committedMappedEpcs: CommittedMappedEpcEvidence[];
  inventoryMutations: ReceivingInventoryMutationEvidence[];
  excessLinesSummary: Array<{
    packingListLineId: string;
    skuId: string;
    skuCode: string;
    remainingBeforeReceipt: number;
    receivedInThisReceipt: number;
    excessDelta: number;
  }>;
  lineSnapshots?: ReceivingCompletedLineSnapshot[];
}

export interface FrozenCancelledReceivingSkuLine {
  packingListLineId: string;
  skuId: string;
  skuCode: string;
  productName: string;
  trackingType: SupplierReceivingType;
  expectedQuantity: number;
  cumulativeReceivedAtCancellation: number;
  remainingAtCancellation: number;
  excessAtCancellation: number;
  sessionQuantity: number;
  acceptedEpcCount: number;
  invalidObservationCount: number;
  pendingAcceptedEpcs: PendingAcceptedEpcCandidate[];
  pendingInvalidObservations: PendingInvalidEpcObservation[];
  unitCost: number | null;
  sessionReceiptValue: number | null;
  returnAllocationReference?: {
    returnSourceReference?: string | null;
    maxAllowedQuantity?: number;
    alreadyAllocatedAtCancellation?: number;
    remainingAllowedAtCancellation?: number;
  } | null;
}

export interface SupplierReceivingCancellationSnapshotData {
  /** Marker distinguishing complete R2.6 historical snapshots from legacy pre-R2.6 snapshots */
  schemaVersion?: 'R26_FULL_HISTORICAL_V1';
  packingListId: string;
  packingListCode: string;
  packingListType?: PackingListType;
  packingListStatusAtCancellation?: PackingListStatus;
  packingListCumulativeExpectedAtCancellation?: number;
  packingListCumulativeReceivedAtCancellation?: number;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  warehouseId?: string;
  warehouseName?: string;
  documentCreatedAt?: string;
  receivingType: SupplierReceivingType;
  packingListLinesSnapshot?: PackingListLine[];
  expectedLinesAtCancellation?: PackingListLine[];
  frozenSkuLines?: FrozenCancelledReceivingSkuLine[];
  receiptLines: SupplierReceivingLine[];
  recordedScanEvidence: ReceivingScanSessionEvidence[];
  pendingTotalUnits?: number;
  pendingTotalValue?: number | null;
  totalPendingSessionUnits?: number;
  totalPendingInvalidCount?: number;
  pendingReceiptValue?: number | null;
}

export interface SupplierReceivingDocument {
  id: string;
  documentCode: string;
  documentType: 'PACKING_LIST_RECEIPT';
  packingListId: string;
  packingListCode: string;
  warehouseId: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  receivingType: SupplierReceivingType;
  status: SupplierReceivingStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  createdById: string;
  createdByName: string;
  receiptLines: SupplierReceivingLine[];
  recordedScanEvidence: ReceivingScanSessionEvidence[];
  completionEvidence: SupplierReceivingCompletionRecord | null;
  receiptValue?: number | null;
  /** Phase 07 R2.5: Cancellation metadata & permanently frozen snapshot */
  cancelledAt?: string | null;
  cancelledById?: string | null;
  cancelledByName?: string | null;
  cancellationOperationId?: string | null;
  cancellationSnapshot?: DocumentCancellationSnapshot<SupplierReceivingCancellationSnapshotData> | null;
}

export function getPackingListStatusLabel(
  status: PackingListStatus | string
): string {
  switch (status) {
    case PackingListStatus.DRAFT:
      return 'Nháp (Web)';
    case PackingListStatus.WAITING_RECEIPT:
      return 'Chờ Nhập hàng';
    case PackingListStatus.RECEIVING:
      return 'Đang Nhập hàng';
    case PackingListStatus.CLOSED:
      return 'Đã đóng';
    case PackingListStatus.CANCELLED:
      return 'Đã hủy';
    default:
      return String(status);
  }
}

export function getSupplierReceivingStatusLabel(
  status: SupplierReceivingStatus | string
): string {
  switch (status) {
    case SupplierReceivingStatus.DRAFT:
      return 'Lưu tạm';
    case SupplierReceivingStatus.COMPLETED:
      return 'Hoàn thành';
    case SupplierReceivingStatus.CANCELLED:
      return 'Đã hủy';
    default:
      return String(status);
  }
}

export function getSupplierReceivingTypeLabel(
  type: SupplierReceivingType | string
): string {
  switch (type) {
    case SupplierReceivingType.RFID:
      return 'RFID';
    case SupplierReceivingType.NON_RFID:
      return 'Thường';
    default:
      return String(type);
  }
}

export interface PackingListFilterState {
  searchQuery: string;
  receivedDateFrom: string;
  receivedDateTo: string;
  status: 'ALL' | PackingListStatus.WAITING_RECEIPT | PackingListStatus.RECEIVING;
}

export interface SupplierReceivingFilterState {
  searchQuery: string;
  createdDateFrom: string;
  createdDateTo: string;
  receivingType: 'ALL' | SupplierReceivingType;
  status: 'ALL' | SupplierReceivingStatus;
}

export function isPackingListDocument(
  value: unknown
): value is PackingListDocument {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<PackingListDocument>;
  return (
    candidate.documentType === 'PACKING_LIST' &&
    typeof candidate.id === 'string' &&
    typeof candidate.documentCode === 'string' &&
    typeof candidate.warehouseId === 'string' &&
    Array.isArray(candidate.expectedLines)
  );
}

export function isSupplierReceivingDocument(
  value: unknown
): value is SupplierReceivingDocument {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<SupplierReceivingDocument>;
  return (
    candidate.documentType === 'PACKING_LIST_RECEIPT' &&
    typeof candidate.id === 'string' &&
    typeof candidate.documentCode === 'string' &&
    typeof candidate.packingListId === 'string' &&
    typeof candidate.warehouseId === 'string' &&
    Array.isArray(candidate.receiptLines)
  );
}
