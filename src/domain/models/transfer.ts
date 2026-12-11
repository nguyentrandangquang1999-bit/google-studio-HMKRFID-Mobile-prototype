import { ScanValidationOutcome } from '../../services/scanner/scannerContracts';
import { DocumentReference } from './types';

export enum TransferGoodsType {
  RFID = 'RFID',
  NON_RFID = 'NON_RFID',
}

export enum TransferStatus {
  DRAFT = 'DRAFT',
  IN_TRANSIT = 'IN_TRANSIT',
  COMPLETED = 'COMPLETED',
}

export enum TransferReceivingProgressStatus {
  NOT_STARTED = 'NOT_STARTED',
  IN_PROGRESS = 'IN_PROGRESS',
  SAVED = 'SAVED',
  COMPLETED = 'COMPLETED',
}

export type TransferOrigin =
  | 'USER_CREATED'
  | 'AUTO_CORRECTION'
  | 'RETURN_TRANSFER';

export type AutoCorrectionTransferKind = 'FOUND_LOST' | 'WRONG_WAREHOUSE';

export enum P1EpcValidationOutcome {
  VALID_STANDARD = 'VALID_STANDARD',
  VALID_WITH_WAREHOUSE_CORRECTION = 'VALID_WITH_WAREHOUSE_CORRECTION',
  VALID_WITH_LOST_RECOVERY = 'VALID_WITH_LOST_RECOVERY',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_OPERATIONALLY_CANCELLED = 'INVALID_OPERATIONALLY_CANCELLED',
  INVALID_RETURNED = 'INVALID_RETURNED',
  INVALID_IN_TRANSACTION = 'INVALID_IN_TRANSACTION',
  INVALID_SKU_DEACTIVATED = 'INVALID_SKU_DEACTIVATED',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_NOT_RFID = 'INVALID_NOT_RFID',
  INVALID_ALREADY_IN_TRANSIT = 'INVALID_ALREADY_IN_TRANSIT',
  INVALID_UNRESOLVED = 'INVALID_UNRESOLVED',
}

export enum P2EpcValidationOutcome {
  VALID_EXPECTED_EPC = 'VALID_EXPECTED_EPC',
  UNEXPECTED_ELIGIBLE_AUTO_FIX = 'UNEXPECTED_ELIGIBLE_AUTO_FIX',
  UNEXPECTED_ELIGIBLE_ALREADY_PRESENT = 'UNEXPECTED_ELIGIBLE_ALREADY_PRESENT',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_OPERATIONALLY_CANCELLED = 'INVALID_OPERATIONALLY_CANCELLED',
  INVALID_RETURNED = 'INVALID_RETURNED',
  INVALID_NOT_IN_TRANSFER = 'INVALID_NOT_IN_TRANSFER',
  INVALID_OTHER_TRANSFER = 'INVALID_OTHER_TRANSFER',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_ALREADY_RECEIVED = 'INVALID_ALREADY_RECEIVED',
  INVALID_INCONSISTENT_STATE = 'INVALID_INCONSISTENT_STATE',
  UNRESOLVED = 'UNRESOLVED',
}

export type P2ScanThreeWayCategory =
  | 'EXPECTED_IN_TRANSFER'
  | 'UNEXPECTED_ELIGIBLE'
  | 'INVALID';

export enum PendingCorrectionIntent {
  NONE = 'NONE',
  AUTO_FIX_WRONG_WAREHOUSE = 'AUTO_FIX_WRONG_WAREHOUSE',
  LOST_RECOVERY_TO_ACTIVE = 'LOST_RECOVERY_TO_ACTIVE',
}

export interface RecordedEpc {
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  validationOutcome: P1EpcValidationOutcome;
  sharedOutcome: ScanValidationOutcome;
  validationReason: string;
  displayBadge: string;
  observedWarehouseId: string | null;
  observedLifecycle: string | null;
  pendingCorrectionIntent: PendingCorrectionIntent;
  /** True once operational Auto-Fix has already been durably committed at `Ghi nhận` (Phase 07 R2.0) */
  autoFixCommittedAtRecord?: boolean;
  recordedAt: string;
}

export interface P2RecordedEpc {
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  validationOutcome: P2EpcValidationOutcome;
  sharedOutcome: ScanValidationOutcome;
  validationReason: string;
  observedWarehouseId: string | null;
  observedLifecycle: string | null;
  observedActiveTransferId: string | null;
  /** Explicit 3-way FRS P2 classification (APP-M2-F2-AE-08) */
  p2Classification?: P2ScanThreeWayCategory;
  /** True when unexpected eligible tag was already auto-fixed & credited at `Ghi nhận` */
  autoFixCommittedAtRecord?: boolean;
  autoFixSummary?: string | null;
  recordedAt: string;
}

export interface RfidTransferLine {
  skuId: string | null;
  skuCode: string;
  skuName: string;
  recordedEpcs: RecordedEpc[];
}

export interface NonRfidTransferLine {
  skuId: string;
  skuCode: string;
  skuName: string;
  requestedQuantity: number;
  inventorySnapshotAtCreation?: number;
  unitValueSnapshot?: number;
}

export interface NonRfidActualLine {
  skuId: string;
  skuCode: string;
  skuName: string;
  expectedQuantity: number;
  actualQuantity: number;
}

export enum TransferReceiptDiscrepancyType {
  SHORTAGE = 'SHORTAGE',
  EXCESS = 'EXCESS',
}

export interface TransferReceiptDiscrepancy {
  transferId: string;
  receiptId: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  expectedQuantity: number;
  actualQuantity: number;
  differenceQuantity: number;
  discrepancyType: TransferReceiptDiscrepancyType;
  recordedAt: string;
}

export interface TransferReceipt {
  receiptId: string;
  receiptCode: string;
  transferId: string;
  operationId?: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  goodsType: TransferGoodsType;
  progressStatus: TransferReceivingProgressStatus;
  recordedValidEpcs: P2RecordedEpc[];
  /** Unexpected eligible EPCs handled via Auto-Fix or already present in destination (Phase 07 R2.0) */
  recordedUnexpectedEligibleEpcs?: P2RecordedEpc[];
  recordedInvalidEpcs: P2RecordedEpc[];
  /** Dispatched EPC codes confirmed missing on partial RFID receipt completion -> transitioned to LOST */
  missingDispatchedEpcCodes?: string[];
  shortageConfirmed?: boolean;
  nonRfidActualLines: NonRfidActualLine[];
  discrepancies: TransferReceiptDiscrepancy[];
  updatedAt: string;
  completedAt: string | null;
  receivedById: string | null;
  receivedByName: string | null;
}

export interface DispatchedEpcHandoffItem {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  correctionApplied: PendingCorrectionIntent;
  originalObservedWarehouseId: string | null;
}

export interface DispatchedNonRfidHandoffItem {
  skuId: string;
  skuCode: string;
  skuName: string;
  dispatchedQuantity: number;
  receivedQuantity: number;
  inventorySnapshotAtDispatch: number;
}

/**
 * Canonical Cross-Module Handoff payload persisted on completed outbound TransferDocuments
 * so Phase 02B (P2 Transfer Receiving) can consume it directly without duplicate data entry.
 */
export interface TransferP2Handoff {
  transferId: string;
  documentCode: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  goodsType: TransferGoodsType;
  outboundCompletedAt: string;
  status: TransferStatus;
  dispatchedEpcs: DispatchedEpcHandoffItem[];
  dispatchedNonRfidLines: DispatchedNonRfidHandoffItem[];
  pendingReceipt: boolean;
}

/**
 * Runtime type guard for supported P1/P2 goods types (P1-F04).
 */
export function isValidTransferGoodsType(
  value: unknown
): value is TransferGoodsType {
  return (
    value === TransferGoodsType.RFID || value === TransferGoodsType.NON_RFID
  );
}

/**
 * Stable 1:1 receiving code derivation from outbound PC code (e.g. PC-0001 -> PN-0001).
 */
export function deriveReceiptCodeFromTransferCode(documentCode: string): string {
  const trimmed = documentCode.trim();
  if (/^PC-/i.test(trimmed)) {
    return `PN-${trimmed.slice(3)}`;
  }
  return `PN-${trimmed}`;
}

export function deriveStableReceiptId(transferId: string): string {
  return `RCP-${transferId}`;
}

export interface MaterialEpcChange {
  epcCode: string;
  previousOutcome: P1EpcValidationOutcome;
  currentOutcome: P1EpcValidationOutcome;
  previousCorrectionIntent: PendingCorrectionIntent;
  currentCorrectionIntent: PendingCorrectionIntent;
  previousObservedWarehouseId: string | null;
  currentObservedWarehouseId: string | null;
  previousSkuId: string | null;
  currentSkuId: string | null;
  reason: string;
}

/**
 * Extended TransferDocument contract persisted in shared `transferDocuments` collection.
 * Preserves Foundation DocumentReference compatibility (`warehouseId === sourceWarehouseId`).
 */
export interface ReturnTransferEpcProvenance {
  epcId: string;
  epcCode: string;
  skuId: string;
}

export interface TransferDocument extends DocumentReference<TransferStatus> {
  documentType: 'TRANSFER';
  /** Stable operation identity persisted atomically to guarantee dispatch idempotency (P1-F03) */
  operationId?: string;
  /** Distinguishes normal user outbound transfers, Auto-Fix transfers, and branch->KTT return transfers (Phase 07 R2.0) */
  transferOrigin?: TransferOrigin;
  autoCorrectionKind?: AutoCorrectionTransferKind | null;
  autoCorrectionReasonLabel?: string | null;
  /** Optional customer-return EPC provenance carried on RETURN_TRANSFER shipments without activating stock */
  returnTransferEpcs?: ReturnTransferEpcProvenance[];
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  goodsType: TransferGoodsType;
  status: TransferStatus;
  createdById: string;
  createdByName: string;
  outboundCompletedAt: string | null;
  receivedById: string | null;
  receivedByName: string | null;
  receivedAt: string | null;
  rfidLines: RfidTransferLine[];
  nonRfidLines: NonRfidTransferLine[];
  totalValue: number;
  dispatchReference: string | null;
  handoff: TransferP2Handoff | null;
  /** Canonical 1:1 P2 receiving record attached to this transfer (Phase 02B) */
  receipt?: TransferReceipt | null;
}

export interface TransferWorkingDraft {
  /** Stable operation identity assigned on draft initialization for unsaved idempotency (P1-F03) */
  workingOperationId: string;
  /** Null when creating a new unsaved transfer; populated when editing a persisted DRAFT */
  documentId: string | null;
  documentCode: string | null;
  transferOrigin?: TransferOrigin;
  returnTransferEpcs?: ReturnTransferEpcProvenance[];
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  goodsType: TransferGoodsType;
  status: TransferStatus;
  createdById: string;
  createdByName: string;
  createdAt: string | null;
  updatedAt: string | null;
  outboundCompletedAt: string | null;
  receivedByName: string | null;
  receivedAt: string | null;
  /** Flat unique recorded EPC list in working editor (grouped by SKU via selectors) */
  recordedEpcs: RecordedEpc[];
  /** Canonical Non-RFID lines (one per SKU) */
  nonRfidLines: NonRfidTransferLine[];
  isDirty: boolean;
}

export interface TransferListFilters {
  creatorQuery: string;
  receiverQuery: string;
  createdDate: string; // dd/mm/yyyy
  outboundCompletedDate: string; // dd/mm/yyyy
  receivedDate: string; // dd/mm/yyyy
  destinationWarehouseId: string;
  minValue: string;
  maxValue: string;
}

export const EMPTY_TRANSFER_FILTERS: TransferListFilters = {
  creatorQuery: '',
  receiverQuery: '',
  createdDate: '',
  outboundCompletedDate: '',
  receivedDate: '',
  destinationWarehouseId: '',
  minValue: '',
  maxValue: '',
};

export interface ReceivingListFilters {
  receiverQuery: string;
  senderQuery: string;
  outboundCompletedDate: string; // dd/mm/yyyy -> maps strictly to outboundCompletedAt
  receivedDate: string; // dd/mm/yyyy -> maps to receivedAt
  sourceWarehouseId: string;
  minValue: string;
  maxValue: string;
}

export const EMPTY_RECEIVING_FILTERS: ReceivingListFilters = {
  receiverQuery: '',
  senderQuery: '',
  outboundCompletedDate: '',
  receivedDate: '',
  sourceWarehouseId: '',
  minValue: '',
  maxValue: '',
};

export function isTransferDocument(doc: DocumentReference): doc is TransferDocument {
  return (
    doc.documentType === 'TRANSFER' &&
    'sourceWarehouseId' in doc &&
    'destinationWarehouseId' in doc &&
    'goodsType' in doc
  );
}
