/**
 * Phase 08 — Human-Led UI/UX Refinement #17 (Part C):
 * Global Read-Only Single-EPC Document Lookup Service across all 8 RFID Document List screens.
 *
 * Architectural Invariants:
 * 1. Strictly READ-ONLY: never mutates EPC Master, Inventory, Auto-Fix ledgers, or Document states.
 * 2. Single-EPC exact canonical lookup (not continuous multi-EPC raw scan).
 * 3. Strictly respects `activeWarehouseId` and `checkActorPermission` RBAC + warehouse scope.
 * 4. Matches ONLY authoritative valid EPC relationships (excludes invalid/removed scan observations).
 * 5. Packing List (`P10_PACKING_LIST`) matches ONLY deterministic EPC / receiving provenance —
 *    NEVER fabricates a match merely because a Packing List contains the EPC's `skuId`.
 */

import {
  EpcBatchDocument,
  isEpcBatchDocument,
} from '../../domain/models/epcBatch';
import {
  EpcDisposalDocument,
  isEpcDisposalDocument,
} from '../../domain/models/epcDisposal';
import {
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
} from '../../domain/models/packingReceiving';
import {
  AppCapability,
  checkActorPermission,
  DEFAULT_DEMO_ACTOR,
  PermissionCheckInputActor,
} from '../../domain/models/permissions';
import {
  isStocktakeDocument,
  StocktakeDocument,
  StocktakeLocationEntry,
} from '../../domain/models/stocktake';
import {
  isTransferDocument,
  TransferDocument,
  TransferStatus,
} from '../../domain/models/transfer';
import { SharedDomainDataset } from '../../domain/models/types';
import { getNormalizedLocationTransfersForWarehouse } from '../../modules/location-transfer/services/locationTransferListSelectors';
import { isValidP1Outcome } from '../../modules/transfer-out/services/transferScanValidator';

export type DocumentEpcLookupModuleKey =
  | 'P8_EPC_BATCH'
  | 'P10_PACKING_LIST'
  | 'P10_RECEIVING_DOCUMENT'
  | 'P1_TRANSFER_OUT'
  | 'P2_TRANSFER_IN'
  | 'P5_STOCKTAKE'
  | 'P3_LOCATION_TRANSFER'
  | 'P7_EPC_DISPOSAL';

export type SingleEpcDocumentLookupOutcome =
  | 'EXISTS_WITH_MATCHES'
  | 'EXISTS_NO_MODULE_MATCH'
  | 'NOT_IN_SYSTEM'
  | 'INVALID_FORMAT'
  | 'PERMISSION_DENIED'
  | 'LOOKUP_ERROR';

export interface SingleEpcFormatValidationResult {
  valid: boolean;
  canonicalEpcCode: string;
  errorMessage: string | null;
}

export interface SingleEpcDocumentLookupParams {
  dataset: SharedDomainDataset;
  moduleKey: DocumentEpcLookupModuleKey;
  rawEpcInput: string;
  activeWarehouseId: string;
  actor?: PermissionCheckInputActor | null;
  /** Optional QA hook to verify Case 06 lookup failure & retry UX */
  simulateLookupError?: boolean;
}

export interface SingleEpcDocumentLookupResult {
  outcome: SingleEpcDocumentLookupOutcome;
  moduleKey: DocumentEpcLookupModuleKey;
  activeWarehouseId: string;
  rawEpcInput: string;
  canonicalEpcCode: string;
  epcExistsInSystem: boolean;
  /** Deduplicated authoritative matched document IDs in current module & warehouse */
  matchedDocumentIds: string[];
  /** For P2_TRANSFER_IN: matched inbound TransferDocument IDs */
  matchedTransferIds: string[];
  /** For P2_TRANSFER_IN: matched CancelledReceivingAttemptRecord attemptIds */
  matchedCancelledAttemptIds: string[];
  /** Human-readable Vietnamese message for empty/error states */
  message: string;
}

export interface EpcLookupSampleCandidate {
  epcCode: string;
  label: string;
  category: 'MATCH_CURRENT_MODULE' | 'EXISTS_OTHER_OR_NO_DOC' | 'NOT_IN_SYSTEM';
}

export const MODULE_LOOKUP_LABELS: Readonly<
  Record<DocumentEpcLookupModuleKey, string>
> = {
  P8_EPC_BATCH: 'Danh sách Lô EPC',
  P10_PACKING_LIST: 'Danh sách Phiếu đóng gói',
  P10_RECEIVING_DOCUMENT: 'Danh sách Nhập hàng',
  P1_TRANSFER_OUT: 'Danh sách Chuyển hàng',
  P2_TRANSFER_IN: 'Danh sách Nhận hàng',
  P5_STOCKTAKE: 'Danh sách Phiếu Kiểm kê',
  P3_LOCATION_TRANSFER: 'Danh sách Chuyển vị trí',
  P7_EPC_DISPOSAL: 'Danh sách Phiếu Xuất huỷ',
};

export function getRequiredCapabilityForDocumentLookup(
  moduleKey: DocumentEpcLookupModuleKey
): AppCapability {
  switch (moduleKey) {
    case 'P8_EPC_BATCH':
      return AppCapability.RECONCILE_EPC_BATCH;
    case 'P10_PACKING_LIST':
    case 'P10_RECEIVING_DOCUMENT':
      return AppCapability.RECEIVE_PACKING_LIST;
    case 'P1_TRANSFER_OUT':
      return AppCapability.CREATE_TRANSFER;
    case 'P2_TRANSFER_IN':
      return AppCapability.RECEIVE_TRANSFER;
    case 'P5_STOCKTAKE':
      return AppCapability.STOCKTAKE;
    case 'P3_LOCATION_TRANSFER':
      return AppCapability.TRANSFER_LOCATION;
    case 'P7_EPC_DISPOSAL':
      return AppCapability.DISPOSE_EPC;
  }
}

export function normalizeLookupEpcCode(raw: string | null | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

/**
 * Validates that a single-EPC lookup capture contains exactly ONE valid-format EPC token
 * (rejects empty strings, multi-line/whitespace-separated multi-tag dumps, and non-EPC characters).
 */
export function validateSingleEpcLookupFormat(
  rawInput: string | null | undefined
): SingleEpcFormatValidationResult {
  const canonical = normalizeLookupEpcCode(rawInput);
  if (!canonical) {
    return {
      valid: false,
      canonicalEpcCode: '',
      errorMessage: 'Vui lòng quét hoặc nhập 01 mã EPC hợp lệ để tìm phiếu.',
    };
  }

  if (/\s/.test(canonical) || canonical.includes(',') || canonical.includes(';')) {
    return {
      valid: false,
      canonicalEpcCode: canonical,
      errorMessage:
        'Chỉ hỗ trợ tra cứu đúng 01 mã EPC mỗi lượt quét (không nhập nhiều EPC cùng lúc).',
    };
  }

  if (
    canonical.length < 3 ||
    canonical.length > 64 ||
    !/^[A-Z0-9][A-Z0-9._:-]*$/.test(canonical)
  ) {
    return {
      valid: false,
      canonicalEpcCode: canonical,
      errorMessage: 'Định dạng mã EPC không hợp lệ.',
    };
  }

  return {
    valid: true,
    canonicalEpcCode: canonical,
    errorMessage: null,
  };
}

function epcMatchesBatchAuthoritatively(
  batch: EpcBatchDocument,
  canonicalEpc: string
): boolean {
  if (
    batch.expectedEpcMemberships.some(
      (m) => normalizeLookupEpcCode(m.canonicalEpcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    batch.recordedValidResults.some(
      (r) =>
        !r.revokedAt &&
        !r.revokedByOperationId &&
        normalizeLookupEpcCode(r.canonicalEpcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    batch.completionHistory.some((comp) =>
      comp.confirmedEvidence.some(
        (r) =>
          !r.revokedAt &&
          !r.revokedByOperationId &&
          normalizeLookupEpcCode(r.canonicalEpcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }
  return false;
}

function epcMatchesSupplierReceivingAuthoritatively(
  doc: SupplierReceivingDocument,
  canonicalEpc: string
): boolean {
  if (
    doc.receiptLines.some((line) =>
      line.pendingAcceptedEpcs.some(
        (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }

  if (
    doc.completionEvidence?.committedMappedEpcs.some(
      (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
    )
  ) {
    return true;
  }

  const frozenData = doc.cancellationSnapshot?.frozenData;
  if (
    frozenData?.receiptLines?.some((line) =>
      line.pendingAcceptedEpcs.some(
        (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }
  if (
    frozenData?.frozenSkuLines?.some((line) =>
      line.pendingAcceptedEpcs.some(
        (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }

  return false;
}

function epcMatchesPackingListDeterministically(
  pl: PackingListDocument,
  canonicalEpc: string,
  warehouseReceipts: SupplierReceivingDocument[],
  dataset: SharedDomainDataset
): boolean {
  // 1. Direct linkage via any non-cancelled SupplierReceivingDocument of this Packing List
  const linkedReceipts = warehouseReceipts.filter(
    (r) =>
      r.packingListId === pl.id &&
      r.status !== SupplierReceivingStatus.CANCELLED
  );

  for (const receipt of linkedReceipts) {
    if (
      receipt.receiptLines.some((line) =>
        line.pendingAcceptedEpcs.some(
          (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
        )
      )
    ) {
      return true;
    }
    if (
      receipt.completionEvidence?.committedMappedEpcs.some(
        (c) => normalizeLookupEpcCode(c.canonicalEpcCode) === canonicalEpc
      )
    ) {
      return true;
    }
  }

  // 2. Deterministic provenance via EPC Master firstReceivingDocumentId -> receipt of this Packing List
  const linkedReceiptIds = new Set(linkedReceipts.map((r) => r.id));
  if (linkedReceiptIds.size > 0) {
    const masterEpc = dataset.epcs.find(
      (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
    );
    if (
      masterEpc?.firstReceivingDocumentId &&
      linkedReceiptIds.has(masterEpc.firstReceivingDocumentId)
    ) {
      return true;
    }
  }

  // STRICT RULE: NEVER match Packing List merely by SKU coincidence!
  return false;
}

function epcMatchesOutboundTransferAuthoritatively(
  doc: TransferDocument,
  canonicalEpc: string
): boolean {
  if (
    doc.handoff?.dispatchedEpcs.some(
      (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    doc.returnTransferEpcs?.some(
      (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    doc.rfidLines.some((line) =>
      line.recordedEpcs.some(
        (rec) =>
          isValidP1Outcome(rec.validationOutcome) &&
          normalizeLookupEpcCode(rec.epcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }
  if (
    doc.cancellationSnapshot?.frozenData?.rfidLines?.some((line) =>
      line.recordedEpcs.some(
        (rec) =>
          isValidP1Outcome(rec.validationOutcome) &&
          normalizeLookupEpcCode(rec.epcCode) === canonicalEpc
      )
    )
  ) {
    return true;
  }
  return false;
}

function epcMatchesStocktakeLocationAuthoritatively(
  loc: StocktakeLocationEntry,
  canonicalEpc: string
): boolean {
  if (
    loc.expectedEpcs.some(
      (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    loc.confirmedResult?.observedEpcs.some(
      (o) => o.isValid && normalizeLookupEpcCode(o.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    loc.draftWorkingResult?.observedEpcs.some(
      (o) => o.isValid && normalizeLookupEpcCode(o.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  return false;
}

function epcMatchesStocktakeAuthoritatively(
  doc: StocktakeDocument,
  canonicalEpc: string
): boolean {
  if (
    doc.selectedLocations.some((loc) =>
      epcMatchesStocktakeLocationAuthoritatively(loc, canonicalEpc)
    )
  ) {
    return true;
  }
  const frozenLocations =
    doc.cancellationSnapshot?.frozenData?.selectedLocations ?? [];
  if (
    frozenLocations.some((loc) =>
      epcMatchesStocktakeLocationAuthoritatively(loc, canonicalEpc)
    )
  ) {
    return true;
  }
  return false;
}

function epcMatchesDisposalAuthoritatively(
  doc: EpcDisposalDocument,
  canonicalEpc: string
): boolean {
  if (
    doc.acceptedEpcLines.some(
      (l) => normalizeLookupEpcCode(l.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    doc.finalDisposalEvidence.some(
      (l) => normalizeLookupEpcCode(l.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  if (
    doc.cancellationSnapshot?.frozenData?.acceptedEpcLines?.some(
      (l) => normalizeLookupEpcCode(l.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether an EPC exists anywhere in authoritative system records
 * (EPC Master, Supplier EPC Batches, or authoritative valid document records)
 * without leaking cross-warehouse document details.
 */
export function checkEpcExistsAnywhereInSystem(
  dataset: SharedDomainDataset,
  rawOrCanonicalEpc: string
): boolean {
  const canonicalEpc = normalizeLookupEpcCode(rawOrCanonicalEpc);
  if (!canonicalEpc) return false;

  if (
    dataset.epcs.some(
      (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
    )
  ) {
    return true;
  }

  for (const rawBatch of dataset.epcBatches) {
    if (
      isEpcBatchDocument(rawBatch) &&
      epcMatchesBatchAuthoritatively(rawBatch, canonicalEpc)
    ) {
      return true;
    }
  }

  for (const rawReceipt of dataset.receivingDocuments) {
    if (
      isSupplierReceivingDocument(rawReceipt) &&
      epcMatchesSupplierReceivingAuthoritatively(rawReceipt, canonicalEpc)
    ) {
      return true;
    }
  }

  for (const rawTransfer of dataset.transferDocuments) {
    if (!isTransferDocument(rawTransfer)) continue;
    if (epcMatchesOutboundTransferAuthoritatively(rawTransfer, canonicalEpc)) {
      return true;
    }
    if (
      rawTransfer.receipt?.recordedValidEpcs.some(
        (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
      ) ||
      rawTransfer.receipt?.recordedUnexpectedEligibleEpcs?.some(
        (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
      )
    ) {
      return true;
    }
  }

  for (const rawStocktake of dataset.stocktakeDocuments) {
    if (
      isStocktakeDocument(rawStocktake) &&
      epcMatchesStocktakeAuthoritatively(rawStocktake, canonicalEpc)
    ) {
      return true;
    }
  }

  for (const op of dataset.locationTransferOperations ?? []) {
    if (
      op.movedEpcCodes.some(
        (c) => normalizeLookupEpcCode(c) === canonicalEpc
      ) ||
      (op.movedEpcDetails ?? []).some(
        (d) => normalizeLookupEpcCode(d.epcCode) === canonicalEpc
      )
    ) {
      return true;
    }
  }

  for (const rawDisposal of dataset.disposalDocuments) {
    if (
      isEpcDisposalDocument(rawDisposal) &&
      epcMatchesDisposalAuthoritatively(rawDisposal, canonicalEpc)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Executes a single-EPC read-only document lookup scoped strictly to `moduleKey`,
 * `activeWarehouseId`, and the caller's `actor` permissions.
 */
export function lookupDocumentsBySingleEpc(
  params: SingleEpcDocumentLookupParams
): SingleEpcDocumentLookupResult {
  const {
    dataset,
    moduleKey,
    rawEpcInput,
    activeWarehouseId,
    simulateLookupError = false,
  } = params;

  const formatCheck = validateSingleEpcLookupFormat(rawEpcInput);
  if (!formatCheck.valid) {
    return {
      outcome: 'INVALID_FORMAT',
      moduleKey,
      activeWarehouseId,
      rawEpcInput,
      canonicalEpcCode: formatCheck.canonicalEpcCode,
      epcExistsInSystem: false,
      matchedDocumentIds: [],
      matchedTransferIds: [],
      matchedCancelledAttemptIds: [],
      message: formatCheck.errorMessage ?? 'Định dạng mã EPC không hợp lệ.',
    };
  }

  const canonicalEpc = formatCheck.canonicalEpcCode;
  const effectiveActor =
    params.actor === undefined ? DEFAULT_DEMO_ACTOR : params.actor;
  const requiredCapability = getRequiredCapabilityForDocumentLookup(moduleKey);
  const perm = checkActorPermission(
    effectiveActor,
    requiredCapability,
    activeWarehouseId
  );

  if (!perm.allowed) {
    return {
      outcome: 'PERMISSION_DENIED',
      moduleKey,
      activeWarehouseId,
      rawEpcInput,
      canonicalEpcCode: canonicalEpc,
      epcExistsInSystem: false,
      matchedDocumentIds: [],
      matchedTransferIds: [],
      matchedCancelledAttemptIds: [],
      message:
        perm.message ??
        'Tài khoản hiện tại không có quyền tra cứu phiếu tại phân hệ hoặc kho này.',
    };
  }

  if (simulateLookupError) {
    return {
      outcome: 'LOOKUP_ERROR',
      moduleKey,
      activeWarehouseId,
      rawEpcInput,
      canonicalEpcCode: canonicalEpc,
      epcExistsInSystem: false,
      matchedDocumentIds: [],
      matchedTransferIds: [],
      matchedCancelledAttemptIds: [],
      message: 'Không thể tra cứu phiếu theo EPC lúc này. Vui lòng thử lại.',
    };
  }

  try {
    const matchedDocIdSet = new Set<string>();
    const matchedTransferIdSet = new Set<string>();
    const matchedCancelledAttemptIdSet = new Set<string>();

    switch (moduleKey) {
      case 'P8_EPC_BATCH': {
        for (const raw of dataset.epcBatches) {
          if (!isEpcBatchDocument(raw)) continue;
          if (raw.warehouseId !== activeWarehouseId) continue;
          if (epcMatchesBatchAuthoritatively(raw, canonicalEpc)) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }

      case 'P10_PACKING_LIST': {
        const warehouseReceipts = dataset.receivingDocuments
          .filter(isSupplierReceivingDocument)
          .filter((r) => r.warehouseId === activeWarehouseId);

        for (const raw of dataset.packingLists) {
          if (!isPackingListDocument(raw)) continue;
          if (raw.warehouseId !== activeWarehouseId) continue;
          if (
            raw.status !== PackingListStatus.WAITING_RECEIPT &&
            raw.status !== PackingListStatus.RECEIVING
          ) {
            continue;
          }
          if (
            epcMatchesPackingListDeterministically(
              raw,
              canonicalEpc,
              warehouseReceipts,
              dataset
            )
          ) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }

      case 'P10_RECEIVING_DOCUMENT': {
        for (const raw of dataset.receivingDocuments) {
          if (!isSupplierReceivingDocument(raw)) continue;
          if (raw.warehouseId !== activeWarehouseId) continue;
          if (epcMatchesSupplierReceivingAuthoritatively(raw, canonicalEpc)) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }

      case 'P1_TRANSFER_OUT': {
        for (const raw of dataset.transferDocuments) {
          if (!isTransferDocument(raw)) continue;
          if (raw.sourceWarehouseId !== activeWarehouseId) continue;
          if (raw.transferOrigin === 'AUTO_CORRECTION') continue;
          if (epcMatchesOutboundTransferAuthoritatively(raw, canonicalEpc)) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }

      case 'P2_TRANSFER_IN': {
        for (const raw of dataset.transferDocuments) {
          if (!isTransferDocument(raw)) continue;
          if (raw.transferOrigin === 'AUTO_CORRECTION') continue;

          // Active / completed inbound transfer
          if (
            raw.destinationWarehouseId === activeWarehouseId &&
            raw.status !== TransferStatus.DRAFT &&
            raw.status !== TransferStatus.CANCELLED &&
            raw.handoff !== null
          ) {
            const matchesDispatched = raw.handoff.dispatchedEpcs.some(
              (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
            );
            const matchesValidRecorded = Boolean(
              raw.receipt?.recordedValidEpcs.some(
                (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
              )
            );
            const matchesUnexpectedEligible = Boolean(
              raw.receipt?.recordedUnexpectedEligibleEpcs?.some(
                (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
              )
            );
            if (
              matchesDispatched ||
              matchesValidRecorded ||
              matchesUnexpectedEligible
            ) {
              matchedTransferIdSet.add(raw.id);
              matchedDocIdSet.add(raw.id);
            }
          }

          // Archived cancelled receiving attempts in this destination warehouse
          for (const attempt of raw.cancelledReceivingAttempts ?? []) {
            if (attempt.destinationWarehouseId !== activeWarehouseId) continue;
            const frozen = attempt.snapshot?.frozenData;
            const expectedList =
              frozen?.dispatchedEpcsSnapshot ??
              frozen?.expectedDispatchedEpcs ??
              raw.handoff?.dispatchedEpcs ??
              [];
            const matchesAttempt =
              Boolean(
                frozen?.recordedValidEpcs?.some(
                  (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
                )
              ) ||
              Boolean(
                frozen?.recordedUnexpectedEligibleEpcs?.some(
                  (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
                )
              ) ||
              expectedList.some(
                (e) => normalizeLookupEpcCode(e.epcCode) === canonicalEpc
              );

            if (matchesAttempt) {
              matchedCancelledAttemptIdSet.add(attempt.attemptId);
              matchedDocIdSet.add(`CANCELLED_ATTEMPT:${attempt.attemptId}`);
            }
          }
        }
        break;
      }

      case 'P5_STOCKTAKE': {
        for (const raw of dataset.stocktakeDocuments) {
          if (!isStocktakeDocument(raw)) continue;
          if (raw.warehouseId !== activeWarehouseId) continue;
          if (epcMatchesStocktakeAuthoritatively(raw, canonicalEpc)) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }

      case 'P3_LOCATION_TRANSFER': {
        const movements = getNormalizedLocationTransfersForWarehouse(
          dataset,
          activeWarehouseId
        );
        for (const item of movements) {
          const matchesMoved =
            item.record.movedEpcCodes.some(
              (c) => normalizeLookupEpcCode(c) === canonicalEpc
            ) ||
            item.movedEpcDetails.some(
              (d) => normalizeLookupEpcCode(d.epcCode) === canonicalEpc
            );
          if (matchesMoved) {
            matchedDocIdSet.add(item.operationId);
          }
        }
        break;
      }

      case 'P7_EPC_DISPOSAL': {
        for (const raw of dataset.disposalDocuments) {
          if (!isEpcDisposalDocument(raw)) continue;
          if (raw.warehouseId !== activeWarehouseId) continue;
          if (epcMatchesDisposalAuthoritatively(raw, canonicalEpc)) {
            matchedDocIdSet.add(raw.id);
          }
        }
        break;
      }
    }

    const matchedDocumentIds = Array.from(matchedDocIdSet);
    const matchedTransferIds = Array.from(matchedTransferIdSet);
    const matchedCancelledAttemptIds = Array.from(matchedCancelledAttemptIdSet);

    if (matchedDocumentIds.length > 0) {
      return {
        outcome: 'EXISTS_WITH_MATCHES',
        moduleKey,
        activeWarehouseId,
        rawEpcInput,
        canonicalEpcCode: canonicalEpc,
        epcExistsInSystem: true,
        matchedDocumentIds,
        matchedTransferIds,
        matchedCancelledAttemptIds,
        message: `Tìm thấy ${matchedDocumentIds.length} phiếu.`,
      };
    }

    const existsInSystem = checkEpcExistsAnywhereInSystem(dataset, canonicalEpc);
    if (existsInSystem) {
      return {
        outcome: 'EXISTS_NO_MODULE_MATCH',
        moduleKey,
        activeWarehouseId,
        rawEpcInput,
        canonicalEpcCode: canonicalEpc,
        epcExistsInSystem: true,
        matchedDocumentIds: [],
        matchedTransferIds: [],
        matchedCancelledAttemptIds: [],
        message: 'Không tìm thấy phiếu nào liên quan đến EPC này.',
      };
    }

    return {
      outcome: 'NOT_IN_SYSTEM',
      moduleKey,
      activeWarehouseId,
      rawEpcInput,
      canonicalEpcCode: canonicalEpc,
      epcExistsInSystem: false,
      matchedDocumentIds: [],
      matchedTransferIds: [],
      matchedCancelledAttemptIds: [],
      message: 'EPC không tồn tại trong hệ thống.',
    };
  } catch {
    return {
      outcome: 'LOOKUP_ERROR',
      moduleKey,
      activeWarehouseId,
      rawEpcInput,
      canonicalEpcCode: canonicalEpc,
      epcExistsInSystem: false,
      matchedDocumentIds: [],
      matchedTransferIds: [],
      matchedCancelledAttemptIds: [],
      message: 'Đã xảy ra lỗi khi tra cứu EPC. Vui lòng thử lại.',
    };
  }
}

/**
 * Builds deterministic prototype single-EPC test candidates for the Single-EPC Lookup Scanner modal
 * so operators and QA can test 1-EPC auto-capture across all 3 canonical outcomes.
 */
export function buildModuleEpcLookupSampleCandidates(
  dataset: SharedDomainDataset,
  moduleKey: DocumentEpcLookupModuleKey,
  activeWarehouseId: string,
  actor?: PermissionCheckInputActor | null
): EpcLookupSampleCandidate[] {
  const candidatePool: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (raw: string | null | undefined) => {
    const code = normalizeLookupEpcCode(raw);
    if (!code || seen.has(code)) return;
    seen.add(code);
    candidatePool.push(code);
  };

  for (const e of dataset.epcs) pushUnique(e.epcCode);
  for (const rawBatch of dataset.epcBatches) {
    if (!isEpcBatchDocument(rawBatch)) continue;
    for (const m of rawBatch.expectedEpcMemberships.slice(0, 6)) {
      pushUnique(m.canonicalEpcCode);
    }
  }
  for (const rawReceipt of dataset.receivingDocuments) {
    if (!isSupplierReceivingDocument(rawReceipt)) continue;
    for (const line of rawReceipt.receiptLines) {
      for (const c of line.pendingAcceptedEpcs.slice(0, 3)) {
        pushUnique(c.canonicalEpcCode);
      }
    }
    for (const c of rawReceipt.completionEvidence?.committedMappedEpcs.slice(0, 3) ??
      []) {
      pushUnique(c.canonicalEpcCode);
    }
  }
  for (const rawTransfer of dataset.transferDocuments) {
    if (!isTransferDocument(rawTransfer)) continue;
    for (const d of rawTransfer.handoff?.dispatchedEpcs.slice(0, 3) ?? []) {
      pushUnique(d.epcCode);
    }
    for (const line of rawTransfer.rfidLines) {
      for (const rec of line.recordedEpcs.slice(0, 3)) {
        pushUnique(rec.epcCode);
      }
    }
  }
  for (const rawStocktake of dataset.stocktakeDocuments) {
    if (!isStocktakeDocument(rawStocktake)) continue;
    for (const loc of rawStocktake.selectedLocations) {
      for (const e of loc.expectedEpcs.slice(0, 3)) {
        pushUnique(e.epcCode);
      }
    }
  }
  for (const op of dataset.locationTransferOperations ?? []) {
    for (const c of op.movedEpcCodes.slice(0, 3)) pushUnique(c);
  }
  for (const rawDisposal of dataset.disposalDocuments) {
    if (!isEpcDisposalDocument(rawDisposal)) continue;
    for (const l of rawDisposal.acceptedEpcLines.slice(0, 3)) {
      pushUnique(l.epcCode);
    }
    for (const l of rawDisposal.finalDisposalEvidence.slice(0, 3)) {
      pushUnique(l.epcCode);
    }
  }

  let matchedSample: string | null = null;
  let existingNoMatchSample: string | null = null;

  for (const epcCode of candidatePool) {
    const res = lookupDocumentsBySingleEpc({
      dataset,
      moduleKey,
      rawEpcInput: epcCode,
      activeWarehouseId,
      actor,
    });
    if (!matchedSample && res.outcome === 'EXISTS_WITH_MATCHES') {
      matchedSample = epcCode;
    } else if (
      !existingNoMatchSample &&
      res.outcome === 'EXISTS_NO_MODULE_MATCH'
    ) {
      existingNoMatchSample = epcCode;
    }
    if (matchedSample && existingNoMatchSample) break;
  }

  const results: EpcLookupSampleCandidate[] = [];
  if (matchedSample) {
    results.push({
      epcCode: matchedSample,
      label: `${matchedSample} (Có phiếu liên quan)`,
      category: 'MATCH_CURRENT_MODULE',
    });
  }
  if (existingNoMatchSample) {
    results.push({
      epcCode: existingNoMatchSample,
      label: `${existingNoMatchSample} (Có trong HT, không thuộc phiếu mục này)`,
      category: 'EXISTS_OTHER_OR_NO_DOC',
    });
  }
  results.push({
    epcCode: 'EPC-NOT-EXIST-9999',
    label: 'EPC-NOT-EXIST-9999 (Không tồn tại trong HT)',
    category: 'NOT_IN_SYSTEM',
  });

  return results;
}
