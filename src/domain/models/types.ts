/**
 * Shared Domain Data Contracts — Phase 01 Master App Foundation & Phase 07 R2.0 FRS Alignment
 * Designed to be extensible across P1–P10 without freezing module-specific state machines.
 */

import type {
  AuditEvent,
  DiscrepancyEvent,
  NotificationIntent,
} from './evidence';
import type { InventoryType } from './inventoryAccounting';
import type {
  ParentProduct,
  SkuLifecycleStatus,
} from './parentProduct';
import type { ReturnAllocationConsumptionRecord } from './packingReceiving';

export enum TrackingMode {
  RFID = 'RFID',
  NON_RFID = 'NON_RFID',
}

export type WarehouseType = 'BRANCH' | 'CENTRAL';

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  /** Optional warehouse role introduced in Phase 07 R2.0 (BRANCH vs CENTRAL WH-KTT) */
  warehouseType?: WarehouseType;
  /** Explicit default receiving location per APP-M1-F4-AC-01 & WEB-M3-F2 */
  defaultReceivingLocationId?: string | null;
}

export enum LocationType {
  ROOM = 'ROOM',
  SHELF = 'SHELF',
  BIN = 'BIN',
}

export interface Location {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  /** Optional hierarchical metadata introduced non-destructively in Phase 03A (P3) */
  locationType?: LocationType;
  parentLocationId?: string | null;
  qrCode?: string;
  active?: boolean;
  /** Marks the explicit default receiving location of the warehouse (Phase 07 R2.0) */
  isDefaultReceivingLocation?: boolean;
}

export interface SKU {
  id: string;
  code: string;
  name: string;
  trackingMode: TrackingMode;
  /** Optional demo unit valuation for prototype totals and price filtering */
  unitValue?: number;
  /** Optional Parent Product linkage introduced in Phase 07 R2.0 (WEB-M3-F1) */
  parentProductId?: string | null;
  rfidRequired?: boolean;
  skuStatus?: SkuLifecycleStatus;
  unitCost?: number | null;
  weightedAverageCost?: number | null;
}

/**
 * EPC lifecycleState is intentionally typed as an extensible string contract
 * so modules (P1–P10) can introduce source-verified states without breaking foundation schema.
 */
export interface EPC {
  id: string;
  epcCode: string;
  skuId: string;
  warehouseId: string | null;
  locationId: string | null;
  lifecycleState: string;
  /** Optional outbound transfer association when EPC is dispatched (P1 -> P2 handoff) */
  activeTransferId?: string | null;
  /** Historical reference to the last completed transfer receipt (P2 receipt audit trail) */
  lastCompletedTransferId?: string | null;
  lastKnownSourceWarehouseId?: string | null;
  intendedDestinationWarehouseId?: string | null;
  /** Optional canonical supplier-tag linkage metadata established on P10 RFID receipt completion (Section XXIX) */
  sourceBatchId?: string | null;
  sourceBatchTagId?: string | null;
  firstReceivingDocumentId?: string | null;
  mappedAt?: string | null;
  mappedSkuId?: string | null;
  /** Optional customer return / operational cancellation handoff metadata (Phase 07 R2.0) */
  returnedAtWarehouseId?: string | null;
  operationalCancelledAt?: string | null;
  accountingWriteOffStatus?: 'ACCOUNTING_WRITE_OFF_PENDING' | 'APPROVED' | null;
}

export interface InventoryRecord {
  warehouseId: string;
  locationId?: string;
  skuId: string;
  quantity: number;
  /** Explicit inventory accounting bucket introduced in Phase 07 R2.0 (WEB-M6-F2) */
  inventoryType?: InventoryType;
  /** Optional reference to originating document / allocation for audit provenance */
  sourceReferenceId?: string | null;
}

export interface LocationTransferMovedEpcSnapshot {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  sourceLocationId: string | null;
  sourceLocationPath: string;
  lifecycleState: string;
}

/**
 * Durable internal operation record for P3 internal location transfers.
 * Extended additively in Phase 08 Refinement #13 (REQ-07) to power the canonical
 * Location Transfer List and Read-Only Completed Movement Detail screens.
 */
export interface LocationTransferOperationRecord {
  operationId: string;
  /** Canonical sequential human-readable code (e.g. CVT-001) */
  documentCode?: string;
  warehouseId: string;
  destinationLocationId: string;
  destinationLocationPath: string;
  /** Scope level of the selected destination (WAREHOUSE | ROOM | SHELF | BIN) */
  destinationScopeLevel?: 'WAREHOUSE' | 'ROOM' | 'SHELF' | 'BIN';
  scanMode: 'GLOBAL' | 'LOCAL';
  selectedSkuId: string | null;
  movedEpcIds: string[];
  movedEpcCodes: string[];
  movedCount: number;
  completedAt: string;
  actorId?: string;
  actorName?: string;
  /** Truthful source summary (exact single source path, "Chưa gán vị trí", or "Nhiều vị trí nguồn") */
  sourceLocationSummary?: string;
  /** Immutable per-EPC movement snapshot captured before destination location update */
  movedEpcDetails?: LocationTransferMovedEpcSnapshot[];
}

/**
 * Idempotency & audit provenance record for shared EPC Auto-Fix commits at `Ghi nhận` (Phase 07 R2.0).
 */
export interface AutoFixOperationRecord {
  autoFixId: string;
  operationScopeKey: string;
  moduleId: string;
  epcId: string;
  epcCode: string;
  skuId: string;
  autoFixKind:
    | 'FOUND_LOST_SAME_WAREHOUSE'
    | 'FOUND_LOST_OTHER_WAREHOUSE'
    | 'ACTIVE_WRONG_WAREHOUSE'
    | 'ACTIVE_WRONG_LOCATION';
  previousLifecycleState: string;
  previousWarehouseId: string | null;
  previousLocationId: string | null;
  resultingLifecycleState: string;
  resultingWarehouseId: string;
  resultingLocationId: string | null;
  autoTransferDocumentId?: string | null;
  autoTransferDocumentCode?: string | null;
  relatedDocumentId?: string | null;
  actorId: string;
  committedAt: string;
}

export interface MigrationDiagnosticEntry {
  diagnosticId: string;
  code: string;
  entityPath: string;
  message: string;
  recordedAt: string;
}

/**
 * Candidate document types. Open string intersection preserves extensibility
 * so future modules can register subtypes without breaking DocumentReference.
 */
export type DocumentTypeCandidate =
  | 'TRANSFER'
  | 'RECEIVING'
  | 'STOCKTAKE'
  | 'EPC_DISPOSAL'
  | 'EPC_BATCH'
  | 'PACKING_LIST'
  | (string & {});

/**
 * Generic status parameter avoids forcing all document types into a single
 * global lifecycle enum. Each module (P1, P2, P5, P7, P8, P10) defines its own state machine.
 */
export interface DocumentReference<TStatus extends string = string> {
  id: string;
  documentCode: string;
  documentType: DocumentTypeCandidate;
  status: TStatus;
  warehouseId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedDomainDataset {
  schemaVersion: number;
  seededAt: string;
  warehouses: Warehouse[];
  locations: Location[];
  skus: SKU[];
  epcs: EPC[];
  inventoryRecords: InventoryRecord[];
  transferDocuments: DocumentReference[];
  receivingDocuments: DocumentReference[];
  stocktakeDocuments: DocumentReference[];
  disposalDocuments: DocumentReference[];
  packingLists: DocumentReference[];
  epcBatches: DocumentReference[];
  /** Optional internal P3 idempotency records preserving duplicate-completion safety across reloads */
  locationTransferOperations?: LocationTransferOperationRecord[];
  /** Optional Phase 07 R2.0 extensions preserved additively across local storage hydration */
  parentProducts?: ParentProduct[];
  auditEvents?: AuditEvent[];
  discrepancyEvents?: DiscrepancyEvent[];
  notificationIntents?: NotificationIntent[];
  autoFixOperations?: AutoFixOperationRecord[];
  migrationDiagnostics?: MigrationDiagnosticEntry[];
  /** Optional Phase 07 R2.1 return re-tagging allocation consumption ledger */
  returnAllocationConsumptions?: ReturnAllocationConsumptionRecord[];
}

