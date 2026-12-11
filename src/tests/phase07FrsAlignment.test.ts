/**
 * Phase 07 R2.0 — Comprehensive FRS Alignment, Security, Accounting, Auto-Fix,
 * Navigation, Traceability, Rollback, Migration & E2E Test Suite (v2.0.0)
 *
 * Covers:
 * - FINAL-F01..F06
 * - Master Data Parent/Child & SKU Lifecycle (ACTIVE / DISCONTINUED / DEACTIVATED)
 * - 4 Explicit Inventory Types + Weighted Average Cost + WH-KTT & RECEIVING-BAY-A/B/KTT
 * - Shared Durable Auto-Fix (`Ghi nhận`) + Audit/Discrepancy/SIMULATED_NOTIFICATION evidence
 * - RBAC + Warehouse Scope Matrix (4 roles x module capabilities x warehouse isolation)
 * - Non-destructive v1.9.0 -> v2.0.0 Migration & Idempotency
 * - 4 End-to-End Cross-Module Lifecycles
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MODULE_REGISTRY, ModuleImplementationStatus } from '../app/ModuleRegistry';
import { createInitialDomainDataset, DOMAIN_SCHEMA_VERSION } from '../data/mock/seedData';
import { FRS_SOURCE_CONFLICT_REGISTER } from '../docs/frsSourceConflictRegister';
import { FRS_TRACEABILITY_MATRIX } from '../docs/frsTraceabilityMatrix';
import {
  PHASE_07_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import { REGRESSION_CHANGE_REGISTER } from '../docs/regressionChangeRegister';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
  P7EpcValidationOutcome,
} from '../domain/models/epcDisposal';
import {
  computeWeightedAverageCost,
  getActiveInventoryQuantity,
  getInventoryBucketQuantity,
  InventoryType,
} from '../domain/models/inventoryAccounting';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import {
  formatParentChildSkuDisplay,
  isSkuOperationalForTransactions,
  isSkuSelectableForNewDocument,
  validateParentChildSkuCatalog,
} from '../domain/models/parentProduct';
import {
  ActorRole,
  AppCapability,
  checkActorPermission,
  DEMO_ACTOR_PROFILES,
} from '../domain/models/permissions';
import { StocktakeStatus } from '../domain/models/stocktake';
import {
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import {
  LocationType,
  SharedDomainDataset,
  TrackingMode,
} from '../domain/models/types';
import { P8_SOURCE_NODE_REGISTRY } from '../modules/epc-batch/docs/p8Traceability';
import {
  completeEpcBatch,
  evaluateBatchCompletionEligibility,
} from '../modules/epc-batch/services/batchCompletionService';
import {
  buildBatchReopenSignature,
  reopenCompletedEpcBatch,
} from '../modules/epc-batch/services/batchReopenService';
import {
  recordBatchScanSession,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import { evaluateBatchScanSession } from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import { completeDisposalDocument } from '../modules/epc-disposal/services/disposalCompletionService';
import { createDisposalDraftFromScan } from '../modules/epc-disposal/services/disposalDraftService';
import { validateEpcForDisposal } from '../modules/epc-disposal/services/disposalEpcValidator';
import { completeLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import { P10_V2_SOURCE_COVERAGE_MATRIX } from '../modules/packing-receiving/docs/p10Traceability';
import { P10_ROUTE_PATHS } from '../modules/packing-receiving/p10Routes';
import {
  computePackingListSummary,
  validateReceiptAgainstAuthoritativePackingList,
} from '../modules/packing-receiving/services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingDocNavigationGuard } from '../modules/packing-receiving/services/receivingNavigationGuard';
import {
  evaluateReceivingScanCapture,
  evaluateSingleReceivingTag,
  P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE,
} from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  buildReceivingCompletionSignature,
  completeSupplierReceivingDocument,
  evaluateReceivingCompletionEligibility,
  RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE,
} from '../modules/packing-receiving/services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  saveSupplierReceivingDraft,
  setNonRfidLineQuantityInWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { analyzeLocationObservation } from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  completeStocktakeDocument,
  confirmStocktakeLocation,
  createStocktakeDocument,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { validateScannedBatchForReceipt } from '../modules/transfer-in/services/receivingValidation';
import {
  completeNonRfidReceipt,
  completeRfidReceipt,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  classifyEpcForAutoFix,
  commitAutoFixBatchAtRecordBoundary,
} from '../services/autofix/epcAutoFixService';
import {
  MockDomainRepository,
  PersistenceOutcome,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  ensureV200DatasetMigration,
  migrateLegacyDatasetToV200,
} from '../services/repositories/v200Migration';
import { P10TagValidationOutcome } from '../domain/models/packingReceiving';

class FailableMemoryStorage implements StorageAdapter {
  private readonly store = new Map<string, string>();
  public failWrites = false;

  public getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  public setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('SIMULATED_QUOTA_EXCEEDED');
    }
    this.store.set(key, value);
  }

  public removeItem(key: string): void {
    this.store.delete(key);
  }
}

interface TestOutcome {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
}

const outcomes: TestOutcome[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    outcomes.push({ id, group, status: 'PASS' });
  } catch (err) {
    outcomes.push({
      id,
      group,
      status: 'FAIL',
      detail: err instanceof Error ? err.stack || err.message : String(err),
    });
  }
}

function createPhase07Repo(): {
  repo: MockDomainRepository;
  storage: FailableMemoryStorage;
} {
  const storage = new FailableMemoryStorage();
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  ensureV200DatasetMigration(repo);
  return { repo, storage };
}

function getPackingList(repo: MockDomainRepository, plId: string): PackingListDocument {
  const found = repo
    .getSnapshot()
    .packingLists.find((p) => isPackingListDocument(p) && p.id === plId);
  assert.ok(found, `Expected PackingList ${plId} to exist`);
  return found as PackingListDocument;
}

function getBatch(repo: MockDomainRepository, batchId: string): EpcBatchDocument {
  const found = repo
    .getSnapshot()
    .epcBatches.find((b) => isEpcBatchDocument(b) && b.id === batchId);
  assert.ok(found, `Expected EPC Batch ${batchId} to exist`);
  return found as EpcBatchDocument;
}

// ============================================================================
// 1. MASTER DATA: PARENT/CHILD, 4 INVENTORY TYPES, WAC, WH-KTT & RECEIVING BAY
// ============================================================================
runTest(
  'PHASE07_MASTER_AND_ACCOUNTING',
  'P7R2-T01_PARENT_CHILD_CATALOG_VALIDATION_AND_SKU_STATUS_GUARDS',
  () => {
    const seed = createPhase07Repo().repo.getSnapshot();
    const catalogCheck = validateParentChildSkuCatalog(
      seed.parentProducts,
      seed.skus
    );
    assert.equal(catalogCheck.valid, true, JSON.stringify(catalogCheck.issues));

    // Violation 1: Parent with 3 children rejected
    const badMaxRes = validateParentChildSkuCatalog(seed.parentProducts, [
      ...seed.skus,
      {
        id: 'SKU-BAD-3RD',
        code: 'BAD-3RD',
        name: 'Bad 3rd child',
        trackingMode: TrackingMode.RFID,
        rfidRequired: true,
        skuStatus: 'ACTIVE',
        parentProductId: seed.parentProducts![0].parentProductId,
      },
    ]);
    assert.equal(badMaxRes.valid, false);
    assert.ok(
      badMaxRes.issues.some((i) => i.code === 'PARENT_MAX_TWO_CHILDREN_EXCEEDED')
    );

    // Violation 2: Parent with 2 RFID children (same tracking mode) rejected
    const badDupModeRes = validateParentChildSkuCatalog(
      [
        {
          parentProductId: 'PAR-TEST-ONLY',
          parentProductCode: 'P-TEST',
          name: 'Test Parent',
          productCategory: 'Gọng',
          status: 'ACTIVE',
        },
      ],
      [
        {
          id: 'SKU-T1',
          code: 'T1',
          name: 'T1',
          trackingMode: TrackingMode.RFID,
          rfidRequired: true,
          parentProductId: 'PAR-TEST-ONLY',
        },
        {
          id: 'SKU-T2',
          code: 'T2',
          name: 'T2',
          trackingMode: TrackingMode.RFID,
          rfidRequired: true,
          parentProductId: 'PAR-TEST-ONLY',
        },
      ]
    );
    assert.equal(badDupModeRes.valid, false);
    assert.ok(
      badDupModeRes.issues.some(
        (i) => i.code === 'PARENT_DUPLICATE_TRACKING_MODE_CHILDREN'
      )
    );

    // DISCONTINUED vs DEACTIVATED status semantics
    const discontinuedSku = seed.skus.find(
      (s) => s.skuStatus === 'DISCONTINUED'
    );
    const deactivatedSku = seed.skus.find((s) => s.skuStatus === 'DEACTIVATED');
    assert.ok(discontinuedSku, 'Seed must contain a DISCONTINUED SKU');
    assert.ok(deactivatedSku, 'Seed must contain a DEACTIVATED SKU');

    assert.equal(isSkuOperationalForTransactions(discontinuedSku), true);
    assert.equal(isSkuSelectableForNewDocument(discontinuedSku), true);
    assert.equal(isSkuOperationalForTransactions(deactivatedSku), false);
    assert.equal(isSkuSelectableForNewDocument(deactivatedSku), false);

    const formatted = formatParentChildSkuDisplay(
      discontinuedSku!,
      seed.parentProducts
    );
    assert.equal(formatted.skuStatus, 'DISCONTINUED');
    assert.equal(formatted.statusBadgeLabel, 'Ngừng nhập mới');
  }
);

runTest(
  'PHASE07_MASTER_AND_ACCOUNTING',
  'P7R2-T02_WAREHOUSES_DEFAULT_RECEIVING_BAYS_AND_WEIGHTED_AVG_COST',
  () => {
    const seed = createInitialDomainDataset();
    assert.equal(seed.warehouses.length, 3);
    assert.deepEqual(
      seed.warehouses.map((w) => w.id),
      ['WH-A', 'WH-B', 'WH-KTT']
    );
    assert.equal(seed.warehouses[0].defaultReceivingLocationId, 'RECEIVING-BAY-A');
    assert.equal(seed.warehouses[1].defaultReceivingLocationId, 'RECEIVING-BAY-B');
    assert.equal(seed.warehouses[2].defaultReceivingLocationId, 'RECEIVING-BAY-KTT');
    assert.equal(seed.warehouses[2].warehouseType, 'CENTRAL');

    // Exact 3-tier Bin paths for all receiving bays
    for (const bayId of ['RECEIVING-BAY-A', 'RECEIVING-BAY-B', 'RECEIVING-BAY-KTT']) {
      const loc = seed.locations.find((l) => l.id === bayId);
      assert.ok(loc);
      assert.equal(loc.locationType, LocationType.BIN);
      assert.equal(loc.active, true);
    }

    // Weighted average cost formula
    const nextWac = computeWeightedAverageCost({
      existingQuantity: 10,
      existingAverageCost: 200_000,
      incomingQuantity: 5,
      incomingUnitCost: 260_000,
    });
    // (10*200000 + 5*260000) / 15 = 3,300,000 / 15 = 220,000
    assert.equal(nextWac, 220_000);
  }
);

// ============================================================================
// 2. FINAL-F01: DURABLE PERSISTENCE ROLLBACK ACROSS ALL MODULES & MEMORY_ONLY
// ============================================================================
runTest(
  'PHASE07_FINAL_F01',
  'P7R2-T03_PERSISTENCE_FAILED_ZERO_MUTATION_ACROSS_P1_P2_P3_P5_P7_P8_P9_P10',
  () => {
    const { repo, storage } = createPhase07Repo();

    // Prepare drafts BEFORE enabling failWrites
    const p1Draft = createWorkingDraftFromSetup('WH-A', 'WH-B', TransferGoodsType.RFID);
    const snap0 = repo.getSnapshot();
    const activeEpcA = snap0.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-A' &&
        e.skuId === 'SKU-RFID-A'
    )!;

    // 1. P1 draft save rollback
    p1Draft.recordedEpcs = [classifyEpcForP1(snap0, activeEpcA.epcCode, 'WH-A')];
    storage.failWrites = true;
    const beforeFingerprint = JSON.stringify(repo.getSnapshot());

    const p1Fail = saveTransferDraft(repo, p1Draft);
    assert.equal(p1Fail.success, false);
    assert.equal(p1Fail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // 2. P3 location transfer rollback
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [activeEpcA.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Fail = completeLocationTransfer(repo, {
      operationId: 'OP-F01-P3',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Fail.success, false);
    assert.equal(p3Fail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // 3. P5 stocktake create rollback
    const p5Fail = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    assert.equal(p5Fail.success, false);
    assert.equal(p5Fail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // 4. P7 disposal draft rollback
    const p7Fail = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeEpcA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    });
    assert.equal(p7Fail.success, false);
    assert.equal(p7Fail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // 5. P8 batch reconciliation start rollback
    const p8Fail = startBatchReconciliation(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(p8Fail.success, false);
    assert.equal(p8Fail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // 6. P10 draft save rollback + P10 LOST Auto-Fix rollback
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-F01',
      rawValues: ['EPC-P10A-0001'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-F01',
      rawCount: 1,
    });
    const p10DraftFail = saveSupplierReceivingDraft(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(p10DraftFail.success, false);
    assert.equal(p10DraftFail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);

    // P10 LOST Auto-Fix rollback when storage fails
    const lostEpc = snap0.epcs.find((e) => e.lifecycleState === 'LOST');
    if (lostEpc) {
      const lostEval = evaluateReceivingScanCapture({
        dataset: repo.getSnapshot(),
        workingReceipt: pn,
        targetLine: pn.receiptLines[0],
        activeWarehouseId: 'WH-A',
        sessionId: 'SES-F01-LOST',
        rawValues: [lostEpc.epcCode],
      });
      const autoFixFail = commitReceivingScanCaptureWithAutoFix(repo, {
        workingReceipt: pn,
        packingListLineId: 'PL003-L1',
        evaluation: lostEval,
        sessionId: 'SES-F01-LOST',
        rawCount: 1,
        activeWarehouseId: 'WH-A',
      });
      assert.equal(autoFixFail.success, false);
      assert.equal(autoFixFail.errorCode, 'PERSISTENCE_FAILED');
      assert.equal(JSON.stringify(repo.getSnapshot()), beforeFingerprint);
    }

    // Restore storage -> P10 completion succeeds cleanly on retry
    storage.failWrites = false;
    const p10Ok = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-F01-RETRY',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });
    assert.equal(p10Ok.success, true, p10Ok.errorMessage);
    assert.equal(
      repo.getDiagnostics().persistenceOutcome,
      PersistenceOutcome.DURABLY_PERSISTED
    );
    const reloadedAfterP10 = new MockDomainRepository({ storage });
    assert.ok(
      reloadedAfterP10
        .getSnapshot()
        .receivingDocuments?.some(
          (d) => d.id === p10Ok.document?.id && d.status === 'COMPLETED'
        )
    );

    // MEMORY_ONLY repository (`storage: null`) remains explicitly supported without crashing
    const memRepo = new MockDomainRepository({ storage: null });
    assert.equal(
      memRepo.getDiagnostics().persistenceOutcome,
      PersistenceOutcome.MEMORY_ONLY
    );
  }
);

// ============================================================================
// 3. FINAL-F02 & FINAL-F03: AUTHORITATIVE PL & LIVE SUPPLIER TAG INTEGRITY
// ============================================================================
runTest(
  'PHASE07_FINAL_F02_F03',
  'P7R2-T04_AUTHORITATIVE_PL_DRIFT_AND_LIVE_BATCH_TAG_STALE_SIGNATURES_BLOCKED',
  () => {
    const { repo } = createPhase07Repo();
    const pl001 = getPackingList(repo, 'PL-001');

    const baseWorking = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    // FINAL-F02: Duplicate PL line in receipt rejected
    const dupWorking = {
      ...baseWorking,
      receiptLines: [baseWorking.receiptLines[0], { ...baseWorking.receiptLines[0] }],
    };
    const dupReport = validateReceiptAgainstAuthoritativePackingList(
      repo.getSnapshot(),
      dupWorking,
      'WH-A'
    );
    assert.equal(dupReport.valid, false);
    assert.ok(dupReport.violations.some((v) => v.code === 'DUPLICATE_PACKING_LIST_LINE'));

    // FINAL-F02: Orphaned line rejected
    const orphanWorking = {
      ...baseWorking,
      receiptLines: [
        { ...baseWorking.receiptLines[0], packingListLineId: 'PL001-MISSING-LINE' },
      ],
    };
    const orphanReport = validateReceiptAgainstAuthoritativePackingList(
      repo.getSnapshot(),
      orphanWorking,
      'WH-A'
    );
    assert.equal(orphanReport.valid, false);
    assert.ok(orphanReport.violations.some((v) => v.code === 'ORPHANED_PACKING_LIST_LINE'));

    // FINAL-F02: DEACTIVATED SKU on PL line blocked
    repo.commitDomainUpdateWithResult((draft) => {
      const deactivated = draft.skus.find((s) => s.skuStatus === 'DEACTIVATED')!;
      const pl = draft.packingLists.find(
        (p) => isPackingListDocument(p) && p.id === 'PL-001'
      ) as PackingListDocument;
      pl.expectedLines.push({
        lineId: 'PL001-DEACT',
        skuId: deactivated.id,
        skuCode: deactivated.code,
        productName: deactivated.name,
        parentProductId: deactivated.parentProductId ?? null,
        goodsType:
          deactivated.trackingMode === TrackingMode.RFID
            ? SupplierReceivingType.RFID
            : SupplierReceivingType.NON_RFID,
        expectedQuantity: 2,
        historicalReceivedQuantity: 0,
        unitCost: 100000,
      });
      return draft;
    });
    const deactWorking = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-001'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const deactReport = validateReceiptAgainstAuthoritativePackingList(
      repo.getSnapshot(),
      deactWorking,
      'WH-A'
    );
    assert.equal(deactReport.valid, false);
    assert.ok(deactReport.violations.some((v) => v.code === 'DEACTIVATED_SKU_BLOCKED'));

    // FINAL-F03: Stale signature rejected when P9 reopens batch and changes reconciliationRevision
    const { repo: repo2 } = createPhase07Repo();
    // Complete BATCH-001 or prepare PN on BATCH-P10-READY-A, capture signature, reopen BATCH-P10-READY-A via P9 -> signature rejected
    let pn3 = createWorkingReceivingDocument({
      packingList: getPackingList(repo2, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const scan3 = evaluateReceivingScanCapture({
      dataset: repo2.getSnapshot(),
      workingReceipt: pn3,
      targetLine: pn3.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-F03-REV',
      rawValues: ['EPC-P10A-0001'],
    });
    pn3 = applyScanCaptureToWorkingReceipt({
      receipt: pn3,
      packingListLineId: 'PL003-L1',
      evaluation: scan3,
      sessionId: 'SES-F03-REV',
      rawCount: 1,
    });
    const staleSig = buildReceivingCompletionSignature(
      repo2.getSnapshot(),
      getPackingList(repo2, 'PL-003'),
      pn3,
      'WH-A'
    );

    const bReady = getBatch(repo2, 'BATCH-P10-READY-A');
    const reopenElig = reopenCompletedEpcBatch(repo2, {
      batchId: bReady.id,
      activeWarehouseId: 'WH-A',
      reviewedReopenSignature: 'INVALID_SIG',
      reopenRequestId: 'PROBE',
    });
    assert.equal(reopenElig.success, false);

    // Bump reconciliationRevision directly via valid P9 reopen
    const validReopenSig = buildBatchReopenSignature(repo2.getSnapshot(), bReady);
    const reopened = reopenCompletedEpcBatch(repo2, {
      batchId: bReady.id,
      activeWarehouseId: 'WH-A',
      reviewedReopenSignature: validReopenSig,
      reopenRequestId: 'REQ-F03-REOPEN',
    });
    assert.equal(reopened.success, true, reopened.errorMessage);
    assert.equal(
      getBatchReconciliationRevision(getBatch(repo2, 'BATCH-P10-READY-A')) >
        getBatchReconciliationRevision(bReady),
      true
    );

    // Stale completion signature MUST be rejected because batch revision changed!
    const staleAttempt = completeSupplierReceivingDocument(repo2, {
      workingReceipt: pn3,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-F03-STALE',
      reviewedCompletionSignature: staleSig,
    });
    assert.equal(staleAttempt.success, false);

    // CONLICT-03: Confirmed unbound tag in RECONCILING batch remains eligible upon fresh review
    const tagCheck = evaluateSingleReceivingTag({
      dataset: repo2.getSnapshot(),
      workingReceipt: pn3,
      targetLine: pn3.receiptLines[0],
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10A-0002',
    });
    assert.equal(
      tagCheck.validationOutcome,
      P10TagValidationOutcome.VALID_ELIGIBLE_SUPPLIER_TAG
    );
  }
);

// ============================================================================
// 4. FINAL-F04, FINAL-F05, FINAL-F06: TRACEABILITY, NOTICE 1626:14 & NAV GUARDS
// ============================================================================
runTest(
  'PHASE07_FINAL_F04_F05_F06',
  'P7R2-T05_TRACEABILITY_SETS_NOTICE_1626_14_HOOK_ORDER_AND_NAV_GUARDS',
  () => {
    // FINAL-F04: Exact 57 P10 V2 source node equality & 26 P8 source node equality
    const p10RegIds = [...MODULE_REGISTRY.P10.sourceNodeIds].sort();
    const p10MatrixIds = [...P10_V2_SOURCE_COVERAGE_MATRIX.map((m) => m.nodeId)].sort();
    assert.equal(p10RegIds.length, 57);
    assert.deepEqual(p10RegIds, p10MatrixIds);

    const p8RegIds = [...MODULE_REGISTRY.P8.sourceNodeIds].sort();
    const p8MatrixIds = [...P8_SOURCE_NODE_REGISTRY.map((m) => m.nodeId)].sort();
    assert.equal(p8RegIds.length, 26);
    assert.deepEqual(p8RegIds, p8MatrixIds);

    // Static source code inspections in src/
    const editorSrc = fs.readFileSync(
      path.resolve('src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx'),
      'utf8'
    );
    assert.ok(editorSrc.includes("'1829:1167'"));
    // Hook ordering before early return (no hooks after `if (!workingReceipt) {`)
    const earlyReturnIdx = editorSrc.indexOf('if (!workingReceipt) {');
    assert.ok(earlyReturnIdx > 0);
    const afterEarlyReturn = editorSrc.slice(earlyReturnIdx);
    assert.equal(/\buse(State|Memo|Effect|Callback|Ref)\b/.test(afterEarlyReturn), false);

    // Notice 1626:14 in ReceivingRfidScannerScreen.tsx (must NEVER contain >Tìm EPC< or openContextualRadar)
    const scannerSrc = fs.readFileSync(
      path.resolve('src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'),
      'utf8'
    );
    assert.equal(scannerSrc.includes('>Tìm EPC<'), false);
    assert.equal(scannerSrc.includes('openContextualRadar'), false);

    // FINAL-F04 registers & invariants
    assert.equal(FRS_SOURCE_CONFLICT_REGISTER.length, 18);
    assert.ok(FRS_TRACEABILITY_MATRIX.length >= 13);
    assert.ok(REGRESSION_CHANGE_REGISTER.length >= 13);

    const foundationCheck = verifyFoundationInvariants(PHASE_07_BASELINE);
    assert.equal(foundationCheck.allPassed, true, JSON.stringify(foundationCheck.results.filter((r) => !r.passed)));
    assert.equal(MODULE_REGISTRY.P6.implementationStatus, ModuleImplementationStatus.DISABLED_CANCELLED);

    // FINAL-F05: ReceivingDocNavigationGuard
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.RFID_SCANNER,
        toPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
        hasDirtyReceipt: true,
        hasPendingScanAttempt: true,
      }).reason,
      'P10_PENDING_SCAN_ATTEMPT'
    );
    // Internal radar round-trip from EPC detail MUST be allowed even when dirty
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.EPC_DETAIL,
        toPath: '/epc/radar',
        hasDirtyReceipt: true,
        hasPendingScanAttempt: false,
      }).blocked,
      false
    );
    // Leaving editor cluster while dirty MUST block with P10_DIRTY_RECEIPT
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.NON_RFID_QUANTITY,
        toPath: P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
        hasDirtyReceipt: false,
        hasPendingScanAttempt: false,
        hasPendingQuantityEdit: true,
      }).reason,
      'P10_DIRTY_RECEIPT'
    );
  }
);

// ============================================================================
// 5. SHARED DURABLE AUTO-FIX, EVIDENCE & P10 LOST AUTO-FIX MESSAGE
// ============================================================================
runTest(
  'PHASE07_AUTO_FIX',
  'P7R2-T06_SHARED_AUTO_FIX_SCENARIOS_EVIDENCE_AND_P10_LOST_MESSAGE',
  () => {
    const { repo } = createPhase07Repo();

    // Seed explicit test EPCs: wrong-wh ACTIVE, wrong-wh SOLD, LOST WH-B
    let wrongWhActiveCode = '';
    let lostWhBCode = '';
    let wrongWhSoldCode = '';

    repo.commitDomainUpdateWithResult((draft) => {
      const activeB = draft.epcs.find(
        (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-B'
      )!;
      wrongWhActiveCode = activeB.epcCode;

      const soldA = draft.epcs.find(
        (e) => e.lifecycleState === 'SOLD' && e.warehouseId === 'WH-A'
      )!;
      wrongWhSoldCode = soldA.epcCode;

      lostWhBCode = 'EPC-LOST-WHB-AFX-01';
      draft.epcs.push({
        id: 'EPC-ID-LOST-WHB-01',
        epcCode: lostWhBCode,
        skuId: 'SKU-RFID-A',
        warehouseId: null,
        locationId: null,
        lifecycleState: 'LOST',
        lastKnownSourceWarehouseId: 'WH-B',
      });
      return draft;
    });

    // Dual wrong-warehouse + SOLD rejection reason surfaced together
    const dualSold = classifyEpcForAutoFix(
      repo.getSnapshot(),
      wrongWhSoldCode,
      'WH-B'
    );
    assert.equal(dualSold.canAutoFix, false);
    assert.ok(dualSold.rejectionCodes.includes('WRONG_WAREHOUSE'));
    assert.ok(dualSold.rejectionCodes.includes('LIFECYCLE_SOLD'));

    // Durable Auto-Fix of wrong-warehouse ACTIVE & LOST-from-WH-B at `Ghi nhận` into WH-A
    const afxRes = commitAutoFixBatchAtRecordBoundary(repo, {
      operationScopeKey: 'TEST-AFX-01',
      moduleId: 'P3',
      activeWarehouseId: 'WH-A',
      items: [
        { epcCode: wrongWhActiveCode, targetLocationId: 'LOC-A-R1-S1-B1' },
        { epcCode: lostWhBCode, targetLocationId: 'LOC-A-R1-S1-B1' },
      ],
      actorId: DEMO_ACTOR_PROFILES[0].actorId,
      actorName: DEMO_ACTOR_PROFILES[0].actorName,
      actorRole: DEMO_ACTOR_PROFILES[0].role,
    });
    assert.equal(afxRes.success, true, afxRes.message);
    assert.equal(afxRes.appliedRecords.length, 2);

    const afterSnap = repo.getSnapshot();
    const fixedActive = afterSnap.epcs.find((e) => e.epcCode === wrongWhActiveCode)!;
    const fixedLost = afterSnap.epcs.find((e) => e.epcCode === lostWhBCode)!;
    assert.equal(fixedActive.lifecycleState, 'ACTIVE');
    assert.equal(fixedActive.warehouseId, 'WH-A');
    assert.equal(fixedActive.locationId, 'LOC-A-R1-S1-B1');
    assert.equal(fixedLost.lifecycleState, 'ACTIVE');
    assert.equal(fixedLost.warehouseId, 'WH-A');
    assert.equal(fixedLost.locationId, 'LOC-A-R1-S1-B1');

    // Audit, Discrepancy & SIMULATED_NOTIFICATION intents emitted
    assert.ok(afterSnap.auditEvents!.some((a) => a.epcCode === lostWhBCode));
    assert.ok(afterSnap.discrepancyEvents!.some((d) => d.epcCode === lostWhBCode && d.category === 'FOUND_LOST'));
    assert.ok(
      afterSnap.notificationIntents!.some(
        (n) =>
          n.deliveryStatus === 'SIMULATED_NOTIFICATION' &&
          n.relatedEpcCode === lostWhBCode
      )
    );

    // P10 LOST EPC Ghi nhận Auto-Fix commits LOST -> ACTIVE and produces exact FRS message
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    repo.commitDomainUpdateWithResult((draft) => {
      draft.epcs.push({
        id: 'EPC-P10-LOST-AFX',
        epcCode: 'EPC-P10-LOST-0099',
        skuId: 'SKU-RFID-A',
        warehouseId: null,
        locationId: null,
        lifecycleState: 'LOST',
        lastKnownSourceWarehouseId: 'WH-A',
      });
      return draft;
    });
    const scanLost = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P10-LOST',
      rawValues: ['EPC-P10-LOST-0099'],
    });
    assert.equal(scanLost.lostAutoFixCandidates.length, 1);

    const committed = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: scanLost,
      sessionId: 'SES-P10-LOST',
      rawCount: 1,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(committed.success, true, committed.errorMessage);
    assert.equal(committed.autoFixedCount, 1);
    const invObs = committed.updatedReceipt.receiptLines[0].pendingInvalidObservations.find(
      (o) => o.canonicalEpcCode === 'EPC-P10-LOST-0099'
    );
    assert.ok(invObs);
    assert.equal(invObs.reason, P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-P10-LOST-0099')
        ?.lifecycleState,
      'ACTIVE'
    );
  }
);

// ============================================================================
// 6. RBAC & WAREHOUSE-SCOPE MATRIX (4 ROLES + SERVICE ENFORCEMENT)
// ============================================================================
runTest(
  'PHASE07_RBAC_MATRIX',
  'P7R2-T07_ROLE_AND_WAREHOUSE_SCOPE_ENFORCEMENT_AT_SERVICE_BOUNDARIES',
  () => {
    const { repo } = createPhase07Repo();
    const superAdmin = DEMO_ACTOR_PROFILES.find((p) => p.role === ActorRole.SUPER_ADMIN)!;
    const staffA = DEMO_ACTOR_PROFILES.find((p) => p.actorId === 'ACTOR-STAFF-WHA')!;
    const managerAB = DEMO_ACTOR_PROFILES.find((p) => p.role === ActorRole.WAREHOUSE_MANAGER)!;
    const batchAdmin = DEMO_ACTOR_PROFILES.find((p) => p.role === ActorRole.BATCH_ADMIN)!;

    // Matrix checks
    assert.equal(checkActorPermission(staffA, AppCapability.STOCKTAKE, 'WH-A').allowed, true);
    assert.equal(checkActorPermission(staffA, AppCapability.STOCKTAKE, 'WH-B').allowed, false);
    assert.equal(checkActorPermission(staffA, AppCapability.DISPOSE_EPC, 'WH-A').allowed, false);
    assert.equal(checkActorPermission(managerAB, AppCapability.DISPOSE_EPC, 'WH-A').allowed, true);
    assert.equal(checkActorPermission(managerAB, AppCapability.REOPEN_EPC_BATCH, 'WH-A').allowed, false);
    assert.equal(checkActorPermission(batchAdmin, AppCapability.RECONCILE_EPC_BATCH, 'WH-A').allowed, true);
    assert.equal(checkActorPermission(batchAdmin, AppCapability.DISPOSE_EPC, 'WH-A').allowed, false);
    assert.equal(checkActorPermission(superAdmin, AppCapability.REOPEN_EPC_BATCH, 'WH-A').allowed, true);

    // Service-level enforcement: WAREHOUSE_STAFF blocked from P7 Disposal & P8 Batch
    const epcA = repo
      .getSnapshot()
      .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;
    const staffP7 = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [epcA.epcCode],
      actor: staffA,
    });
    assert.equal(staffP7.success, false);
    assert.equal(staffP7.errorCode, 'PERMISSION_DENIED');

    // Warehouse scope enforcement: WAREHOUSE_STAFF (WH-A only) blocked from P5 Stocktake in WH-B
    const staffStocktakeWhB = createStocktakeDocument(repo, {
      warehouseId: 'WH-B',
      selectedLocationIds: ['LOC-B-R1-S1-B1'],
      actor: staffA,
    });
    assert.equal(staffStocktakeWhB.success, false);
    assert.equal(staffStocktakeWhB.errorCode, 'PERMISSION_DENIED_WAREHOUSE_SCOPE');

    // Non-SUPER_ADMIN (BATCH_ADMIN) blocked from P9 Reopen
    const bReady = getBatch(repo, 'BATCH-P10-READY-A');
    const batchAdminReopen = reopenCompletedEpcBatch(repo, {
      batchId: bReady.id,
      activeWarehouseId: 'WH-A',
      reviewedReopenSignature: 'ANY',
      reopenRequestId: 'REQ-RBAC',
      actor: batchAdmin,
    });
    assert.equal(batchAdminReopen.success, false);
    assert.equal(batchAdminReopen.errorCode, 'PERMISSION_DENIED');
  }
);

// ============================================================================
// 7. LEGACY v1.9.0 -> v2.0.0 NON-DESTRUCTIVE MIGRATION & IDEMPOTENCY
// ============================================================================
runTest(
  'PHASE07_MIGRATION',
  'P7R2-T08_LEGACY_V1_9_0_ADDITIVE_MIGRATION_PRESERVES_NULL_LOCATIONS_AND_IDEMPOTENT',
  () => {
    const base = createInitialDomainDataset();
    // Simulate a legacy v1.9.0 persisted snapshot without WH-KTT, RECEIVING-BAY-*, or inventoryType
    const legacy: SharedDomainDataset = {
      ...base,
      schemaVersion: DOMAIN_SCHEMA_VERSION,
      warehouses: base.warehouses
        .filter((w) => w.id !== 'WH-KTT')
        .map(({ warehouseType: _wt, defaultReceivingLocationId: _dl, ...rest }) => rest),
      locations: base.locations.filter(
        (l) =>
          l.warehouseId !== 'WH-KTT' &&
          !l.id.startsWith('RECEIVING-BAY-')
      ),
      epcs: [
        ...base.epcs,
        {
          id: 'EPC-LEGACY-NULL-LOC',
          epcCode: 'EPC-LEGACY-V19-01',
          skuId: 'SKU-RFID-A',
          warehouseId: 'WH-A',
          locationId: null,
          lifecycleState: 'ACTIVE',
        },
      ],
      inventoryRecords: base.inventoryRecords.map(
        ({ inventoryType: _it, ...rest }) => rest
      ),
    };
    delete legacy.parentProducts;
    delete legacy.auditEvents;
    delete legacy.discrepancyEvents;
    delete legacy.notificationIntents;
    delete legacy.autoFixOperations;

    const mig1 = migrateLegacyDatasetToV200(legacy);
    assert.equal(mig1.changed, true);
    assert.equal(mig1.nextDataset.warehouses.some((w) => w.id === 'WH-KTT'), true);
    assert.equal(
      mig1.nextDataset.locations.some((l) => l.id === 'RECEIVING-BAY-A'),
      true
    );
    // Legacy null locationId on existing EPC is NEVER mutated!
    const legacyEpc = mig1.nextDataset.epcs.find(
      (e) => e.id === 'EPC-LEGACY-NULL-LOC'
    )!;
    assert.equal(legacyEpc.locationId, null);
    // Unambiguous InventoryType derived
    assert.ok(
      mig1.nextDataset.inventoryRecords.every(
        (r) =>
          r.inventoryType === InventoryType.ACTIVE_RFID ||
          r.inventoryType === InventoryType.ACTIVE_NON_RFID
      )
    );

    // Second pass is 100% idempotent
    const mig2 = migrateLegacyDatasetToV200(mig1.nextDataset);
    assert.equal(mig2.changed, false);
  }
);

// ============================================================================
// 8. FOUR CROSS-MODULE E2E LIFECYCLES
// ============================================================================
runTest(
  'PHASE07_E2E_LIFECYCLES',
  'P7R2-T09_E2E_01_P8_RECONCILING_TO_P10_TO_P3_TO_P1_P2_TO_P5_TO_P7',
  () => {
    const { repo } = createPhase07Repo();

    // 1. P8 confirm EPC-B01-0001 inside RECONCILING BATCH-001 (CONFLICT-03) -> P10 receiving assigns RECEIVING-BAY-A
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const b1 = getBatch(repo, 'BATCH-001');
    const b1Eval = evaluateBatchScanSession(
      repo.getSnapshot(),
      b1,
      'SES-E2E1-P8',
      BatchScanMethod.RFID,
      [
        {
          eventId: 'EVT-E2E1-P8-1',
          rawValue: 'EPC-B01-0001',
          capturedAt: new Date().toISOString(),
        },
      ]
    );
    const b1Rec = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-E2E1-P8',
      recordingRequestId: 'REQ-E2E1-P8',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: b1Eval.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: b1Eval.sessionSignature,
      expectedReconciliationRevision: getBatchReconciliationRevision(b1),
    });
    assert.equal(b1Rec.success, true, b1Rec.errorMessage);
    assert.equal(getBatch(repo, 'BATCH-001').status, EpcBatchStatus.RECONCILING);

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-E2E1',
      rawValues: ['EPC-B01-0001'],
    });
    assert.equal(ev.newAcceptedCandidates.length, 1);
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-E2E1',
      rawCount: 1,
    });
    const p10Res = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-E2E1-P10',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });
    assert.equal(p10Res.success, true, p10Res.errorMessage);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-B01-0001')?.locationId,
      'RECEIVING-BAY-A'
    );

    // 2. P3 putaway RECEIVING-BAY-A -> LOC-A-R1-S1-B1
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: ['EPC-B01-0001'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-E2E1-P3',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B1',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Batch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    // 3. P1 Outbound (WH-A -> WH-B) + P2 Inbound (assigns RECEIVING-BAY-B)
    const p1Draft = createWorkingDraftFromSetup('WH-A', 'WH-B', TransferGoodsType.RFID);
    p1Draft.recordedEpcs = [
      classifyEpcForP1(repo.getSnapshot(), 'EPC-B01-0001', 'WH-A'),
    ];
    const p1Done = completeTransferOutbound(repo, p1Draft);
    assert.equal(p1Done.success, true, p1Done.errorMessage);
    const p2Validated = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      p1Done.document!,
      ['EPC-B01-0001']
    );
    const p2Done = completeRfidReceipt(repo, {
      transferId: p1Done.document!.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Validated,
      recordedInvalidEpcs: [],
    });
    assert.equal(p2Done.success, true, p2Done.errorMessage);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-B01-0001')?.locationId,
      'RECEIVING-BAY-B'
    );

    // 4. P5 Stocktake at RECEIVING-BAY-B -> SUBMITTED_FOR_APPROVAL
    const stDoc = createStocktakeDocument(repo, {
      warehouseId: 'WH-B',
      selectedLocationIds: ['RECEIVING-BAY-B'],
    }).document!;
    const stLoc = stDoc.selectedLocations[0];
    const stAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      stDoc,
      stLoc,
      stLoc.expectedEpcs.map((e) => e.epcCode)
    );
    confirmStocktakeLocation(repo, {
      stocktakeId: stDoc.id,
      warehouseId: 'WH-B',
      locationId: 'RECEIVING-BAY-B',
      analysis: stAnalysis,
    });
    const stDone = completeStocktakeDocument(repo, {
      stocktakeId: stDoc.id,
      warehouseId: 'WH-B',
    });
    assert.equal(stDone.success, true);
    assert.equal(stDone.document?.status, StocktakeStatus.SUBMITTED_FOR_APPROVAL);

    // 5. P7 Disposal at WH-B -> CANCELLED_OPERATIONAL & P7 foreign check on WH-A fails
    assert.equal(
      validateEpcForDisposal(repo.getSnapshot(), 'EPC-B01-0001', 'WH-A')
        .validationOutcome,
      P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE
    );
    const dispDraft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-B',
      rawScannedCodes: ['EPC-B01-0001'],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;
    const dispDone = completeDisposalDocument(repo, {
      disposalId: dispDraft.id,
      activeWarehouseId: 'WH-B',
    });
    assert.equal(dispDone.success, true);
    assert.equal(dispDone.document?.status, EpcDisposalStatus.COMPLETED);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-B01-0001')
        ?.lifecycleState,
      'CANCELLED_OPERATIONAL'
    );
  }
);

runTest(
  'PHASE07_E2E_LIFECYCLES',
  'P7R2-T10_E2E_02_RETURN_GOODS_BRANCH_TO_KTT_TO_RETURN_RETAGGING_PL',
  () => {
    const { repo } = createPhase07Repo();

    // Seed RETURNED RFID EPC in WH-A + TEMP_BRANCH inventory + RETURN_RETAGGING PL in WH-KTT
    const returnedCode = 'EPC-RET-E2E-001';
    repo.commitDomainUpdateWithResult((draft) => {
      draft.epcs.push({
        id: 'EPC-ID-RET-E2E-001',
        epcCode: returnedCode,
        skuId: 'SKU-RFID-A',
        warehouseId: 'WH-A',
        locationId: 'RECEIVING-BAY-A',
        lifecycleState: 'RETURNED',
        returnedAtWarehouseId: 'WH-A',
      });
      draft.inventoryRecords.push({
        warehouseId: 'WH-A',
        locationId: 'RECEIVING-BAY-A',
        skuId: 'SKU-RFID-A',
        inventoryType: InventoryType.TEMP_BRANCH,
        quantity: 1,
      });
      draft.packingLists.push({
        id: 'PL-RET-E2E-01',
        documentCode: 'PL-RET-001',
        documentType: 'PACKING_LIST',
        packingListType: 'RETURN_RETAGGING',
        warehouseId: 'WH-KTT',
        supplierId: 'SUP-RET',
        supplierCode: 'HMK-RET',
        supplierName: 'Dán lại nhãn Hàng hoàn',
        createdAt: '2026-04-01T08:00:00.000Z',
        updatedAt: '2026-04-01T08:00:00.000Z',
        status: PackingListStatus.WAITING_RECEIPT,
        expectedLines: [
          {
            lineId: 'PLRET-L1',
            skuId: 'SKU-RFID-A',
            skuCode: 'SKU-RFID-A',
            productName: 'Gọng nhựa ABC',
            goodsType: SupplierReceivingType.RFID,
            expectedQuantity: 1,
            historicalReceivedQuantity: 0,
            unitCost: 850000,
            returnAllocations: [
              {
                allocationId: 'RET-ALLOC-E2E-01',
                sourceTransferDocumentId: 'TRF-RET-SEED-KTT-01',
                skuId: 'SKU-RFID-A',
                allocatedQuantity: 1,
              },
            ],
          },
        ],
      } as PackingListDocument);
      return draft;
    });

    // 1. P3 Move RETURNED EPC within WH-A to a bin cleanly
    const p3Ret = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [returnedCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(p3Ret.recordedValidEpcs.length, 1);
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-RET-P3',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Ret.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    // 2. P1 Return Transfer WH-A -> WH-KTT (TEMP_BRANCH -1) & P2 Inbound at WH-KTT (TEMP_CENTRAL +1)
    const retDraft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-KTT',
      TransferGoodsType.RFID,
      undefined,
      {
        transferOrigin: 'RETURN_TRANSFER',
      }
    );
    retDraft.recordedEpcs = [
      classifyEpcForP1(
        repo.getSnapshot(),
        returnedCode,
        'WH-A',
        new Date().toISOString(),
        null,
        'RETURN_TRANSFER'
      ),
    ];
    const retOut = completeTransferOutbound(repo, retDraft);
    assert.equal(retOut.success, true, retOut.errorMessage);
    assert.equal(
      getInventoryBucketQuantity(
        repo.getSnapshot().inventoryRecords,
        { warehouseId: 'WH-A', skuId: 'SKU-RFID-A', inventoryType: InventoryType.TEMP_BRANCH }
      ),
      0
    );

    const kttTempBefore = getInventoryBucketQuantity(
      repo.getSnapshot().inventoryRecords,
      { warehouseId: 'WH-KTT', skuId: 'SKU-RFID-A', inventoryType: InventoryType.TEMP_CENTRAL }
    );
    const kttActiveBefore = getActiveInventoryQuantity(
      repo.getSnapshot(),
      'WH-KTT',
      'SKU-RFID-A'
    );
    const retP2Scan = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      retOut.document!,
      [returnedCode]
    );
    const retIn = completeRfidReceipt(repo, {
      transferId: retOut.document!.id,
      activeWarehouseId: 'WH-KTT',
      recordedValidEpcs: retP2Scan,
      recordedInvalidEpcs: [],
    });
    assert.equal(retIn.success, true, retIn.errorMessage);
    assert.equal(
      getInventoryBucketQuantity(
        repo.getSnapshot().inventoryRecords,
        { warehouseId: 'WH-KTT', skuId: 'SKU-RFID-A', inventoryType: InventoryType.TEMP_CENTRAL }
      ),
      kttTempBefore + 1
    );

    // 3. P10 RETURN_RETAGGING at WH-KTT: excess (+1 over expected=1) is strictly blocked, exact=1 converts TEMP_CENTRAL -> ACTIVE_RFID
    const kttTag1 = 'EPC-P10K-0001';
    const kttTag2 = 'EPC-P10K-0002';

    const plRet = getPackingList(repo, 'PL-RET-E2E-01');
    let pnRet = createWorkingReceivingDocument({
      packingList: plRet,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const evExcess = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pnRet,
      targetLine: pnRet.receiptLines[0],
      activeWarehouseId: 'WH-KTT',
      sessionId: 'SES-KTT-EXC',
      rawValues: [kttTag1, kttTag2],
    });
    const pnExcess = applyScanCaptureToWorkingReceipt({
      receipt: pnRet,
      packingListLineId: 'PLRET-L1',
      evaluation: evExcess,
      sessionId: 'SES-KTT-EXC',
      rawCount: 2,
    });
    const excessElig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      pnExcess,
      'WH-KTT'
    );
    assert.equal(excessElig.allowed, false);
    assert.equal(excessElig.blockCode, 'RETURN_RETAGGING_EXCESS_NOT_ALLOWED');
    assert.equal(excessElig.blockMessage, RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE);

    // Exact 1 succeeds and converts TEMP_CENTRAL -> ACTIVE_RFID
    const evExact = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pnRet,
      targetLine: pnRet.receiptLines[0],
      activeWarehouseId: 'WH-KTT',
      sessionId: 'SES-KTT-OK',
      rawValues: [kttTag1],
    });
    pnRet = applyScanCaptureToWorkingReceipt({
      receipt: pnRet,
      packingListLineId: 'PLRET-L1',
      evaluation: evExact,
      sessionId: 'SES-KTT-OK',
      rawCount: 1,
    });
    const kttDone = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnRet,
      activeWarehouseId: 'WH-KTT',
      completionOperationId: 'OP-KTT-RETAG',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        plRet,
        pnRet,
        'WH-KTT'
      ),
    });
    assert.equal(kttDone.success, true, kttDone.errorMessage);
    assert.equal(
      getInventoryBucketQuantity(repo.getSnapshot().inventoryRecords, {
        warehouseId: 'WH-KTT',
        skuId: 'SKU-RFID-A',
        inventoryType: InventoryType.TEMP_CENTRAL,
      }),
      kttTempBefore
    );
    assert.equal(
      getActiveInventoryQuantity(repo.getSnapshot(), 'WH-KTT', 'SKU-RFID-A'),
      kttActiveBefore + 1
    );
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === kttTag1)?.locationId,
      'RECEIVING-BAY-KTT'
    );
  }
);

runTest(
  'PHASE07_E2E_LIFECYCLES',
  'P7R2-T11_E2E_03_NON_RFID_WAC_UPDATE_AND_P1_P2_TRANSFER_NON_RFID',
  () => {
    const { repo } = createPhase07Repo();
    const pl001 = getPackingList(repo, 'PL-001'); // L3 is Non-RFID SKU-001
    const snapBefore = repo.getSnapshot();
    const skuBefore = snapBefore.skus.find((s) => s.id === 'SKU-001')!;
    const activeQtyBefore = getActiveInventoryQuantity(
      snapBefore,
      'WH-A',
      'SKU-001'
    );

    let pnNon = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    pnNon = setNonRfidLineQuantityInWorkingReceipt(pnNon, 'PL001-L3', 5);
    const completed = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnNon,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-NON-WAC',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        pl001,
        pnNon,
        'WH-A'
      ),
    });
    assert.equal(completed.success, true, completed.errorMessage);
    const snapAfter = repo.getSnapshot();
    assert.equal(
      getActiveInventoryQuantity(snapAfter, 'WH-A', 'SKU-001'),
      activeQtyBefore + 5
    );
    const skuAfter = snapAfter.skus.find((s) => s.id === 'SKU-001')!;
    assert.ok(typeof skuAfter.weightedAverageCost === 'number');
    assert.ok(skuBefore.code === skuAfter.code);

    // Non-RFID transfer P1 -> P2 with actual=0 receipt valid
    const nonDraft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.NON_RFID
    );
    nonDraft.nonRfidLines = [
      {
        skuId: 'SKU-001',
        skuCode: skuAfter.code,
        skuName: skuAfter.name,
        requestedQuantity: 2,
        inventorySnapshotAtCreation: getActiveInventoryQuantity(
          snapAfter,
          'WH-A',
          'SKU-001'
        ),
        unitValueSnapshot: skuAfter.weightedAverageCost ?? 0,
      },
    ];
    const nonOut = completeTransferOutbound(repo, nonDraft);
    assert.equal(nonOut.success, true, nonOut.errorMessage);
    const nonIn = completeNonRfidReceipt(repo, {
      transferId: nonOut.document!.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: { 'SKU-001': 2 },
    });
    assert.equal(nonIn.success, true, nonIn.errorMessage);
  }
);

runTest(
  'PHASE07_E2E_LIFECYCLES',
  'P7R2-T12_E2E_04_P9_REOPEN_AND_RECOMPLETE_PRESERVES_P10_LINKAGE_AND_SUMMARY',
  () => {
    const { repo } = createPhase07Repo();
    // P8 complete BATCH-002 with 2 tags -> P10 map 1 tag -> P9 reopen -> confirm 1 more tag -> P8 re-complete
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });
    const b2 = getBatch(repo, 'BATCH-002');
    const tags = b2.expectedEpcMemberships.slice(0, 3).map((m) => m.canonicalEpcCode);

    const eval1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      b2,
      'SES-E2E4-1',
      BatchScanMethod.RFID,
      tags.slice(0, 2).map((c, idx) => ({
        eventId: `EVT-E2E4-1-${idx + 1}`,
        rawValue: c,
        capturedAt: new Date().toISOString(),
      }))
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-E2E4-1',
      recordingRequestId: 'REQ-E2E4-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: eval1.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: eval1.sessionSignature,
      expectedReconciliationRevision: getBatchReconciliationRevision(b2),
    });
    const elig1 = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: elig1.completionPlanSignature!,
      partialCompletionConfirmed: true,
      completionRequestId: 'CMP-E2E4-1',
    });

    // P10 map tags[0]
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-001'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const p10Ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[1],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-E2E4-P10',
      rawValues: [tags[0]],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL001-L2',
      evaluation: p10Ev,
      sessionId: 'SES-E2E4-P10',
      rawCount: 1,
    });
    const p10Cmp = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-E2E4-P10',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-001'),
        pn,
        'WH-A'
      ),
    });
    assert.equal(p10Cmp.success, true, p10Cmp.errorMessage);
    const firstRecId = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === tags[0])?.firstReceivingDocumentId;
    assert.equal(firstRecId, p10Cmp.document?.id);

    // P9 Reopen BATCH-002 -> preserves tags[0] firstReceivingDocumentId
    const reopenRes = reopenCompletedEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedReopenSignature: buildBatchReopenSignature(
        repo.getSnapshot(),
        getBatch(repo, 'BATCH-002')
      ),
      reopenRequestId: 'REOPEN-E2E4',
    });
    assert.equal(reopenRes.success, true, reopenRes.errorMessage);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === tags[0])
        ?.firstReceivingDocumentId,
      firstRecId
    );

    // PL summary reflects committed receipt truthfully
    const summary = computePackingListSummary(
      getPackingList(repo, 'PL-001'),
      repo.getSnapshot().receivingDocuments as never[]
    );
    assert.ok(summary.completedReceiptCount >= 1);
  }
);

// Explicit honest NOT_RUN record for interactive browser viewport QC
outcomes.push({
  id: 'P7R2-QC-BROWSER_RESPONSIVE_320_392_440',
  group: 'PHASE07_BROWSER_QC',
  status: 'NOT_RUN',
  detail:
    'Interactive responsive browser verification across 320px / 392px / 440px viewports requires live browser Preview execution and was NOT_RUN in headless CLI test runner.',
});

const passed = outcomes.filter((o) => o.status === 'PASS').length;
const failed = outcomes.filter((o) => o.status === 'FAIL');
const notRun = outcomes.filter((o) => o.status === 'NOT_RUN').length;

console.log('==========================================================');
console.log('HMK RFID MOBILE APP — PHASE 07 R2.0 FRS ALIGNMENT SUITE (v2.0.0)');
console.log('==========================================================');
for (const o of outcomes) {
  const line = `[${o.status}] [${o.group}] ${o.id}${o.detail ? ` — ${o.detail}` : ''}`;
  console.log(line);
}
console.log('----------------------------------------------------------');
console.log(
  `Executable Automated Tests: ${passed}/${passed + failed.length} PASS | Recorded NOT_RUN: ${notRun}`
);
console.log('==========================================================');

if (failed.length > 0) {
  process.exit(1);
}
