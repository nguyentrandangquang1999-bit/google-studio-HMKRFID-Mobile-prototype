/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Domain Data Contracts & Bounded Prototype Reason Catalog (Sections VI–X, XXI, XXX)
 */

import { DocumentCancellationSnapshot } from './documentCancellation';
import { DocumentReference } from './types';

export enum EpcDisposalStatus {
  DRAFT = 'DRAFT',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum DisposalReasonCode {
  DAMAGED = 'DAMAGED',
  STOLEN = 'STOLEN',
  EXPIRED = 'EXPIRED',
  OTHER = 'OTHER',
}

export interface DisposalReasonOption {
  code: DisposalReasonCode;
  label: string;
}

/**
 * Bounded prototype reason catalog grounded in P7 02/06 Remastered Figma source.
 * Full production Reason Master Data remains an unresolved production rule.
 */
export const DISPOSAL_REASON_OPTIONS: readonly DisposalReasonOption[] = [
  { code: DisposalReasonCode.DAMAGED, label: 'Hư hỏng' },
  { code: DisposalReasonCode.STOLEN, label: 'Mất cắp' },
  { code: DisposalReasonCode.EXPIRED, label: 'Hết hạn' },
  { code: DisposalReasonCode.OTHER, label: 'Khác' },
] as const;

export enum P7EpcValidationOutcome {
  VALID_ACTIVE_CURRENT_WAREHOUSE = 'VALID_ACTIVE_CURRENT_WAREHOUSE',
  VALID_ACTIVE_OTHER_WAREHOUSE = 'VALID_ACTIVE_OTHER_WAREHOUSE',
  VALID_LOST = 'VALID_LOST',
  INVALID_FOREIGN_WAREHOUSE = 'INVALID_FOREIGN_WAREHOUSE',
  INVALID_RETURNED = 'INVALID_RETURNED',
  INVALID_IN_TRANSACTION = 'INVALID_IN_TRANSACTION',
  INVALID_DEACTIVATED_SKU = 'INVALID_DEACTIVATED_SKU',
  INVALID_UNMAPPED_SUPPLIER_TAG = 'INVALID_UNMAPPED_SUPPLIER_TAG',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_IN_TRANSIT = 'INVALID_IN_TRANSIT',
  INVALID_ACTIVE_TRANSFER = 'INVALID_ACTIVE_TRANSFER',
  INVALID_ALREADY_DISPOSED = 'INVALID_ALREADY_DISPOSED',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_UNRESOLVED = 'INVALID_UNRESOLVED',
  INVALID_UNSUPPORTED_LIFECYCLE = 'INVALID_UNSUPPORTED_LIFECYCLE',
}

/**
 * Individual scanned EPC classification displayed directly in the P7 Scanner (Sections XVI–XVII).
 */
export interface DisposalScannedEpc {
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  skuCode: string | null;
  productName: string | null;
  observedWarehouseId: string | null;
  observedWarehouseName: string | null;
  observedLocationId: string | null;
  observedLocationName: string | null;
  observedLifecycle: string | null;
  validationOutcome: P7EpcValidationOutcome;
  isValid: boolean;
  validationReason: string | null;
  capturedAt: string;
}

/**
 * Accepted unique EPC line persisted in a DRAFT disposal document (Section XXI).
 * Stores historical observation context for subsequent revalidation; never replaces EPC Master.
 */
export interface DisposalAcceptedEpcLine {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  productName: string;
  observedWarehouseId: string | null;
  observedWarehouseName: string;
  observedLocationId: string | null;
  observedLocationName: string | null;
  observedLifecycle: string;
  validationOutcome: P7EpcValidationOutcome;
  recordedAt: string;
}

/**
 * Immutable historical evidence recorded atomically on final disposal completion (Section XXI & XXX).
 */
export interface DisposalFinalEvidenceLine {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  productName: string;
  previousLifecycle: string;
  previousWarehouseId: string | null;
  previousWarehouseName: string;
  previousLocationId: string | null;
  previousLocationName: string | null;
  inventoryDeduction: number;
  resultingLifecycle: 'CANCELLED_OPERATIONAL' | 'DISPOSED';
  disposedAt: string;
}

export interface EpcDisposalCancellationSnapshotData {
  createdById: string;
  createdByName: string;
  createdAt?: string;
  reasonCode: DisposalReasonCode | null;
  customReason: string | null;
  reasonDisplay: string | null;
  acceptedEpcLines: DisposalAcceptedEpcLine[];
  totalAcceptedEpcs?: number;
}

/**
 * Canonical P7 EPC Disposal Document persisted inside SharedDomainDataset.disposalDocuments.
 */
export interface EpcDisposalDocument extends DocumentReference<EpcDisposalStatus> {
  documentType: 'EPC_DISPOSAL';
  createdById: string;
  createdByName: string;
  reasonCode: DisposalReasonCode | null;
  customReason: string | null;
  reasonDisplay: string | null;
  acceptedEpcLines: DisposalAcceptedEpcLine[];
  /** Invalid EPCs classified and excluded at Ghi nhận so the user can review why they were rejected */
  rejectedScannedEpcs?: DisposalScannedEpc[];
  completedAt: string | null;
  completedById: string | null;
  completedByName: string | null;
  finalDisposalEvidence: DisposalFinalEvidenceLine[];
  /** Operational vs accounting handoff marker (Phase 07 R2.0 — WEB-M4-F3 / RFID High level v1.5) */
  accountingWriteOffStatus?: 'ACCOUNTING_WRITE_OFF_PENDING' | 'APPROVED' | null;
  /** Idempotency token preventing duplicate draft creation on repeated Ghi nhận requests */
  recordingRequestId?: string;
  /** Phase 07 R2.5: Cancellation metadata & permanently frozen snapshot */
  cancelledAt?: string | null;
  cancelledById?: string | null;
  cancelledByName?: string | null;
  cancellationOperationId?: string | null;
  cancellationSnapshot?: DocumentCancellationSnapshot<EpcDisposalCancellationSnapshotData> | null;
}

export interface DisposalLineRevalidationItem {
  epcId: string;
  epcCode: string;
  line: DisposalAcceptedEpcLine;
  currentOutcome: P7EpcValidationOutcome;
  isStillValid: boolean;
  invalidReason: string | null;
  hasMaterialChange: boolean;
  changeDescription: string | null;
  currentWarehouseId: string | null;
  currentWarehouseName: string | null;
  currentLocationId: string | null;
  currentLocationName: string | null;
  currentLifecycle: string | null;
  expectedInventoryDeduction: number;
}

export interface ForeignWarehouseDisposalImpact {
  warehouseId: string;
  warehouseName: string;
  activeDeductionCount: number;
}

export interface DisposalDraftRevalidationSummary {
  allStillValid: boolean;
  hasBlockingInvalidLines: boolean;
  hasMaterialStateChanges: boolean;
  blockingReasons: string[];
  materialChangeWarnings: string[];
  affectedForeignWarehouses: ForeignWarehouseDisposalImpact[];
  totalActiveDeductions: number;
  totalLostZeroDeductions: number;
  items: DisposalLineRevalidationItem[];
  /** Deterministic snapshot signature of live EPC states for fresh-review verification */
  stateSignature: string;
}

export interface DisposalSkuGroup {
  skuId: string;
  skuCode: string;
  productName: string;
  lines: DisposalAcceptedEpcLine[];
  evidenceLines: DisposalFinalEvidenceLine[];
  epcCount: number;
  hasBlockingInvalid: boolean;
  hasMaterialChange: boolean;
  warningSummary: string | null;
}

export function getDisposalReasonLabel(
  reasonCode: DisposalReasonCode | null | undefined
): string | null {
  if (!reasonCode) return null;
  const option = DISPOSAL_REASON_OPTIONS.find((item) => item.code === reasonCode);
  return option ? option.label : null;
}

/**
 * Formats canonical display string for disposal reason (Sections IX & X).
 * - Standard reason: "Hư hỏng" | "Mất cắp" | "Hết hạn"
 * - OTHER with saved custom reason: "Khác — {savedCustomReason}"
 * - Incomplete / unselected reason: null
 */
export function formatDisposalReasonDisplay(
  reasonCode: DisposalReasonCode | null | undefined,
  customReason: string | null | undefined
): string | null {
  if (!reasonCode) return null;
  if (reasonCode === DisposalReasonCode.OTHER) {
    const trimmed = (customReason ?? '').trim();
    if (!trimmed) return null;
    return `Khác — ${trimmed}`;
  }
  return getDisposalReasonLabel(reasonCode);
}

export function isValidDisposalReasonSelection(
  reasonCode: DisposalReasonCode | null | undefined,
  customReason: string | null | undefined
): boolean {
  if (!reasonCode) return false;
  if (reasonCode === DisposalReasonCode.OTHER) {
    return Boolean(customReason && customReason.trim().length > 0);
  }
  return DISPOSAL_REASON_OPTIONS.some((item) => item.code === reasonCode);
}

export function isEpcDisposalDocument(
  doc: DocumentReference | null | undefined
): doc is EpcDisposalDocument {
  return Boolean(
    doc &&
      doc.documentType === 'EPC_DISPOSAL' &&
      Array.isArray((doc as EpcDisposalDocument).acceptedEpcLines)
  );
}
