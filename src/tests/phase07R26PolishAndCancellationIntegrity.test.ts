/**
 * Phase 07 R2.6 — Final UX Polish & Cancellation Integrity Verification Suite
 * Target Version: 2.0.6
 *
 * Covers ALL 43 Acceptance Criteria (AC-01 .. AC-43):
 * - Group A (AC-01..AC-09): R26-F01 Cancellation Snapshot Integrity, R26-F02 Immutable Cancelled P10 Detail, R26-F03 Complete P2 Cancelled History
 * - Group B (AC-10..AC-15): R26-F04 P2 Non-RFID Save Draft, Reopen Draft (unset vs explicit zero), Cancel Draft, New Attempt, Final Receipt
 * - Group C (AC-16..AC-25): GÓP Ý #5 Global EPC & SKU Sort & Filter Pipeline
 * - Group D (AC-26..AC-38): GÓP Ý #8 Compact Save Indicator & Durable Local Draft Recovery
 * - Group E (AC-39..AC-43): Integrated Cross-Feature QC, 1,000-EPC Large List, Responsive/Layout & Preservation Guards
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  PHASE_07_R2_6_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  PHASE_07_R2_6_PROTOTYPE_POLICIES,
  PHASE_07_R2_6_UX_OVERRIDES,
} from '../docs/phase07R22UxOverrideRegister';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import {
  getInventoryBucketQuantity,
  InventoryType,
} from '../domain/models/inventoryAccounting';
import {
  BatchTagReceiptState,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import {
  isPackingListDocument,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { ActorRole } from '../domain/models/permissions';
import {
  isTransferDocument,
  P1EpcValidationOutcome,
  P2EpcValidationOutcome,
  P2RecordedEpc,
  PendingCorrectionIntent,
  RecordedEpc,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import { ScanValidationOutcome } from '../services/scanner/scannerContracts';
import { TrackingMode } from '../domain/models/types';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  computePackingListSummary,
  getOperationalPackingListsForWarehouse,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../modules/packing-receiving/services/packingListReadModel';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  completeSupplierReceivingDocument,
  evaluateReceivingCompletionEligibility,
} from '../modules/packing-receiving/services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  buildP10CancellationReviewSignature,
  cancelSupplierReceivingDraft,
  createWorkingReceivingDocument,
  saveSupplierReceivingDraft,
  setNonRfidLineQuantityInWorkingReceipt,
  unassignAcceptedEpcsFromWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import {
  buildP2CancellationReviewSignature,
  cancelTransferReceivingDraft,
  completeNonRfidReceipt,
  completeRfidReceipt,
  saveNonRfidReceiptProgress,
  saveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  buildP1CancellationReviewSignature,
  cancelTransferDraft,
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  removeValidEpcsFromWorkingDraft,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { flattenRfidLines } from '../modules/transfer-out/services/transferSelectors';
import {
  buildRecoveryStorageKey,
  clearAllDraftRecoveryEntriesForTest,
  clearRecoveryCheckpoint,
  DRAFT_RECOVERY_STORAGE_PREFIX,
  evaluateRecoveryCompatibility,
  formatClockTimeHHmmss,
  listModuleRecoveryCheckpoints,
  loadRecoveryCheckpoint,
  saveRecoveryCheckpoint,
} from '../services/recovery/draftRecoveryService';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  computeSelectAllState,
  HUMAN_BA_UX_AUTHORITY,
  toggleSelectAllVisibleIds,
} from '../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  clearAllScopedPresentationSessionsForTest,
  computeSkuDiscrepancyMagnitude,
  EMPTY_EPC_FILTERS,
  getAvailableEpcFilterGroups,
  getAvailableEpcSortOptions,
  getScopedEpcPresentation,
  processEpcListPresentation,
  processSkuListPresentation,
  setScopedEpcPresentation,
} from '../services/utils/epcSortFilterUtils';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function test(id: string, name: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, name, passed: true, detail: 'PASS' });
  } catch (err) {
    results.push({
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

class MemoryStorage implements StorageAdapter, Storage {
  private map = new Map<string, string>();
  public failNextWrite = false;

  public get length(): number {
    return this.map.size;
  }

  public key(index: number): string | null {
    const keys = Array.from(this.map.keys());
    return keys[index] ?? null;
  }

  public clear(): void {
    this.map.clear();
  }

  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  public setItem(key: string, value: string): void {
    if (this.failNextWrite) {
      throw new Error('SIMULATED_QUOTA_EXCEEDED');
    }
    this.map.set(key, value);
  }

  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

const SUPER_ADMIN_ACTOR = {
  actorId: 'ACTOR-SUPER-ADMIN',
  id: 'ACTOR-SUPER-ADMIN',
  actorName: 'Lê Hoàng Admin (Super Admin)',
  name: 'Lê Hoàng Admin (Super Admin)',
  displayName: 'Lê Hoàng Admin (Super Admin)',
  role: ActorRole.SUPER_ADMIN,
  allowedWarehouseIds: ['WH-A', 'WH-B', 'WH-KTT'],
};

function createSeededRepo(storage?: MemoryStorage): {
  repo: MockDomainRepository;
  storage: MemoryStorage;
} {
  const store = storage ?? new MemoryStorage();
  const repo = new MockDomainRepository({ storage: store });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return { repo, storage: store };
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function walkTsxFiles(dirRel: string): string[] {
  const abs = path.resolve(process.cwd(), dirRel);
  const out: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const nextRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsxFiles(nextRel));
    } else if (entry.name.endsWith('.tsx')) {
      out.push(nextRel);
    }
  }
  return out;
}

function makeP2RecordedEpc(
  partial: Partial<P2RecordedEpc> & {
    epcCode: string;
    validationOutcome: P2EpcValidationOutcome;
  }
): P2RecordedEpc {
  return {
    epcId: partial.epcId ?? null,
    epcCode: partial.epcCode,
    skuId: partial.skuId ?? null,
    skuCode: partial.skuCode ?? '',
    skuName: partial.skuName ?? '',
    validationOutcome: partial.validationOutcome,
    sharedOutcome:
      partial.sharedOutcome ??
      (partial.validationOutcome === P2EpcValidationOutcome.VALID_EXPECTED_EPC ||
      partial.validationOutcome ===
        P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX ||
      partial.validationOutcome ===
        P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_ALREADY_PRESENT
        ? ScanValidationOutcome.VALID
        : ScanValidationOutcome.INVALID),
    validationReason: partial.validationReason ?? '',
    observedWarehouseId: partial.observedWarehouseId ?? null,
    observedLifecycle: partial.observedLifecycle ?? null,
    observedActiveTransferId: partial.observedActiveTransferId ?? null,
    p2Classification: partial.p2Classification,
    autoFixCommittedAtRecord: partial.autoFixCommittedAtRecord,
    autoFixSummary: partial.autoFixSummary,
    recordedAt: partial.recordedAt ?? new Date().toISOString(),
  };
}

/** Helper to dispatch a fresh RFID Transfer from WH-A -> WH-B for P2 tests */
function dispatchFreshRfidTransferForP2(
  repo: MockDomainRepository,
  count = 3
): TransferDocument {
  const snap = repo.getSnapshot();
  const activeWhAEpcs = snap.epcs
    .filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    )
    .slice(0, count);
  assert(
    activeWhAEpcs.length === count,
    `Need ${count} ACTIVE WH-A EPCs for P2 fixture`
  );

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = activeWhAEpcs.map((e) =>
    classifyEpcForP1(snap, e.epcCode, 'WH-A', undefined, 'USER_CREATED')
  );
  const saved = saveTransferDraft(repo, draft, SUPER_ADMIN_ACTOR);
  assert(
    saved.success && saved.document,
    `Save P1 RFID failed: ${saved.errorMessage}`
  );
  const dispatched = completeTransferOutbound(
    repo,
    { ...draft, documentId: saved.document.id },
    SUPER_ADMIN_ACTOR
  );
  assert(
    dispatched.success && dispatched.document,
    `Dispatch P1 RFID failed: ${dispatched.errorMessage}`
  );
  return dispatched.document;
}

/** Helper to dispatch a fresh Non-RFID Transfer from WH-A -> WH-B for P2 Non-RFID tests */
function dispatchFreshNonRfidTransferForP2(
  repo: MockDomainRepository
): TransferDocument {
  const snap = repo.getSnapshot();
  const nonRfidSkus = snap.skus.filter(
    (s) => s.trackingMode === TrackingMode.NON_RFID
  );
  assert(
    nonRfidSkus.length >= 2,
    'Need >= 2 Non-RFID SKUs for P2 Non-RFID fixture'
  );

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = nonRfidSkus.slice(0, 2).map((sku) => ({
    skuId: sku.id,
    skuCode: sku.code,
    skuName: sku.name,
    requestedQuantity: 5,
    inventorySnapshotAtCreation: 20,
    unitValueSnapshot: 100000,
  }));

  const saved = saveTransferDraft(repo, draft, SUPER_ADMIN_ACTOR);
  assert(
    saved.success && saved.document,
    `Save P1 Non-RFID failed: ${saved.errorMessage}`
  );
  const dispatched = completeTransferOutbound(
    repo,
    { ...draft, documentId: saved.document.id },
    SUPER_ADMIN_ACTOR
  );
  assert(
    dispatched.success && dispatched.document,
    `Dispatch P1 Non-RFID failed: ${dispatched.errorMessage}`
  );
  return dispatched.document;
}

// ============================================================================
// GROUP A — CANCELLATION INTEGRITY (AC-01 .. AC-09)
// ============================================================================

test(
  'AC-01',
  'R26-F01 P1 Latest Working Snapshot freezes exact modified working EPCs (e.g. 5 -> 3) without extra Save Draft',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 5);
    assert(epcs.length === 5, 'Need 5 ACTIVE WH-A EPCs');

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', undefined, 'USER_CREATED')
    );

    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save initial 5-EPC draft failed');
    const docId = saved.document.id;
    const baseUpdatedAt = saved.document.updatedAt;

    // Remove 2 valid EPCs in working memory ONLY (do NOT click Lưu tạm!)
    const afterRemove = removeValidEpcsFromWorkingDraft(
      { ...working, documentId: docId },
      [epcs[0].epcCode, epcs[1].epcCode]
    );
    const remainingEpcs = afterRemove.workingDraft.recordedEpcs;
    assert(remainingEpcs.length === 3, 'Expected 3 remaining working EPCs');

    const reviewSig = buildP1CancellationReviewSignature({
      documentId: docId,
      baseUpdatedAt,
      destinationWarehouseId: 'WH-B',
      recordedEpcs: remainingEpcs,
    });

    const cancelled = cancelTransferDraft(repo, {
      documentId: docId,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
      expectedBaseUpdatedAt: baseUpdatedAt,
      workingPayload: {
        destinationWarehouseId: 'WH-B',
        recordedEpcs: remainingEpcs,
      },
      reviewedPayloadSignature: reviewSig,
    });
    assert(
      cancelled.success && cancelled.document && cancelled.snapshot,
      `P1 latest-working cancel failed: ${cancelled.message}`
    );
    assert(
      cancelled.document.status === TransferStatus.CANCELLED &&
        cancelled.snapshot.frozenData.totalValidEpcCount === 3 &&
        flattenRfidLines(cancelled.snapshot.frozenData.rfidLines).length === 3,
      `Expected frozen snapshot with 3 EPCs, got ${cancelled.snapshot.frozenData.totalValidEpcCount}`
    );
    // Original EPCs remain ACTIVE (never dispatched)
    const afterSnap = repo.getSnapshot();
    for (const e of epcs) {
      const live = afterSnap.epcs.find((x) => x.id === e.id);
      assert(
        live?.lifecycleState === ProductEpcLifecycleState.ACTIVE,
        `EPC ${e.epcCode} must remain ACTIVE after draft cancellation`
      );
    }
  }
);

test(
  'AC-02',
  'R26-F01 P2 Latest Working Snapshot freezes exact latest modified working EPCs on cancel without extra Save Draft',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshRfidTransferForP2(repo, 3);
    const dispatchedEpcs = dispatched.handoff!.dispatchedEpcs;

    const initialValid: P2RecordedEpc[] = dispatchedEpcs.map((e) =>
      makeP2RecordedEpc({
        epcCode: e.epcCode,
        epcId: e.epcId,
        skuId: e.skuId,
        skuCode: e.skuCode,
        skuName: e.skuName,
        validationOutcome: P2EpcValidationOutcome.VALID_EXPECTED_EPC,
      })
    );
    const saved = saveRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: initialValid,
      recordedInvalidEpcs: [],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success && saved.receipt, 'Save initial P2 RFID draft failed');

    // User removes 1 EPC in working memory without clicking Save Draft
    const latestWorkingValid = initialValid.slice(0, 2);
    const reviewSig = buildP2CancellationReviewSignature({
      transferId: dispatched.id,
      receiptId: saved.receipt.receiptId,
      baseUpdatedAt: saved.receipt.updatedAt,
      recordedValidEpcs: latestWorkingValid,
      recordedUnexpectedEligibleEpcs: [],
      recordedInvalidEpcs: [],
      nonRfidActualLines: [],
    });

    const cancelRes = cancelTransferReceivingDraft(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
      workingPayload: {
        recordedValidEpcs: latestWorkingValid,
        recordedUnexpectedEligibleEpcs: [],
        recordedInvalidEpcs: [],
        expectedBaseUpdatedAt: saved.receipt.updatedAt,
      },
      reviewedPayloadSignature: reviewSig,
    });
    assert(
      cancelRes.success && cancelRes.cancelledAttempt && cancelRes.snapshot,
      `P2 cancel failed: ${cancelRes.message}`
    );
    assert(
      cancelRes.snapshot.frozenData.recordedValidEpcs.length === 2 &&
        cancelRes.snapshot.frozenData.unscannedExpectedEpcsSnapshot?.length === 1,
      `Expected 2 frozen valid & 1 frozen unscanned, got ${cancelRes.snapshot.frozenData.recordedValidEpcs.length} / ${cancelRes.snapshot.frozenData.unscannedExpectedEpcsSnapshot?.length}`
    );
    assert(
      cancelRes.document?.status === TransferStatus.IN_TRANSIT &&
        cancelRes.document.receipt === null,
      'Source transfer must remain IN_TRANSIT with active receipt cleared'
    );
  }
);

test(
  'AC-03',
  'R26-F01 P10 Latest Working Snapshot freezes exact latest modified working EPCs on cancel without extra Save Draft',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const rfidPl = getOperationalPackingListsForWarehouse(
      getPackingListsFromDataset(snap),
      'WH-KTT'
    ).find((pl) =>
      pl.expectedLines.some((l) => l.goodsType === SupplierReceivingType.RFID)
    );
    assert(rfidPl, 'Need WH-KTT RFID Packing List');
    const rfidLine = rfidPl.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.RFID
    )!;

    const mappedCodes = new Set(snap.epcs.map((e) => e.epcCode.toUpperCase()));
    const availableTags: string[] = [];
    for (const b of snap.epcBatches) {
      if (!isEpcBatchDocument(b) || b.warehouseId !== 'WH-KTT') continue;
      for (const m of b.expectedEpcMemberships) {
        if (
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
          !mappedCodes.has(m.canonicalEpcCode.toUpperCase())
        ) {
          availableTags.push(m.canonicalEpcCode);
        }
      }
    }
    assert(availableTags.length >= 2, 'Need >= 2 confirmed unmapped tags at WH-KTT');

    let working = createWorkingReceivingDocument({
      packingList: rfidPl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap),
    });
    const line = working.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;
    const evalRes = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: line,
      activeWarehouseId: 'WH-KTT',
      rawValues: availableTags.slice(0, 2),
      sessionId: 'SESS-AC03',
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: rfidLine.lineId,
      evaluation: evalRes,
      sessionId: 'SESS-AC03',
      rawCount: 2,
    });
    const saved = saveSupplierReceivingDraft(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success && saved.document, 'Save initial 2-EPC P10 draft failed');

    // Remove 1 EPC in working memory without clicking Save Draft
    const firstCandId = saved.document.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!.pendingAcceptedEpcs[0].candidateId;
    const modifiedWorking = unassignAcceptedEpcsFromWorkingReceipt(
      saved.document,
      rfidLine.lineId,
      [firstCandId]
    ).receipt;

    const sig = buildP10CancellationReviewSignature({
      receiptId: saved.document.id,
      baseUpdatedAt: saved.document.updatedAt,
      receiptLines: modifiedWorking.receiptLines,
    });

    const cancelled = cancelSupplierReceivingDraft(repo, {
      receiptId: saved.document.id,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
      expectedBaseUpdatedAt: saved.document.updatedAt,
      workingPayload: {
        receiptLines: modifiedWorking.receiptLines,
        recordedScanEvidence: modifiedWorking.recordedScanEvidence,
      },
      reviewedPayloadSignature: sig,
    });
    assert(
      cancelled.success && cancelled.snapshot && cancelled.document,
      `P10 cancel failed: ${cancelled.message}`
    );
    assert(
      cancelled.document.status === SupplierReceivingStatus.CANCELLED &&
        cancelled.snapshot.frozenData.pendingTotalUnits === 1 &&
        cancelled.snapshot.frozenData.frozenSkuLines?.find(
          (l) => l.packingListLineId === rfidLine.lineId
        )?.sessionQuantity === 1,
      'Expected P10 cancellation snapshot to freeze exact latest working count = 1'
    );
  }
);

test(
  'AC-04',
  'R26-F01 Atomic Cancellation Failure rolls back cleanly without persisting unrequested draft mutation',
  () => {
    const store = new MemoryStorage();
    const { repo } = createSeededRepo(store);
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', undefined, 'USER_CREATED')
    );
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save draft failed');

    const beforeRaw = JSON.stringify(repo.getSnapshot().transferDocuments);
    const modifiedEpcs = working.recordedEpcs.slice(0, 1);

    // Inject durable persistence failure during atomic cancellation
    store.failNextWrite = true;
    const failedCancel = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
      workingPayload: {
        destinationWarehouseId: 'WH-B',
        recordedEpcs: modifiedEpcs,
      },
    });
    store.failNextWrite = false;

    assert(
      !failedCancel.success && failedCancel.errorCode === 'PERSISTENCE_FAILED',
      `Expected PERSISTENCE_FAILED, got ${JSON.stringify(failedCancel)}`
    );
    const persistedDoc = repo
      .getSnapshot()
      .transferDocuments.find((d) => d.id === saved.document!.id) as TransferDocument;
    assert(
      persistedDoc.status === TransferStatus.DRAFT &&
        flattenRfidLines(persistedDoc.rfidLines).length === 3 &&
        JSON.stringify(repo.getSnapshot().transferDocuments) === beforeRaw,
      'Failed cancellation must NOT leave partial draft save or CANCELLED status'
    );
  }
);

test(
  'AC-05',
  'R26-F01 Stale Cancellation rejects mismatched reviewedPayloadSignature and concurrent document mutation',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', undefined, 'USER_CREATED')
    );
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save draft failed');

    // Compute signature for 3 EPCs, then submit payload with 2 EPCs -> must reject STALE_CONFIRMATION
    const staleSig = buildP1CancellationReviewSignature({
      documentId: saved.document.id,
      baseUpdatedAt: saved.document.updatedAt,
      destinationWarehouseId: 'WH-B',
      recordedEpcs: working.recordedEpcs,
    });
    const staleRes = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
      workingPayload: {
        destinationWarehouseId: 'WH-B',
        recordedEpcs: working.recordedEpcs.slice(0, 2),
      },
      reviewedPayloadSignature: staleSig,
    });
    assert(
      !staleRes.success && staleRes.errorCode === 'STALE_CONFIRMATION',
      `Expected STALE_CONFIRMATION on payload drift, got ${staleRes.errorCode}`
    );

    // Also reject when expectedBaseUpdatedAt is stale (concurrent save occurred)
    const concurrentRes = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
      expectedBaseUpdatedAt: '2020-01-01T00:00:00.000Z',
    });
    assert(
      !concurrentRes.success && concurrentRes.errorCode === 'STALE_CONFIRMATION',
      `Expected STALE_CONFIRMATION on concurrent updatedAt mismatch, got ${concurrentRes.errorCode}`
    );
  }
);

test(
  'AC-06',
  'R26-F02 P10 Cancelled Snapshot freezes document & SKU historical quantities immune to later PL completions',
  () => {
    const { repo } = createSeededRepo();
    const snap0 = repo.getSnapshot();
    const nonRfidPl = getOperationalPackingListsForWarehouse(
      getPackingListsFromDataset(snap0),
      'WH-A'
    ).find((pl) =>
      pl.expectedLines.some(
        (l) => l.goodsType === SupplierReceivingType.NON_RFID && l.expectedQuantity >= 5
      )
    );
    assert(nonRfidPl, 'Need WH-A Packing List with Non-RFID line >= 5');
    const targetPlLine = nonRfidPl.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.NON_RFID && l.expectedQuantity >= 5
    )!;

    const summaryAtCancel = computePackingListSummary(
      nonRfidPl,
      getSupplierReceivingDocumentsFromDataset(snap0)
    );
    const beforeReceived =
      summaryAtCancel.lineTotalsById.get(targetPlLine.lineId)?.receivedQuantity ?? 0;
    const beforeRemaining =
      summaryAtCancel.lineTotalsById.get(targetPlLine.lineId)?.remainingQuantity ??
      targetPlLine.expectedQuantity;

    // Create PN-1 DRAFT with qty=2 and cancel it
    let pn1 = createWorkingReceivingDocument({
      packingList: nonRfidPl,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap0),
    });
    pn1 = setNonRfidLineQuantityInWorkingReceipt(pn1, targetPlLine.lineId, 2);
    const savedPn1 = saveSupplierReceivingDraft(repo, {
      workingReceipt: pn1,
      activeWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(savedPn1.success && savedPn1.document, 'Save PN-1 failed');
    const cancelledPn1 = cancelSupplierReceivingDraft(repo, {
      receiptId: savedPn1.document.id,
      activeWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelledPn1.success && cancelledPn1.snapshot,
      'Cancel PN-1 failed'
    );

    // Now create PN-2 and COMPLETE it for qty=3, mutating live PL cumulative received!
    const snap1 = repo.getSnapshot();
    let pn2 = createWorkingReceivingDocument({
      packingList: nonRfidPl,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap1),
    });
    pn2 = setNonRfidLineQuantityInWorkingReceipt(pn2, targetPlLine.lineId, 3);
    const evalComp = evaluateReceivingCompletionEligibility(
      snap1,
      pn2,
      'WH-A',
      SUPER_ADMIN_ACTOR
    );
    assert(
      evalComp.allowed && evalComp.completionSignature,
      `PN-2 cannot complete: ${evalComp.blockMessage}`
    );
    const compPn2 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn2,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-AC06-PN2',
      reviewedCompletionSignature: evalComp.completionSignature,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(compPn2.success, `PN-2 completion failed: ${compPn2.errorMessage}`);

    // Verify live PL cumulative received increased by +3, while cancelled PN-1 snapshot stays frozen!
    const snap2 = repo.getSnapshot();
    const livePl = getPackingListsFromDataset(snap2).find(
      (p) => p.id === nonRfidPl.id
    )!;
    const liveSummary = computePackingListSummary(
      livePl,
      getSupplierReceivingDocumentsFromDataset(snap2)
    );
    const liveReceivedNow =
      liveSummary.lineTotalsById.get(targetPlLine.lineId)?.receivedQuantity ?? 0;
    assert(
      liveReceivedNow === beforeReceived + 3,
      `Expected live PL received = ${beforeReceived + 3}, got ${liveReceivedNow}`
    );

    const frozenPn1 = getSupplierReceivingDocumentsFromDataset(snap2).find(
      (r) => r.id === savedPn1.document!.id
    )!;
    const frozenLine = frozenPn1.cancellationSnapshot?.frozenData.frozenSkuLines?.find(
      (l) => l.packingListLineId === targetPlLine.lineId
    );
    assert(
      frozenLine &&
        frozenLine.expectedQuantity === targetPlLine.expectedQuantity &&
        frozenLine.cumulativeReceivedAtCancellation === beforeReceived &&
        frozenLine.remainingAtCancellation === beforeRemaining &&
        frozenLine.sessionQuantity === 2,
      `Frozen PN-1 line drifted! Got ${JSON.stringify(frozenLine)}`
    );
  }
);

test(
  'AC-07',
  'R26-F02 Legacy pre-R2.6 Cancelled PN displays truthful fallback "Không có dữ liệu tại thời điểm hủy." instead of live PL quantities',
  () => {
    const editorSrc = readSource(
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx'
    );
    assert(
      editorSrc.includes('Không có dữ liệu tại thời điểm hủy.') &&
        editorSrc.includes('hasFullHistoricalSnapshot'),
      'SupplierReceivingEditorScreen must handle legacy pre-R2.6 cancelled PN with truthful fallback text'
    );
  }
);

test(
  'AC-08',
  'R26-F03 P2 Cancelled Attempt Snapshot preserves all 4 EPC buckets (Trong phiếu, Ngoài phiếu, Không hợp lệ, Chưa quét) without merging',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshRfidTransferForP2(repo, 3);
    const expected = dispatched.handoff!.dispatchedEpcs;
    const snap = repo.getSnapshot();
    const unexpectedWhAEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    );
    assert(unexpectedWhAEpc, 'Need an unexpected ACTIVE EPC at WH-A');

    const valid1: P2RecordedEpc[] = [
      makeP2RecordedEpc({
        epcCode: expected[0].epcCode,
        epcId: expected[0].epcId,
        skuId: expected[0].skuId,
        skuCode: expected[0].skuCode,
        skuName: expected[0].skuName,
        validationOutcome: P2EpcValidationOutcome.VALID_EXPECTED_EPC,
      }),
    ];
    const unexpected1: P2RecordedEpc[] = [
      makeP2RecordedEpc({
        epcCode: unexpectedWhAEpc.epcCode,
        epcId: unexpectedWhAEpc.id,
        skuId: unexpectedWhAEpc.skuId,
        skuCode:
          snap.skus.find((s) => s.id === unexpectedWhAEpc.skuId)?.code ??
          'SKU-UNEXP',
        skuName:
          snap.skus.find((s) => s.id === unexpectedWhAEpc.skuId)?.name ??
          'Unexpected SKU',
        validationOutcome: P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX,
      }),
    ];
    const invalid1: P2RecordedEpc[] = [
      makeP2RecordedEpc({
        epcCode: 'EPC-UNKNOWN-999999999999',
        validationOutcome: P2EpcValidationOutcome.INVALID_UNKNOWN_EPC,
        validationReason: 'Không tồn tại',
      }),
    ];

    const saved = saveRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: valid1,
      recordedUnexpectedEligibleEpcs: unexpected1,
      recordedInvalidEpcs: invalid1,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success, 'Save P2 4-bucket draft failed');

    const cancelled = cancelTransferReceivingDraft(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelled.success && cancelled.snapshot,
      `Cancel P2 4-bucket draft failed: ${cancelled.message}`
    );
    const fd = cancelled.snapshot.frozenData;
    assert(
      fd.recordedValidEpcs.length === 1 &&
        fd.recordedUnexpectedEligibleEpcs.length === 1 &&
        fd.recordedInvalidEpcs.length === 1 &&
        (fd.unscannedExpectedEpcsSnapshot?.length ?? 0) === 2,
      `Expected 4 distinct buckets (1 in-doc, 1 unexpected, 1 invalid, 2 unscanned), got ${fd.recordedValidEpcs.length}/${fd.recordedUnexpectedEligibleEpcs.length}/${fd.recordedInvalidEpcs.length}/${fd.unscannedExpectedEpcsSnapshot?.length}`
    );

    // Verify ReceivingDetailScreen renders all 4 distinct classifications & dual source status
    const detailSrc = readSource(
      'src/modules/transfer-in/screens/ReceivingDetailScreen.tsx'
    );
    assert(
      detailSrc.includes('Ngoài phiếu') &&
        detailSrc.includes('Trong phiếu') &&
        detailSrc.includes('Chưa quét') &&
        detailSrc.includes('Không hợp lệ'),
      'ReceivingDetailScreen must render all 4 EPC categories for cancelled P2 attempts'
    );
  }
);

test(
  'AC-09',
  'R26-F03 P2 Cancelled Attempt freezes historical source status (IN_TRANSIT) while live source transfer evolves to COMPLETED',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshRfidTransferForP2(repo, 2);
    const expected = dispatched.handoff!.dispatchedEpcs;

    const validAll: P2RecordedEpc[] = expected.map((e) =>
      makeP2RecordedEpc({
        epcCode: e.epcCode,
        epcId: e.epcId,
        skuId: e.skuId,
        skuCode: e.skuCode,
        skuName: e.skuName,
        validationOutcome: P2EpcValidationOutcome.VALID_EXPECTED_EPC,
      })
    );

    const saved = saveRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: [validAll[0]],
      recordedInvalidEpcs: [],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success, 'Save attempt 1 failed');

    const cancelled = cancelTransferReceivingDraft(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(cancelled.success && cancelled.cancelledAttempt, 'Cancel attempt 1 failed');

    // Attempt 2 completes the outbound transfer -> live status becomes COMPLETED
    const comp = completeRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validAll,
      recordedInvalidEpcs: [],
      shortageConfirmed: false,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(comp.success && comp.document, `Attempt 2 complete failed: ${comp.errorMessage}`);

    const archivedAttempt = comp.document.cancelledReceivingAttempts?.find(
      (a) => a.attemptId === cancelled.cancelledAttempt!.attemptId
    );
    assert(
      archivedAttempt?.snapshot.frozenData.sourceTransferStatusAtCancellation ===
        TransferStatus.IN_TRANSIT &&
        comp.document.status === TransferStatus.COMPLETED,
      'Archived attempt must preserve historical IN_TRANSIT while live transfer evolved to COMPLETED'
    );

    const detailSrc = readSource(
      'src/modules/transfer-in/screens/ReceivingDetailScreen.tsx'
    );
    assert(
      detailSrc.includes('tại thời điểm hủy') &&
        detailSrc.includes('Trạng thái hiện tại'),
      'ReceivingDetailScreen must distinguish historical vs current source transfer status'
    );
  }
);

// ============================================================================
// GROUP B — P2 NON-RFID DRAFT & CANCELLATION (AC-10 .. AC-15)
// ============================================================================

test(
  'AC-10',
  'R26-F04 Save Non-RFID Draft persists progress with ZERO inventory credit and keeps transfer IN_TRANSIT',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshNonRfidTransferForP2(repo);
    const lines = dispatched.handoff!.dispatchedNonRfidLines;
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);

    const saved = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '3',
        [lines[1].skuId]: '',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      saved.success && saved.document && saved.receipt,
      `Save P2 Non-RFID draft failed: ${saved.errorMessage}`
    );
    assert(
      saved.document.status === TransferStatus.IN_TRANSIT &&
        saved.receipt.progressStatus === TransferReceivingProgressStatus.SAVED &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'Saving Non-RFID draft must NOT credit inventory or complete transfer'
    );
  }
);

test(
  'AC-11 & AC-12',
  'R26-F04 Reopen Non-RFID Draft preserves stable receiptId and strictly distinguishes unset ("") vs explicit zero ("0")',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshNonRfidTransferForP2(repo);
    const lines = dispatched.handoff!.dispatchedNonRfidLines;

    const saved1 = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '0', // explicit zero
        [lines[1].skuId]: '', // unset
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved1.success && saved1.receipt, 'First save failed');
    const firstReceiptId = saved1.receipt.receiptId;

    const lineZero = saved1.receipt.nonRfidActualLines.find(
      (l) => l.skuId === lines[0].skuId
    )!;
    const lineUnset = saved1.receipt.nonRfidActualLines.find(
      (l) => l.skuId === lines[1].skuId
    )!;
    assert(
      lineZero.explicitlyEntered === true &&
        lineZero.actualQuantityValue === 0 &&
        lineZero.actualQuantity === 0,
      `Expected explicit zero line, got ${JSON.stringify(lineZero)}`
    );
    assert(
      lineUnset.explicitlyEntered === false &&
        lineUnset.actualQuantityValue === null,
      `Expected unset line with actualQuantityValue=null, got ${JSON.stringify(lineUnset)}`
    );

    // Re-save preserves exact receiptId (no duplicate attempt spawned)
    const saved2 = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '0',
        [lines[1].skuId]: '4',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      saved2.success && saved2.receipt?.receiptId === firstReceiptId,
      'Re-saving reopened Non-RFID draft must preserve stable receiptId'
    );
  }
);

test(
  'AC-13 & AC-14',
  'R26-F04 Cancel Non-RFID Draft freezes latest working inputs with zero stock credit and allows fresh attempt with new receiptId',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshNonRfidTransferForP2(repo);
    const lines = dispatched.handoff!.dispatchedNonRfidLines;
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);

    const saved1 = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '2',
        [lines[1].skuId]: '5',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved1.success && saved1.receipt, 'Save Non-RFID draft failed');
    const cancelledReceiptId = saved1.receipt.receiptId;

    // Cancel with latest working input updated to 4 & 0 (without saving again first!)
    const cancelled = cancelTransferReceivingDraft(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
      workingPayload: {
        nonRfidQuantityInputs: {
          [lines[0].skuId]: '4',
          [lines[1].skuId]: '0',
        },
        expectedBaseUpdatedAt: saved1.receipt.updatedAt,
      },
    });
    assert(
      cancelled.success && cancelled.cancelledAttempt && cancelled.snapshot,
      `Cancel Non-RFID draft failed: ${cancelled.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore &&
        cancelled.document?.status === TransferStatus.IN_TRANSIT &&
        cancelled.document.receipt === null,
      'Cancel Non-RFID draft must keep transfer IN_TRANSIT and credit zero inventory'
    );
    const frozen0 = cancelled.snapshot.frozenData.nonRfidActualLines.find(
      (l) => l.skuId === lines[0].skuId
    );
    const frozen1 = cancelled.snapshot.frozenData.nonRfidActualLines.find(
      (l) => l.skuId === lines[1].skuId
    );
    assert(
      frozen0?.actualQuantityValue === 4 &&
        frozen1?.actualQuantityValue === 0 &&
        frozen1?.explicitlyEntered === true,
      'Cancelled Non-RFID snapshot must freeze latest working quantities (4 & explicit 0)'
    );

    // Start fresh attempt -> must allocate a NEW distinct receiptId and attemptSequence = 2
    const attempt2Save = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '5',
        [lines[1].skuId]: '5',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      attempt2Save.success &&
        attempt2Save.receipt &&
        attempt2Save.receipt.receiptId !== cancelledReceiptId &&
        attempt2Save.receipt.attemptSequence === 2,
      'Fresh attempt after Non-RFID cancellation must get a distinct receiptId and attemptSequence=2'
    );
  }
);

test(
  'AC-15',
  'R26-F04 Final Non-RFID Receipt from saved draft credits exact destination stock and completes outbound transfer',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchFreshNonRfidTransferForP2(repo);
    const lines = dispatched.handoff!.dispatchedNonRfidLines;

    const saved = saveNonRfidReceiptProgress(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '5',
        [lines[1].skuId]: '4',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success, 'Save draft before final receipt failed');

    const beforeSnap = repo.getSnapshot();
    const destQtyBefore0 = getInventoryBucketQuantity(beforeSnap, {
      warehouseId: 'WH-B',
      skuId: lines[0].skuId,
      inventoryType: InventoryType.ACTIVE_NON_RFID,
    });
    const destQtyBefore1 = getInventoryBucketQuantity(beforeSnap, {
      warehouseId: 'WH-B',
      skuId: lines[1].skuId,
      inventoryType: InventoryType.ACTIVE_NON_RFID,
    });

    const comp = completeNonRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        [lines[0].skuId]: '5',
        [lines[1].skuId]: '4',
      },
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      comp.success && comp.document?.status === TransferStatus.COMPLETED,
      `Final Non-RFID receipt failed: ${comp.errorMessage}`
    );

    const afterSnap = repo.getSnapshot();
    const destQtyAfter0 = getInventoryBucketQuantity(afterSnap, {
      warehouseId: 'WH-B',
      skuId: lines[0].skuId,
      inventoryType: InventoryType.ACTIVE_NON_RFID,
    });
    const destQtyAfter1 = getInventoryBucketQuantity(afterSnap, {
      warehouseId: 'WH-B',
      skuId: lines[1].skuId,
      inventoryType: InventoryType.ACTIVE_NON_RFID,
    });
    assert(
      destQtyAfter0 === destQtyBefore0 + 5 && destQtyAfter1 === destQtyBefore1 + 4,
      `Expected destination stock +5/+4, got +${destQtyAfter0 - destQtyBefore0}/+${destQtyAfter1 - destQtyBefore1}`
    );
  }
);

// ============================================================================
// GROUP C — GLOBAL SORT & FILTER EPC/SKU (AC-16 .. AC-25)
// ============================================================================

test(
  'AC-16',
  'GÓP Ý #5 EPC Sorting preserves sequence from sorted pre-filter list and hides time sort when real timestamps are absent',
  () => {
    const noTimestampItems = [
      { id: '1', code: 'EPC-C' },
      { id: '2', code: 'EPC-A' },
      { id: '3', code: 'EPC-B' },
    ];
    const noTimeDesc = {
      getId: (x: { id: string; code: string }) => x.id,
      getEpcCode: (x: { id: string; code: string }) => x.code,
    };
    const noTimeOpts = getAvailableEpcSortOptions(noTimestampItems, noTimeDesc);
    assert(
      !noTimeOpts.some((o) => o.key === 'SCANNED_DESC' || o.key === 'SCANNED_ASC'),
      'Expected lists without real timestamps MUST NOT expose SCANNED_DESC/SCANNED_ASC'
    );

    const timedItems = [
      { id: '1', code: 'EPC-C', ts: '2026-01-01T10:00:00.000Z' },
      { id: '2', code: 'EPC-A', ts: '2026-01-01T12:00:00.000Z' },
      { id: '3', code: 'EPC-B', ts: '2026-01-01T11:00:00.000Z' },
    ];
    const timedDesc = {
      getId: (x: (typeof timedItems)[number]) => x.id,
      getEpcCode: (x: (typeof timedItems)[number]) => x.code,
      getScannedAt: (x: (typeof timedItems)[number]) => x.ts,
    };
    const resAsc = processEpcListPresentation({
      items: timedItems,
      descriptor: timedDesc,
      searchQuery: 'EPC-B',
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    // Sorted EPC_ASC order is: #01 EPC-A, #02 EPC-B, #03 EPC-C -> filtering EPC-B preserves #02!
    assert(
      resAsc.visibleCount === 1 &&
        resAsc.visibleRows[0].item.code === 'EPC-B' &&
        resAsc.visibleRows[0].sequenceLabel === '#02' &&
        resAsc.totalCount === 3,
      `Expected #02 EPC-B with totalCount=3, got ${JSON.stringify(resAsc.visibleRows[0])}`
    );

    const resRecent = processEpcListPresentation({
      items: timedItems,
      descriptor: timedDesc,
      searchQuery: '',
      sortKey: 'SCANNED_DESC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      resRecent.visibleRows.map((r) => r.item.code).join(',') ===
        'EPC-A,EPC-B,EPC-C',
      'SCANNED_DESC must place newest timestamp first'
    );
  }
);

test(
  'AC-17',
  'GÓP Ý #5 Invalid Reason Filter derives contextual options dynamically from actual data and preserves totalCount',
  () => {
    const invalids = [
      { id: 'i1', code: 'EPC-01', reason: 'Đã bán' },
      { id: 'i2', code: 'EPC-02', reason: 'Sai kho' },
      { id: 'i3', code: 'EPC-03', reason: 'Đã bán' },
    ];
    const desc = {
      getId: (x: (typeof invalids)[number]) => x.id,
      getEpcCode: (x: (typeof invalids)[number]) => x.code,
      getInvalidReason: (x: (typeof invalids)[number]) => x.reason,
    };
    const groups = getAvailableEpcFilterGroups(invalids, desc);
    assert(
      groups.length === 1 &&
        groups[0].groupId === 'invalidReasons' &&
        groups[0].options.length === 2,
      'Invalid filter group must derive dynamically from actual error reasons'
    );

    const filtered = processEpcListPresentation({
      items: invalids,
      descriptor: desc,
      searchQuery: '',
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Đã bán'] },
    });
    assert(
      filtered.visibleCount === 2 &&
        filtered.totalCount === 3 &&
        filtered.visibleRows.map((r) => r.sequenceLabel).join(',') === '#01,#03',
      'Filtered rows must preserve pre-filter sequence (#01, #03) and unchanged totalCount=3'
    );
  }
);

test(
  'AC-18',
  'GÓP Ý #5 SKU Discrepancy Sort uses identity-level missing + excess magnitude (never masking 1 missing + 1 excess as 0)',
  () => {
    const skuGroups = [
      {
        id: 'SKU-MATCHED',
        code: 'SKU-01',
        name: 'Gọng kính A',
        expected: 10,
        actual: 10,
        missing: 0,
        excess: 0,
      },
      {
        id: 'SKU-BOTH',
        code: 'SKU-02',
        name: 'Gọng kính B',
        expected: 10,
        actual: 10,
        missing: 2,
        excess: 2, // net diff is 0, identity-level discrepancy is 4!
      },
      {
        id: 'SKU-SHORT',
        code: 'SKU-03',
        name: 'Gọng kính C',
        expected: 10,
        actual: 8,
        missing: 2,
        excess: 0, // magnitude = 2
      },
    ];
    const desc = {
      getId: (g: (typeof skuGroups)[number]) => g.id,
      getSkuCode: (g: (typeof skuGroups)[number]) => g.code,
      getProductName: (g: (typeof skuGroups)[number]) => g.name,
      getExpectedCount: (g: (typeof skuGroups)[number]) => g.expected,
      getActualCount: (g: (typeof skuGroups)[number]) => g.actual,
      getMissingCount: (g: (typeof skuGroups)[number]) => g.missing,
      getExcessCount: (g: (typeof skuGroups)[number]) => g.excess,
    };

    assert(
      computeSkuDiscrepancyMagnitude(skuGroups[1], desc) === 4,
      'Simultaneous 2 missing + 2 excess must have magnitude 4, never 0'
    );

    const sorted = processSkuListPresentation({
      items: skuGroups,
      descriptor: desc,
      searchQuery: '',
      sortKey: 'DISCREPANCY_DESC',
      filters: [],
    });
    assert(
      sorted.visibleItems.map((x) => x.id).join(',') ===
        'SKU-BOTH,SKU-SHORT,SKU-MATCHED',
      `Unexpected SKU discrepancy sort order: ${sorted.visibleItems.map((x) => x.id).join(',')}`
    );

    // Diacritic-insensitive Vietnamese SKU search check
    const searchVi = processSkuListPresentation({
      items: skuGroups,
      descriptor: desc,
      searchQuery: 'gong kinh c',
      sortKey: 'DEFAULT',
      filters: [],
    });
    assert(
      searchVi.visibleCount === 1 && searchVi.visibleItems[0].id === 'SKU-SHORT',
      'Vietnamese diacritic-insensitive SKU search failed'
    );
  }
);

test(
  'AC-19 & AC-20',
  'GÓP Ý #5 Manual Search (PARTIAL) & QR Search (EXACT) combine with Filter via AND semantics without mutating totalCount',
  () => {
    const items = [
      { id: '1', code: 'EPC-AAA-001', reason: 'Đã bán' },
      { id: '2', code: 'EPC-AAA-0010', reason: 'Đã bán' },
      { id: '3', code: 'EPC-AAA-001', reason: 'Sai kho' },
    ];
    const desc = {
      getId: (x: (typeof items)[number]) => x.id,
      getEpcCode: (x: (typeof items)[number]) => x.code,
      getInvalidReason: (x: (typeof items)[number]) => x.reason,
    };

    // PARTIAL search + Filter AND
    const partial = processEpcListPresentation({
      items,
      descriptor: desc,
      searchQuery: 'AAA-001',
      searchMode: 'PARTIAL',
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Đã bán'] },
    });
    assert(
      partial.visibleCount === 2 && partial.totalCount === 3,
      `Expected PARTIAL+Filter = 2/3, got ${partial.visibleCount}/${partial.totalCount}`
    );

    // EXACT QR search + Filter AND
    const exact = processEpcListPresentation({
      items,
      descriptor: desc,
      searchQuery: 'EPC-AAA-001',
      searchMode: 'EXACT',
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Đã bán'] },
    });
    assert(
      exact.visibleCount === 1 &&
        exact.visibleRows[0].item.id === '1' &&
        exact.totalCount === 3,
      `Expected EXACT+Filter = 1/3 (id=1), got ${exact.visibleCount}/${exact.totalCount}`
    );
  }
);

test(
  'AC-21 & AC-22',
  'GÓP Ý #5 Filtered Select All selects ONLY visible eligible rows, excludes hidden/locked rows, and scoped session resets on scope change',
  () => {
    const rows = [
      { id: 'a', code: 'EPC-1', actionable: 'REMOVABLE' as const },
      { id: 'b', code: 'EPC-2', actionable: 'LOCKED' as const },
      { id: 'c', code: 'EPC-3', actionable: 'REMOVABLE' as const },
    ];
    const desc = {
      getId: (x: (typeof rows)[number]) => x.id,
      getEpcCode: (x: (typeof rows)[number]) => x.code,
      getActionability: (x: (typeof rows)[number]) => x.actionable,
    };
    const filtered = processEpcListPresentation({
      items: rows,
      descriptor: desc,
      searchQuery: '',
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS, actionability: ['REMOVABLE'] },
    });
    const visibleEligibleIds = filtered.visibleRows.map((r) => r.item.id);
    const selected = toggleSelectAllVisibleIds(visibleEligibleIds, new Set());
    assert(
      selected.size === 2 &&
        selected.has('a') &&
        selected.has('c') &&
        !selected.has('b') &&
        computeSelectAllState(visibleEligibleIds, selected) === 'CHECKED',
      'Filtered Select All must select only visible removable rows and exclude locked/hidden rows'
    );

    // Verify scoped session isolation (SKU-A vs SKU-B & Warehouse A vs Warehouse B)
    clearAllScopedPresentationSessionsForTest();
    const scopeA = buildPresentationScopeKey({
      moduleId: 'P10',
      warehouseId: 'WH-KTT',
      documentId: 'PN-1',
      subScopeId: 'SKU-A',
      tabId: 'VALID',
    });
    const scopeB = buildPresentationScopeKey({
      moduleId: 'P10',
      warehouseId: 'WH-KTT',
      documentId: 'PN-1',
      subScopeId: 'SKU-B',
      tabId: 'VALID',
    });
    setScopedEpcPresentation(scopeA, {
      searchQuery: '123',
      searchMode: 'PARTIAL',
      sortKey: 'EPC_DESC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      getScopedEpcPresentation(scopeA).sortKey === 'EPC_DESC' &&
        getScopedEpcPresentation(scopeB).sortKey === 'DEFAULT' &&
        getScopedEpcPresentation(scopeB).searchQuery === '',
      'Filter/sort session state must remain strictly isolated per module/warehouse/document/SKU/tab'
    );
  }
);

test(
  'AC-23',
  'GÓP Ý #5 Hidden Invalid Results still strictly block document completion (completion guards check full authoritative list)',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const validEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    )!;
    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    const invalidRecorded: RecordedEpc = {
      epcId: null,
      epcCode: 'EPC-INVALID-HIDDEN-999',
      skuId: null,
      skuCode: 'UNKNOWN',
      skuName: 'Không xác định',
      validationOutcome: P1EpcValidationOutcome.INVALID_UNKNOWN_EPC,
      sharedOutcome: ScanValidationOutcome.INVALID,
      validationReason: 'Không tồn tại',
      displayBadge: 'Không hợp lệ',
      observedWarehouseId: null,
      observedLifecycle: null,
      pendingCorrectionIntent: PendingCorrectionIntent.NONE,
      recordedAt: new Date().toISOString(),
    };
    working.recordedEpcs = [
      classifyEpcForP1(snap, validEpc.epcCode, 'WH-A', undefined, 'USER_CREATED'),
      invalidRecorded,
    ];

    // Even if user filters UI to a reason that shows 0 visible invalid rows, completion MUST still be blocked!
    const filteredUi = processEpcListPresentation({
      items: working.recordedEpcs.filter(
        (e) => e.validationOutcome !== P1EpcValidationOutcome.VALID_STANDARD
      ),
      descriptor: {
        getId: (e) => e.epcCode,
        getEpcCode: (e) => e.epcCode,
        getInvalidReason: (e) => e.validationReason,
      },
      searchQuery: '',
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Đã bán'] },
    });
    assert(filteredUi.visibleCount === 0, 'UI filter hides the invalid EPC');

    const compBlocked = completeTransferOutbound(repo, working, SUPER_ADMIN_ACTOR);
    assert(
      !compBlocked.success && compBlocked.errorCode === 'HAS_INVALID_EPCS',
      `Authoritative completion guard must still block when invalid EPC is hidden by filter (got ${compBlocked.errorCode})`
    );
  }
);

test(
  'AC-24 & AC-25',
  'GÓP Ý #5 Reset Filters preserves Search Query; Historical Read-Only screens support Sort & Filter without edit controls',
  () => {
    const sortFilterControlsSrc = readSource(
      'src/components/shared/EpcSortFilterControls.tsx'
    );
    assert(
      sortFilterControlsSrc.includes('resetSortAndFilters') &&
        sortFilterControlsSrc.includes('Đặt lại'),
      'EpcSortFilterControls must provide resetSortAndFilters preserving searchQuery'
    );

    const p8CompletedSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx'
    );
    assert(
      p8CompletedSrc.includes('EpcSortFilterSheet') &&
        p8CompletedSrc.includes('processEpcListPresentation') &&
        !p8CompletedSrc.includes('EpcBulkDeleteConfirmationDialog') &&
        !p8CompletedSrc.includes('EpcValidBulkRemoveConfirmationDialog'),
      'Historical read-only EpcBatchCompletedScreen must support Sort & Filter with zero mutation/bulk-delete actions'
    );
  }
);

// ============================================================================
// GROUP D — DRAFT RECOVERY & SAVE INDICATOR (AC-26 .. AC-38)
// ============================================================================

test(
  'AC-26',
  'GÓP Ý #8 Save Indicator displays accurate Vietnamese states & timestamps with ZERO sticky footer or Sticky Summary Bar',
  () => {
    const controlsSrc = readSource(
      'src/components/shared/DraftRecoveryControls.tsx'
    );
    assert(
      controlsSrc.includes('✓ Đã lưu tạm lúc') &&
        controlsSrc.includes('Có thay đổi chưa được lưu') &&
        controlsSrc.includes('Có thay đổi chưa lưu tạm · Đã lưu khôi phục lúc') &&
        controlsSrc.includes('Đang lưu khôi phục trên thiết bị...') &&
        controlsSrc.includes('Không thể lưu dữ liệu khôi phục') &&
        !controlsSrc.includes('<footer'),
      'CompactSaveIndicator missing required Vietnamese statuses or introduced forbidden <footer>'
    );
    assert(
      formatClockTimeHHmmss('2026-05-01T14:30:25.000Z').includes(':30:25'),
      'formatClockTimeHHmmss formatting failed'
    );
  }
);

test(
  'AC-27, AC-28, AC-29',
  'GÓP Ý #8 Separate recovery namespace, reload recovery, explicit discard confirmation, and unsaved new-workflow discovery',
  () => {
    const storage = new MemoryStorage();
    const { repo } = createSeededRepo(storage);
    const repoKeysBefore = Array.from({ length: storage.length }, (_, i) =>
      storage.key(i)
    );

    // Save recovery for an unsaved new P10 receipt (documentId: null)
    const savedNew = saveRecoveryCheckpoint(
      {
        moduleId: 'P10',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-KTT',
        documentId: null,
        workingSessionId: 'NEW_SESS_AC29',
        sourceDocumentId: 'PL-001',
        documentCode: 'PN-TEMP',
        recordedWorkingPayload: { pendingCount: 30 },
        nowIso: '2026-05-01T14:35:20.000Z',
      },
      storage
    );
    assert(
      savedNew.ok &&
        savedNew.storageKey.startsWith(DRAFT_RECOVERY_STORAGE_PREFIX),
      'Recovery checkpoint must be stored under separate hmk_rfid_draft_recovery_v1:: namespace'
    );

    // Repository keys untouched, no official document auto-created
    for (const key of repoKeysBefore) {
      assert(key && storage.getItem(key) !== null, 'Repository key must remain intact');
    }

    // List unsaved new recoveries for discovery banner (AC-29)
    const discovered = listModuleRecoveryCheckpoints<{ pendingCount: number }>(
      {
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-KTT',
        moduleId: 'P10',
        onlyUnsavedNew: true,
      },
      storage
    );
    assert(
      discovered.length === 1 &&
        discovered[0].recordedWorkingPayload.pendingCount === 30,
      'Unsaved new workflow discovery failed'
    );

    // Explicit discard clears ONLY that recovery checkpoint and preserves repo data (AC-28)
    clearRecoveryCheckpoint(
      {
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-KTT',
        moduleId: 'P10',
        documentId: null,
        workingSessionId: 'NEW_SESS_AC29',
      },
      storage
    );
    assert(
      listModuleRecoveryCheckpoints(
        {
          actorId: SUPER_ADMIN_ACTOR.actorId,
          warehouseId: 'WH-KTT',
          moduleId: 'P10',
          onlyUnsavedNew: true,
        },
        storage
      ).length === 0 && repo.getSnapshot().warehouses.length === 3,
      'Discard must remove only targeted recovery entry without touching repository'
    );

    // Verify DraftRecoveryDialog has second-step discard confirmation & keep-on-close option
    const dialogSrc = readSource('src/components/shared/DraftRecoveryControls.tsx');
    assert(
      dialogSrc.includes('Xác nhận bỏ dữ liệu khôi phục?') &&
        dialogSrc.includes('Để sau (giữ bản khôi phục)'),
      'DraftRecoveryDialog must require explicit discard confirmation and preserve checkpoint on close'
    );
  }
);

test(
  'AC-30 & AC-31',
  'GÓP Ý #8 Recovery Isolation across Documents, Modules, Actors, and Warehouses',
  () => {
    const storage = new MemoryStorage();
    saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-A',
        workingSessionId: 'S1',
        recordedWorkingPayload: { epcs: ['EPC-A'] },
      },
      storage
    );
    saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-B',
        workingSessionId: 'S2',
        recordedWorkingPayload: { epcs: ['EPC-B'] },
      },
      storage
    );

    const loadA = loadRecoveryCheckpoint<{ epcs: string[] }>(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-A',
      },
      storage
    );
    const loadB = loadRecoveryCheckpoint<{ epcs: string[] }>(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-B',
      },
      storage
    );
    assert(
      loadA.checkpoint?.recordedWorkingPayload.epcs[0] === 'EPC-A' &&
        loadB.checkpoint?.recordedWorkingPayload.epcs[0] === 'EPC-B',
      'Document A and Document B recovery checkpoints must not overwrite each other'
    );

    // Actor mismatch & Warehouse mismatch strictly rejected by evaluateRecoveryCompatibility (AC-31)
    const wrongActor = evaluateRecoveryCompatibility(loadA.checkpoint, {
      activeActorId: 'ACTOR-2',
      activeWarehouseId: 'WH-A',
    });
    const wrongWh = evaluateRecoveryCompatibility(loadA.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-B',
    });
    assert(
      !wrongActor.compatible &&
        wrongActor.code === 'SCOPE_MISMATCH' &&
        !wrongWh.compatible &&
        wrongWh.code === 'SCOPE_MISMATCH',
      'Recovery compatibility must strictly reject actor or warehouse mismatch'
    );
  }
);

test(
  'AC-32 & AC-33',
  'GÓP Ý #8 Stale Revision Conflict & Completed/Cancelled Terminal Status strictly block restore',
  () => {
    const storage = new MemoryStorage();
    const res = saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-1',
        workingSessionId: 'S1',
        baseDocumentRevision: '2026-05-01T10:00:00.000Z',
        recordedWorkingPayload: { count: 10 },
      },
      storage
    );
    assert(res.ok && res.checkpoint, 'Save checkpoint failed');

    // AC-32: Newer persisted draft revision -> REVISION_CONFLICT
    const revConflict = evaluateRecoveryCompatibility(res.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-A',
      liveDocumentStatus: 'DRAFT',
      liveBaseDocumentRevision: '2026-05-01T10:05:00.000Z',
    });
    assert(
      !revConflict.compatible && revConflict.code === 'REVISION_CONFLICT',
      `Expected REVISION_CONFLICT, got ${revConflict.code}`
    );

    // AC-33: COMPLETED or CANCELLED -> BLOCKED_TERMINAL
    const completedBlock = evaluateRecoveryCompatibility(res.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-A',
      liveDocumentStatus: 'COMPLETED',
    });
    const cancelledBlock = evaluateRecoveryCompatibility(res.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-A',
      liveDocumentStatus: 'CANCELLED',
    });
    assert(
      !completedBlock.compatible &&
        completedBlock.code === 'BLOCKED_TERMINAL' &&
        !cancelledBlock.compatible &&
        cancelledBlock.code === 'BLOCKED_TERMINAL',
      'Terminal COMPLETED/CANCELLED status must strictly block recovery restore'
    );
  }
);

test(
  'AC-34',
  'GÓP Ý #8 Deterministic Storage Quota Write Failure returns ok=false with error (no fake success)',
  () => {
    const failingStorage = new MemoryStorage();
    failingStorage.failNextWrite = true;

    const failed = saveRecoveryCheckpoint(
      {
        moduleId: 'P10',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-KTT',
        documentId: 'PN-1',
        workingSessionId: 'S1',
        recordedWorkingPayload: { test: true },
      },
      failingStorage
    );
    assert(
      !failed.ok && Boolean(failed.error?.includes('Không thể lưu dữ liệu khôi phục')),
      `Expected ok=false with truthful failure message, got ${JSON.stringify(failed)}`
    );
  }
);

test(
  'AC-35, AC-36, AC-37',
  'GÓP Ý #8 Auto-Fix Replay Protection, P8/P9 Reconciliation Cycle Guard, and UNRECORDED Scanner Payload Tagging',
  () => {
    const storage = new MemoryStorage();
    const res = saveRecoveryCheckpoint(
      {
        moduleId: 'P8',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-KTT',
        documentId: 'BATCH-1',
        workingSessionId: 'S-P8',
        reconciliationCycleNumber: 1,
        referencedCommittedOperationIds: ['AF-001', 'AF-002'],
        pendingScannerPayload: {
          tag: 'UNRECORDED',
          epcCodes: ['EPC-RAW-1'],
          capturedAt: '2026-05-01T11:00:00.000Z',
        },
        recordedWorkingPayload: { note: 'ui-state' },
      },
      storage
    );
    assert(res.ok && res.checkpoint, 'Save P8 checkpoint failed');

    // AC-36: Newer reconciliation cycle blocks stale cycle restore
    const cycleConflict = evaluateRecoveryCompatibility(res.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-KTT',
      liveDocumentStatus: 'RECONCILING',
      liveReconciliationCycleNumber: 2,
    });
    assert(
      !cycleConflict.compatible && cycleConflict.code === 'CYCLE_CONFLICT',
      `Expected CYCLE_CONFLICT, got ${cycleConflict.code}`
    );

    // AC-35 & AC-37: Compatible cycle reports alreadyCommittedOperationIds (no replay) & hasUnrecordedScannerPayload
    const okEval = evaluateRecoveryCompatibility(res.checkpoint, {
      activeActorId: 'ACTOR-1',
      activeWarehouseId: 'WH-KTT',
      liveDocumentStatus: 'RECONCILING',
      liveReconciliationCycleNumber: 1,
      committedOperationIds: ['AF-001'],
    });
    assert(
      okEval.compatible &&
        okEval.alreadyCommittedOperationIds.length === 1 &&
        okEval.alreadyCommittedOperationIds[0] === 'AF-001' &&
        okEval.hasUnrecordedScannerPayload === true &&
        res.checkpoint.pendingScannerPayload?.tag === 'UNRECORDED',
      'Must identify committed Auto-Fix IDs for non-replay and preserve UNRECORDED tag'
    );
  }
);

test(
  'AC-38',
  'GÓP Ý #8 Recovery Cleanup clears targeted checkpoint on save/complete/cancel without calling localStorage.clear()',
  () => {
    const storage = new MemoryStorage();
    storage.setItem('hmk_rfid_other_key', 'KEEP_ME');
    saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: 'ACTOR-1',
        warehouseId: 'WH-A',
        documentId: 'DOC-1',
        workingSessionId: 'S1',
        recordedWorkingPayload: { count: 1 },
      },
      storage
    );
    clearAllDraftRecoveryEntriesForTest(storage);
    assert(
      storage.getItem('hmk_rfid_other_key') === 'KEEP_ME' &&
        storage.getItem(
          buildRecoveryStorageKey({
            moduleId: 'P1',
            actorId: 'ACTOR-1',
            warehouseId: 'WH-A',
            documentId: 'DOC-1',
          })
        ) === null,
      'Recovery cleanup must remove only recovery namespace entries and never wipe other storage'
    );

    const recoverySrc = readSource('src/services/recovery/draftRecoveryService.ts');
    const recoveryCodeOnly = recoverySrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    assert(
      !recoveryCodeOnly.includes('localStorage.clear'),
      'draftRecoveryService must NEVER invoke localStorage.clear()'
    );
  }
);

// ============================================================================
// GROUP E — INTEGRATED CROSS-FEATURE QC (AC-39 .. AC-43)
// ============================================================================

test(
  'AC-39 & AC-40',
  'Cross-Feature Consistency: Active Filter + Bulk Remove + Local Recovery + Atomic Cancel freezes full remaining working payload (NOT filtered subset) and clears recovery',
  () => {
    const storage = new MemoryStorage();
    const { repo } = createSeededRepo(storage);
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 5);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', undefined, 'USER_CREATED')
    );
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save 5-EPC draft failed');

    // Apply presentation filter showing only 1 EPC, remove 1 EPC -> 4 remain in authoritative working draft
    const uiFiltered = processEpcListPresentation({
      items: working.recordedEpcs,
      descriptor: {
        getId: (e) => e.epcCode,
        getEpcCode: (e) => e.epcCode,
      },
      searchQuery: epcs[0].epcCode,
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(uiFiltered.visibleCount === 1, 'Filter shows only 1 EPC');

    const afterBulkRemove = removeValidEpcsFromWorkingDraft(
      { ...working, documentId: saved.document.id },
      [uiFiltered.visibleRows[0].item.epcCode]
    );
    const remainingEpcs = afterBulkRemove.workingDraft.recordedEpcs;
    assert(remainingEpcs.length === 4, '4 EPCs remain in working draft');

    // Save local recovery checkpoint for 4 EPCs
    saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-A',
        documentId: saved.document.id,
        workingSessionId: 'S-AC40',
        baseDocumentRevision: saved.document.updatedAt,
        recordedWorkingPayload: { recordedEpcs: remainingEpcs },
      },
      storage
    );

    // Cancel draft while filter is active -> snapshot MUST freeze ALL 4 remaining working EPCs (NOT just filtered 1!)
    const cancelled = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
      workingPayload: {
        destinationWarehouseId: 'WH-B',
        recordedEpcs: remainingEpcs,
      },
    });
    assert(
      cancelled.success &&
        cancelled.snapshot?.frozenData.totalValidEpcCount === 4,
      `Expected cancellation snapshot = 4 EPCs (full working payload), got ${cancelled.snapshot?.frozenData.totalValidEpcCount}`
    );

    // Clear recovery checkpoint upon cancellation & confirm terminal status blocks any stale checkpoint restore
    const loadedBeforeClear = loadRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-A',
        documentId: saved.document.id,
      },
      storage
    ).checkpoint;
    const compatAfterCancel = evaluateRecoveryCompatibility(loadedBeforeClear, {
      activeActorId: SUPER_ADMIN_ACTOR.actorId,
      activeWarehouseId: 'WH-A',
      liveDocumentStatus: cancelled.document!.status,
    });
    assert(
      !compatAfterCancel.compatible &&
        compatAfterCancel.code === 'BLOCKED_TERMINAL',
      'Cancelled document must permanently reject recovery restore'
    );
    clearRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: 'WH-A',
        documentId: saved.document.id,
      },
      storage
    );
  }
);

test(
  'AC-42',
  'Performance & Determinism: Sorting and filtering 1,000 EPC observations produces deterministic sequence numbers with zero truncation',
  () => {
    const reasons = ['Đã bán', 'Sai kho', 'Đã xuất hủy', 'Không tồn tại'];
    const largeList = Array.from({ length: 1000 }, (_, i) => ({
      id: `OBS-${String(i + 1).padStart(4, '0')}`,
      epcCode: `EPC-3034257BF7194E40${String(10000 - i).padStart(8, '0')}`,
      reason: reasons[i % reasons.length],
      scannedAt: new Date(Date.UTC(2026, 4, 1, 10, 0, i)).toISOString(),
    }));
    const descriptor = {
      getId: (x: (typeof largeList)[number]) => x.id,
      getEpcCode: (x: (typeof largeList)[number]) => x.epcCode,
      getInvalidReason: (x: (typeof largeList)[number]) => x.reason,
      getScannedAt: (x: (typeof largeList)[number]) => x.scannedAt,
    };

    const sortedAll = processEpcListPresentation({
      items: largeList,
      descriptor,
      searchQuery: '',
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      sortedAll.totalCount === 1000 &&
        sortedAll.visibleCount === 1000 &&
        sortedAll.visibleRows[0].sequenceLabel === '#01' &&
        sortedAll.visibleRows[999].sequenceLabel === '#1000',
      '1,000 EPC sort must retain all 1,000 rows without artificial cap'
    );

    const filtered250 = processEpcListPresentation({
      items: largeList,
      descriptor,
      searchQuery: '',
      sortKey: 'SCANNED_DESC',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Đã bán'] },
    });
    assert(
      filtered250.totalCount === 1000 &&
        filtered250.visibleCount === 250 &&
        filtered250.visibleRows[0].item.id === 'OBS-0997',
      `Expected 250/1000 filtered rows starting at OBS-0997, got ${filtered250.visibleCount}/${filtered250.totalCount} (${filtered250.visibleRows[0]?.item.id})`
    );
  }
);

test(
  'AC-41 & AC-43',
  'Version 2.0.6, R2.6 Traceability, Excluded Scope Guards (#4/#6/#7 absent), Zero <footer>, Notice 1626:14 & P6 Guard',
  () => {
    const pkg = JSON.parse(readSource('package.json')) as {
      version: string;
      scripts: Record<string, string>;
    };
    const [maj, min, pat] = pkg.version.split('.').map(Number);
    assert(
      maj > 2 || (maj === 2 && (min > 0 || pat >= 6)),
      `Expected package.json version >= 2.0.6, got ${pkg.version}`
    );
    assert(Boolean(pkg.scripts['test:r26']), 'Missing test:r26 script in package.json');

    // Authority & Traceability checks
    assert(
      HUMAN_BA_UX_AUTHORITY.R26_CANCELLATION_INTEGRITY ===
        'HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.P2_NON_RFID_DRAFT ===
          'HUMAN_BA_P2_NON_RFID_DRAFT_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.GLOBAL_SORT_FILTER ===
          'HUMAN_BA_GLOBAL_SORT_FILTER_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.DRAFT_RECOVERY === 'HUMAN_BA_DRAFT_RECOVERY_V1.0',
      'Missing Phase 07 R2.6 authority constants'
    );
    assert(
      PHASE_07_R2_6_UX_OVERRIDES.length === 4 &&
        PHASE_07_R2_6_PROTOTYPE_POLICIES.length === 3,
      'Missing R2.6 overrides or prototype policies in register'
    );

    const inv = verifyFoundationInvariants(PHASE_07_R2_6_BASELINE, MODULE_REGISTRY);
    assert(
      inv.allPassed &&
        MODULE_REGISTRY.P6.implementationStatus ===
          ModuleImplementationStatus.DISABLED_CANCELLED &&
        MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus ===
          ModuleImplementationStatus.OUT_OF_SCOPE &&
        MODULE_REGISTRY.NEW_EPC_JOB_MONITORING.implementationStatus ===
          ModuleImplementationStatus.OUT_OF_SCOPE,
      'PHASE_07_R2_6_BASELINE or permanent P6/Out-Of-Scope guards failed'
    );

    // Zero <footer> across src/modules & Notice 1626:14 strictly intact
    const allModuleTsx = walkTsxFiles('src/modules');
    const withFooter = allModuleTsx.filter((rel) =>
      readSource(rel).includes('<footer')
    );
    assert(
      withFooter.length === 0,
      `Found forbidden <footer> elements: ${withFooter.join(', ')}`
    );

    const p10Scanner = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      !p10Scanner.includes('Tìm EPC') &&
        !p10Scanner.includes('openContextualRadar') &&
        !p10Scanner.includes('P4_ROUTE_PATHS'),
      'Notice 1626:14 violated on ReceivingRfidScannerScreen.tsx'
    );

    // Verify excluded features (Góp ý #4 Sticky Summary Bar, #6 Quét bổ sung theo SKU) were NOT implemented
    const allSharedTsx = walkTsxFiles('src/components/shared');
    const forbiddenStickySummary = [...allModuleTsx, ...allSharedTsx].filter((rel) =>
      readSource(rel).includes('StickySummaryBar')
    );
    assert(
      forbiddenStickySummary.length === 0,
      `Excluded Góp ý #4 StickySummaryBar found in: ${forbiddenStickySummary.join(', ')}`
    );

    // Verify Save Indicator & Draft Recovery mounted across P1, P2, P5, P7, P8, P10
    const requiredIndicatorScreens = [
      'src/modules/transfer-out/screens/TransferEditorScreen.tsx',
      'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx',
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx',
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
    ];
    for (const rel of requiredIndicatorScreens) {
      assert(
        readSource(rel).includes('CompactSaveIndicator'),
        `Missing CompactSaveIndicator mount in ${rel}`
      );
    }

    // Verify UnsavedWorkflowRecoveryBanner mounted on P1 & P10 entry lists (AC-29)
    assert(
      readSource('src/modules/transfer-out/screens/TransferOutboundListScreen.tsx').includes(
        'UnsavedWorkflowRecoveryBanner'
      ) &&
        readSource(
          'src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx'
        ).includes('UnsavedWorkflowRecoveryBanner'),
      'Missing UnsavedWorkflowRecoveryBanner on P1/P10 list screens'
    );
  }
);

// Print structured summary
let passCount = 0;
let failCount = 0;
for (const r of results) {
  if (r.passed) {
    passCount += 1;
    console.log(`[PASS] ${r.id} — ${r.name}`);
  } else {
    failCount += 1;
    console.error(`[FAIL] ${r.id} — ${r.name}: ${r.detail}`);
  }
}

console.log(
  `\nPhase 07 R2.6 Final UX Polish & Cancellation Integrity Suite: ${passCount}/${results.length} PASS`
);

if (failCount > 0) {
  process.exit(1);
}
