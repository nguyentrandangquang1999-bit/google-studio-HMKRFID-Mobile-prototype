import { SharedDomainDataset } from './types';

/**
 * Audit Trail, Discrepancy Center & Notification Intent Contracts — Phase 07 R2.0
 * Authority: WEB-M6-F3 (Discrepancy Center), WEB-M7-F3 (Audit & Notifications)
 *
 * Note: Mobile prototype persists structured NotificationIntent records truthfully
 * with `SIMULATED_NOTIFICATION` or `PENDING_EXTERNAL_DELIVERY` and never claims real SMTP/push delivery.
 */

export type DiscrepancyCategory =
  | 'SHORTAGE'
  | 'EXCESS'
  | 'MISPLACED'
  | 'WRONG_WAREHOUSE'
  | 'FOUND_LOST'
  | 'STATE_CONFLICT'
  | 'IDENTITY_CONFLICT';

export type NotificationDeliveryStatus =
  | 'SIMULATED_NOTIFICATION'
  | 'PENDING_EXTERNAL_DELIVERY';

export interface AuditEvent {
  eventId?: string;
  eventType: string;
  moduleId: string;
  warehouseId: string;
  actorId: string;
  actorName: string;
  actorRole?: string;
  entityType:
    | 'EPC'
    | 'SKU_INVENTORY'
    | 'TRANSFER_DOCUMENT'
    | 'TRANSFER_RECEIPT'
    | 'RECEIVING_DOCUMENT'
    | 'PACKING_LIST'
    | 'STOCKTAKE_DOCUMENT'
    | 'STOCKTAKE'
    | 'DISPOSAL_DOCUMENT'
    | 'EPC_BATCH'
    | 'LOCATION_TRANSFER'
    | 'LOCATION_TRANSFER_OPERATION';
  entityId: string;
  documentCode?: string | null;
  epcCode?: string | null;
  skuId?: string | null;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  summary: string;
  occurredAt: string;
}

export interface DiscrepancyEvent {
  discrepancyId: string;
  category: DiscrepancyCategory;
  moduleId: string;
  warehouseId: string;
  relatedWarehouseId?: string | null;
  documentId?: string | null;
  documentCode?: string | null;
  epcCode?: string | null;
  skuId?: string | null;
  expectedValue?: string | number | null;
  observedValue?: string | number | null;
  deltaQuantity?: number | null;
  resolutionStatus: 'OPEN' | 'AUTO_RESOLVED' | 'PENDING_APPROVAL' | 'CLOSED';
  summary: string;
  actorId: string;
  occurredAt: string;
}

export interface NotificationIntent {
  notificationId: string;
  channel: 'IN_APP_ALERT' | 'EMAIL_INTENT' | 'SUPERVISOR_QUEUE';
  recipientRole:
    | 'WAREHOUSE_MANAGER'
    | 'SOURCE_WAREHOUSE_MANAGER'
    | 'DESTINATION_WAREHOUSE_MANAGER'
    | 'BATCH_ADMIN'
    | 'INVENTORY_ACCOUNTING'
    | 'APPROVER'
    | 'SUPER_ADMIN';
  targetWarehouseId?: string | null;
  moduleId: string;
  triggerType:
    | 'AUTO_FIX_FOUND_LOST'
    | 'AUTO_FIX_WRONG_WAREHOUSE'
    | 'TRANSFER_SHORTAGE'
    | 'TRANSFER_EXCESS'
    | 'TRANSFER_RECEIPT_DISCREPANCY'
    | 'RECEIVING_EXCESS'
    | 'STOCKTAKE_SUBMITTED_FOR_APPROVAL'
    | 'DISPOSAL_COMPLETED_ACCOUNTING_HANDOFF'
    | 'BATCH_REOPENED';
  relatedDocumentId?: string | null;
  relatedDocumentCode?: string | null;
  relatedEpcCode?: string | null;
  title: string;
  message: string;
  deliveryStatus: NotificationDeliveryStatus;
  createdAt: string;
}

export function appendAuditEvent(
  dataset: SharedDomainDataset,
  event: AuditEvent
): void {
  if (!Array.isArray(dataset.auditEvents)) {
    dataset.auditEvents = [];
  }
  const eventId =
    event.eventId ??
    `AUD-${event.moduleId}-${event.entityId}-${dataset.auditEvents.length + 1}`;
  dataset.auditEvents.push({ ...event, eventId });
}

export function appendDiscrepancyEvent(
  dataset: SharedDomainDataset,
  discrepancy: DiscrepancyEvent
): void {
  if (!Array.isArray(dataset.discrepancyEvents)) {
    dataset.discrepancyEvents = [];
  }
  dataset.discrepancyEvents.push({ ...discrepancy });
}

export function appendNotificationIntent(
  dataset: SharedDomainDataset,
  intent: NotificationIntent
): void {
  if (!Array.isArray(dataset.notificationIntents)) {
    dataset.notificationIntents = [];
  }
  dataset.notificationIntents.push({ ...intent });
}
