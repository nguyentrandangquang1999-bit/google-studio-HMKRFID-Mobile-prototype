/**
 * Phase 06 & Phase 07 R2.0 — P10 Atomic Supplier Receiving Completion Service (M1-F4 & M1-F5).
 *
 * Enforces:
 * - Strict durable persistence (`{ requireDurablePersistence: true }`) — 100% rollback on
 *   storage failure (`PERSISTENCE_FAILED`) with zero live memory mutation (FINAL-F01).
 * - Authoritative 1:1 Packing List line integrity validation (`FINAL-F02`) — rejects
 *   orphaned/deleted PL lines, duplicate receipt lines, SKU/cost/Parent-Child drift,
 *   deactivated SKUs, and invalid `RETURN_RETAGGING` return allocations.
 * - Live authoritative supplier tag & batch `reconciliationRevision` verification (`FINAL-F03`)
 *   included in `reviewedCompletionSignature` and re-verified at commit time.
 * - Default Receiving Location assignment (`APP-M1-F4-AC-01`, `WEB-M3-F2`, `CONFLICT-06`):
 *   newly mapped RFID Product EPCs are assigned to `warehouse.defaultReceivingLocationId`
 *   (e.g., `RECEIVING-BAY-A`, `RECEIVING-BAY-B`, `RECEIVING-BAY-KTT`) and credit
 *   `InventoryType.ACTIVE_RFID` at that location.
 * - Four explicit inventory types (`WEB-M6-F2`):
 *   - `RFID` -> credits `InventoryType.ACTIVE_RFID` at `defaultReceivingLocationId`
 *   - `NON_RFID` -> credits `InventoryType.ACTIVE_NON_RFID` at `locationId = null` and updates
 *     SKU `weightedAverageCost` (`computeWeightedAverageCost`)
 *   - `RETURN_RETAGGING` -> deducts `-qty` from `InventoryType.TEMP_CENTRAL` in `WH-KTT`
 *     before crediting `ACTIVE_RFID` / `ACTIVE_NON_RFID`, blocking over-allocation.
 * - `NEW_GOODS` over-receipt (`CONFLICT-04` / `APP-M1-F4`): allows over-receipt for both
 *   RFID and Non-RFID (`remaining = 0`, `excess = +delta`), emitting `DiscrepancyEvent`
 *   (`EXCESS`) and `NotificationIntent` (`RECEIVING_EXCESS`).
 * - PL status transitions `WAITING_RECEIPT -> RECEIVING` and NEVER auto-closes on Mobile.
 */

import {
  getBatchReconciliationRevision,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import {
  appendAuditEvent,
  appendDiscrepancyEvent,
  appendNotificationIntent,
} from '../../../domain/models/evidence';
import {
  buildSkuLookupMap,
  computeWeightedAverageCost,
  creditInventoryBucketStrict,
  deductInventoryBucketStrict,
  getInventoryBucketQuantity,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  CommittedMappedEpcEvidence,
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  PackingListStatus,
  ReceivingInventoryMutationEvidence,
  SupplierReceivingCompletionRecord,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { resolveSkuStatus } from '../../../domain/models/parentProduct';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import {
  EPC,
  SharedDomainDataset,
} from '../../../domain/models/types';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';
import {
  computePackingListSummary,
  computeWorkingReceiptValue,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
  validateReceiptAgainstAuthoritativePackingList,
} from './packingListReadModel';
import { P10_DEFAULT_ACTOR } from './packingReceivingFixtureProvider';
import {
  canonicalizeReceivingEpcCode,
  evaluateSingleReceivingTag,
  findSupplierBatchMemberships,
} from './receivingTagEligibilityPolicy';
import {
  cloneReceivingDocument,
  generateNextReceivingDocumentCode,
  revalidateDraftAgainstLiveDataset,
} from './supplierReceivingDraftService';
import {
  buildReturnAllocationSignatureToken,
  planReturnAllocationConsumption,
} from './returnAllocationLedger';

export const RFID_EXCESS_BLOCK_MESSAGE =
  'Số lượng EPC quét vượt số lượng còn lại cần nhập trên Packing List';

export const RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE =
  'Số lượng nhập dán lại nhãn vượt số lượng hàng hoàn đã phân bổ trên Packing List';

export interface ReceivingExcessLinePlan {
  packingListLineId: string;
  skuId: string;
  skuCode: string;
  productName: string;
  remainingBeforeReceipt: number;
  receivedInThisReceipt: number;
  excessDelta: number;
}

export type ReceivingExcessLinePreview = ReceivingExcessLinePlan;

export type ReceivingCompletionBlockCode =
  | 'WAREHOUSE_MISMATCH'
  | 'PACKING_LIST_NOT_FOUND'
  | 'AUTHORITATIVE_PL_INTEGRITY_ERROR'
  | 'ALREADY_COMPLETED'
  | 'ALREADY_CANCELLED'
  | 'UNRESOLVED_INVALID_EPCS'
  | 'ZERO_TOTAL_QUANTITY'
  | 'STALE_OR_INVALID_EPC'
  | 'RFID_EXCESS_NOT_ALLOWED'
  | 'RETURN_RETAGGING_EXCESS_NOT_ALLOWED'
  | 'INSUFFICIENT_TEMP_CENTRAL_INVENTORY'
  | 'PERMISSION_DENIED';

export interface ReceivingCompletionEligibility {
  allowed: boolean;
  blockCode?: ReceivingCompletionBlockCode;
  blockMessage?: string;
  totalUnits: number;
  positiveSkuLineCount: number;
  totalReceiptValue: number | null;
  excessLines: ReceivingExcessLinePlan[];
  completionSignature: string | null;
}

/**
 * Computes a deterministic signature over the exact live completion plan (FINAL-F02 + FINAL-F03):
 * - Packing List ID, code, `packingListType`, status, and authoritative line identities,
 *   expected quantities, unit costs, cumulative received & remaining quantities
 * - Working PN ID, receiving type, warehouse ID, and every line's session quantity + sorted EPC codes
 * - Referenced supplier EPC batch statuses, warehouse scopes, AND `reconciliationRevision`
 * - Exact live `sourceBatchId:sourceBatchTagId:receiptState` for every candidate EPC tag
 * - Live `TEMP_CENTRAL` inventory balances when `packingListType === 'RETURN_RETAGGING'`
 * - Existing Product EPC collisions for any candidate EPC code
 */
export function buildReceivingCompletionSignature(
  dataset: SharedDomainDataset,
  packingList: PackingListDocument,
  workingReceipt: SupplierReceivingDocument,
  activeWarehouseId: string
): string {
  const allReceipts = getSupplierReceivingDocumentsFromDataset(dataset);
  const plSummary = computePackingListSummary(packingList, allReceipts);
  const plType = packingList.packingListType ?? 'NEW_GOODS';
  const skuMap = buildSkuLookupMap(dataset.skus);

  const referencedBatchIds = new Set<string>();
  const candidateCanonicals = new Set<string>();

  const lineParts = workingReceipt.receiptLines.map((line) => {
    const acc = plSummary.lineTotalsById.get(line.packingListLineId);
    const livePlLine = packingList.expectedLines.find(
      (plLine) => plLine.lineId === line.packingListLineId
    );
    const liveSku = skuMap.get(line.skuId);

    const epcTokens = [...line.pendingAcceptedEpcs]
      .sort((a, b) =>
        canonicalizeReceivingEpcCode(a.canonicalEpcCode).localeCompare(
          canonicalizeReceivingEpcCode(b.canonicalEpcCode)
        )
      )
      .map((c) => {
        const canonical = canonicalizeReceivingEpcCode(c.canonicalEpcCode);
        referencedBatchIds.add(c.sourceBatchId);
        candidateCanonicals.add(canonical);
        const liveMatches = findSupplierBatchMemberships(dataset, canonical);
        const liveToken =
          liveMatches.length === 1
            ? `${liveMatches[0].batch.id}:${liveMatches[0].membership.tagId}:${liveMatches[0].membership.receiptState}:REV=${getBatchReconciliationRevision(liveMatches[0].batch)}`
            : `MATCHES=${liveMatches.length}`;
        return `${canonical}@${c.sourceBatchId}:${c.sourceBatchTagId}->[${liveToken}]`;
      });

    const unresolvedObs = line.pendingInvalidObservations.filter(
      (o) => !o.resolved
    ).length;

    const plPart =
      acc && livePlLine
        ? `EXP=${acc.expectedQuantity}:REC=${acc.receivedQuantity}:REM=${acc.remainingQuantity}:COST=${livePlLine.unitCost ?? 'NULL'}:PLSKU=${livePlLine.skuId}`
        : 'ORPHANED_PL_LINE';

    const skuPart = liveSku
      ? `SKUSTATUS=${resolveSkuStatus(liveSku)}:PARENT=${liveSku.parentProductId ?? 'NONE'}:TRACK=${liveSku.trackingMode}`
      : 'MISSING_SKU';

    const tempCentralPart =
      plType === 'RETURN_RETAGGING' && livePlLine
        ? `:${buildReturnAllocationSignatureToken(dataset, packingList, livePlLine)}`
        : '';

    return [
      line.packingListLineId,
      line.skuId,
      `QTY=${line.sessionQuantity}`,
      plPart,
      skuPart + tempCentralPart,
      `INV=${unresolvedObs}`,
      `EPCS=[${epcTokens.join(',')}]`,
    ].join('|');
  });

  const batchParts: string[] = [];
  for (const doc of dataset.epcBatches) {
    if (!isEpcBatchDocument(doc)) continue;
    if (referencedBatchIds.has(doc.id)) {
      batchParts.push(
        `${doc.id}:${doc.status}:${doc.warehouseId}:REV=${getBatchReconciliationRevision(doc)}`
      );
    }
  }
  batchParts.sort();

  const productCollisions = dataset.epcs
    .filter((e) =>
      candidateCanonicals.has(canonicalizeReceivingEpcCode(e.epcCode))
    )
    .map(
      (e) =>
        `${canonicalizeReceivingEpcCode(e.epcCode)}:${e.lifecycleState}`
    )
    .sort();

  const liveWh = dataset.warehouses.find((w) => w.id === activeWarehouseId);
  const defaultLocToken = liveWh?.defaultReceivingLocationId ?? 'NULL';

  return [
    `WH=${activeWarehouseId}:DEFLOC=${defaultLocToken}`,
    `PL=${packingList.id}:${packingList.documentCode}:${plType}:${packingList.status}`,
    `PN=${workingReceipt.id}:${workingReceipt.receivingType}:${workingReceipt.status}`,
    `LINES={${lineParts.join(';')}}`,
    `BATCHES={${batchParts.join(',')}}`,
    `COLLISIONS={${productCollisions.join(',')}}`,
  ].join('::');
}

/**
 * Pure pre-commit eligibility evaluator shared by UI modal preparation and service commit.
 */
export function evaluateReceivingCompletionEligibility(
  dataset: SharedDomainDataset,
  workingReceipt: SupplierReceivingDocument,
  activeWarehouseId: string,
  actor?: PermissionCheckInputActor | null
): ReceivingCompletionEligibility {
  const perm = checkActorPermission(
    actor,
    AppCapability.RECEIVE_PACKING_LIST,
    activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      allowed: false,
      blockCode: 'PERMISSION_DENIED',
      blockMessage:
        perm.message ?? 'Không có quyền hoàn thành phiếu nhập hàng.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  if (workingReceipt.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      blockCode: 'WAREHOUSE_MISMATCH',
      blockMessage: 'Kho đang chọn không khớp với kho của phiếu nhập hàng.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  if (workingReceipt.status === SupplierReceivingStatus.CANCELLED) {
    return {
      allowed: false,
      blockCode: 'ALREADY_CANCELLED',
      blockMessage: 'Phiếu nhập hàng này đã bị hủy và không thể hoàn thành.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  if (workingReceipt.status === SupplierReceivingStatus.COMPLETED) {
    return {
      allowed: false,
      blockCode: 'ALREADY_COMPLETED',
      blockMessage: 'Phiếu nhập hàng này đã được hoàn thành trước đó.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  const packingList = getPackingListsFromDataset(dataset).find(
    (pl) => pl.id === workingReceipt.packingListId
  );
  if (!packingList) {
    return {
      allowed: false,
      blockCode: 'PACKING_LIST_NOT_FOUND',
      blockMessage: 'Không tìm thấy Packing List nguồn trong kho hiện tại.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  // FINAL-F02: Enforce 1:1 authoritative Packing List line & SKU/Parent integrity
  const plValidation = validateReceiptAgainstAuthoritativePackingList(
    dataset,
    workingReceipt,
    activeWarehouseId
  );
  if (!plValidation.valid) {
    return {
      allowed: false,
      blockCode: 'AUTHORITATIVE_PL_INTEGRITY_ERROR',
      blockMessage:
        plValidation.firstErrorMessage ??
        'Dữ liệu dòng phiếu nhập không khớp với Packing List gốc.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: null,
      excessLines: [],
      completionSignature: null,
    };
  }

  const allReceipts = getSupplierReceivingDocumentsFromDataset(dataset);
  const plSummary = computePackingListSummary(packingList, allReceipts);
  const plType = packingList.packingListType ?? 'NEW_GOODS';
  const skuMap = buildSkuLookupMap(dataset.skus);

  let totalUnits = 0;
  let positiveSkuLineCount = 0;
  let unresolvedInvalidCount = 0;
  const excessLines: ReceivingExcessLinePlan[] = [];

  for (const line of workingReceipt.receiptLines) {
    const expectedLineQty =
      workingReceipt.receivingType === SupplierReceivingType.RFID
        ? line.pendingAcceptedEpcs.length
        : line.sessionQuantity;

    if (
      !Number.isInteger(expectedLineQty) ||
      expectedLineQty < 0 ||
      (workingReceipt.receivingType === SupplierReceivingType.RFID &&
        line.sessionQuantity !== line.pendingAcceptedEpcs.length)
    ) {
      return {
        allowed: false,
        blockCode: 'ZERO_TOTAL_QUANTITY',
        blockMessage: `Số lượng trên dòng ${line.skuCode} không hợp lệ.`,
        totalUnits: 0,
        positiveSkuLineCount: 0,
        totalReceiptValue: null,
        excessLines: [],
        completionSignature: null,
      };
    }

    if (expectedLineQty > 0) {
      totalUnits += expectedLineQty;
      positiveSkuLineCount += 1;
    }

    unresolvedInvalidCount += line.pendingInvalidObservations.filter(
      (obs) => !obs.resolved
    ).length;

    const lineAcc = plSummary.lineTotalsById.get(line.packingListLineId);
    if (!lineAcc) {
      return {
        allowed: false,
        blockCode: 'AUTHORITATIVE_PL_INTEGRITY_ERROR',
        blockMessage: `Dòng SKU ${line.skuCode} (${line.packingListLineId}) không còn tồn tại trong Packing List gốc.`,
        totalUnits: 0,
        positiveSkuLineCount: 0,
        totalReceiptValue: null,
        excessLines: [],
        completionSignature: null,
      };
    }

    const remaining = lineAcc.remainingQuantity;
    if (expectedLineQty > remaining) {
      excessLines.push({
        packingListLineId: line.packingListLineId,
        skuId: line.skuId,
        skuCode: line.skuCode,
        productName: line.productName,
        remainingBeforeReceipt: remaining,
        receivedInThisReceipt: expectedLineQty,
        excessDelta: expectedLineQty - remaining,
      });
    }
  }

  if (unresolvedInvalidCount > 0) {
    return {
      allowed: false,
      blockCode: 'UNRESOLVED_INVALID_EPCS',
      blockMessage: `Còn ${unresolvedInvalidCount} EPC lỗi chưa được xóa. Vui lòng xử lý hết tab Không hợp lệ trước khi hoàn thành.`,
      totalUnits,
      positiveSkuLineCount,
      totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
      excessLines,
      completionSignature: null,
    };
  }

  if (totalUnits <= 0) {
    return {
      allowed: false,
      blockCode: 'ZERO_TOTAL_QUANTITY',
      blockMessage:
        'Phiếu nhập chưa có số lượng thực nhận nào lớn hơn 0. Vui lòng quét EPC hoặc nhập số lượng trước khi hoàn thành.',
      totalUnits: 0,
      positiveSkuLineCount: 0,
      totalReceiptValue: 0,
      excessLines: [],
      completionSignature: null,
    };
  }

  if (workingReceipt.receivingType === SupplierReceivingType.RFID) {
    const reval = revalidateDraftAgainstLiveDataset(
      dataset,
      workingReceipt,
      activeWarehouseId
    );
    if (reval.hasStaleConflicts) {
      const first = reval.staleConflicts[0];
      return {
        allowed: false,
        blockCode: 'STALE_OR_INVALID_EPC',
        blockMessage: `EPC ${first.canonicalEpcCode} (${first.skuCode}) không còn hợp lệ để nhập: ${first.reason}. Vui lòng Hủy gán EPC này trước khi hoàn thành.`,
        totalUnits,
        positiveSkuLineCount,
        totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
        excessLines,
        completionSignature: null,
      };
    }
  }

  // RETURN_RETAGGING strictly blocks over-allocation and verifies exact provenance TEMP_CENTRAL stock
  if (plType === 'RETURN_RETAGGING') {
    if (excessLines.length > 0) {
      return {
        allowed: false,
        blockCode: 'RETURN_RETAGGING_EXCESS_NOT_ALLOWED',
        blockMessage: RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE,
        totalUnits,
        positiveSkuLineCount,
        totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
        excessLines,
        completionSignature: null,
      };
    }

    for (const line of workingReceipt.receiptLines) {
      if (line.sessionQuantity <= 0) continue;
      const authPlLine = packingList.expectedLines.find(
        (plLine) => plLine.lineId === line.packingListLineId
      );
      if (!authPlLine) {
        return {
          allowed: false,
          blockCode: 'AUTHORITATIVE_PL_INTEGRITY_ERROR',
          blockMessage: `Dòng SKU ${line.skuCode} không còn tồn tại trong Packing List gốc.`,
          totalUnits,
          positiveSkuLineCount,
          totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
          excessLines,
          completionSignature: null,
        };
      }

      const plan = planReturnAllocationConsumption(
        dataset,
        packingList,
        authPlLine,
        line.sessionQuantity
      );
      if (!plan.ok) {
        return {
          allowed: false,
          blockCode: plan.errorCode,
          blockMessage: plan.message,
          totalUnits,
          positiveSkuLineCount,
          totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
          excessLines,
          completionSignature: null,
        };
      }
    }
  }

  const completionSignature = buildReceivingCompletionSignature(
    dataset,
    packingList,
    workingReceipt,
    activeWarehouseId
  );

  return {
    allowed: true,
    totalUnits,
    positiveSkuLineCount,
    totalReceiptValue: computeWorkingReceiptValue(workingReceipt),
    excessLines,
    completionSignature,
  };
}

export type CompleteReceivingErrorCode =
  | ReceivingCompletionBlockCode
  | 'CONFIRMATION_EVIDENCE_REQUIRED'
  | 'STALE_COMPLETION_PLAN'
  | 'SIMULATED_COMMIT_FAILURE'
  | 'PERSISTENCE_FAILED';

export interface CompleteSupplierReceivingResult {
  success: boolean;
  alreadyCompleted?: boolean;
  document?: SupplierReceivingDocument;
  updatedPackingList?: PackingListDocument;
  createdEpcIds?: string[];
  errorCode?: CompleteReceivingErrorCode;
  errorMessage?: string;
}

/**
 * Atomically completes a Supplier Receiving Document (`PACKING_LIST_RECEIPT`) in a single
 * durable repository transaction (`{ requireDurablePersistence: true }`).
 *
 * Guarantees 100% rollback across `epcs`, `inventoryRecords`, `skus`, `packingLists`,
 * `receivingDocuments`, and evidence collections if any validation, simulated failure,
 * or durable storage write fails.
 */
export function completeSupplierReceivingDocument(
  repository: MockDomainRepository,
  params: {
    workingReceipt: SupplierReceivingDocument;
    activeWarehouseId: string;
    completionOperationId: string;
    reviewedCompletionSignature?: string | null;
    actor?: PermissionCheckInputActor | null;
    actorId?: string;
    actorName?: string;
    nowIso?: string;
    /** Test-only hook to verify atomic transaction rollback (DEMO 19) */
    simulateFailure?: boolean;
  }
): CompleteSupplierReceivingResult {
  const {
    workingReceipt,
    activeWarehouseId,
    completionOperationId,
    reviewedCompletionSignature,
    actor,
    simulateFailure = false,
  } = params;
  const now = params.nowIso ?? new Date().toISOString();
  const opId = completionOperationId.trim();

  const perm = checkActorPermission(
    actor,
    AppCapability.RECEIVE_PACKING_LIST,
    activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Không có quyền hoàn thành phiếu nhập hàng.',
    };
  }

  // 1. Idempotency check BEFORE signature check so duplicate submit with same operationId succeeds cleanly
  const preSnap = repository.getSnapshot();
  const existingPersisted = preSnap.receivingDocuments.find(
    (d) => isSupplierReceivingDocument(d) && d.id === workingReceipt.id
  ) as SupplierReceivingDocument | undefined;

  if (existingPersisted?.status === SupplierReceivingStatus.CANCELLED) {
    return {
      success: false,
      errorCode: 'ALREADY_CANCELLED',
      errorMessage: 'Phiếu nhập hàng này đã bị hủy và không thể hoàn thành.',
    };
  }

  if (existingPersisted?.status === SupplierReceivingStatus.COMPLETED) {
    if (
      opId &&
      existingPersisted.completionEvidence?.completionOperationId === opId
    ) {
      const existingPl = preSnap.packingLists.find(
        (p) =>
          isPackingListDocument(p) && p.id === existingPersisted.packingListId
      ) as PackingListDocument | undefined;
      return {
        success: true,
        alreadyCompleted: true,
        document: cloneReceivingDocument(existingPersisted),
        updatedPackingList: existingPl,
        createdEpcIds:
          existingPersisted.completionEvidence.committedMappedEpcs.map(
            (e) => e.productEpcId
          ),
      };
    }
    return {
      success: false,
      errorCode: 'ALREADY_COMPLETED',
      errorMessage: 'Phiếu nhập hàng này đã được hoàn thành trước đó.',
    };
  }

  // 2. Mandatory confirmation signature guard
  if (
    !reviewedCompletionSignature ||
    typeof reviewedCompletionSignature !== 'string' ||
    reviewedCompletionSignature.trim() === ''
  ) {
    return {
      success: false,
      errorCode: 'CONFIRMATION_EVIDENCE_REQUIRED',
      errorMessage:
        'Cần xác nhận hoàn thành phiếu nhập trên hộp thoại xác nhận trước khi ghi nhận.',
    };
  }

  // 3. Evaluate live eligibility & stale signature drift against live snapshot
  const preEligibility = evaluateReceivingCompletionEligibility(
    preSnap,
    workingReceipt,
    activeWarehouseId,
    actor
  );
  if (!preEligibility.allowed) {
    return {
      success: false,
      errorCode: preEligibility.blockCode ?? 'ZERO_TOTAL_QUANTITY',
      errorMessage:
        preEligibility.blockMessage ?? 'Phiếu nhập chưa đủ điều kiện hoàn thành.',
    };
  }

  if (
    preEligibility.completionSignature !== reviewedCompletionSignature.trim()
  ) {
    return {
      success: false,
      errorCode: 'STALE_COMPLETION_PLAN',
      errorMessage:
        'Dữ liệu Packing List hoặc trạng thái EPC đã thay đổi kể từ lúc xem xác nhận. Vui lòng kiểm tra lại trước khi hoàn thành.',
    };
  }

  let committedDoc: SupplierReceivingDocument | undefined;
  let committedPl: PackingListDocument | undefined;
  let createdEpcIds: string[] = [];
  let internalAbortCode: CompleteReceivingErrorCode | null = null;
  let internalAbortMessage: string | null = null;

  const commitRes = repository.commitDomainUpdateWithResult(
    (working) => {
      // Re-verify inside atomic transaction
      const txExistingIdx = working.receivingDocuments.findIndex(
        (d) => isSupplierReceivingDocument(d) && d.id === workingReceipt.id
      );
      if (txExistingIdx >= 0) {
        const current = working.receivingDocuments[
          txExistingIdx
        ] as SupplierReceivingDocument;
        if (current.status === SupplierReceivingStatus.CANCELLED) {
          internalAbortCode = 'ALREADY_CANCELLED';
          internalAbortMessage = 'Phiếu nhập hàng đã bị hủy.';
          throw new Error('TX_ABORT_ALREADY_CANCELLED');
        }
        if (current.status === SupplierReceivingStatus.COMPLETED) {
          internalAbortCode = 'ALREADY_COMPLETED';
          internalAbortMessage = 'Phiếu nhập hàng đã hoàn thành.';
          throw new Error('TX_ABORT_ALREADY_COMPLETED');
        }
      }

      const txElig = evaluateReceivingCompletionEligibility(
        working,
        workingReceipt,
        activeWarehouseId,
        actor
      );
      if (!txElig.allowed) {
        internalAbortCode = txElig.blockCode ?? 'STALE_OR_INVALID_EPC';
        internalAbortMessage =
          txElig.blockMessage ?? 'Phiếu nhập không còn hợp lệ.';
        throw new Error('TX_ABORT_INELIGIBLE');
      }
      if (txElig.completionSignature !== reviewedCompletionSignature.trim()) {
        internalAbortCode = 'STALE_COMPLETION_PLAN';
        internalAbortMessage =
          'Dữ liệu nền đã thay đổi trong lúc xử lý. Vui lòng xác nhận lại.';
        throw new Error('TX_ABORT_STALE_SIGNATURE');
      }

      const livePlIdx = working.packingLists.findIndex(
        (p) =>
          isPackingListDocument(p) && p.id === workingReceipt.packingListId
      );
      if (livePlIdx < 0) {
        internalAbortCode = 'PACKING_LIST_NOT_FOUND';
        internalAbortMessage = 'Không tìm thấy Packing List nguồn.';
        throw new Error('TX_ABORT_PL_NOT_FOUND');
      }
      const livePl = working.packingLists[livePlIdx] as PackingListDocument;
      const plType = livePl.packingListType ?? 'NEW_GOODS';
      const skuMap = buildSkuLookupMap(working.skus);

      // Resolve default receiving location for RFID EPC creation & ACTIVE_RFID bucket credit (APP-M1-F4-AC-01)
      const liveWarehouse = working.warehouses.find(
        (w) => w.id === activeWarehouseId
      );
      const configuredDefaultReceivingLoc =
        liveWarehouse?.defaultReceivingLocationId ?? null;
      const verifiedDefaultReceivingLoc =
        configuredDefaultReceivingLoc &&
        working.locations.some(
          (loc) =>
            loc.id === configuredDefaultReceivingLoc &&
            loc.warehouseId === activeWarehouseId &&
            loc.active !== false
        )
          ? configuredDefaultReceivingLoc
          : null;

      const nextDoc = cloneReceivingDocument(workingReceipt);
      if (txExistingIdx < 0) {
        const existingReceipts = working.receivingDocuments.filter(
          isSupplierReceivingDocument
        );
        const codeCollision = existingReceipts.some(
          (r) => r.id !== nextDoc.id && r.documentCode === nextDoc.documentCode
        );
        if (codeCollision) {
          nextDoc.documentCode =
            generateNextReceivingDocumentCode(existingReceipts);
        }
      }

      const committedMappedEpcs: CommittedMappedEpcEvidence[] = [];
      const inventoryMutations: ReceivingInventoryMutationEvidence[] = [];
      const txCreatedEpcIds: string[] = [];

      // Apply domain mutations across positive lines
      for (const line of nextDoc.receiptLines) {
        const qty =
          nextDoc.receivingType === SupplierReceivingType.RFID
            ? line.pendingAcceptedEpcs.length
            : line.sessionQuantity;

        line.sessionQuantity = qty;
        if (qty <= 0) continue;

        let tempCentralDeducted = 0;
        if (plType === 'RETURN_RETAGGING') {
          const authPlLine = livePl.expectedLines.find(
            (plLine) => plLine.lineId === line.packingListLineId
          );
          if (!authPlLine) {
            internalAbortCode = 'AUTHORITATIVE_PL_INTEGRITY_ERROR';
            internalAbortMessage = `Không tìm thấy dòng Packing List "${line.packingListLineId}".`;
            throw new Error('TX_ABORT_MISSING_RETURN_PL_LINE');
          }

          const allocationPlan = planReturnAllocationConsumption(
            working,
            livePl,
            authPlLine,
            qty
          );
          if (!allocationPlan.ok) {
            internalAbortCode = allocationPlan.errorCode;
            internalAbortMessage = allocationPlan.message;
            throw new Error('TX_ABORT_RETURN_ALLOCATION_PLAN_FAILED');
          }

          if (!Array.isArray(working.returnAllocationConsumptions)) {
            working.returnAllocationConsumptions = [];
          }

          for (const slice of allocationPlan.slices) {
            const deductTemp = deductInventoryBucketStrict(
              working.inventoryRecords,
              {
                warehouseId: activeWarehouseId,
                skuId: line.skuId,
                inventoryType: InventoryType.TEMP_CENTRAL,
                sourceReferenceId: slice.sourceTransferDocumentId,
                delta: slice.quantity,
                allowWarehouseLevelFallback: true,
              },
              skuMap
            );
            if (!deductTemp.ok) {
              internalAbortCode = 'INSUFFICIENT_TEMP_CENTRAL_INVENTORY';
              internalAbortMessage = deductTemp.message;
              throw new Error('TX_ABORT_INSUFFICIENT_TEMP_CENTRAL');
            }
            working.inventoryRecords = deductTemp.nextRecords;
            tempCentralDeducted += slice.quantity;

            working.returnAllocationConsumptions.push({
              consumptionId: `RET-CONS-${nextDoc.id}-${slice.allocationId}-${working.returnAllocationConsumptions.length + 1}`,
              allocationId: slice.allocationId,
              packingListId: livePl.id,
              packingListLineId: authPlLine.lineId,
              receivingDocumentId: nextDoc.id,
              sourceTransferDocumentId: slice.sourceTransferDocumentId,
              sourceTransferLineId: slice.sourceTransferLineId,
              warehouseId: activeWarehouseId,
              skuId: line.skuId,
              consumedQuantity: slice.quantity,
              consumedAt: now,
            });
          }
        }

        if (nextDoc.receivingType === SupplierReceivingType.RFID) {
          const targetLocId = verifiedDefaultReceivingLoc;

          for (const candidate of line.pendingAcceptedEpcs) {
            const canonical = canonicalizeReceivingEpcCode(
              candidate.canonicalEpcCode
            );

            // FINAL-F03: Resolve live authoritative batch & tag membership at commit time
            const liveEval = evaluateSingleReceivingTag({
              dataset: working,
              workingReceipt: nextDoc,
              targetLine: line,
              activeWarehouseId,
              rawValue: canonical,
              ignoreCurrentWorkingReceipt: true,
              expectedSourceBatchId: candidate.sourceBatchId,
              expectedSourceBatchTagId: candidate.sourceBatchTagId,
            });
            if (
              !liveEval.isValid ||
              !liveEval.sourceBatchId ||
              !liveEval.sourceBatchCode ||
              !liveEval.sourceBatchTagId
            ) {
              internalAbortCode = 'STALE_OR_INVALID_EPC';
              internalAbortMessage = `EPC ${canonical} không còn hợp lệ tại thời điểm ghi nhận: ${liveEval.reason}`;
              throw new Error('TX_ABORT_STALE_TAG_LINKAGE');
            }

            const newEpcId = `EPC-P10-${canonical}`;
            const newProductEpc: EPC = {
              id: newEpcId,
              epcCode: canonical,
              skuId: line.skuId,
              warehouseId: activeWarehouseId,
              locationId: targetLocId,
              lifecycleState: 'ACTIVE',
              sourceBatchId: liveEval.sourceBatchId,
              sourceBatchTagId: liveEval.sourceBatchTagId,
              firstReceivingDocumentId: nextDoc.id,
              mappedSkuId: line.skuId,
              mappedAt: now,
            };

            working.epcs.push(newProductEpc);
            txCreatedEpcIds.push(newEpcId);

            committedMappedEpcs.push({
              productEpcId: newEpcId,
              canonicalEpcCode: canonical,
              sourceBatchId: liveEval.sourceBatchId,
              sourceBatchCode: liveEval.sourceBatchCode,
              sourceBatchTagId: liveEval.sourceBatchTagId,
              sourceBatchReconciliationRevision:
                liveEval.sourceBatchReconciliationRevision ?? 0,
              packingListLineId: line.packingListLineId,
              mappedSkuId: line.skuId,
              mappedSkuCode: line.skuCode,
              assignedLocationId: targetLocId,
              mappedAt: now,
            });
          }

          const prevQty = getInventoryBucketQuantity(
            working.inventoryRecords,
            {
              warehouseId: activeWarehouseId,
              skuId: line.skuId,
              inventoryType: InventoryType.ACTIVE_RFID,
              locationId: targetLocId,
            },
            skuMap
          );
          working.inventoryRecords = creditInventoryBucketStrict(
            working.inventoryRecords,
            {
              warehouseId: activeWarehouseId,
              skuId: line.skuId,
              inventoryType: InventoryType.ACTIVE_RFID,
              delta: qty,
              locationId: targetLocId,
              sourceReferenceId: nextDoc.id,
            },
            skuMap
          );
          const nextQty = prevQty + qty;

          inventoryMutations.push({
            warehouseId: activeWarehouseId,
            locationId: targetLocId,
            inventoryType: InventoryType.ACTIVE_RFID,
            skuId: line.skuId,
            skuCode: line.skuCode,
            previousQuantity: prevQty,
            addedQuantity: qty,
            resultingQuantity: nextQty,
            tempCentralDeducted:
              tempCentralDeducted > 0 ? tempCentralDeducted : undefined,
          });
        } else {
          // NON_RFID: update weightedAverageCost across active Non-RFID holdings & credit ACTIVE_NON_RFID
          const liveSku = working.skus.find((s) => s.id === line.skuId);
          const prevWac = liveSku?.weightedAverageCost ?? null;
          let nextWac = prevWac;

          if (
            liveSku &&
            line.unitCost !== null &&
            Number.isFinite(line.unitCost)
          ) {
            let existingTotalActiveNonRfidQty = 0;
            for (const wh of working.warehouses) {
              existingTotalActiveNonRfidQty += getInventoryBucketQuantity(
                working.inventoryRecords,
                {
                  warehouseId: wh.id,
                  skuId: line.skuId,
                  inventoryType: InventoryType.ACTIVE_NON_RFID,
                },
                skuMap
              );
            }

            nextWac = computeWeightedAverageCost({
              existingQuantity: existingTotalActiveNonRfidQty,
              existingAverageCost: prevWac,
              incomingQuantity: qty,
              incomingUnitCost: line.unitCost,
            });
            liveSku.weightedAverageCost = nextWac;
          }

          const prevQty = getInventoryBucketQuantity(
            working.inventoryRecords,
            {
              warehouseId: activeWarehouseId,
              skuId: line.skuId,
              inventoryType: InventoryType.ACTIVE_NON_RFID,
              locationId: null,
            },
            skuMap
          );
          working.inventoryRecords = creditInventoryBucketStrict(
            working.inventoryRecords,
            {
              warehouseId: activeWarehouseId,
              skuId: line.skuId,
              inventoryType: InventoryType.ACTIVE_NON_RFID,
              delta: qty,
              locationId: null,
              sourceReferenceId: nextDoc.id,
            },
            skuMap
          );

          inventoryMutations.push({
            warehouseId: activeWarehouseId,
            locationId: null,
            inventoryType: InventoryType.ACTIVE_NON_RFID,
            skuId: line.skuId,
            skuCode: line.skuCode,
            previousQuantity: prevQty,
            addedQuantity: qty,
            resultingQuantity: prevQty + qty,
            tempCentralDeducted:
              tempCentralDeducted > 0 ? tempCentralDeducted : undefined,
            previousWeightedAverageCost: prevWac,
            resultingWeightedAverageCost: nextWac,
          });
        }
      }

      // Transition Packing List WAITING_RECEIPT -> RECEIVING (NEVER auto-close on Mobile)
      const previousPlStatus = livePl.status;
      const resultingPlStatus =
        livePl.status === PackingListStatus.WAITING_RECEIPT
          ? PackingListStatus.RECEIVING
          : livePl.status;

      livePl.status = resultingPlStatus;
      if (!livePl.receivedDate) {
        livePl.receivedDate = now.slice(0, 10);
      }
      livePl.updatedAt = now;

      const resolvedActorId =
        actor?.actorId ?? actor?.id ?? params.actorId ?? P10_DEFAULT_ACTOR.id;
      const resolvedActorName =
        actor?.actorName ??
        actor?.name ??
        params.actorName ??
        P10_DEFAULT_ACTOR.name;
      const resolvedActorRole = perm.resolvedRole;

      const preCompletionReceipts = working.receivingDocuments.filter(
        isSupplierReceivingDocument
      );
      const preCompletionPlSummary = computePackingListSummary(
        livePl,
        preCompletionReceipts
      );
      const excessByPlLineId = new Map(
        txElig.excessLines.map((ex) => [ex.packingListLineId, ex])
      );
      const lineSnapshots = nextDoc.receiptLines
        .filter((line) => line.sessionQuantity > 0)
        .map((line) => {
          const plAcc = preCompletionPlSummary.lineTotalsById.get(
            line.packingListLineId
          );
          const expectedQuantity = plAcc?.expectedQuantity ?? 0;
          const priorReceivedBeforeReceipt = plAcc?.receivedQuantity ?? 0;
          const remainingBeforeReceipt =
            plAcc?.remainingQuantity ??
            Math.max(0, expectedQuantity - priorReceivedBeforeReceipt);
          const ex = excessByPlLineId.get(line.packingListLineId);
          return {
            packingListLineId: line.packingListLineId,
            skuId: line.skuId,
            skuCode: line.skuCode,
            expectedQuantity,
            priorReceivedBeforeReceipt,
            receivedInThisReceipt: line.sessionQuantity,
            resultingCumulativeReceived:
              priorReceivedBeforeReceipt + line.sessionQuantity,
            remainingBeforeReceipt,
            excessDelta:
              ex?.excessDelta ??
              Math.max(0, line.sessionQuantity - remainingBeforeReceipt),
          };
        });

      const completionRecord: SupplierReceivingCompletionRecord = {
        completionId: `P10-CMP-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 6)
          .toUpperCase()}`,
        completionOperationId: opId || `OP-${nextDoc.id}`,
        reviewedCompletionSignature: reviewedCompletionSignature.trim(),
        completedAt: now,
        completedById: resolvedActorId,
        completedByName: resolvedActorName,
        totalReceivedUnits: txElig.totalUnits,
        totalPositiveSkuLines: txElig.positiveSkuLineCount,
        totalReceiptValue: txElig.totalReceiptValue,
        packingListPreviousStatus: previousPlStatus,
        packingListResultingStatus: resultingPlStatus,
        committedMappedEpcs,
        inventoryMutations,
        excessLinesSummary: txElig.excessLines.map((ex) => ({
          packingListLineId: ex.packingListLineId,
          skuId: ex.skuId,
          skuCode: ex.skuCode,
          remainingBeforeReceipt: ex.remainingBeforeReceipt,
          receivedInThisReceipt: ex.receivedInThisReceipt,
          excessDelta: ex.excessDelta,
        })),
        lineSnapshots,
      };

      nextDoc.status = SupplierReceivingStatus.COMPLETED;
      nextDoc.updatedAt = now;
      nextDoc.completedAt = now;
      nextDoc.completionEvidence = completionRecord;

      if (txExistingIdx >= 0) {
        working.receivingDocuments[txExistingIdx] = nextDoc;
      } else {
        working.receivingDocuments.push(nextDoc);
      }

      const auditSeq = (working.auditEvents?.length ?? 0) + 1;
      appendAuditEvent(working, {
        eventId: `AUD-P10-CMP-${auditSeq}-${nextDoc.id}`,
        eventType: 'SUPPLIER_RECEIVING_COMPLETED',
        moduleId: 'P10',
        warehouseId: activeWarehouseId,
        actorId: resolvedActorId,
        actorName: resolvedActorName,
        actorRole: resolvedActorRole,
        entityType: 'RECEIVING_DOCUMENT',
        entityId: nextDoc.id,
        documentCode: nextDoc.documentCode,
        afterState: {
          packingListId: livePl.id,
          packingListType: plType,
          receivingType: nextDoc.receivingType,
          totalReceivedUnits: txElig.totalUnits,
          defaultReceivingLocationId:
            nextDoc.receivingType === SupplierReceivingType.RFID
              ? verifiedDefaultReceivingLoc
              : null,
          excessLineCount: txElig.excessLines.length,
        },
        summary: `Hoàn thành phiếu nhập ${nextDoc.documentCode} (${nextDoc.receivingType}) cho ${livePl.documentCode}: +${txElig.totalUnits} SP`,
        occurredAt: now,
      });

      if (txElig.excessLines.length > 0) {
        const totalExcessUnits = txElig.excessLines.reduce(
          (sum, ex) => sum + ex.excessDelta,
          0
        );
        const discSeq = (working.discrepancyEvents?.length ?? 0) + 1;
        appendDiscrepancyEvent(working, {
          discrepancyId: `DSC-P10-EXC-${discSeq}-${nextDoc.id}`,
          category: 'EXCESS',
          moduleId: 'P10',
          warehouseId: activeWarehouseId,
          documentId: nextDoc.id,
          documentCode: nextDoc.documentCode,
          skuId: txElig.excessLines[0].skuId,
          expectedValue: txElig.excessLines[0].remainingBeforeReceipt,
          observedValue: txElig.excessLines[0].receivedInThisReceipt,
          deltaQuantity: totalExcessUnits,
          resolutionStatus: 'OPEN',
          summary: `Nhập dư +${totalExcessUnits} SP trên phiếu ${nextDoc.documentCode} (${livePl.documentCode})`,
          actorId: resolvedActorId,
          occurredAt: now,
        });

        const ntfSeq = (working.notificationIntents?.length ?? 0) + 1;
        appendNotificationIntent(working, {
          notificationId: `NTF-P10-EXC-${ntfSeq}-${nextDoc.id}`,
          channel: 'IN_APP_ALERT',
          recipientRole: 'WAREHOUSE_MANAGER',
          targetWarehouseId: activeWarehouseId,
          moduleId: 'P10',
          triggerType: 'RECEIVING_EXCESS',
          relatedDocumentId: nextDoc.id,
          relatedDocumentCode: nextDoc.documentCode,
          title: `Cảnh báo nhập dư ${nextDoc.documentCode} (${livePl.documentCode})`,
          message: `Phiếu nhập ${nextDoc.documentCode} ghi nhận vượt số lượng dự kiến +${totalExcessUnits} sản phẩm trên ${txElig.excessLines.length} dòng SKU.`,
          deliveryStatus: 'SIMULATED_NOTIFICATION',
          createdAt: now,
        });
      }

      if (simulateFailure) {
        internalAbortCode = 'SIMULATED_COMMIT_FAILURE';
        internalAbortMessage =
          'Mô phỏng lỗi giao dịch nội bộ — đã hoàn tác toàn bộ dữ liệu.';
        throw new Error('TX_ABORT_SIMULATED_FAILURE');
      }

      committedDoc = cloneReceivingDocument(nextDoc);
      committedPl = JSON.parse(JSON.stringify(livePl)) as PackingListDocument;
      createdEpcIds = txCreatedEpcIds;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !committedDoc) {
    if (internalAbortCode) {
      return {
        success: false,
        errorCode: internalAbortCode,
        errorMessage:
          internalAbortMessage ?? 'Không thể hoàn thành phiếu nhập hàng.',
      };
    }
    return {
      success: false,
      errorCode: 'PERSISTENCE_FAILED',
      errorMessage:
        commitRes.persistenceError ??
        commitRes.updaterError ??
        'Lỗi lưu trữ thiết bị — giao dịch đã được hoàn tác an toàn, không có dữ liệu nào bị ghi nhận một nửa.',
    };
  }

  return {
    success: true,
    alreadyCompleted: false,
    document: committedDoc,
    updatedPackingList: committedPl,
    createdEpcIds,
  };
}
