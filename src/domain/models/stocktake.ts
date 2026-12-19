import { DocumentCancellationSnapshot } from './documentCancellation';
import { DocumentReference } from './types';

/**
 * Phase 04 — P5: M2-F3 Kiểm kê RFID Domain Models
 * Strictly follows conservative prototype policy:
 * STOCKTAKE_OBSERVATION_ONLY_WITH_CORRECTION_INTENTS.
 */

export enum StocktakeStatus {
  DRAFT = 'DRAFT',
  SUBMITTED_FOR_APPROVAL = 'SUBMITTED_FOR_APPROVAL',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export function isStocktakeFinalized(
  status: StocktakeStatus | string | null | undefined
): boolean {
  return (
    status === StocktakeStatus.SUBMITTED_FOR_APPROVAL ||
    status === StocktakeStatus.COMPLETED
  );
}

export function isStocktakeReadOnly(
  status: StocktakeStatus | string | null | undefined
): boolean {
  return isStocktakeFinalized(status) || status === StocktakeStatus.CANCELLED;
}

export enum StocktakeLocationProgressStatus {
  NOT_SCANNED = 'NOT_SCANNED',
  CONFIRMED = 'CONFIRMED',
}

export enum StocktakeEpcValidationOutcome {
  VALID_EXPECTED = 'VALID_EXPECTED',
  VALID_EXCESS_WRONG_LOCATION = 'VALID_EXCESS_WRONG_LOCATION',
  VALID_EXCESS_WRONG_WAREHOUSE = 'VALID_EXCESS_WRONG_WAREHOUSE',
  VALID_EXCESS_UNASSIGNED_LOCATION = 'VALID_EXCESS_UNASSIGNED_LOCATION',
  VALID_FOUND_LOST_CANDIDATE = 'VALID_FOUND_LOST_CANDIDATE',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_IN_TRANSIT = 'INVALID_IN_TRANSIT',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_UNRESOLVED = 'INVALID_UNRESOLVED',
}

export enum StocktakeCorrectionIntentType {
  POTENTIAL_LOCATION_CORRECTION = 'POTENTIAL_LOCATION_CORRECTION',
  POTENTIAL_HIDDEN_TRANSFER = 'POTENTIAL_HIDDEN_TRANSFER',
  POTENTIAL_LOCATION_ASSIGNMENT = 'POTENTIAL_LOCATION_ASSIGNMENT',
  POTENTIAL_LOST_RECOVERY = 'POTENTIAL_LOST_RECOVERY',
  POTENTIAL_MARK_LOST = 'POTENTIAL_MARK_LOST',
  STALE_SNAPSHOT_REVIEW = 'STALE_SNAPSHOT_REVIEW',
  CROSS_LOCATION_CONFLICT_REVIEW = 'CROSS_LOCATION_CONFLICT_REVIEW',
}

export enum StocktakeCorrectionIntentDisposition {
  PENDING_BUSINESS_AUTHORITY = 'PENDING_BUSINESS_AUTHORITY',
}

export type StocktakeListStatusTab = 'ALL' | 'DRAFT' | 'CONFIRMED' | 'CANCELLED';

export type StocktakeResultTabKey = 'UNSCANNED' | 'VALID' | 'INVALID';

export type StocktakeScopeLevel = 'WAREHOUSE' | 'ROOM' | 'SHELF' | 'BIN';

export const WAREHOUSE_SCOPE_LOCATION_PREFIX = 'WH_SCOPE:';

export function buildWarehouseScopeLocationId(warehouseId: string): string {
  return `${WAREHOUSE_SCOPE_LOCATION_PREFIX}${warehouseId}`;
}

export function isWarehouseScopeLocationId(
  locationId: string | null | undefined
): boolean {
  return Boolean(
    locationId && locationId.startsWith(WAREHOUSE_SCOPE_LOCATION_PREFIX)
  );
}

export function extractWarehouseIdFromScopeLocationId(
  locationId: string | null | undefined
): string | null {
  if (!locationId || !isWarehouseScopeLocationId(locationId)) return null;
  const extracted = locationId.slice(WAREHOUSE_SCOPE_LOCATION_PREFIX.length).trim();
  return extracted || null;
}

export type StocktakeSummaryTabKey = 'MATCHED' | 'SHORTAGE' | 'EXCESS';

export type StocktakeSkuDiscrepancyKind =
  | 'MATCHED'
  | 'SHORTAGE'
  | 'EXCESS'
  | 'MIXED_DISCREPANCY'
  | 'UNSCANNED'
  | 'INVALID';

export interface ExpectedSnapshotEpc {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  productName: string;
  warehouseIdAtSnapshot: string;
  locationIdAtSnapshot: string;
  lifecycleStateAtSnapshot: string;
}

export interface ExpectedSkuGroupSnapshot {
  skuId: string;
  skuCode: string;
  productName: string;
  expectedEpcIds: string[];
  expectedCount: number;
}

export interface SnapshotIntegrityIssue {
  locationId: string;
  skuId: string;
  skuCode: string;
  expectedEpcCount: number;
  aggregateInventoryQuantity: number;
  message: string;
}

export interface ObservedStocktakeEpc {
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  skuCode: string | null;
  productName: string | null;
  outcome: StocktakeEpcValidationOutcome;
  isValid: boolean;
  reason: string | null;
  sourceWarehouseIdAtObservation: string | null;
  sourceLocationIdAtObservation: string | null;
  lifecycleStateAtObservation: string | null;
  /** P5-F02: Whether this EPC identity was part of the immutable expected location snapshot */
  matchesExpectedSnapshot?: boolean;
  /** P5-F01/P5-F02: True when current master warehouse/location/lifecycle drifted from expected/observed context */
  currentStateInconsistent?: boolean;
  /** P5-F01/P5-F02: Concise business explanation of current-state inconsistency */
  currentStateWarning?: string | null;
  /** Phase 07 R2.0: Operational Auto-Fix kind applied durably at Ghi nhận for this location */
  autoFixAppliedKind?: string | null;
}

export interface StocktakeCorrectionIntent {
  id: string;
  stocktakeId: string;
  stocktakeLocationId: string;
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  intentType: StocktakeCorrectionIntentType;
  disposition: StocktakeCorrectionIntentDisposition;
  summaryText: string;
  snapshotContext: {
    warehouseId: string | null;
    locationId: string | null;
    lifecycleState: string | null;
  };
  observedContext: {
    locationId: string | null;
    locationPath: string | null;
  };
  currentDomainContext: {
    warehouseId: string | null;
    locationId: string | null;
    lifecycleState: string | null;
  };
  linkedLocationIds?: string[];
}

export interface StocktakeSkuAnalysisGroup {
  skuKey: string;
  skuId: string | null;
  skuCode: string;
  productName: string;
  primaryTab: StocktakeResultTabKey;
  discrepancyKind: StocktakeSkuDiscrepancyKind;
  expectedEpcs: ExpectedSnapshotEpc[];
  validObservedEpcs: ObservedStocktakeEpc[];
  invalidObservedEpcs: ObservedStocktakeEpc[];
  matchedEpcIds: string[];
  missingEpcIds: string[];
  unobservedExpectedEpcIds: string[];
  excessEpcIds: string[];
  foreignWarehouseExcessCount: number;
  wrongLocationExcessCount: number;
  unassignedLocationExcessCount: number;
  foundLostExcessCount: number;
  pendingMarkLostCount: number;
  staleStateMissingCount: number;
  /** P5-F02: Count of snapshot-matched EPCs whose current master warehouse/location/lifecycle drifted */
  staleStateMatchedCount?: number;
  /** P5-F01B: Count of accepted excess EPCs whose warehouse/location/lifecycle changed after observation */
  staleStateExcessCount?: number;
}

export interface StocktakeLocationAnalysis {
  locationId: string;
  locationPathSnapshot: string;
  analyzedAt: string;
  isZeroCaptureConfirmed: boolean;
  /** P5-F03: True when rawObservedEpcCodes became empty only after removing invalid EPC(s) */
  hadInvalidOnlyRemoval?: boolean;
  /** P5-F03: True only after user explicitly confirms empty result following invalid-only removal */
  emptyAfterInvalidRemovalConfirmed?: boolean;
  /** P5-F01: Blocking accepted-observation inconsistencies detected against current domain state */
  blockingInconsistencies?: string[];
  /** P5-F01B: Post-observation state changes requiring explicit review or rescan before confirmation/completion */
  postObservationReviewWarnings?: string[];
  rawObservedEpcCodes: string[];
  observedEpcs: ObservedStocktakeEpc[];
  acceptedEpcIds: string[];
  invalidEpcCodes: string[];
  matchedEpcIds: string[];
  missingEpcIds: string[];
  excessEpcIds: string[];
  skuGroups: StocktakeSkuAnalysisGroup[];
  correctionIntents: StocktakeCorrectionIntent[];
  staleWarnings: string[];
}

export interface StocktakeLocationEntry {
  locationId: string;
  binName: string;
  parentLocationPath: string;
  locationPathSnapshot: string;
  /** Phase 08 Refinement #12: Flexible stocktake scope level (defaults to 'BIN' for legacy entries) */
  scopeLevel?: StocktakeScopeLevel;
  /** Phase 08 Refinement #12: Canonical warehouse ID owning this scope */
  scopeWarehouseId?: string;
  /** Phase 08 Refinement #12: Canonical active descendant leaf location IDs captured at snapshot creation */
  scopeLocationIds?: string[];
  expectedEpcs: ExpectedSnapshotEpc[];
  expectedSkuGroups: ExpectedSkuGroupSnapshot[];
  snapshotIntegrityIssues: SnapshotIntegrityIssue[];
  progressStatus: StocktakeLocationProgressStatus;
  confirmedResult: StocktakeLocationAnalysis | null;
  confirmedAt: string | null;
  /** Auto-persisted scan analysis immediately upon Ghi nhận before explicit Xác nhận vị trí */
  draftWorkingResult?: StocktakeLocationAnalysis | null;
  draftRecordedAt?: string | null;
}

export interface CrossLocationConflict {
  epcId: string;
  epcCode: string;
  skuId: string | null;
  skuCode: string | null;
  observedLocationIds: string[];
  observedLocationPaths: string[];
  message: string;
}

export interface StocktakeLocationSummaryBreakdown {
  locationId: string;
  binName: string;
  parentLocationPath: string;
  locationPathSnapshot: string;
  scopeLevel?: StocktakeScopeLevel;
  matchedGroups: StocktakeSkuAnalysisGroup[];
  discrepancyGroups: StocktakeSkuAnalysisGroup[];
  /** Phase 08 Refinement #12: Canonical exact-EPC-set shortage SKU groups (missing > 0) */
  shortageGroups?: StocktakeSkuAnalysisGroup[];
  /** Phase 08 Refinement #12: Canonical exact-EPC-set excess SKU groups (excess > 0) */
  excessGroups?: StocktakeSkuAnalysisGroup[];
}

export interface StocktakeDocumentSummary {
  matchedEpcCount: number;
  missingObservationCount: number;
  excessObservationCount: number;
  uniqueDiscrepantEpcCount: number;
  matchedSkuCount: number;
  shortageSkuCount: number;
  excessSkuCount: number;
  /** Phase 08 Refinement #12: Unique canonical discrepant SKU count = |ShortageSkus ∪ ExcessSkus| */
  uniqueDiscrepantSkuCount?: number;
  /** Phase 08 Refinement #12: Total frozen expected EPCs across selected scope(s) */
  totalExpectedEpcCount?: number;
  /** Phase 08 Refinement #12: Total unique valid recorded EPCs across selected scope(s) */
  totalRecordedValidEpcCount?: number;
  totalLocations: number;
  confirmedLocations: number;
  crossLocationConflicts: CrossLocationConflict[];
  reconciledCorrectionIntents: StocktakeCorrectionIntent[];
  locationBreakdowns: StocktakeLocationSummaryBreakdown[];
}

export interface StocktakeCancellationSnapshotData {
  snapshotCapturedAt: string;
  selectedLocations: StocktakeLocationEntry[];
  correctionIntents: StocktakeCorrectionIntent[];
  summaryAtCancellation?: StocktakeDocumentSummary | null;
  totalLocations?: number;
  confirmedLocations?: number;
  totalExpectedEpcs?: number;
  totalObservedValidEpcs?: number;
  totalObservedInvalidEpcs?: number;
}

export interface StocktakeDocument extends DocumentReference<StocktakeStatus> {
  documentType: 'STOCKTAKE';
  snapshotCapturedAt: string;
  selectedLocations: StocktakeLocationEntry[];
  completedAt: string | null;
  finalSummary: StocktakeDocumentSummary | null;
  correctionIntents: StocktakeCorrectionIntent[];
  /** Optional idempotency token preventing duplicate document creation on repeated clicks */
  creationRequestId?: string;
  /** Phase 07 R2.5: Cancellation metadata & permanently frozen snapshot */
  cancelledAt?: string | null;
  cancelledById?: string | null;
  cancelledByName?: string | null;
  cancellationOperationId?: string | null;
  cancellationSnapshot?: DocumentCancellationSnapshot<StocktakeCancellationSnapshotData> | null;
}

export interface StocktakeFilterCriteria {
  createdFrom: string;
  createdTo: string;
  status: '' | StocktakeStatus;
  locationId: string;
}

export const EMPTY_STOCKTAKE_FILTERS: StocktakeFilterCriteria = {
  createdFrom: '',
  createdTo: '',
  status: '',
  locationId: '',
};

export function isStocktakeDocument(
  doc: DocumentReference | null | undefined
): doc is StocktakeDocument {
  return Boolean(
    doc &&
      doc.documentType === 'STOCKTAKE' &&
      Array.isArray((doc as StocktakeDocument).selectedLocations)
  );
}
