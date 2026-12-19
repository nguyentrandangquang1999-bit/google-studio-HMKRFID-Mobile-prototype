/**
 * Phase 08 — Refinement #15: Read-Only EPC History Traceability Projection Service
 *
 * Projects current EPC state and chronological activity timeline strictly from canonical
 * `SharedDomainDataset` sources without mutating any repository or localStorage state:
 * - Canonical EPC Identity: `dataset.epcs` (primary operational authority) + unmapped
 *   `dataset.epcBatches[].expectedEpcMemberships` (supplier tag provisioning lifecycle).
 * - Committed Historical Sources ONLY (excludes drafts, cancelled attempts, and raw unconfirmed scans):
 *   1. P8 / P9 Supplier EPC Batch (`epcBatches`) — tag creation, receipt confirmation,
 *      receipt revocation, partial batch completion cancellation.
 *   2. P10 Supplier Receiving (`receivingDocuments` with `COMPLETED`) — receipt & SKU mapping.
 *   3. P3 Internal Location Transfer (`locationTransferOperations`) — location movements.
 *   4. Shared Operational Auto-Fix (`autoFixOperations`) — lost recovery / warehouse / location auto-fix.
 *   5. P1 Outbound Transfer (`transferDocuments` with `IN_TRANSIT` or `COMPLETED`) — outbound dispatch.
 *   6. P2 Inbound Transfer Receiving (`transferDocuments` with `receipt.progressStatus === COMPLETED`) —
 *      inbound receipt or confirmed missing-in-transit transition.
 *   7. P5 Stocktake (`stocktakeDocuments` with finalized `SUBMITTED_FOR_APPROVAL` / `COMPLETED`) —
 *      confirmed physical stocktake observation at location.
 *   8. P7 EPC Disposal (`disposalDocuments` with `COMPLETED`) — operational disposal/cancellation.
 *   9. Direct EPC `auditEvents` enrichment & fallback deduplicated against committed documents.
 */

import {
  BatchTagReceiptState,
  EpcBatchDocument,
  getBatchTagReceiptStateLabel,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import {
  EpcDisposalStatus,
  isEpcDisposalDocument,
} from '../../../domain/models/epcDisposal';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import { AuditEvent } from '../../../domain/models/evidence';
import {
  isSupplierReceivingDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
import {
  ActorRole,
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
  resolveRegisteredDemoActor,
} from '../../../domain/models/permissions';
import {
  isStocktakeDocument,
  isStocktakeFinalized,
  StocktakeLocationProgressStatus,
} from '../../../domain/models/stocktake';
import {
  isTransferDocument,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  EPC,
  Location,
  LocationType,
  SharedDomainDataset,
  SKU,
  Warehouse,
} from '../../../domain/models/types';
import { resolveLeafLocationHierarchy } from '../../location-transfer/services/locationHierarchyService';
import {
  EpcDetailLookupResult,
  EpcStatusBadgeTone,
  EpcTimelineEvent,
  EpcTimelineSourceBadgeType,
  EpcTraceabilityListQueryResult,
  TraceableEpcSummary,
} from '../models/epcTraceabilityTypes';

export const TRACEABILITY_NO_TIMESTAMP_CARD_LABEL =
  'Chưa ghi nhận thời gian hoạt động';
export const TRACEABILITY_NO_TIMESTAMP_EVENT_LABEL = 'Chưa rõ thời gian';

/**
 * Normalizes an EPC code or lookup query for case-insensitive canonical identity comparison
 * while never altering the stored canonical code string on entities.
 */
export function normalizeCanonicalEpcCode(
  raw: string | null | undefined
): string {
  return (raw ?? '').trim().toUpperCase();
}

/**
 * Formats an authoritative ISO timestamp into `dd/MM/yyyy HH:mm` (HMK Vietnamese tabular standard).
 * Returns null if missing or invalid — NEVER fabricates `new Date()`.
 */
export function formatAuthoritativeTimestampVi(
  iso: string | null | undefined
): string | null {
  if (!iso || typeof iso !== 'string' || !iso.trim()) {
    return null;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  const hours = String(parsed.getHours()).padStart(2, '0');
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

function parseTimestampEpoch(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string' || !iso.trim()) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function resolveWarehouseName(
  warehouseById: ReadonlyMap<string, Warehouse>,
  warehouseId: string | null | undefined
): string | null {
  if (!warehouseId) return null;
  return warehouseById.get(warehouseId)?.name ?? warehouseId;
}

/**
 * Resolves a location within a warehouse into:
 * - `shortLabel`: compact leaf/node display for List View cards (e.g. `Ô 1.1`, `Kệ 1`, `Khu vực A-01`)
 * - `hierarchicalWithinWarehouse`: full path within the warehouse for Detail View (`Phòng 1 > Kệ 1 > Ô 1.1`
 *   or `Phòng 1 > Kệ 1` or `Khu vực A-01`), without inventing non-existent levels.
 */
function resolveLocationLabels(
  dataset: SharedDomainDataset,
  locationById: ReadonlyMap<string, Location>,
  locationId: string | null | undefined
): {
  shortLabel: string | null;
  hierarchicalWithinWarehouse: string | null;
} {
  if (!locationId) {
    return { shortLabel: null, hierarchicalWithinWarehouse: null };
  }

  const leafHierarchy = resolveLeafLocationHierarchy(dataset, locationId);
  if (leafHierarchy) {
    return {
      shortLabel: leafHierarchy.binName,
      hierarchicalWithinWarehouse: `${leafHierarchy.roomName} > ${leafHierarchy.shelfName} > ${leafHierarchy.binName}`,
    };
  }

  const loc = locationById.get(locationId);
  if (!loc) {
    return {
      shortLabel: locationId,
      hierarchicalWithinWarehouse: locationId,
    };
  }

  if (loc.locationType === LocationType.SHELF && loc.parentLocationId) {
    const parentRoom = locationById.get(loc.parentLocationId);
    if (parentRoom && parentRoom.locationType === LocationType.ROOM) {
      return {
        shortLabel: loc.name,
        hierarchicalWithinWarehouse: `${parentRoom.name} > ${loc.name}`,
      };
    }
  }

  return {
    shortLabel: loc.name,
    hierarchicalWithinWarehouse: loc.name,
  };
}

function mapProductLifecycleBadge(lifecycleState: string): {
  label: string;
  tone: EpcStatusBadgeTone;
} {
  switch (lifecycleState) {
    case ProductEpcLifecycleState.ACTIVE:
      return { label: 'Active', tone: 'GREEN' };
    case ProductEpcLifecycleState.SOLD:
      return { label: 'Đã bán', tone: 'BLUE' };
    case ProductEpcLifecycleState.IN_TRANSIT:
      return { label: 'Đang vận chuyển', tone: 'AMBER' };
    case ProductEpcLifecycleState.LOST:
      return { label: 'Thất lạc', tone: 'RED' };
    case ProductEpcLifecycleState.RETURNED:
      return { label: 'Hàng trả', tone: 'PURPLE' };
    case ProductEpcLifecycleState.CANCELLED_OPERATIONAL:
    case ProductEpcLifecycleState.DISPOSED:
      return { label: 'Hủy tác nghiệp', tone: 'RED' };
    case ProductEpcLifecycleState.IN_TRANSACTION:
      return { label: 'Đang giao dịch', tone: 'AMBER' };
    default:
      return {
        label: lifecycleState || 'Không xác định',
        tone: 'NEUTRAL',
      };
  }
}

function mapBatchTagReceiptBadge(receiptState: BatchTagReceiptState): {
  label: string;
  tone: EpcStatusBadgeTone;
} {
  const label = getBatchTagReceiptStateLabel(receiptState);
  switch (receiptState) {
    case BatchTagReceiptState.RECEIPT_CONFIRMED:
      return { label, tone: 'BLUE' };
    case BatchTagReceiptState.CREATED:
      return { label, tone: 'NEUTRAL' };
    case BatchTagReceiptState.LOST:
    case BatchTagReceiptState.CANCELLED_BY_BATCH:
    case BatchTagReceiptState.CANCELLED_OPERATIONAL:
      return { label, tone: 'RED' };
    default:
      return { label, tone: 'NEUTRAL' };
  }
}

function resolveActorDisplayName(
  actorId: string | null | undefined,
  explicitName?: string | null
): string | null {
  const trimmedExplicit = (explicitName ?? '').trim();
  if (trimmedExplicit) {
    return trimmedExplicit;
  }
  const registered = resolveRegisteredDemoActor(actorId);
  if (registered) {
    return registered.actorName;
  }
  const trimmedId = (actorId ?? '').trim();
  return trimmedId || null;
}

interface BatchMembershipMatch {
  batch: EpcBatchDocument;
  membershipIndex: number;
}

interface TraceabilityIndexContext {
  dataset: SharedDomainDataset;
  warehouseById: Map<string, Warehouse>;
  locationById: Map<string, Location>;
  skuById: Map<string, SKU>;
  productEpcByNormalizedCode: Map<string, EPC>;
  batchMatchesByNormalizedCode: Map<string, BatchMembershipMatch[]>;
  auditEventsByEntityId: Map<string, AuditEvent[]>;
  auditEventsByNormalizedEpcCode: Map<string, AuditEvent[]>;
}

function buildTraceabilityIndexContext(
  dataset: SharedDomainDataset
): TraceabilityIndexContext {
  const warehouseById = new Map<string, Warehouse>();
  for (const wh of dataset.warehouses ?? []) {
    warehouseById.set(wh.id, wh);
  }

  const locationById = new Map<string, Location>();
  for (const loc of dataset.locations ?? []) {
    locationById.set(loc.id, loc);
  }

  const skuById = new Map<string, SKU>();
  for (const sku of dataset.skus ?? []) {
    skuById.set(sku.id, sku);
  }

  const productEpcByNormalizedCode = new Map<string, EPC>();
  for (const epc of dataset.epcs ?? []) {
    const norm = normalizeCanonicalEpcCode(epc.epcCode);
    if (norm && !productEpcByNormalizedCode.has(norm)) {
      productEpcByNormalizedCode.set(norm, epc);
    }
  }

  const batchMatchesByNormalizedCode = new Map<string, BatchMembershipMatch[]>();
  for (const rawDoc of dataset.epcBatches ?? []) {
    if (!isEpcBatchDocument(rawDoc)) continue;
    rawDoc.expectedEpcMemberships.forEach((m, idx) => {
      const norm = normalizeCanonicalEpcCode(m.canonicalEpcCode);
      if (!norm) return;
      const list = batchMatchesByNormalizedCode.get(norm) ?? [];
      list.push({ batch: rawDoc, membershipIndex: idx });
      batchMatchesByNormalizedCode.set(norm, list);
    });
  }

  const auditEventsByEntityId = new Map<string, AuditEvent[]>();
  const auditEventsByNormalizedEpcCode = new Map<string, AuditEvent[]>();
  for (const ev of dataset.auditEvents ?? []) {
    if (ev.entityId) {
      const list = auditEventsByEntityId.get(ev.entityId) ?? [];
      list.push(ev);
      auditEventsByEntityId.set(ev.entityId, list);
    }
    if (ev.epcCode) {
      const norm = normalizeCanonicalEpcCode(ev.epcCode);
      if (norm) {
        const list = auditEventsByNormalizedEpcCode.get(norm) ?? [];
        list.push(ev);
        auditEventsByNormalizedEpcCode.set(norm, list);
      }
    }
  }

  return {
    dataset,
    warehouseById,
    locationById,
    skuById,
    productEpcByNormalizedCode,
    batchMatchesByNormalizedCode,
    auditEventsByEntityId,
    auditEventsByNormalizedEpcCode,
  };
}

function findEntityAuditActor(
  ctx: TraceabilityIndexContext,
  entityId: string,
  predicate?: (ev: AuditEvent) => boolean
): string | null {
  const candidates = ctx.auditEventsByEntityId.get(entityId) ?? [];
  for (const ev of candidates) {
    if (!predicate || predicate(ev)) {
      const resolved = resolveActorDisplayName(ev.actorId, ev.actorName);
      if (resolved) return resolved;
    }
  }
  return null;
}

function makeTimelineEvent(params: {
  eventId: string;
  occurredAt: string | null | undefined;
  sequenceOrder: number;
  actionName: string;
  locationContext: string;
  actorDisplay: string | null;
  sourceBadgeLabel: EpcTimelineSourceBadgeType;
  documentCode?: string | null;
}): EpcTimelineEvent {
  const validIso =
    params.occurredAt && parseTimestampEpoch(params.occurredAt) !== null
      ? params.occurredAt
      : null;
  const formatted = formatAuthoritativeTimestampVi(validIso);
  const epoch = parseTimestampEpoch(validIso);

  return {
    eventId: params.eventId,
    occurredAt: validIso,
    timestampDisplay: formatted ?? TRACEABILITY_NO_TIMESTAMP_EVENT_LABEL,
    sortEpochMs: epoch ?? Number.MAX_SAFE_INTEGER,
    sequenceOrder: params.sequenceOrder,
    actionName: params.actionName,
    locationContext: params.locationContext,
    actorDisplay: params.actorDisplay,
    sourceBadgeLabel: params.sourceBadgeLabel,
    documentCode: params.documentCode ?? null,
  };
}

/**
 * Projects all authoritative committed historical events for a canonical EPC code
 * in chronological order (Oldest -> Newer -> Latest).
 *
 * Guarantees:
 * - Never fabricates events when history is empty.
 * - Never projects uncommitted drafts, cancelled attempts, or raw unrecorded scan buffers.
 * - Preserves historical event location & actor rather than overwriting with current EPC state.
 */
export function projectEpcActivityTimeline(
  dataset: SharedDomainDataset,
  rawEpcCode: string
): EpcTimelineEvent[] {
  const ctx = buildTraceabilityIndexContext(dataset);
  return projectEpcActivityTimelineWithContext(
    ctx,
    normalizeCanonicalEpcCode(rawEpcCode)
  );
}

function projectEpcActivityTimelineWithContext(
  ctx: TraceabilityIndexContext,
  normalizedCode: string
): EpcTimelineEvent[] {
  if (!normalizedCode) return [];

  const events: EpcTimelineEvent[] = [];
  const coveredDocumentKeys = new Set<string>();
  const productEpc =
    ctx.productEpcByNormalizedCode.get(normalizedCode) ?? null;
  const batchMatches =
    ctx.batchMatchesByNormalizedCode.get(normalizedCode) ?? [];

  // 1. P8 / P9 — Supplier EPC Batch Lifecycle Events
  for (const { batch, membershipIndex } of batchMatches) {
    const membership = batch.expectedEpcMemberships[membershipIndex];
    if (!membership) continue;
    const batchWhName =
      resolveWarehouseName(ctx.warehouseById, batch.warehouseId) ??
      batch.warehouseId;

    // 1a. Tag Creation inside Web-provisioned EPC Batch
    if (membership.createdAt && parseTimestampEpoch(membership.createdAt) !== null) {
      coveredDocumentKeys.add(`P8_CREATE::${batch.id}`);
      events.push(
        makeTimelineEvent({
          eventId: `EVT-P8-CREATE-${batch.id}-${membership.tagId}`,
          occurredAt: membership.createdAt,
          sequenceOrder: 10,
          actionName: 'Tạo',
          locationContext: batch.supplierName
            ? `${batchWhName} · NCC ${batch.supplierName}`
            : batchWhName,
          actorDisplay: findEntityAuditActor(
            ctx,
            batch.id,
            (ev) =>
              ev.eventType.includes('CREATE') || ev.eventType.includes('SEED')
          ),
          sourceBadgeLabel: 'EPC BATCH',
          documentCode: batch.documentCode,
        })
      );
    }

    // 1b. Recorded Valid Receipt Confirmations
    const tagValidResults = (batch.recordedValidResults ?? []).filter(
      (r) =>
        normalizeCanonicalEpcCode(r.canonicalEpcCode) === normalizedCode ||
        r.tagId === membership.tagId
    );

    if (tagValidResults.length > 0) {
      for (const rec of tagValidResults) {
        coveredDocumentKeys.add(`P8_CONFIRM::${batch.id}`);
        const actionName =
          rec.previousReceiptState === BatchTagReceiptState.CANCELLED_BY_BATCH
            ? 'Khôi phục & Xác nhận nhận'
            : rec.previousReceiptState === BatchTagReceiptState.LOST
              ? 'Tìm thấy & Xác nhận nhận'
              : 'Xác nhận nhận';

        events.push(
          makeTimelineEvent({
            eventId: `EVT-P8-CONFIRM-${batch.id}-${rec.recordId}`,
            occurredAt: rec.recordedAt,
            sequenceOrder: 20,
            actionName,
            locationContext: batchWhName,
            actorDisplay: findEntityAuditActor(
              ctx,
              batch.id,
              (ev) =>
                ev.eventType.includes('RECONCILE') ||
                ev.eventType.includes('RECORD') ||
                ev.eventType.includes('CONFIRM')
            ),
            sourceBadgeLabel: 'EPC BATCH',
            documentCode: batch.documentCode,
          })
        );
      }
    } else if (
      membership.confirmedAt &&
      parseTimestampEpoch(membership.confirmedAt) !== null
    ) {
      // Authoritative confirmedAt recorded directly on membership (e.g., pre-confirmed batch fixture)
      coveredDocumentKeys.add(`P8_CONFIRM::${batch.id}`);
      events.push(
        makeTimelineEvent({
          eventId: `EVT-P8-MEM-CONFIRM-${batch.id}-${membership.tagId}`,
          occurredAt: membership.confirmedAt,
          sequenceOrder: 20,
          actionName: 'Xác nhận nhận',
          locationContext: batchWhName,
          actorDisplay: findEntityAuditActor(ctx, batch.id),
          sourceBadgeLabel: 'EPC BATCH',
          documentCode: batch.documentCode,
        })
      );
    }

    // 1c. Receipt Revocations (Phase 07 R2.5 Bounded Revocation Evidence)
    for (const rev of batch.receiptRevocationHistory ?? []) {
      const matchedRevItem = rev.items.find(
        (item) =>
          normalizeCanonicalEpcCode(item.canonicalEpcCode) === normalizedCode ||
          item.tagId === membership.tagId
      );
      if (!matchedRevItem) continue;
      coveredDocumentKeys.add(`P8_REVOKE::${batch.id}`);
      events.push(
        makeTimelineEvent({
          eventId: `EVT-P8-REVOKE-${batch.id}-${rev.revocationId}-${membership.tagId}`,
          occurredAt: rev.revokedAt,
          sequenceOrder: 25,
          actionName: 'Hủy xác nhận nhận',
          locationContext: batchWhName,
          actorDisplay: resolveActorDisplayName(
            rev.revokedById,
            rev.revokedByName
          ),
          sourceBadgeLabel: 'EPC BATCH',
          documentCode: batch.documentCode,
        })
      );
    }

    // 1d. Partial Batch Completion Tag Cancellation
    for (const comp of batch.completionHistory ?? []) {
      const cancelledInThisComp =
        (comp.newlyCancelledTagIds ?? []).includes(membership.tagId) ||
        (comp.newlyCancelledEpcCodes ?? []).some(
          (code) => normalizeCanonicalEpcCode(code) === normalizedCode
        );
      if (!cancelledInThisComp) continue;
      coveredDocumentKeys.add(`P8_COMPLETE::${batch.id}`);
      events.push(
        makeTimelineEvent({
          eventId: `EVT-P8-BATCH-CANCEL-${batch.id}-${comp.completionId}-${membership.tagId}`,
          occurredAt: comp.completedAt,
          sequenceOrder: 28,
          actionName: 'Hủy theo lô (Hoàn thành lô)',
          locationContext: batchWhName,
          actorDisplay: resolveActorDisplayName(
            comp.completedById,
            comp.completedByName
          ),
          sourceBadgeLabel: 'EPC BATCH',
          documentCode: batch.documentCode,
        })
      );
    }
  }

  // 2. P10 — Completed Supplier Receiving & SKU Mapping (`PACKING_LIST_RECEIPT`)
  for (const rawDoc of ctx.dataset.receivingDocuments ?? []) {
    if (!isSupplierReceivingDocument(rawDoc)) continue;
    if (rawDoc.status !== SupplierReceivingStatus.COMPLETED) continue;
    const evidence = rawDoc.completionEvidence;
    if (!evidence) continue;

    for (const mapped of evidence.committedMappedEpcs ?? []) {
      const matchesCode =
        normalizeCanonicalEpcCode(mapped.canonicalEpcCode) === normalizedCode ||
        (productEpc !== null && mapped.productEpcId === productEpc.id);
      if (!matchesCode) continue;

      coveredDocumentKeys.add(`P10_RECEIPT::${rawDoc.id}`);
      const whName =
        resolveWarehouseName(ctx.warehouseById, rawDoc.warehouseId) ??
        rawDoc.warehouseId;
      const warehouseObj = ctx.warehouseById.get(rawDoc.warehouseId);
      const effectiveAssignedLocId =
        mapped.assignedLocationId ??
        warehouseObj?.defaultReceivingLocationId ??
        null;
      const locLabels = resolveLocationLabels(
        ctx.dataset,
        ctx.locationById,
        effectiveAssignedLocId
      );
      const historicalLocation = locLabels.shortLabel
        ? `${locLabels.shortLabel} - ${whName}`
        : whName;

      events.push(
        makeTimelineEvent({
          eventId: `EVT-P10-MAP-${rawDoc.id}-${mapped.productEpcId}`,
          occurredAt:
            mapped.mappedAt || evidence.completedAt || rawDoc.completedAt,
          sequenceOrder: 30,
          actionName: `Nhập kho & Gán SKU (${mapped.mappedSkuCode})`,
          locationContext: historicalLocation,
          actorDisplay: resolveActorDisplayName(
            evidence.completedById || rawDoc.createdById,
            evidence.completedByName || rawDoc.createdByName
          ),
          sourceBadgeLabel: 'RECEIPT',
          documentCode: rawDoc.packingListCode
            ? `${rawDoc.documentCode} · ${rawDoc.packingListCode}`
            : rawDoc.documentCode,
        })
      );
    }
  }

  // 3. P3 — Completed Internal Location Transfers (`locationTransferOperations`)
  for (const op of ctx.dataset.locationTransferOperations ?? []) {
    const matchesOp =
      (op.movedEpcCodes ?? []).some(
        (code) => normalizeCanonicalEpcCode(code) === normalizedCode
      ) ||
      (productEpc !== null && (op.movedEpcIds ?? []).includes(productEpc.id));
    if (!matchesOp) continue;

    coveredDocumentKeys.add(`P3_MOVE::${op.operationId}`);
    const movedDetail = (op.movedEpcDetails ?? []).find(
      (detail) =>
        normalizeCanonicalEpcCode(detail.epcCode) === normalizedCode ||
        (productEpc !== null && detail.epcId === productEpc.id)
    );

    const whName =
      resolveWarehouseName(ctx.warehouseById, op.warehouseId) ?? op.warehouseId;
    const destDisplay = op.destinationLocationPath || whName;
    const historicalMoveLocation = movedDetail?.sourceLocationPath
      ? `${movedDetail.sourceLocationPath} → ${destDisplay}`
      : destDisplay;

    events.push(
      makeTimelineEvent({
        eventId: `EVT-P3-MOVE-${op.operationId}-${normalizedCode}`,
        occurredAt: op.completedAt,
        sequenceOrder: 40,
        actionName: 'Chuyển vị trí',
        locationContext: historicalMoveLocation,
        actorDisplay:
          resolveActorDisplayName(op.actorId, op.actorName) ??
          findEntityAuditActor(ctx, op.operationId),
        sourceBadgeLabel: 'LOCATION TRANSFER',
        documentCode: op.documentCode ?? null,
      })
    );
  }

  // 4. Shared Operational Auto-Fix Commits (`autoFixOperations`)
  for (const op of ctx.dataset.autoFixOperations ?? []) {
    const matchesAutoFix =
      normalizeCanonicalEpcCode(op.epcCode) === normalizedCode ||
      (productEpc !== null && op.epcId === productEpc.id);
    if (!matchesAutoFix) continue;

    coveredDocumentKeys.add(`AUTO_FIX::${op.autoFixId}`);
    const resultingWhName =
      resolveWarehouseName(ctx.warehouseById, op.resultingWarehouseId) ??
      op.resultingWarehouseId;
    const resultingLoc = resolveLocationLabels(
      ctx.dataset,
      ctx.locationById,
      op.resultingLocationId
    );
    const locationContext = resultingLoc.shortLabel
      ? `${resultingLoc.shortLabel} - ${resultingWhName}`
      : resultingWhName;

    let actionName = 'Điều chỉnh tự động (Auto-Fix)';
    if (
      op.autoFixKind === 'FOUND_LOST_SAME_WAREHOUSE' ||
      op.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE'
    ) {
      actionName = 'Khôi phục EPC thất lạc (Auto-Fix)';
    } else if (op.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE') {
      actionName = 'Điều chỉnh kho tự động (Auto-Fix)';
    } else if (op.autoFixKind === 'ACTIVE_WRONG_LOCATION') {
      actionName = 'Điều chỉnh vị trí tự động (Auto-Fix)';
    }

    events.push(
      makeTimelineEvent({
        eventId: `EVT-AUTOFIX-${op.autoFixId}`,
        occurredAt: op.committedAt,
        sequenceOrder: 45,
        actionName,
        locationContext,
        actorDisplay: resolveActorDisplayName(op.actorId),
        sourceBadgeLabel: 'AUTO-FIX',
        documentCode: op.autoTransferDocumentCode ?? null,
      })
    );
  }

  // 5 & 6. P1 Outbound Transfer & P2 Inbound Transfer Receiving (`transferDocuments`)
  for (const rawDoc of ctx.dataset.transferDocuments ?? []) {
    if (!isTransferDocument(rawDoc)) continue;
    // Exclude uncommitted DRAFT and CANCELLED outbound transfer documents
    if (
      rawDoc.status !== TransferStatus.IN_TRANSIT &&
      rawDoc.status !== TransferStatus.COMPLETED
    ) {
      continue;
    }

    const sourceWhName =
      resolveWarehouseName(ctx.warehouseById, rawDoc.sourceWarehouseId) ??
      rawDoc.sourceWarehouseId;
    const destWhName =
      resolveWarehouseName(ctx.warehouseById, rawDoc.destinationWarehouseId) ??
      rawDoc.destinationWarehouseId;

    const inHandoff = (rawDoc.handoff?.dispatchedEpcs ?? []).some(
      (item) =>
        normalizeCanonicalEpcCode(item.epcCode) === normalizedCode ||
        (productEpc !== null && item.epcId === productEpc.id)
    );
    const inRfidLines = (rawDoc.rfidLines ?? []).some((line) =>
      (line.recordedEpcs ?? []).some(
        (rec) =>
          normalizeCanonicalEpcCode(rec.epcCode) === normalizedCode ||
          (productEpc !== null && rec.epcId === productEpc.id)
      )
    );
    const inReturnEpcs = (rawDoc.returnTransferEpcs ?? []).some(
      (ret) =>
        normalizeCanonicalEpcCode(ret.epcCode) === normalizedCode ||
        (productEpc !== null && ret.epcId === productEpc.id)
    );

    if (inHandoff || inRfidLines || inReturnEpcs) {
      coveredDocumentKeys.add(`P1_DISPATCH::${rawDoc.id}`);
      const outboundActionName =
        rawDoc.transferOrigin === 'RETURN_TRANSFER'
          ? 'Chuyển hàng hoàn về Kho Trung Tâm'
          : rawDoc.transferOrigin === 'AUTO_CORRECTION'
            ? 'Chuyển kho tự động (Auto-Fix)'
            : 'Xuất chuyển kho';

      events.push(
        makeTimelineEvent({
          eventId: `EVT-P1-OUT-${rawDoc.id}-${normalizedCode}`,
          occurredAt:
            rawDoc.outboundCompletedAt ||
            rawDoc.handoff?.outboundCompletedAt ||
            rawDoc.updatedAt,
          sequenceOrder: 50,
          actionName: outboundActionName,
          locationContext: `${sourceWhName} → ${destWhName}`,
          actorDisplay: resolveActorDisplayName(
            rawDoc.createdById,
            rawDoc.createdByName
          ),
          sourceBadgeLabel: 'TRANSFER',
          documentCode: rawDoc.documentCode,
        })
      );
    }

    // P2 Completed Inbound Receipt on this Transfer
    const receipt = rawDoc.receipt;
    if (
      receipt &&
      receipt.progressStatus === TransferReceivingProgressStatus.COMPLETED
    ) {
      const receivedValid = (receipt.recordedValidEpcs ?? []).some(
        (rec) =>
          normalizeCanonicalEpcCode(rec.epcCode) === normalizedCode ||
          (productEpc !== null && rec.epcId === productEpc.id)
      );
      const receivedUnexpected = (
        receipt.recordedUnexpectedEligibleEpcs ?? []
      ).some(
        (rec) =>
          normalizeCanonicalEpcCode(rec.epcCode) === normalizedCode ||
          (productEpc !== null && rec.epcId === productEpc.id)
      );
      const missingInReceipt = (
        receipt.missingDispatchedEpcCodes ?? []
      ).some((code) => normalizeCanonicalEpcCode(code) === normalizedCode);

      if (receivedValid || receivedUnexpected) {
        coveredDocumentKeys.add(`P2_RECEIPT::${receipt.receiptId}`);
        const destWhObj = ctx.warehouseById.get(rawDoc.destinationWarehouseId);
        const destDefaultLoc = resolveLocationLabels(
          ctx.dataset,
          ctx.locationById,
          destWhObj?.defaultReceivingLocationId ?? null
        );
        const receiptLocation = destDefaultLoc.shortLabel
          ? `${destDefaultLoc.shortLabel} - ${destWhName}`
          : destWhName;

        events.push(
          makeTimelineEvent({
            eventId: `EVT-P2-RECV-${receipt.receiptId}-${normalizedCode}`,
            occurredAt:
              receipt.completedAt || rawDoc.receivedAt || receipt.updatedAt,
            sequenceOrder: 60,
            actionName: 'Nhận chuyển kho',
            locationContext: receiptLocation,
            actorDisplay: resolveActorDisplayName(
              receipt.receivedById ?? rawDoc.receivedById,
              receipt.receivedByName ?? rawDoc.receivedByName
            ),
            sourceBadgeLabel: 'RECEIPT',
            documentCode: receipt.receiptCode || rawDoc.documentCode,
          })
        );
      } else if (missingInReceipt) {
        coveredDocumentKeys.add(`P2_MISSING::${receipt.receiptId}`);
        events.push(
          makeTimelineEvent({
            eventId: `EVT-P2-MISSING-${receipt.receiptId}-${normalizedCode}`,
            occurredAt:
              receipt.completedAt || rawDoc.receivedAt || receipt.updatedAt,
            sequenceOrder: 60,
            actionName: 'Ghi nhận thất lạc khi nhận chuyển kho',
            locationContext: `${sourceWhName} → ${destWhName}`,
            actorDisplay: resolveActorDisplayName(
              receipt.receivedById ?? rawDoc.receivedById,
              receipt.receivedByName ?? rawDoc.receivedByName
            ),
            sourceBadgeLabel: 'RECEIPT',
            documentCode: receipt.receiptCode || rawDoc.documentCode,
          })
        );
      }
    }
  }

  // 7. P5 — Finalized Stocktake Observations (`SUBMITTED_FOR_APPROVAL` or `COMPLETED`)
  for (const rawDoc of ctx.dataset.stocktakeDocuments ?? []) {
    if (!isStocktakeDocument(rawDoc)) continue;
    if (!isStocktakeFinalized(rawDoc.status)) continue;

    for (const locEntry of rawDoc.selectedLocations ?? []) {
      if (
        locEntry.progressStatus !== StocktakeLocationProgressStatus.CONFIRMED ||
        !locEntry.confirmedResult
      ) {
        continue;
      }

      const observedValid = (
        locEntry.confirmedResult.observedEpcs ?? []
      ).find(
        (obs) =>
          obs.isValid &&
          (normalizeCanonicalEpcCode(obs.epcCode) === normalizedCode ||
            (productEpc !== null && obs.epcId === productEpc.id))
      );

      if (!observedValid) continue;

      coveredDocumentKeys.add(`P5_STOCKTAKE::${rawDoc.id}`);
      const stocktakeActor = findEntityAuditActor(ctx, rawDoc.id);
      events.push(
        makeTimelineEvent({
          eventId: `EVT-P5-OBS-${rawDoc.id}-${locEntry.locationId}-${normalizedCode}`,
          occurredAt:
            locEntry.confirmedAt ||
            locEntry.confirmedResult.analyzedAt ||
            rawDoc.completedAt,
          sequenceOrder: 70,
          actionName: 'Kiểm kê (Đã ghi nhận tại vị trí)',
          locationContext: locEntry.locationPathSnapshot,
          actorDisplay: stocktakeActor,
          sourceBadgeLabel: 'STOCKTAKE',
          documentCode: rawDoc.documentCode,
        })
      );
    }
  }

  // 8. P7 — Completed EPC Disposal (`disposalDocuments`)
  for (const rawDoc of ctx.dataset.disposalDocuments ?? []) {
    if (!isEpcDisposalDocument(rawDoc)) continue;
    if (rawDoc.status !== EpcDisposalStatus.COMPLETED) continue;

    for (const ev of rawDoc.finalDisposalEvidence ?? []) {
      const matchesDisposal =
        normalizeCanonicalEpcCode(ev.epcCode) === normalizedCode ||
        (productEpc !== null && ev.epcId === productEpc.id);
      if (!matchesDisposal) continue;

      coveredDocumentKeys.add(`P7_DISPOSAL::${rawDoc.id}`);
      const previousWh =
        ev.previousWarehouseName ||
        resolveWarehouseName(ctx.warehouseById, rawDoc.warehouseId) ||
        rawDoc.warehouseId;
      const disposalLocation = ev.previousLocationName
        ? `${ev.previousLocationName} - ${previousWh}`
        : previousWh;

      events.push(
        makeTimelineEvent({
          eventId: `EVT-P7-DISPOSE-${rawDoc.id}-${ev.epcId}`,
          occurredAt: ev.disposedAt || rawDoc.completedAt,
          sequenceOrder: 80,
          actionName: rawDoc.reasonDisplay
            ? `Xuất hủy EPC (${rawDoc.reasonDisplay})`
            : 'Xuất hủy EPC',
          locationContext: disposalLocation,
          actorDisplay: resolveActorDisplayName(
            rawDoc.completedById ?? rawDoc.createdById,
            rawDoc.completedByName ?? rawDoc.createdByName
          ),
          sourceBadgeLabel: 'DISPOSAL',
          documentCode: rawDoc.documentCode,
        })
      );
    }
  }

  // 9. Direct EPC-specific `auditEvents` not already covered by projected documents
  const directAuditEvents =
    ctx.auditEventsByNormalizedEpcCode.get(normalizedCode) ?? [];
  for (const aud of directAuditEvents) {
    const alreadyCovered = Array.from(coveredDocumentKeys).some((key) =>
      key.endsWith(`::${aud.entityId}`)
    );
    if (alreadyCovered) continue;

    const audWhName =
      resolveWarehouseName(ctx.warehouseById, aud.warehouseId) ??
      aud.warehouseId;
    events.push(
      makeTimelineEvent({
        eventId: `EVT-AUDIT-${aud.eventId ?? `${aud.moduleId}-${aud.occurredAt}`}`,
        occurredAt: aud.occurredAt,
        sequenceOrder: 85,
        actionName: aud.summary || aud.eventType,
        locationContext: audWhName,
        actorDisplay: resolveActorDisplayName(aud.actorId, aud.actorName),
        sourceBadgeLabel: mapAuditModuleToSourceBadge(aud.moduleId),
        documentCode: aud.documentCode ?? null,
      })
    );
  }

  // Chronological Sort: Oldest -> Newer -> Latest with deterministic causal tie-breakers
  events.sort((a, b) => {
    if (a.sortEpochMs !== b.sortEpochMs) {
      return a.sortEpochMs - b.sortEpochMs;
    }
    if (a.sequenceOrder !== b.sequenceOrder) {
      return a.sequenceOrder - b.sequenceOrder;
    }
    return a.eventId.localeCompare(b.eventId);
  });

  return events;
}

function mapAuditModuleToSourceBadge(
  moduleId: string | null | undefined
): EpcTimelineSourceBadgeType {
  switch ((moduleId ?? '').toUpperCase()) {
    case 'P1':
      return 'TRANSFER';
    case 'P2':
    case 'P10':
      return 'RECEIPT';
    case 'P3':
      return 'LOCATION TRANSFER';
    case 'P5':
      return 'STOCKTAKE';
    case 'P7':
      return 'DISPOSAL';
    case 'P8':
    case 'P9':
      return 'EPC BATCH';
    default:
      return 'AUDIT';
  }
}

function buildProductEpcSummary(
  ctx: TraceabilityIndexContext,
  epc: EPC,
  timelineEvents: readonly EpcTimelineEvent[]
): TraceableEpcSummary {
  const normalizedCode = normalizeCanonicalEpcCode(epc.epcCode);
  const badge = mapProductLifecycleBadge(epc.lifecycleState);
  const sku = ctx.skuById.get(epc.skuId) ?? null;

  const batchMatches =
    ctx.batchMatchesByNormalizedCode.get(normalizedCode) ?? [];
  const primaryBatch = batchMatches[0]?.batch ?? null;

  const whName = resolveWarehouseName(ctx.warehouseById, epc.warehouseId);
  const sourceWhName = resolveWarehouseName(
    ctx.warehouseById,
    epc.lastKnownSourceWarehouseId
  );
  const destWhName = resolveWarehouseName(
    ctx.warehouseById,
    epc.intendedDestinationWarehouseId
  );
  const locLabels = resolveLocationLabels(
    ctx.dataset,
    ctx.locationById,
    epc.locationId
  );

  let cardLocationDisplay: string;
  let detailWarehouseDisplay: string;
  let detailLocationDisplay: string;

  if (epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT) {
    const routeLabel =
      sourceWhName && destWhName
        ? `${sourceWhName} → ${destWhName}`
        : sourceWhName || destWhName || 'Liên kho';
    cardLocationDisplay = `${routeLabel} · Đang vận chuyển`;
    detailWarehouseDisplay = `Đang vận chuyển (${routeLabel})`;
    detailLocationDisplay = 'Đang vận chuyển (Không có vị trí lưu kho)';
  } else if (epc.lifecycleState === ProductEpcLifecycleState.SOLD) {
    cardLocationDisplay = whName
      ? `${whName} - Đã xuất bán`
      : 'Đã xuất bán (Không còn tại kho)';
    detailWarehouseDisplay = whName
      ? `${whName} (Đã xuất bán)`
      : 'Không còn tại kho (Đã bán)';
    detailLocationDisplay = 'Không áp dụng (Đã bán)';
  } else if (epc.lifecycleState === ProductEpcLifecycleState.LOST) {
    cardLocationDisplay = whName
      ? `${whName} - Ghi nhận thất lạc`
      : 'Thất lạc (Chưa xác định vị trí)';
    detailWarehouseDisplay = whName
      ? `${whName} (Ghi nhận thất lạc)`
      : 'Chưa xác định (Thất lạc)';
    detailLocationDisplay = 'Chưa xác định (Thất lạc)';
  } else if (isProductEpcOperationallyCancelled(epc.lifecycleState)) {
    cardLocationDisplay = whName
      ? `${whName} - Đã xuất hủy`
      : 'Đã xuất hủy tác nghiệp';
    detailWarehouseDisplay = whName
      ? `${whName} (Đã xuất hủy)`
      : 'Không còn tại kho (Đã xuất hủy)';
    detailLocationDisplay = 'Không còn lưu kho (Đã xuất hủy)';
  } else {
    // ACTIVE, RETURNED, IN_TRANSACTION or other physically warehouse-resident state
    const resolvedWh = whName ?? 'Chưa gán kho';
    cardLocationDisplay = locLabels.shortLabel
      ? `${resolvedWh} - ${locLabels.shortLabel}`
      : `${resolvedWh} - Chưa gán vị trí`;
    detailWarehouseDisplay = resolvedWh;
    detailLocationDisplay =
      locLabels.hierarchicalWithinWarehouse ?? 'Chưa gán vị trí cụ thể';
  }

  // Derive latest authoritative activity timestamp strictly from recorded events or explicit entity timestamps
  const lastTimelineEvent =
    timelineEvents.length > 0
      ? [...timelineEvents]
          .reverse()
          .find((ev) => ev.occurredAt !== null) ?? null
      : null;

  const fallbackAuthoritativeIso =
    epc.operationalCancelledAt ?? epc.mappedAt ?? null;
  const latestActivityAt =
    lastTimelineEvent?.occurredAt ??
    (parseTimestampEpoch(fallbackAuthoritativeIso) !== null
      ? fallbackAuthoritativeIso
      : null);
  const latestActivityDisplay =
    formatAuthoritativeTimestampVi(latestActivityAt) ??
    TRACEABILITY_NO_TIMESTAMP_CARD_LABEL;

  const associatedWarehouseSet = new Set<string>();
  for (const candidateWh of [
    epc.warehouseId,
    epc.lastKnownSourceWarehouseId,
    epc.intendedDestinationWarehouseId,
    epc.returnedAtWarehouseId,
    primaryBatch?.warehouseId,
  ]) {
    if (candidateWh && candidateWh.trim()) {
      associatedWarehouseSet.add(candidateWh.trim());
    }
  }

  return {
    canonicalEpcCode: epc.epcCode.trim(),
    entityId: epc.id,
    originKind: 'PRODUCT_EPC',
    lifecycleCode: epc.lifecycleState,
    statusLabel: badge.label,
    statusTone: badge.tone,
    currentWarehouseId: epc.warehouseId,
    associatedWarehouseIds: Array.from(associatedWarehouseSet),
    currentLocationId: epc.locationId,
    cardLocationDisplay,
    detailWarehouseDisplay,
    detailLocationDisplay,
    latestActivityAt,
    latestActivityDisplay,
    skuId: epc.skuId,
    skuCode: sku?.code ?? epc.skuId ?? null,
    skuName: sku?.name ?? null,
    sourceBatchCode: primaryBatch?.documentCode ?? null,
  };
}

function buildUnmappedSupplierTagSummary(
  ctx: TraceabilityIndexContext,
  batchMatch: BatchMembershipMatch,
  timelineEvents: readonly EpcTimelineEvent[]
): TraceableEpcSummary {
  const { batch, membershipIndex } = batchMatch;
  const membership = batch.expectedEpcMemberships[membershipIndex];
  const badge = mapBatchTagReceiptBadge(membership.receiptState);
  const whName =
    resolveWarehouseName(ctx.warehouseById, batch.warehouseId) ??
    batch.warehouseId;

  let subContextLabel: string;
  let detailLocationDisplay: string;
  switch (membership.receiptState) {
    case BatchTagReceiptState.RECEIPT_CONFIRMED:
      subContextLabel = `Đã đối soát nhận (${batch.documentCode})`;
      detailLocationDisplay = `Chờ nhập hàng & gán SKU (${batch.documentCode})`;
      break;
    case BatchTagReceiptState.CREATED:
      subContextLabel = `Chờ đối soát lô (${batch.documentCode})`;
      detailLocationDisplay = `Chưa đối soát nhận tại kho (${batch.documentCode})`;
      break;
    default:
      subContextLabel = `${badge.label} (${batch.documentCode})`;
      detailLocationDisplay = `Không khả dụng (${badge.label} · ${batch.documentCode})`;
      break;
  }

  const lastTimelineEvent =
    timelineEvents.length > 0
      ? [...timelineEvents]
          .reverse()
          .find((ev) => ev.occurredAt !== null) ?? null
      : null;

  const fallbackIso = membership.confirmedAt ?? membership.createdAt ?? null;
  const latestActivityAt =
    lastTimelineEvent?.occurredAt ??
    (parseTimestampEpoch(fallbackIso) !== null ? fallbackIso : null);
  const latestActivityDisplay =
    formatAuthoritativeTimestampVi(latestActivityAt) ??
    TRACEABILITY_NO_TIMESTAMP_CARD_LABEL;

  return {
    canonicalEpcCode: membership.canonicalEpcCode.trim(),
    entityId: membership.tagId,
    originKind: 'SUPPLIER_BATCH_TAG',
    lifecycleCode: membership.receiptState,
    statusLabel: badge.label,
    statusTone: badge.tone,
    currentWarehouseId: batch.warehouseId,
    associatedWarehouseIds: [batch.warehouseId],
    currentLocationId: null,
    cardLocationDisplay: `${whName} - ${subContextLabel}`,
    detailWarehouseDisplay: whName,
    detailLocationDisplay,
    latestActivityAt,
    latestActivityDisplay,
    skuId: null,
    skuCode: null,
    skuName: null,
    sourceBatchCode: batch.documentCode,
  };
}

/**
 * Evaluates whether `actor` is authorized to trace an EPC associated with `associatedWarehouseIds`.
 * Enforces registered actor verification & warehouse-scope boundaries without leaking restricted data.
 */
export function evaluateEpcTraceabilityAuthorization(
  actor: PermissionCheckInputActor | null | undefined,
  associatedWarehouseIds: readonly string[]
): {
  allowed: boolean;
  message?: string;
} {
  const baseCheck = checkActorPermission(actor, AppCapability.SEARCH_EPC);
  if (!baseCheck.allowed) {
    return {
      allowed: false,
      message:
        baseCheck.message ??
        'Tài khoản hiện tại không có quyền truy vết lịch sử EPC.',
    };
  }

  if (baseCheck.resolvedRole === ActorRole.SUPER_ADMIN) {
    return { allowed: true };
  }

  const registered = resolveRegisteredDemoActor(baseCheck.resolvedActorId);
  if (!registered) {
    return {
      allowed: false,
      message: 'Tài khoản không hợp lệ để truy vết EPC.',
    };
  }

  const effectiveAllowedWarehouses =
    actor?.allowedWarehouseIds !== undefined
      ? actor.allowedWarehouseIds
      : registered.allowedWarehouseIds;

  if (associatedWarehouseIds.length === 0) {
    return { allowed: true };
  }

  const hasScopeIntersection = associatedWarehouseIds.some((whId) =>
    effectiveAllowedWarehouses.includes(whId)
  );

  if (!hasScopeIntersection) {
    return {
      allowed: false,
      message: `Tài khoản "${registered.actorName}" không được phân quyền truy vết EPC thuộc phạm vi kho khác.`,
    };
  }

  return { allowed: true };
}

function collectAllTraceableSummaries(
  ctx: TraceabilityIndexContext
): Map<string, TraceableEpcSummary> {
  const summariesByNormalizedCode = new Map<string, TraceableEpcSummary>();

  // 1. Authoritative operational Product EPCs (`dataset.epcs`)
  for (const [normCode, epc] of ctx.productEpcByNormalizedCode.entries()) {
    const timeline = projectEpcActivityTimelineWithContext(ctx, normCode);
    summariesByNormalizedCode.set(
      normCode,
      buildProductEpcSummary(ctx, epc, timeline)
    );
  }

  // 2. Unmapped Supplier Batch Tags (`dataset.epcBatches`) not yet promoted into `dataset.epcs`
  for (const [normCode, batchMatches] of ctx.batchMatchesByNormalizedCode.entries()) {
    if (summariesByNormalizedCode.has(normCode)) continue;
    if (batchMatches.length === 0) continue;
    const timeline = projectEpcActivityTimelineWithContext(ctx, normCode);
    summariesByNormalizedCode.set(
      normCode,
      buildUnmappedSupplierTagSummary(ctx, batchMatches[0], timeline)
    );
  }

  return summariesByNormalizedCode;
}

/**
 * Read-only List View query for SCREEN 01 (`Truy vết EPC`):
 * - Supports empty query (initial authorized browse view) and typed/scanned EPC query.
 * - Prioritizes exact canonical EPC match #1, then prefix match, then substring match,
 *   then active working warehouse affinity & latest recorded activity timestamp.
 * - Preserves every EPC's actual current warehouse/branch (never overwrites with `activeWarehouseId`).
 * - Flags `unauthorizedExactMatchCode` when an exact searched EPC exists outside actor's warehouse scope.
 */
export function queryTraceableEpcs(
  dataset: SharedDomainDataset,
  params: {
    searchQuery: string;
    activeWarehouseId: string | null;
    actor: PermissionCheckInputActor | null | undefined;
    limit?: number;
  }
): EpcTraceabilityListQueryResult {
  const ctx = buildTraceabilityIndexContext(dataset);
  const allSummaries = collectAllTraceableSummaries(ctx);
  const normalizedQuery = normalizeCanonicalEpcCode(params.searchQuery);

  let unauthorizedExactMatchCode: string | null = null;
  let unauthorizedMessage: string | null = null;

  if (normalizedQuery) {
    const exactCandidate = allSummaries.get(normalizedQuery);
    if (exactCandidate) {
      const auth = evaluateEpcTraceabilityAuthorization(
        params.actor,
        exactCandidate.associatedWarehouseIds
      );
      if (!auth.allowed) {
        unauthorizedExactMatchCode = exactCandidate.canonicalEpcCode;
        unauthorizedMessage =
          auth.message ??
          'Bạn không có quyền truy vết EPC thuộc kho ngoài phạm vi được cấp.';
      }
    }
  }

  const matchedAuthorized: TraceableEpcSummary[] = [];
  for (const [normCode, summary] of allSummaries.entries()) {
    if (normalizedQuery && !normCode.includes(normalizedQuery)) {
      continue;
    }
    const auth = evaluateEpcTraceabilityAuthorization(
      params.actor,
      summary.associatedWarehouseIds
    );
    if (!auth.allowed) {
      continue;
    }
    matchedAuthorized.push(summary);
  }

  matchedAuthorized.sort((a, b) => {
    const normA = normalizeCanonicalEpcCode(a.canonicalEpcCode);
    const normB = normalizeCanonicalEpcCode(b.canonicalEpcCode);

    if (normalizedQuery) {
      const exactA = normA === normalizedQuery ? 1 : 0;
      const exactB = normB === normalizedQuery ? 1 : 0;
      if (exactA !== exactB) return exactB - exactA;

      const prefixA = normA.startsWith(normalizedQuery) ? 1 : 0;
      const prefixB = normB.startsWith(normalizedQuery) ? 1 : 0;
      if (prefixA !== prefixB) return prefixB - prefixA;
    } else if (params.activeWarehouseId) {
      // On initial open (no search query), surface EPCs with recorded history or working-warehouse relevance cleanly
      const hasHistoryA = a.latestActivityAt !== null ? 1 : 0;
      const hasHistoryB = b.latestActivityAt !== null ? 1 : 0;
      if (hasHistoryA !== hasHistoryB) return hasHistoryB - hasHistoryA;

      const inWorkingWhA =
        a.currentWarehouseId === params.activeWarehouseId ? 1 : 0;
      const inWorkingWhB =
        b.currentWarehouseId === params.activeWarehouseId ? 1 : 0;
      if (inWorkingWhA !== inWorkingWhB) return inWorkingWhB - inWorkingWhA;
    }

    const epochA = parseTimestampEpoch(a.latestActivityAt) ?? -1;
    const epochB = parseTimestampEpoch(b.latestActivityAt) ?? -1;
    if (epochA !== epochB) return epochB - epochA;

    return normA.localeCompare(normB, undefined, { numeric: true });
  });

  const totalMatchedCount = matchedAuthorized.length;
  const items =
    typeof params.limit === 'number' && params.limit > 0
      ? matchedAuthorized.slice(0, params.limit)
      : matchedAuthorized;

  return {
    items,
    totalMatchedCount,
    normalizedQuery,
    unauthorizedExactMatchCode,
    unauthorizedMessage,
  };
}

/**
 * Read-only Detail View lookup for SCREEN 02 (`Chi tiết EPC & Lịch sử hoạt động`):
 * Handles Cases A (has history), B (no history yet), C (not found), D (all non-active states),
 * and E (unauthorized warehouse scope).
 */
export function getTraceableEpcDetail(
  dataset: SharedDomainDataset,
  params: {
    epcCode: string;
    actor: PermissionCheckInputActor | null | undefined;
  }
): EpcDetailLookupResult {
  const normalizedCode = normalizeCanonicalEpcCode(params.epcCode);
  if (!normalizedCode) {
    return {
      kind: 'NOT_FOUND',
      requestedEpcCode: '',
      summary: null,
      timelineEvents: [],
      dataConsistencyNote: null,
      errorMessage: 'Không tìm thấy EPC phù hợp.',
    };
  }

  try {
    const ctx = buildTraceabilityIndexContext(dataset);
    const productEpc =
      ctx.productEpcByNormalizedCode.get(normalizedCode) ?? null;
    const batchMatches =
      ctx.batchMatchesByNormalizedCode.get(normalizedCode) ?? [];

    if (!productEpc && batchMatches.length === 0) {
      return {
        kind: 'NOT_FOUND',
        requestedEpcCode: normalizedCode,
        summary: null,
        timelineEvents: [],
        dataConsistencyNote: null,
        errorMessage: 'Không tìm thấy EPC phù hợp.',
      };
    }

    const timelineEvents = projectEpcActivityTimelineWithContext(
      ctx,
      normalizedCode
    );
    const summary = productEpc
      ? buildProductEpcSummary(ctx, productEpc, timelineEvents)
      : buildUnmappedSupplierTagSummary(ctx, batchMatches[0], timelineEvents);

    const auth = evaluateEpcTraceabilityAuthorization(
      params.actor,
      summary.associatedWarehouseIds
    );
    if (!auth.allowed) {
      return {
        kind: 'UNAUTHORIZED',
        requestedEpcCode: summary.canonicalEpcCode,
        summary: null,
        timelineEvents: [],
        dataConsistencyNote: null,
        errorMessage:
          auth.message ??
          'Bạn không có quyền xem lịch sử hoạt động của EPC này.',
      };
    }

    let dataConsistencyNote: string | null = null;
    if (batchMatches.length > 1) {
      const batchCodes = batchMatches.map((m) => m.batch.documentCode).join(', ');
      dataConsistencyNote = `Ghi nhận dữ liệu: Mã EPC này xuất hiện trong nhiều lô NCC (${batchCodes}). Đang hiển thị trạng thái chuẩn hiện hành từ hệ thống.`;
    }

    return {
      kind: 'FOUND',
      requestedEpcCode: summary.canonicalEpcCode,
      summary,
      timelineEvents,
      dataConsistencyNote,
      errorMessage: null,
    };
  } catch (err) {
    return {
      kind: 'ERROR',
      requestedEpcCode: normalizedCode,
      summary: null,
      timelineEvents: [],
      dataConsistencyNote: null,
      errorMessage:
        err instanceof Error
          ? err.message
          : 'Không thể tải dữ liệu lịch sử hoạt động của EPC.',
    };
  }
}
