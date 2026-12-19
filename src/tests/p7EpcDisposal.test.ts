/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Comprehensive Executable Functional, Accounting, Rollback, Cross-Module Integration & Traceability Test Suite
 *
 * Covers DEMO 01–21, P7-AC-001..074, cross-module DISPOSED guards across P1–P5,
 * 16-node 02/06 Remastered traceability, 36 prototype decisions, 18 unresolved rules,
 * and PHASE_05A_BASELINE verification.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  defaultRouteRegistry,
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import {
  PHASE_05A_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  BatchTagReceiptState,
  EpcBatchStatus,
} from '../domain/models/epcBatch';
import {
  DISPOSAL_REASON_OPTIONS,
  DisposalReasonCode,
  EpcDisposalStatus,
  formatDisposalReasonDisplay,
  isValidDisposalReasonSelection,
  P7EpcValidationOutcome,
} from '../domain/models/epcDisposal';
import {
  RadarDeviceCapability,
  RadarEligibilityOutcome,
} from '../domain/models/epcRadar';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  StocktakeCorrectionIntentType,
  StocktakeEpcValidationOutcome,
  StocktakeStatus,
} from '../domain/models/stocktake';
import {
  P1EpcValidationOutcome,
  P2EpcValidationOutcome,
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import { TrackingMode } from '../domain/models/types';
import { resolveInvalidEpcStatusMeta } from '../services/utils/invalidEpcStatusUtils';
import {
  P7_BUSINESS_RULE_REGISTER,
  P7_FIGMA_SOURCE_META,
  P7_PROTOTYPE_DECISIONS,
  P7_SOURCE_COVERAGE_MATRIX,
  P7_SOURCE_NODE_REGISTRY,
  P7_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/epc-disposal/docs/p7Traceability';
import {
  P7_ROUTE_IDS,
  P7_ROUTE_PATHS,
  registerP7Routes,
} from '../modules/epc-disposal/p7Routes';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeDisposalDocument as rawCompleteDisposalDocument,
  evaluateDisposalCompletionEligibility,
} from '../modules/epc-disposal/services/disposalCompletionService';
import {
  createDisposalDraftFromScan as rawCreateDisposalDraftFromScan,
  removeEpcFromDisposalDraft as rawRemoveEpcFromDisposalDraft,
  removeRejectedEpcsFromDisposalDraft as rawRemoveRejectedEpcsFromDisposalDraft,
  updateDisposalDraftReason as rawUpdateDisposalDraftReason,
} from '../modules/epc-disposal/services/disposalDraftService';
import {
  getDisposalLifecycleLabel,
  revalidateDraftDisposalDocument,
  validateDisposalScanBatch,
  validateEpcForDisposal,
} from '../modules/epc-disposal/services/disposalEpcValidator';
import {
  buildP7ContinuousScanProfiles,
  buildP7ScanScenarios,
  P7ContinuousScanStream,
  P7ScanScenarioId,
} from '../modules/epc-disposal/services/disposalFixtureProvider';
import { evaluateDisposalNavigationGuard } from '../modules/epc-disposal/services/disposalNavigationGuard';
import {
  filterDisposalDocuments,
  formatDisposalTimestamp,
  groupDisposalLinesBySku,
  groupRejectedDisposalEpcsBySku,
  UNKNOWN_INVALID_SKU_KEY,
} from '../modules/epc-disposal/services/disposalSelectors';
import { evaluateRadarEligibility } from '../modules/epc-radar/services/radarEligibilityPolicy';
import { DISCREPANCY_SUBMENU_ITEMS } from '../modules/foundation/menuRegistry';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer as rawCompleteLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import {
  analyzeLocationObservation,
  revalidateLocationAnalysisAgainstCurrentDomain,
} from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  completeStocktakeDocument as rawCompleteStocktakeDocument,
  confirmStocktakeLocation as rawConfirmStocktakeLocation,
  createStocktakeDocument as rawCreateStocktakeDocument,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { validateScannedEpcForReceipt } from '../modules/transfer-in/services/receivingValidation';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

// R21-F05: Legacy test harness passes explicit authorized actor
const completeDisposalDocument: typeof rawCompleteDisposalDocument = (
  repo,
  params
) => rawCompleteDisposalDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const createDisposalDraftFromScan: typeof rawCreateDisposalDraftFromScan = (
  repo,
  params
) =>
  rawCreateDisposalDraftFromScan(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const removeEpcFromDisposalDraft: typeof rawRemoveEpcFromDisposalDraft = (
  repo,
  params
) =>
  rawRemoveEpcFromDisposalDraft(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const updateDisposalDraftReason: typeof rawUpdateDisposalDraftReason = (
  repo,
  params
) =>
  rawUpdateDisposalDraftReason(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const createStocktakeDocument: typeof rawCreateStocktakeDocument = (
  repo,
  params
) => rawCreateStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const confirmStocktakeLocation: typeof rawConfirmStocktakeLocation = (
  repo,
  params
) =>
  rawConfirmStocktakeLocation(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeStocktakeDocument: typeof rawCompleteStocktakeDocument = (
  repo,
  params
) =>
  rawCompleteStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

interface TestRecord {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
  error?: string;
}

class InMemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public failWrites = false;

  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  public setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('Simulated QuotaExceededError');
    }
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createSeededTestRepo(storage: InMemoryStorage = new InMemoryStorage()): {
  repo: MockDomainRepository;
  storage: InMemoryStorage;
} {
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return { repo, storage };
}

function getBucketQty(
  repo: MockDomainRepository,
  warehouseId: string,
  locationId: string | null,
  skuId: string
): number {
  const rec = repo
    .getSnapshot()
    .inventoryRecords.find(
      (r) =>
        r.warehouseId === warehouseId &&
        (r.locationId ?? null) === locationId &&
        r.skuId === skuId
    );
  return rec ? rec.quantity : 0;
}

const results: TestRecord[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, group, status: 'PASS' });
  } catch (err) {
    results.push({
      id,
      group,
      status: 'FAIL',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function recordNotRun(group: string, id: string, detail: string): void {
  results.push({ id, group, status: 'NOT_RUN', detail });
}

// ============================================================================
// 1. P7 EPC VALIDATION POLICY (CASES A–J) & DEDUPLICATION (DEMO 01–07)
// ============================================================================
runTest('P7_VALIDATION', 'P7-T01_ELIGIBILITY_MATRIX_ALL_CASES_A_TO_J', () => {
  const { repo } = createSeededTestRepo();

  // Add a synthetic unsupported lifecycle & non-RFID EPC on isolated test repo to verify Cases I & J
  repo.commitDomainUpdateWithResult((working) => {
    const nonRfidSku = working.skus.find(
      (s) => s.trackingMode === TrackingMode.NON_RFID
    );
    assert.ok(nonRfidSku, 'Expected non-RFID SKU in seeded fixtures');
    working.epcs.push(
      {
        id: 'EPC-TEST-NONRFID',
        epcCode: 'EPC-NONRFID-001',
        skuId: nonRfidSku.id,
        warehouseId: 'WH-A',
        locationId: null,
        lifecycleState: 'ACTIVE',
      },
      {
        id: 'EPC-TEST-UNSUPPORTED',
        epcCode: 'EPC-INACTIVE-001',
        skuId: working.skus.find((s) => s.trackingMode === TrackingMode.RFID)!.id,
        warehouseId: 'WH-A',
        locationId: null,
        lifecycleState: 'INACTIVE',
      },
      {
        id: 'EPC-TEST-ACTIVE-TRANSFER',
        epcCode: 'EPC-LOCKED-XFER-001',
        skuId: working.skus.find((s) => s.trackingMode === TrackingMode.RFID)!.id,
        warehouseId: 'WH-A',
        locationId: null,
        lifecycleState: 'ACTIVE',
        activeTransferId: 'TRF-ACTIVE-999',
      },
      {
        id: 'EPC-TEST-DISPOSED',
        epcCode: 'EPC-ALREADY-DISPOSED-001',
        skuId: working.skus.find((s) => s.trackingMode === TrackingMode.RFID)!.id,
        warehouseId: null,
        locationId: null,
        lifecycleState: 'DISPOSED',
        lastKnownSourceWarehouseId: 'WH-A',
      }
    );
    return working;
  });

  const snap = repo.getSnapshot();
  const activeWhA = snap.epcs.find(
    (e) =>
      e.lifecycleState === 'ACTIVE' &&
      e.warehouseId === 'WH-A' &&
      !e.activeTransferId &&
      e.id !== 'EPC-TEST-NONRFID'
  )!;
  const activeWhB = snap.epcs.find(
    (e) =>
      e.lifecycleState === 'ACTIVE' &&
      e.warehouseId === 'WH-B' &&
      !e.activeTransferId
  )!;
  const lostEpc = snap.epcs.find((e) => e.lifecycleState === 'LOST')!;
  const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;
  const inTransitEpc = snap.epcs.find((e) => e.lifecycleState === 'IN_TRANSIT')!;

  // Case A: ACTIVE current warehouse -> VALID (never rejects with contradictory Figma text)
  const resA = validateEpcForDisposal(snap, activeWhA.epcCode, 'WH-A');
  assert.equal(resA.isValid, true);
  assert.equal(
    resA.validationOutcome,
    P7EpcValidationOutcome.VALID_ACTIVE_CURRENT_WAREHOUSE
  );
  assert.equal(resA.validationReason, null);

  // Case B: ACTIVE other warehouse -> INVALID under FRS M4-F3 (no cross-warehouse disposal)
  const resB = validateEpcForDisposal(snap, activeWhB.epcCode, 'WH-A');
  assert.equal(resB.isValid, false);
  assert.equal(
    resB.validationOutcome,
    P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE
  );

  // Case C: LOST -> VALID
  const resC = validateEpcForDisposal(snap, lostEpc.epcCode, 'WH-A');
  assert.equal(resC.isValid, true);
  assert.equal(resC.validationOutcome, P7EpcValidationOutcome.VALID_LOST);

  // Case D: SOLD -> INVALID ("Đã bán")
  const resD = validateEpcForDisposal(snap, soldEpc.epcCode, 'WH-A');
  assert.equal(resD.isValid, false);
  assert.equal(resD.validationOutcome, P7EpcValidationOutcome.INVALID_SOLD);
  assert.equal(resD.validationReason, 'Đã bán');

  // Case E: IN_TRANSIT -> INVALID
  const resE = validateEpcForDisposal(snap, inTransitEpc.epcCode, 'WH-A');
  assert.equal(resE.isValid, false);
  assert.equal(resE.validationOutcome, P7EpcValidationOutcome.INVALID_IN_TRANSIT);

  // Case F: Active transfer lock -> INVALID
  const resF = validateEpcForDisposal(snap, 'EPC-LOCKED-XFER-001', 'WH-A');
  assert.equal(resF.isValid, false);
  assert.equal(
    resF.validationOutcome,
    P7EpcValidationOutcome.INVALID_ACTIVE_TRANSFER
  );

  // Case G: Already DISPOSED -> INVALID ("EPC đã xuất hủy")
  const resG = validateEpcForDisposal(snap, 'EPC-ALREADY-DISPOSED-001', 'WH-A');
  assert.equal(resG.isValid, false);
  assert.equal(
    resG.validationOutcome,
    P7EpcValidationOutcome.INVALID_ALREADY_DISPOSED
  );
  assert.equal(resG.validationReason, 'EPC đã xuất hủy');

  // Case H: Unknown EPC -> INVALID
  const resH = validateEpcForDisposal(snap, 'EPC-UNKNOWN-9999', 'WH-A');
  assert.equal(resH.isValid, false);
  assert.equal(
    resH.validationOutcome,
    P7EpcValidationOutcome.INVALID_UNKNOWN_EPC
  );

  // Case I: Non-RFID SKU -> INVALID
  const resI = validateEpcForDisposal(snap, 'EPC-NONRFID-001', 'WH-A');
  assert.equal(resI.isValid, false);
  assert.equal(resI.validationOutcome, P7EpcValidationOutcome.INVALID_UNRESOLVED);

  // Case J: Unsupported lifecycle -> INVALID
  const resJ = validateEpcForDisposal(snap, 'EPC-INACTIVE-001', 'WH-A');
  assert.equal(resJ.isValid, false);
  assert.equal(
    resJ.validationOutcome,
    P7EpcValidationOutcome.INVALID_UNSUPPORTED_LIFECYCLE
  );
});

runTest('P7_VALIDATION', 'P7-T02_DUPLICATE_SCAN_DEDUPLICATION', () => {
  const { repo } = createSeededTestRepo();
  const snap = repo.getSnapshot();
  const activeWhA = snap.epcs.find(
    (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A'
  )!;

  const batch = validateDisposalScanBatch(
    snap,
    [
      activeWhA.epcCode,
      activeWhA.epcCode.toLowerCase(),
      `  ${activeWhA.epcCode}  `,
      'EPC-UNKNOWN-1',
      'epc-unknown-1',
    ],
    'WH-A'
  );

  assert.equal(batch.totalCapturedCount, 2);
  assert.equal(batch.validCount, 1);
  assert.equal(batch.invalidCount, 1);
});

// ============================================================================
// 2. BOUNDARY 1: GHI NHẬN -> DRAFT CREATION, VALID-ONLY FILTERING, IDEMPOTENCY
// ============================================================================
runTest('P7_DRAFT', 'P7-T03_MIXED_BATCH_RECORDS_ONLY_VALID_EPCS_WITHOUT_MUTATION', () => {
  const { repo } = createSeededTestRepo();
  const beforeSnap = repo.getSnapshot();
  const scenarios = buildP7ScanScenarios(beforeSnap, 'WH-A');
  const mixed = scenarios.find(
    (s) => s.id === P7ScanScenarioId.P7_DEFAULT_MIXED
  )!;
  assert.equal(mixed.available, true);

  const preBatch = validateDisposalScanBatch(beforeSnap, mixed.epcCodes, 'WH-A');
  assert.ok(preBatch.validCount > 0 && preBatch.invalidCount > 0);

  // Create draft WITHOUT selecting a reason (Section IX)
  const draftRes = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: mixed.epcCodes,
    reasonCode: null,
    customReason: null,
    recordingRequestId: 'REQ-MIXED-001',
  });

  assert.equal(draftRes.success, true);
  assert.ok(draftRes.document);
  assert.equal(draftRes.document.documentCode, 'PXH-001');
  assert.equal(draftRes.document.status, EpcDisposalStatus.DRAFT);
  assert.equal(draftRes.document.reasonCode, null);
  assert.equal(draftRes.document.reasonDisplay, null);
  assert.equal(draftRes.document.acceptedEpcLines.length, preBatch.validCount);
  assert.equal(draftRes.refreshedBatch?.invalidCount, preBatch.invalidCount);

  // Boundary 1 invariant: ZERO mutations to EPC Master or Inventory
  const afterSnap = repo.getSnapshot();
  assert.deepEqual(afterSnap.epcs, beforeSnap.epcs);
  assert.deepEqual(afterSnap.inventoryRecords, beforeSnap.inventoryRecords);

  // Repeated Ghi nhận with same recordingRequestId is idempotent (no duplicate PXH-002)
  const dupRes = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: mixed.epcCodes,
    recordingRequestId: 'REQ-MIXED-001',
  });
  assert.equal(dupRes.success, true);
  assert.equal(dupRes.document?.id, draftRes.document.id);
  assert.equal(repo.getSnapshot().disposalDocuments.length, 1);
});

runTest('P7_DRAFT', 'P7-T04_ALL_INVALID_SCAN_BLOCKED_NO_EMPTY_DRAFT', () => {
  const { repo } = createSeededTestRepo();
  const snap = repo.getSnapshot();
  const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;

  const res = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: [soldEpc.epcCode, 'EPC-UNKNOWN-9999'],
  });

  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'NO_VALID_EPCS');
  assert.equal(repo.getSnapshot().disposalDocuments.length, 0);
});

runTest('P7_DRAFT', 'P7-T05_LIVE_ELIGIBILITY_DRIFT_DURING_RECORDING_BLOCKED', () => {
  const { repo } = createSeededTestRepo();
  const snap = repo.getSnapshot();
  const activeWhA = snap.epcs.find(
    (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A'
  )!;

  // Simulate another transaction marking the EPC SOLD before Ghi nhận executes
  repo.commitDomainUpdateWithResult((working) => {
    const target = working.epcs.find((e) => e.id === activeWhA.id)!;
    target.lifecycleState = 'SOLD';
    return working;
  });

  const res = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: [activeWhA.epcCode],
    expectedValidEpcIds: [activeWhA.id],
  });

  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'ELIGIBILITY_CHANGED');
  assert.equal(res.eligibilityChanged, true);
  assert.equal(repo.getSnapshot().disposalDocuments.length, 0);
});

runTest('P7_DRAFT', 'P7-T06_PERSISTENCE_FAILURE_REPORTS_ERROR_HONESTLY', () => {
  const storage = new InMemoryStorage();
  const { repo } = createSeededTestRepo(storage);
  const activeWhA = repo
    .getSnapshot()
    .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;

  storage.failWrites = true;
  const res = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: [activeWhA.epcCode],
  });
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'PERSISTENCE_FAILED');
});

// ============================================================================
// 3. REASON CATALOG, CUSTOM OTHER REASON, DRAFT REMOVAL & REOPEN PERSISTENCE
// ============================================================================
runTest('P7_REASON', 'P7-T07_REASON_CATALOG_AND_CUSTOM_OTHER_VALIDATION', () => {
  assert.equal(DISPOSAL_REASON_OPTIONS.length, 4);
  assert.equal(formatDisposalReasonDisplay(DisposalReasonCode.DAMAGED, null), 'Hư hỏng');
  assert.equal(formatDisposalReasonDisplay(DisposalReasonCode.STOLEN, null), 'Mất cắp');
  assert.equal(formatDisposalReasonDisplay(DisposalReasonCode.EXPIRED, null), 'Hết hạn');
  assert.equal(formatDisposalReasonDisplay(DisposalReasonCode.OTHER, '   '), null);
  assert.equal(
    formatDisposalReasonDisplay(DisposalReasonCode.OTHER, 'Gãy gọng do ẩm mốc'),
    'Khác — Gãy gọng do ẩm mốc'
  );
  assert.equal(isValidDisposalReasonSelection(DisposalReasonCode.OTHER, ''), false);
  assert.equal(
    isValidDisposalReasonSelection(DisposalReasonCode.OTHER, 'Hư nặng'),
    true
  );

  const { repo } = createSeededTestRepo();
  const activeWhA = repo
    .getSnapshot()
    .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;

  const draft = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: [activeWhA.epcCode],
  }).document!;

  // Without reason -> Hoàn thành blocked
  const eligNoReason = evaluateDisposalCompletionEligibility(
    repo.getSnapshot(),
    draft,
    'WH-A'
  );
  assert.equal(eligNoReason.allowed, false);

  // Reject blank custom text save when OTHER is submitted with whitespace
  const otherBlankSave = updateDisposalDraftReason(repo, {
    disposalId: draft.id,
    activeWarehouseId: 'WH-A',
    reasonCode: DisposalReasonCode.OTHER,
    customReason: '   ',
  });
  assert.equal(otherBlankSave.success, false);

  // Select OTHER without saved custom text (customReason: null) -> Hoàn thành still blocked
  const otherUnfilled = updateDisposalDraftReason(repo, {
    disposalId: draft.id,
    activeWarehouseId: 'WH-A',
    reasonCode: DisposalReasonCode.OTHER,
    customReason: null,
  });
  assert.equal(otherUnfilled.success, true);
  assert.equal(otherUnfilled.document?.reasonDisplay, null);

  const eligOtherBlank = evaluateDisposalCompletionEligibility(
    repo.getSnapshot(),
    otherUnfilled.document!,
    'WH-A'
  );
  assert.equal(eligOtherBlank.allowed, false);

  // Save valid custom reason -> formatted "Khác — ..." & eligible (unless unsaved edit flag is true)
  const otherSaved = updateDisposalDraftReason(repo, {
    disposalId: draft.id,
    activeWarehouseId: 'WH-A',
    reasonCode: DisposalReasonCode.OTHER,
    customReason: 'Vỡ tròng khi vận chuyển nội bộ',
  });
  assert.equal(otherSaved.success, true);
  assert.equal(
    otherSaved.document?.reasonDisplay,
    'Khác — Vỡ tròng khi vận chuyển nội bộ'
  );

  const eligUnsavedFlag = evaluateDisposalCompletionEligibility(
    repo.getSnapshot(),
    otherSaved.document!,
    'WH-A',
    { hasUnsavedCustomReason: true }
  );
  assert.equal(eligUnsavedFlag.allowed, false);

  const eligReady = evaluateDisposalCompletionEligibility(
    repo.getSnapshot(),
    otherSaved.document!,
    'WH-A',
    { hasUnsavedCustomReason: false }
  );
  assert.equal(eligReady.allowed, true);
});

runTest('P7_DRAFT', 'P7-T08_DRAFT_EPC_REMOVAL_AND_EMPTY_DRAFT_GUARD', () => {
  const { repo } = createSeededTestRepo();
  const snap = repo.getSnapshot();
  const twoActive = snap.epcs
    .filter((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')
    .slice(0, 2);
  assert.equal(twoActive.length, 2);

  const draft = createDisposalDraftFromScan(repo, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: twoActive.map((e) => e.epcCode),
    reasonCode: DisposalReasonCode.DAMAGED,
  }).document!;

  // Remove first EPC -> count drops 2 -> 1, EPC master untouched
  const rem1 = removeEpcFromDisposalDraft(repo, {
    disposalId: draft.id,
    activeWarehouseId: 'WH-A',
    epcId: twoActive[0].id,
  });
  assert.equal(rem1.success, true);
  assert.equal(rem1.document?.acceptedEpcLines.length, 1);
  assert.deepEqual(repo.getSnapshot().epcs, snap.epcs);

  // Remove last EPC -> draft remains persisted with 0 EPCs, Hoàn thành blocked
  const rem2 = removeEpcFromDisposalDraft(repo, {
    disposalId: draft.id,
    activeWarehouseId: 'WH-A',
    epcId: twoActive[1].id,
  });
  assert.equal(rem2.success, true);
  assert.equal(rem2.document?.acceptedEpcLines.length, 0);

  const eligEmpty = evaluateDisposalCompletionEligibility(
    repo.getSnapshot(),
    rem2.document!,
    'WH-A'
  );
  assert.equal(eligEmpty.allowed, false);
});

runTest('P7_DRAFT', 'P7-T09_PERSISTENCE_RELOAD_AND_WAREHOUSE_LIST_SCOPING', () => {
  const storage = new InMemoryStorage();
  const { repo: repo1 } = createSeededTestRepo(storage);
  const activeA = repo1
    .getSnapshot()
    .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;
  const activeB = repo1
    .getSnapshot()
    .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-B')!;

  const docA = createDisposalDraftFromScan(repo1, {
    activeWarehouseId: 'WH-A',
    rawScannedCodes: [activeA.epcCode],
    reasonCode: DisposalReasonCode.EXPIRED,
  }).document!;

  const docB = createDisposalDraftFromScan(repo1, {
    activeWarehouseId: 'WH-B',
    rawScannedCodes: [activeB.epcCode],
    reasonCode: DisposalReasonCode.STOLEN,
  }).document!;

  // Reload from same storage adapter into brand new repository instance
  const repo2 = new MockDomainRepository({ storage });
  const reloadedDocs = repo2.getSnapshot().disposalDocuments;
  assert.equal(reloadedDocs.length, 2);

  const whAList = filterDisposalDocuments(reloadedDocs, {
    activeWarehouseId: 'WH-A',
    searchQuery: '',
  });
  assert.equal(whAList.length, 1);
  assert.equal(whAList[0].documentCode, docA.documentCode);

  const whBList = filterDisposalDocuments(reloadedDocs, {
    activeWarehouseId: 'WH-B',
    searchQuery: docB.documentCode.toLowerCase(),
  });
  assert.equal(whBList.length, 1);
  assert.equal(whBList[0].documentCode, docB.documentCode);
  assert.ok(formatDisposalTimestamp(docA.createdAt).includes('/'));
});

// ============================================================================
// 4. BOUNDARY 2: INVENTORY ACCOUNTING (ACTIVE CURRENT / FOREIGN / UNASSIGNED / LOST)
// ============================================================================
runTest(
  'P7_ACCOUNTING',
  'P7-T10_MIXED_ACTIVE_CURRENT_FOREIGN_UNASSIGNED_AND_LOST_EXACT_DEDUCTION',
  () => {
    const { repo } = createSeededTestRepo();

    // Ensure at least 2 LOST EPCs exist in isolated test repo for exact 3 ACTIVE + 2 LOST accounting verification
    const initialLost = repo
      .getSnapshot()
      .epcs.filter((e) => e.lifecycleState === 'LOST');
    if (initialLost.length < 2) {
      repo.commitDomainUpdateWithResult((working) => {
        const rfidSku = working.skus.find(
          (s) => s.trackingMode === TrackingMode.RFID
        )!;
        working.epcs.push({
          id: 'EPC-TEST-LOST-EXTRA',
          epcCode: 'EPC-LOST-EXTRA-002',
          skuId: rfidSku.id,
          warehouseId: null,
          locationId: null,
          lifecycleState: 'LOST',
          lastKnownSourceWarehouseId: 'WH-A',
        });
        return working;
      });
    }

    // Pick 1 assigned WH-A ACTIVE, 1 unassigned WH-A ACTIVE, 1 WH-B ACTIVE, and 2 LOST EPCs
    const snap = repo.getSnapshot();
    const assignedA = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-A' &&
        e.locationId !== null
    )!;
    const unassignedA = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-A' &&
        e.locationId === null
    )!;
    const foreignB = snap.epcs.find(
      (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-B'
    )!;
    const lostPair = snap.epcs
      .filter((e) => e.lifecycleState === 'LOST')
      .slice(0, 2);
    assert.ok(assignedA && unassignedA && foreignB && lostPair.length === 2);

    const beforeAssignedA = getBucketQty(
      repo,
      assignedA.warehouseId!,
      assignedA.locationId,
      assignedA.skuId
    );
    const beforeUnassignedA = getBucketQty(
      repo,
      unassignedA.warehouseId!,
      null,
      unassignedA.skuId
    );
    const beforeForeignB = getBucketQty(
      repo,
      foreignB.warehouseId!,
      foreignB.locationId,
      foreignB.skuId
    );
    const totalInventoryBefore = snap.inventoryRecords.reduce(
      (sum, r) => sum + r.quantity,
      0
    );

    const codes = [
      assignedA.epcCode,
      unassignedA.epcCode,
      foreignB.epcCode,
      ...lostPair.map((e) => e.epcCode),
    ];

    const batchValidation = validateDisposalScanBatch(
      repo.getSnapshot(),
      codes,
      'WH-A'
    );
    assert.ok(
      batchValidation.invalidItems.some(
        (inv) =>
          inv.epcId === foreignB.id &&
          inv.validationOutcome ===
            P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE
      )
    );

    const draftRes = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: codes,
      reasonCode: DisposalReasonCode.DAMAGED,
    });
    const draft = draftRes.document!;

    // FRS M4-F3 (CONFLICT-09): Foreign WH-B EPC is strictly excluded from acceptedEpcLines
    assert.equal(
      draft.acceptedEpcLines.some((l) => l.epcId === foreignB.id),
      false
    );

    const groups = groupDisposalLinesBySku(draft);
    assert.ok(groups.length >= 1);

    const reval = revalidateDraftDisposalDocument(repo.getSnapshot(), draft);
    assert.equal(reval.totalActiveDeductions, 2);
    assert.equal(reval.totalLostZeroDeductions, 2);
    assert.equal(reval.affectedForeignWarehouses.length, 0);

    // Completion is blocked while invalid foreignB remains in rejectedScannedEpcs (User Req 1)
    assert.equal(draft.rejectedScannedEpcs?.length, 1);
    const blockedWithInvalid = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: reval.stateSignature,
    });
    assert.equal(blockedWithInvalid.success, false);
    assert.equal(blockedWithInvalid.errorCode, 'NOT_ELIGIBLE');

    // Removing the invalid foreignB unlocks completion cleanly
    const clearRejected = rawRemoveRejectedEpcsFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcCodes: [foreignB.epcCode],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(clearRejected.success, true);
    assert.equal(clearRejected.document?.rejectedScannedEpcs?.length, 0);

    const completed = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: reval.stateSignature,
    });
    assert.equal(completed.success, true);
    assert.equal(completed.document?.status, EpcDisposalStatus.COMPLETED);
    assert.equal(completed.document?.finalDisposalEvidence.length, 4);

    // Exact 2 WH-A ACTIVE deducted from their exact owning buckets; foreign WH-B untouched; 2 LOST deduct 0
    assert.equal(
      getBucketQty(
        repo,
        assignedA.warehouseId!,
        assignedA.locationId,
        assignedA.skuId
      ),
      beforeAssignedA - 1
    );
    assert.equal(
      getBucketQty(repo, unassignedA.warehouseId!, null, unassignedA.skuId),
      beforeUnassignedA - 1
    );
    assert.equal(
      getBucketQty(
        repo,
        foreignB.warehouseId!,
        foreignB.locationId,
        foreignB.skuId
      ),
      beforeForeignB
    );

    const totalInventoryAfter = repo
      .getSnapshot()
      .inventoryRecords.reduce((sum, r) => sum + r.quantity, 0);
    assert.equal(totalInventoryAfter, totalInventoryBefore - 2);

    // No hidden transfer document created for foreignB
    assert.equal(
      repo.getSnapshot().transferDocuments.length,
      snap.transferDocuments.length
    );

    // Verify 4 WH-A EPCs transitioned cleanly to CANCELLED_OPERATIONAL and foreignB remained ACTIVE in WH-B
    const afterEpcs = repo.getSnapshot().epcs;
    for (const epc of [assignedA, unassignedA, ...lostPair]) {
      const updated = afterEpcs.find((e) => e.id === epc.id)!;
      assert.equal(updated.lifecycleState, 'CANCELLED_OPERATIONAL');
      assert.equal(updated.warehouseId, null);
      assert.equal(updated.locationId, null);
      assert.equal(updated.activeTransferId, null);
      assert.equal(updated.skuId, epc.skuId);
      assert.equal(updated.epcCode, epc.epcCode);
    }
    const foreignAfter = afterEpcs.find((e) => e.id === foreignB.id)!;
    assert.equal(foreignAfter.lifecycleState, 'ACTIVE');
    assert.equal(foreignAfter.warehouseId, 'WH-B');

    // Verify LOST evidence lines explicitly recorded inventoryDeduction = 0
    const evidenceList = completed.document?.finalDisposalEvidence ?? [];
    for (const lost of lostPair) {
      const matchedEvidence = evidenceList.find(
        (line) => line.epcId === lost.id
      );
      assert.ok(matchedEvidence);
      assert.equal(matchedEvidence.previousLifecycle, 'LOST');
      assert.equal(matchedEvidence.inventoryDeduction, 0);
      assert.equal(matchedEvidence.resultingLifecycle, 'CANCELLED_OPERATIONAL');
    }
  }
);

// ============================================================================
// 5. ATOMIC ROLLBACK, STALE REVALIDATION, DRIFT GUARD, IDEMPOTENCY & IMMUTABILITY
// ============================================================================
runTest(
  'P7_ATOMICITY',
  'P7-T11_SIMULATED_FAILURE_AND_INVENTORY_SHORTAGE_ATOMIC_ROLLBACK',
  () => {
    const { repo } = createSeededTestRepo();
    const activeA = repo
      .getSnapshot()
      .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const snapBeforeFail = repo.getSnapshot();

    // 1. Simulated completion failure -> 100% rollback (Demo 21)
    const simFail = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      simulateFailure: true,
    });
    assert.equal(simFail.success, false);
    assert.equal(simFail.errorCode, 'SIMULATED_FAILURE');
    assert.deepEqual(repo.getSnapshot(), snapBeforeFail);

    // 2. Corrupted/insufficient inventory bucket -> blocks & rolls back cleanly without negative stock
    repo.commitDomainUpdateWithResult((working) => {
      const bucket = working.inventoryRecords.find(
        (r) =>
          r.warehouseId === activeA.warehouseId &&
          (r.locationId ?? null) === (activeA.locationId ?? null) &&
          r.skuId === activeA.skuId
      );
      if (bucket) bucket.quantity = 0;
      return working;
    });

    const invFail = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(invFail.success, false);
    assert.equal(invFail.errorCode, 'INVENTORY_INTEGRITY_FAILED');
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.id === activeA.id)?.lifecycleState,
      'ACTIVE'
    );
  }
);

runTest(
  'P7_REVALIDATION',
  'P7-T12_STALE_DRAFT_REVALIDATION_AND_STATE_SIGNATURE_DRIFT_GUARD',
  () => {
    const { repo } = createSeededTestRepo();
    const activeAtBin1 = repo
      .getSnapshot()
      .epcs.find(
        (e) =>
          e.lifecycleState === 'ACTIVE' &&
          e.warehouseId === 'WH-A' &&
          e.locationId === 'LOC-A-R1-S1-B1'
      )!;
    assert.ok(activeAtBin1);

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeAtBin1.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const sigBeforeMove = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      draft
    ).stateSignature;

    // Move EPC from Bin 1 to Bin 2 using ACTUAL P3 Location Transfer
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [activeAtBin1.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(p3Batch.recordedValidEpcs.length, 1);
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'P3-OP-FOR-P7-DRIFT',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: p3Batch.recordedInvalidEpcs,
    });
    assert.equal(p3Res.success, true);

    // Passing stale reviewedStateSignature must abort cleanly with MATERIAL_STATE_DRIFT
    const driftAbort = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigBeforeMove,
    });
    assert.equal(driftAbort.success, false);
    assert.equal(driftAbort.errorCode, 'MATERIAL_STATE_DRIFT');

    // Fresh revalidation detects material location change and allows completion deducting from NEW Bin 2
    const freshReval = revalidateDraftDisposalDocument(repo.getSnapshot(), draft);
    assert.equal(freshReval.hasMaterialStateChanges, true);
    assert.equal(freshReval.allStillValid, true);

    const bin1Before = getBucketQty(
      repo,
      'WH-A',
      'LOC-A-R1-S1-B1',
      activeAtBin1.skuId
    );
    const bin2Before = getBucketQty(
      repo,
      'WH-A',
      'LOC-A-R1-S1-B2',
      activeAtBin1.skuId
    );

    const completed = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: freshReval.stateSignature,
    });
    assert.equal(completed.success, true);
    assert.equal(
      getBucketQty(repo, 'WH-A', 'LOC-A-R1-S1-B1', activeAtBin1.skuId),
      bin1Before
    );
    assert.equal(
      getBucketQty(repo, 'WH-A', 'LOC-A-R1-S1-B2', activeAtBin1.skuId),
      bin2Before - 1
    );
  }
);

runTest(
  'P7_REVALIDATION',
  'P7-T13_STALE_INVALIDATION_SOLD_BLOCKS_COMPLETION_UNTIL_REMOVED',
  () => {
    const { repo } = createSeededTestRepo();
    const pair = repo
      .getSnapshot()
      .epcs.filter((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')
      .slice(0, 2);

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: pair.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.EXPIRED,
    }).document!;

    // First EPC becomes SOLD before completion
    repo.commitDomainUpdateWithResult((working) => {
      working.epcs.find((e) => e.id === pair[0].id)!.lifecycleState = 'SOLD';
      return working;
    });

    const blocked = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(blocked.success, false);
    assert.equal(blocked.errorCode, 'NOT_ELIGIBLE');

    // Remove stale SOLD EPC from draft -> remaining EPC completes cleanly
    const removed = removeEpcFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcId: pair[0].id,
    });
    assert.equal(removed.success, true);

    const completed = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(completed.success, true);
    assert.equal(completed.document?.finalDisposalEvidence.length, 1);
    assert.equal(completed.document?.finalDisposalEvidence[0].epcId, pair[1].id);
  }
);

runTest(
  'P7_ATOMICITY',
  'P7-T14_DUPLICATE_COMPLETION_IDEMPOTENT_AND_COMPLETED_IMMUTABLE',
  () => {
    const { repo } = createSeededTestRepo();
    const activeA = repo
      .getSnapshot()
      .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const first = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(first.success, true);

    const snapAfterFirst = repo.getSnapshot();

    // Second completion call -> idempotent, zero extra stock deduction
    const second = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(second.success, true);
    assert.equal(second.alreadyCompleted, true);
    assert.deepEqual(repo.getSnapshot(), snapAfterFirst);

    // Completed document cannot update reason or remove EPC
    const editReason = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.STOLEN,
    });
    assert.equal(editReason.success, false);

    const removeLine = removeEpcFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcId: activeA.id,
    });
    assert.equal(removeLine.success, false);
  }
);

// ============================================================================
// 6. CROSS-MODULE DISPOSED GUARDS ACROSS P1, P2, P3, P4, P5 & P7 RE-SCAN
// ============================================================================
runTest(
  'P7_CROSS_MODULE',
  'P7-T15_DISPOSED_EPC_REJECTED_BY_P1_P2_P3_AND_P7_RESCAN',
  () => {
    const { repo } = createSeededTestRepo();
    const activeA = repo
      .getSnapshot()
      .epcs.find(
        (e) =>
          e.lifecycleState === 'ACTIVE' &&
          e.warehouseId === 'WH-A' &&
          e.locationId === 'LOC-A-R1-S1-B1'
      )!;

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;
    assert.equal(
      completeDisposalDocument(repo, {
        disposalId: draft.id,
        activeWarehouseId: 'WH-A',
      }).success,
      true
    );

    const snap = repo.getSnapshot();

    // P7 re-scan rejects already DISPOSED EPC
    const p7Rescan = validateEpcForDisposal(snap, activeA.epcCode, 'WH-A');
    assert.equal(p7Rescan.isValid, false);
    assert.equal(
      p7Rescan.validationOutcome,
      P7EpcValidationOutcome.INVALID_ALREADY_DISPOSED
    );
    assert.equal(p7Rescan.validationReason, 'EPC đã xuất hủy');

    // P1 Outbound Transfer rejects DISPOSED EPC
    const p1Res = classifyEpcForP1(snap, activeA.epcCode, 'WH-A');
    assert.equal(
      p1Res.validationOutcome,
      P1EpcValidationOutcome.INVALID_UNRESOLVED
    );
    assert.equal(p1Res.validationReason, 'EPC đã xuất hủy');

    // P2 Transfer Receiving rejects DISPOSED EPC
    const dummyTransfer = {
      id: 'TRF-PROBE-01',
      documentCode: 'PDC-PROBE-01',
      documentType: 'TRANSFER',
      warehouseId: 'WH-A',
      sourceWarehouseId: 'WH-A',
      destinationWarehouseId: 'WH-B',
      goodsType: TransferGoodsType.RFID,
      status: TransferStatus.IN_TRANSIT,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      skuLines: [],
      recordedEpcs: [],
      discrepancyNotes: '',
      handoff: {
        transferId: 'TRF-PROBE-01',
        documentCode: 'PDC-PROBE-01',
        goodsType: TransferGoodsType.RFID,
        sourceWarehouseId: 'WH-A',
        destinationWarehouseId: 'WH-B',
        dispatchedAt: new Date().toISOString(),
        expectedSkuTotals: [],
        dispatchedEpcs: [],
      },
    } as any;
    const p2Res = validateScannedEpcForReceipt(snap, dummyTransfer, activeA.epcCode);
    assert.equal(
      p2Res.validationOutcome,
      P2EpcValidationOutcome.INVALID_INCONSISTENT_STATE
    );
    assert.equal(p2Res.validationReason, 'EPC đã xuất hủy');

    // P3 Location Transfer rejects DISPOSED EPC
    const p3Batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [activeA.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(p3Batch.recordedValidEpcs.length, 0);
    assert.equal(p3Batch.recordedInvalidEpcs.length, 1);
    assert.equal(
      p3Batch.recordedInvalidEpcs[0].validationReason,
      'EPC đã xuất hủy'
    );
  }
);

runTest(
  'P7_CROSS_MODULE',
  'P7-T16_DISPOSED_EPC_IN_P4_RADAR_WARNS_AND_ALLOWS_READONLY_VAN_TIM',
  () => {
    const { repo } = createSeededTestRepo();
    const activeA = repo
      .getSnapshot()
      .epcs.find((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')!;

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;
    assert.equal(
      completeDisposalDocument(repo, {
        disposalId: draft.id,
        activeWarehouseId: 'WH-A',
      }).success,
      true
    );

    const snapBeforeRadar = repo.getSnapshot();

    // P4 warns non-active at warehouse, allows Vẫn tìm (read-only)
    const radarWarn = evaluateRadarEligibility(snapBeforeRadar, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: activeA.id,
      enteredCode: activeA.epcCode,
      warningAccepted: false,
    });
    assert.equal(
      radarWarn.outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );

    const radarConfirmed = evaluateRadarEligibility(snapBeforeRadar, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: activeA.id,
      enteredCode: activeA.epcCode,
      warningAccepted: true,
    });
    assert.equal(
      radarConfirmed.outcome,
      RadarEligibilityOutcome.ALLOWED_WITH_WARNING
    );
    // Strict read-only check
    assert.deepEqual(repo.getSnapshot(), snapBeforeRadar);
  }
);

runTest(
  'P7_CROSS_MODULE',
  'P7-T17_DISPOSED_EPC_IN_P5_STOCKTAKE_NEW_OPEN_AND_COMPLETED_SNAPSHOTS',
  () => {
    const { repo } = createSeededTestRepo();
    const bin1Epcs = repo
      .getSnapshot()
      .epcs.filter(
        (e) =>
          e.lifecycleState === 'ACTIVE' &&
          e.warehouseId === 'WH-A' &&
          e.locationId === 'LOC-A-R1-S1-B1'
      );
    assert.ok(bin1Epcs.length >= 2);

    // 1. Create & complete a P5 stocktake BEFORE disposal -> frozen historical snapshot
    const stCompleted = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const stCompLoc = stCompleted.selectedLocations[0];
    const compAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      stCompleted,
      stCompLoc,
      bin1Epcs.map((e) => e.epcCode)
    );
    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: stCompleted.id,
        warehouseId: 'WH-A',
        locationId: stCompLoc.locationId,
        analysis: compAnalysis,
      }).success,
      true
    );
    assert.equal(
      completeStocktakeDocument(repo, {
        stocktakeId: stCompleted.id,
        warehouseId: 'WH-A',
      }).success,
      true
    );

    // 2. Create an OPEN P5 stocktake draft BEFORE disposal
    const stOpen = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const disposedTarget = bin1Epcs[0];
    const remainingTarget = bin1Epcs[1];

    // 3. Dispose disposedTarget via P7
    const dispDraft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [disposedTarget.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;
    assert.equal(
      completeDisposalDocument(repo, {
        disposalId: dispDraft.id,
        activeWarehouseId: 'WH-A',
      }).success,
      true
    );

    const postDisposalSnap = repo.getSnapshot();

    // 3a. Completed P5 snapshot remains completely immutable (still contains disposedTarget)
    const frozenCompletedDoc = postDisposalSnap.stocktakeDocuments.find(
      (d) => d.id === stCompleted.id
    ) as any;
    assert.equal(frozenCompletedDoc.status, StocktakeStatus.SUBMITTED_FOR_APPROVAL);
    assert.ok(
      frozenCompletedDoc.selectedLocations[0].expectedEpcs.some(
        (s: any) => s.epcId === disposedTarget.id
      )
    );

    // 3b. Open P5 draft: scanning disposedTarget flags INVALID_UNRESOLVED ("EPC đã xuất hủy")
    const openScanWithDisposed = analyzeLocationObservation(
      postDisposalSnap,
      stOpen,
      stOpen.selectedLocations[0],
      [disposedTarget.epcCode, remainingTarget.epcCode]
    );
    const flaggedObs = openScanWithDisposed.observedEpcs.find(
      (o) => o.epcId === disposedTarget.id && !o.isValid
    );
    assert.ok(flaggedObs);
    assert.equal(
      flaggedObs.outcome,
      StocktakeEpcValidationOutcome.INVALID_UNRESOLVED
    );
    assert.equal(flaggedObs.reason, 'EPC đã xuất hủy');

    // 3c. Open P5 draft: scanning only remainingTarget marks disposedTarget missing -> live revalidation emits STALE_SNAPSHOT_REVIEW (NOT stale MARK_LOST)
    const openScanMissingDisposed = analyzeLocationObservation(
      postDisposalSnap,
      stOpen,
      stOpen.selectedLocations[0],
      [remainingTarget.epcCode]
    );
    const revalOpen = revalidateLocationAnalysisAgainstCurrentDomain(
      postDisposalSnap,
      stOpen,
      stOpen.selectedLocations[0],
      openScanMissingDisposed
    );
    const staleIntent = revalOpen.correctionIntents.find(
      (i) => i.epcId === disposedTarget.id
    );
    assert.ok(staleIntent);
    assert.equal(
      staleIntent.intentType,
      StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
    );

    // 3d. NEW P5 stocktake snapshot strictly excludes DISPOSED EPC
    const stNew = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    assert.equal(
      stNew.selectedLocations[0].expectedEpcs.some(
        (s) => s.epcId === disposedTarget.id
      ),
      false
    );
  }
);

// ============================================================================
// 7. NAVIGATION GUARD, ROUTES, TRACEABILITY & PHASE 05A BASELINE
// ============================================================================
runTest('P7_GUARD', 'P7-T18_NAVIGATION_GUARD_PENDING_SCAN_AND_UNSAVED_REASON', () => {
  // Pending scan blocks leaving scanner
  const scanBlocked = evaluateDisposalNavigationGuard({
    fromPath: P7_ROUTE_PATHS.SCANNER,
    toPath: P7_ROUTE_PATHS.CREATE,
    hasPendingScanAttempt: true,
    hasUnsavedCustomReason: false,
  });
  assert.equal(scanBlocked.blocked, true);
  assert.equal(scanBlocked.reason, 'P7_PENDING_SCAN_ATTEMPT');

  // Unsaved custom reason blocks leaving create or detail
  const reasonBlockedCreate = evaluateDisposalNavigationGuard({
    fromPath: P7_ROUTE_PATHS.CREATE,
    toPath: P7_ROUTE_PATHS.SCANNER,
    hasPendingScanAttempt: false,
    hasUnsavedCustomReason: true,
  });
  assert.equal(reasonBlockedCreate.blocked, true);
  assert.equal(reasonBlockedCreate.reason, 'P7_UNSAVED_CUSTOM_REASON');

  const reasonBlockedDetail = evaluateDisposalNavigationGuard({
    fromPath: P7_ROUTE_PATHS.DETAIL,
    toPath: P7_ROUTE_PATHS.LIST,
    hasPendingScanAttempt: false,
    hasUnsavedCustomReason: true,
  });
  assert.equal(reasonBlockedDetail.blocked, true);
  assert.equal(reasonBlockedDetail.reason, 'P7_UNSAVED_CUSTOM_REASON');

  // Clean state allows navigation freely
  const allowed = evaluateDisposalNavigationGuard({
    fromPath: P7_ROUTE_PATHS.DETAIL,
    toPath: P7_ROUTE_PATHS.LIST,
    hasPendingScanAttempt: false,
    hasUnsavedCustomReason: false,
  });
  assert.equal(allowed.blocked, false);
});

runTest(
  'P7_ARCHITECTURE',
  'P7-T19_ROUTES_REGISTRY_TRACEABILITY_AND_PHASE_05A_BASELINE',
  () => {
    registerP7Routes();
    const p7Extended = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P7'
    );
    assert.equal(p7Extended.length, 4);

    assert.equal(ROUTE_REGISTRY['/epc-disposals'].routeId, P7_ROUTE_IDS.LIST);
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P7_ROUTE_PATHS.CREATE).routeId,
      P7_ROUTE_IDS.CREATE
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P7_ROUTE_PATHS.SCANNER).routeId,
      P7_ROUTE_IDS.SCANNER
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P7_ROUTE_PATHS.DETAIL).routeId,
      P7_ROUTE_IDS.DETAIL
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P7_ROUTE_PATHS.EPC_DETAIL)
        .routeId,
      P7_ROUTE_IDS.EPC_DETAIL
    );

    // MODULE_REGISTRY & Discrepancy Submenu & historical PHASE_05A_BASELINE
    assert.equal(
      MODULE_REGISTRY.P7.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(MODULE_REGISTRY.P7.sourceNodeIds.length, 16);
    assert.equal(
      MODULE_REGISTRY.P6.implementationStatus,
      ModuleImplementationStatus.DISABLED_CANCELLED
    );
    assert.equal(
      MODULE_REGISTRY.P9.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(
      MODULE_REGISTRY.P10.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_JOB_MONITORING.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );

    const p7Submenu = DISCREPANCY_SUBMENU_ITEMS.find(
      (i) => i.id === 'SUBMENU_EPC_DISPOSAL'
    );
    assert.equal(
      p7Submenu?.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(p7Submenu?.entryRoute, '/epc-disposals');

    const phase05ASnapshot = {
      ...MODULE_REGISTRY,
      P8: {
        ...MODULE_REGISTRY.P8,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
      P9: {
        ...MODULE_REGISTRY.P9,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
      P10: {
        ...MODULE_REGISTRY.P10,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
    };
    const baselineCheck = verifyFoundationInvariants(
      PHASE_05A_BASELINE,
      phase05ASnapshot
    );
    assert.equal(
      baselineCheck.allPassed,
      true,
      `PHASE_05A_BASELINE failed: ${JSON.stringify(
        baselineCheck.results.filter((r) => !r.passed)
      )}`
    );

    // Traceability counts: 02/06 REMASTERED (NO 29/04 override), 16 nodes, 36 decisions, 18 rules
    assert.equal(P7_FIGMA_SOURCE_META.sourceAuthority, '02/06 REMASTERED');
    assert.equal(P7_FIGMA_SOURCE_META.hasUpdate2904Override, false);
    assert.equal(P7_FIGMA_SOURCE_META.frameCount, 16);
    assert.equal(P7_SOURCE_NODE_REGISTRY.length, 16);
    assert.equal(P7_SOURCE_COVERAGE_MATRIX.length, 16);
    assert.equal(P7_PROTOTYPE_DECISIONS.length, 36);
    assert.equal(P7_UNRESOLVED_PRODUCTION_RULES.length, 18);
    assert.ok(P7_BUSINESS_RULE_REGISTER.length >= 8);
  }
);

// ============================================================================
// 8. PHASE 05A R1.1 — P7 BUSINESS INTEGRITY PATCH (P7-F01, P7-F02, P7-F03)
// ============================================================================
runTest(
  'P7_R11_PERSISTENCE_INTEGRITY',
  'P7-R11-AC01_PERSISTENCE_FAILURE_ON_COMPLETION_NO_MEMORY_MUTATION',
  () => {
    const { repo, storage } = createSeededTestRepo();
    const targetEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC79661087');
    assert.ok(targetEpc, 'Seeded EPC79661087 must exist');
    assert.equal(targetEpc.lifecycleState, 'ACTIVE');
    assert.equal(targetEpc.warehouseId, 'WH-A');

    const bucketQtyBefore = getBucketQty(
      repo,
      targetEpc.warehouseId!,
      targetEpc.locationId,
      targetEpc.skuId
    );
    assert.ok(bucketQtyBefore >= 1);

    const draftRes = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [targetEpc.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    });
    assert.equal(draftRes.success, true);
    const draft = draftRes.document!;
    assert.equal(draft.status, EpcDisposalStatus.DRAFT);

    const snapBeforeFailedCompletion = repo.getSnapshot();
    let subscriberNotifications = 0;
    const unsubscribe = repo.subscribe(() => {
      subscriberNotifications += 1;
    });

    // Simulate storage persistence failure during completeDisposalDocument
    storage.failWrites = true;
    const failedRes = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    unsubscribe();

    assert.equal(failedRes.success, false);
    assert.equal(failedRes.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(failedRes.document, undefined);
    assert.equal(
      subscriberNotifications,
      0,
      'Must NOT notify subscribers when durable persistence fails'
    );

    // In-memory state must remain 100% unchanged (no phantom mutation)
    const afterFailSnap = repo.getSnapshot();
    const afterFailEpc = afterFailSnap.epcs.find((e) => e.id === targetEpc.id)!;
    assert.equal(afterFailEpc.lifecycleState, 'ACTIVE');
    assert.equal(afterFailEpc.warehouseId, targetEpc.warehouseId);
    assert.equal(afterFailEpc.locationId, targetEpc.locationId);
    assert.equal(
      getBucketQty(
        repo,
        targetEpc.warehouseId!,
        targetEpc.locationId,
        targetEpc.skuId
      ),
      bucketQtyBefore
    );
    const afterFailDoc = afterFailSnap.disposalDocuments.find(
      (d) => d.id === draft.id
    ) as any;
    assert.equal(afterFailDoc.status, EpcDisposalStatus.DRAFT);
    assert.equal(afterFailDoc.finalDisposalEvidence.length, 0);
    assert.deepEqual(afterFailSnap, snapBeforeFailedCompletion);

    // Reload from storage must exactly match in-memory state
    storage.failWrites = false;
    const reloadedRepo = new MockDomainRepository({ storage });
    assert.deepEqual(reloadedRepo.getSnapshot(), afterFailSnap);
  }
);

runTest(
  'P7_R11_PERSISTENCE_INTEGRITY',
  'P7-R11-AC02_RESTORE_PERSISTENCE_AND_RETRY_COMPLETION_ONCE',
  () => {
    const { repo, storage } = createSeededTestRepo();
    const targetEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC79661087')!;
    const bucketQtyBefore = getBucketQty(
      repo,
      targetEpc.warehouseId!,
      targetEpc.locationId,
      targetEpc.skuId
    );

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [targetEpc.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    // First attempt fails persistence cleanly
    storage.failWrites = true;
    const failed = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(failed.success, false);
    assert.equal(failed.errorCode, 'PERSISTENCE_FAILED');

    // Restore persistence and retry -> succeeds cleanly with exact single deduction
    storage.failWrites = false;
    const retried = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(retried.success, true);
    assert.equal(retried.document?.status, EpcDisposalStatus.COMPLETED);
    assert.equal(retried.document?.finalDisposalEvidence.length, 1);

    const afterEpc = repo.getSnapshot().epcs.find((e) => e.id === targetEpc.id)!;
    assert.equal(afterEpc.lifecycleState, 'CANCELLED_OPERATIONAL');
    assert.equal(afterEpc.warehouseId, null);
    assert.equal(afterEpc.locationId, null);
    assert.equal(
      getBucketQty(
        repo,
        targetEpc.warehouseId!,
        targetEpc.locationId,
        targetEpc.skuId
      ),
      bucketQtyBefore - 1
    );

    // Reload confirms durable match
    const reloadedRepo = new MockDomainRepository({ storage });
    const reloadedDoc = reloadedRepo
      .getSnapshot()
      .disposalDocuments.find((d) => d.id === draft.id) as any;
    assert.equal(reloadedDoc.status, EpcDisposalStatus.COMPLETED);
    assert.equal(
      reloadedRepo.getSnapshot().epcs.find((e) => e.id === targetEpc.id)
        ?.lifecycleState,
      'CANCELLED_OPERATIONAL'
    );
  }
);

runTest(
  'P7_R11_PERSISTENCE_INTEGRITY',
  'P7-R11-AC03_PERSISTENCE_FAILURE_ON_GHI_NHAN_NO_PHANTOM_DRAFT',
  () => {
    const { repo, storage } = createSeededTestRepo();
    const targetEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC79661087')!;
    const snapBefore = repo.getSnapshot();

    let notifications = 0;
    const unsubscribe = repo.subscribe(() => {
      notifications += 1;
    });

    storage.failWrites = true;
    const failedDraft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [targetEpc.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
      recordingRequestId: 'REQ-P7-FAIL-001',
    });
    unsubscribe();

    assert.equal(failedDraft.success, false);
    assert.equal(failedDraft.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(failedDraft.document, undefined);
    assert.equal(notifications, 0);
    assert.equal(repo.getSnapshot().disposalDocuments.length, 0);
    assert.deepEqual(repo.getSnapshot(), snapBefore);

    // Reload also has 0 drafts
    storage.failWrites = false;
    const reloadedBeforeRetry = new MockDomainRepository({ storage });
    assert.equal(reloadedBeforeRetry.getSnapshot().disposalDocuments.length, 0);

    // Retry after persistence restored -> creates PXH-001 cleanly
    const retryDraft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [targetEpc.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
      recordingRequestId: 'REQ-P7-FAIL-001',
    });
    assert.equal(retryDraft.success, true);
    assert.equal(retryDraft.document?.documentCode, 'PXH-001');
    assert.equal(repo.getSnapshot().disposalDocuments.length, 1);
  }
);

runTest(
  'P7_R11_PERSISTENCE_INTEGRITY',
  'P7-R11-AC04_PERSISTENCE_FAILURE_ON_REASON_EDIT_AND_EPC_REMOVAL',
  () => {
    const { repo, storage } = createSeededTestRepo();
    const pair = repo
      .getSnapshot()
      .epcs.filter((e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A')
      .slice(0, 2);
    assert.equal(pair.length, 2);

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: pair.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const snapBefore = repo.getSnapshot();
    let notifications = 0;
    const unsubscribe = repo.subscribe(() => {
      notifications += 1;
    });

    storage.failWrites = true;
    const failedReason = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.STOLEN,
    });
    const failedRemove = removeEpcFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcId: pair[0].id,
    });
    unsubscribe();

    assert.equal(failedReason.success, false);
    assert.equal(failedReason.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(failedRemove.success, false);
    assert.equal(failedRemove.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(notifications, 0);

    // Original reason (DAMAGED) and both EPC lines remain intact in memory & storage
    const currentDoc = repo
      .getSnapshot()
      .disposalDocuments.find((d) => d.id === draft.id) as any;
    assert.equal(currentDoc.reasonCode, DisposalReasonCode.DAMAGED);
    assert.equal(currentDoc.acceptedEpcLines.length, 2);
    assert.deepEqual(repo.getSnapshot(), snapBefore);

    // Restore persistence -> both reason edit and EPC removal succeed cleanly
    storage.failWrites = false;
    const okReason = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.STOLEN,
    });
    assert.equal(okReason.success, true);
    assert.equal(okReason.document?.reasonCode, DisposalReasonCode.STOLEN);

    const okRemove = removeEpcFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcId: pair[0].id,
    });
    assert.equal(okRemove.success, true);
    assert.equal(okRemove.document?.acceptedEpcLines.length, 1);
  }
);

runTest(
  'P7_R11_CONFIRMATION_INTEGRITY',
  'P7-R11-AC05_STALE_CONFIRMATION_REJECTED_ON_REASON_OR_CUSTOM_REASON_CHANGE',
  () => {
    const { repo } = createSeededTestRepo();
    const targetEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC79661087')!;

    // 1. Exact P7-F02 probe: DAMAGED -> capture signature -> update to STOLEN -> stale signature rejected
    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [targetEpc.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const sigWithDamaged = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      draft
    ).stateSignature;

    const updatedToStolen = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.STOLEN,
    });
    assert.equal(updatedToStolen.success, true);

    const staleReasonCommit = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigWithDamaged,
    });
    assert.equal(staleReasonCommit.success, false);
    assert.equal(staleReasonCommit.errorCode, 'MATERIAL_STATE_DRIFT');
    assert.equal(
      (repo.getSnapshot().disposalDocuments.find((d) => d.id === draft.id) as any)
        .status,
      EpcDisposalStatus.DRAFT
    );

    // 2. Custom OTHER reason change ("Lý do A" -> "Lý do B") must also invalidate reviewed signature
    const customA = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.OTHER,
      customReason: 'Lý do A',
    }).document!;

    const sigCustomA = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      customA
    ).stateSignature;

    const customB = updateDisposalDraftReason(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.OTHER,
      customReason: 'Lý do B',
    }).document!;

    const staleCustomCommit = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigCustomA,
    });
    assert.equal(staleCustomCommit.success, false);
    assert.equal(staleCustomCommit.errorCode, 'MATERIAL_STATE_DRIFT');

    // Fresh signature matching "Lý do B" completes cleanly
    const sigCustomB = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      customB
    ).stateSignature;
    const okCommit = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigCustomB,
    });
    assert.equal(okCommit.success, true);
    assert.equal(okCommit.document?.reasonDisplay, 'Khác — Lý do B');
  }
);

runTest(
  'P7_R11_CONFIRMATION_INTEGRITY',
  'P7-R11-AC06_STALE_CONFIRMATION_ON_EPC_OR_PLAN_CHANGE_AND_NO_SILENT_BYPASS',
  () => {
    const { repo } = createSeededTestRepo();
    const bin1Epcs = repo
      .getSnapshot()
      .epcs.filter(
        (e) =>
          e.lifecycleState === 'ACTIVE' &&
          e.warehouseId === 'WH-A' &&
          e.locationId === 'LOC-A-R1-S1-B1'
      );
    assert.ok(bin1Epcs.length >= 2);
    const epcA = bin1Epcs[0];
    const epcB = bin1Epcs[1];

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [epcA.epcCode, epcB.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    const sigTwoEpcs = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      draft
    ).stateSignature;

    // A. Removing one EPC changes unique EPC set & stock deduction plan -> old signature rejected
    const afterRemove = removeEpcFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcId: epcB.id,
    }).document!;
    const staleAfterRemove = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigTwoEpcs,
    });
    assert.equal(staleAfterRemove.success, false);
    assert.equal(staleAfterRemove.errorCode, 'MATERIAL_STATE_DRIFT');

    const sigBeforeP3Move = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      afterRemove
    ).stateSignature;

    // B. Move remaining epcA via ACTUAL P3 Location Transfer (Bin 1 -> Bin 2) -> changes location & stock deduction bucket
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [epcA.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'P3-OP-R11-AC06',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: p3Batch.recordedInvalidEpcs,
    });
    assert.equal(p3Res.success, true);

    // Stale signature before P3 move must be rejected
    const staleAfterP3 = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: sigBeforeP3Move,
    });
    assert.equal(staleAfterP3.success, false);
    assert.equal(staleAfterP3.errorCode, 'MATERIAL_STATE_DRIFT');

    // C. Missing/undefined reviewedStateSignature MUST NOT silently bypass fresh review when material EPC state changed!
    const bypassAttempt = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      // reviewedStateSignature intentionally omitted
    });
    assert.equal(bypassAttempt.success, false);
    assert.equal(bypassAttempt.errorCode, 'MATERIAL_STATE_DRIFT');

    // D. Supplying fresh signature after re-review succeeds and deducts from NEW Bin 2
    const freshReval = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      afterRemove
    );
    assert.equal(freshReval.hasMaterialStateChanges, true);
    assert.ok(freshReval.stateSignature.includes('LOC-A-R1-S1-B2'));

    const okCommit = completeDisposalDocument(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: freshReval.stateSignature,
    });
    assert.equal(okCommit.success, true);
    assert.equal(okCommit.document?.status, EpcDisposalStatus.COMPLETED);
  }
);

// ============================================================================
// P7 CONTINUOUS RAW SCANNING & POST-RECORD CLASSIFICATION TESTS
// ============================================================================
runTest(
  'P7_CONTINUOUS_RAW_SCAN',
  'P7-CONT-01_CONTINUOUS_STREAM_GENERATES_INDEFINITELY_UNTIL_STOPPED',
  () => {
    const { repo } = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const beforeEpcsJson = JSON.stringify(snap.epcs);

    const profiles = buildP7ContinuousScanProfiles(snap, 'WH-A');
    assert.ok(profiles.length >= 3, 'Expected at least 3 continuous scan profiles');
    const profile = profiles[0];
    assert.ok(profile.seedCodes.length >= 10, 'Seed pool should include rich live dataset EPCs');

    const stream = new P7ContinuousScanStream(
      profile.seedCodes,
      snap.epcs.map((e) => e.epcCode),
      '777'
    );

    const seen = new Set<string>();
    const emitted: string[] = [];
    // Simulate 65 continuous ticks (well beyond finite dataset size)
    for (let i = 0; i < 65; i += 1) {
      const code = stream.nextCode(seen);
      const norm = code.trim().toUpperCase();
      assert.ok(norm.length > 0, 'Emitted EPC code must be non-empty');
      assert.ok(!seen.has(norm), `Continuous stream emitted duplicate code ${code}`);
      seen.add(norm);
      emitted.push(code);
    }

    assert.equal(emitted.length, 65);
    // Must contain both valid and invalid EPCs once classified AFTER Ghi nhận
    const postRecordBatch = validateDisposalScanBatch(snap, emitted, 'WH-A');
    assert.ok(postRecordBatch.validCount > 0, 'Expected valid EPCs in continuous stream');
    assert.ok(postRecordBatch.invalidCount > 0, 'Expected invalid EPCs in continuous stream');
    // Must NEVER mutate SharedDomainDataset.epcs
    assert.equal(JSON.stringify(repo.getSnapshot().epcs), beforeEpcsJson);
  }
);

runTest(
  'P7_CONTINUOUS_RAW_SCAN',
  'P7-CONT-02_POST_RECORD_CLASSIFICATION_PERSISTS_AND_DISMISSES_REJECTED_EPCS',
  () => {
    const { repo } = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const activeWhA = snap.epcs.find(
      (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-A' && !e.activeTransferId
    )!;
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;

    const draftRes = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeWhA.epcCode, soldEpc.epcCode, 'EPC-RAW-777-0001'],
      recordingRequestId: 'REQ-CONT-01',
    });

    assert.equal(draftRes.success, true);
    assert.ok(draftRes.document);
    assert.equal(draftRes.document.acceptedEpcLines.length, 1);
    assert.equal(draftRes.document.rejectedScannedEpcs?.length, 2);

    const dismissOne = rawRemoveRejectedEpcsFromDisposalDraft(repo, {
      disposalId: draftRes.document.id,
      activeWarehouseId: 'WH-A',
      epcCodes: ['EPC-RAW-777-0001'],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(dismissOne.success, true);
    assert.equal(dismissOne.removedCount, 1);
    assert.equal(dismissOne.document?.rejectedScannedEpcs?.length, 1);
    assert.equal(dismissOne.document?.acceptedEpcLines.length, 1);
  }
);

runTest(
  'P7_CONTINUOUS_RAW_SCAN',
  'P7-CONT-03_SCANNER_UI_STRICT_RAW_DISCIPLINE_AND_DETAIL_POST_RECORD_TABS',
  () => {
    const scannerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx'),
      'utf8'
    );
    const detailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx'),
      'utf8'
    );

    assert.ok(
      scannerSrc.includes('P7ContinuousScanStream') &&
        scannerSrc.includes('window.setInterval'),
      'DisposalScannerScreen must use continuous interval generator'
    );
    assert.ok(
      !scannerSrc.includes('validateDisposalScanBatch'),
      'DisposalScannerScreen must NOT classify valid/invalid EPCs during raw scanning'
    );
    assert.ok(
      !scannerSrc.includes('clearedInvalidBanner') &&
        !scannerSrc.includes('batchValidation.validCount === 0'),
      'DisposalScannerScreen must NOT leak invalid status or block Ghi nhận on validCount before recording'
    );
    assert.ok(
      scannerSrc.includes('hideSkuMetadataLine'),
      'DisposalScannerScreen must hide SKU metadata line during pure raw scanning'
    );
    assert.ok(
      detailSrc.includes('Hợp lệ ({totalEpcCount})') &&
        detailSrc.includes('Không hợp lệ ({rejectedScannedEpcs.length})'),
      'DisposalDocumentDetailScreen must classify and display Hợp lệ and Không hợp lệ tabs after Ghi nhận'
    );
  }
);

// ============================================================================
// P7 REFINEMENT TESTS (COMPLETION GUARD, INVALID SKU GROUPING, POPUP WORDING,
// REASON GATE & LIFECYCLE COVERAGE)
// ============================================================================
runTest(
  'P7_REFINEMENT',
  'P7-REF-01_COMPLETION_DISABLED_UNTIL_ALL_INVALID_EPCS_REMOVED',
  () => {
    const { repo } = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const activeWhA = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-A' &&
        !e.activeTransferId
    )!;
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;
    const foreignWhB = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-B' &&
        !e.activeTransferId
    )!;

    const draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [activeWhA.epcCode, soldEpc.epcCode, foreignWhB.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;

    assert.equal(draft.rejectedScannedEpcs?.length, 2);

    const eligBlocked = evaluateDisposalCompletionEligibility(
      repo.getSnapshot(),
      draft,
      'WH-A'
    );
    assert.equal(eligBlocked.allowed, false);
    assert.ok(eligBlocked.reason?.includes('2 EPC không hợp lệ'));

    // Removing only 1 invalid EPC still keeps completion disabled
    const afterOneRemoved = rawRemoveRejectedEpcsFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcCodes: [soldEpc.epcCode],
      actor: DEFAULT_DEMO_ACTOR,
    }).document!;
    assert.equal(afterOneRemoved.rejectedScannedEpcs?.length, 1);
    const eligStillBlocked = evaluateDisposalCompletionEligibility(
      repo.getSnapshot(),
      afterOneRemoved,
      'WH-A'
    );
    assert.equal(eligStillBlocked.allowed, false);

    // Removing the last invalid EPC enables Hoàn thành
    const afterAllRemoved = rawRemoveRejectedEpcsFromDisposalDraft(repo, {
      disposalId: draft.id,
      activeWarehouseId: 'WH-A',
      epcCodes: [foreignWhB.epcCode],
      actor: DEFAULT_DEMO_ACTOR,
    }).document!;
    assert.equal(afterAllRemoved.rejectedScannedEpcs?.length, 0);
    const eligUnlocked = evaluateDisposalCompletionEligibility(
      repo.getSnapshot(),
      afterAllRemoved,
      'WH-A'
    );
    assert.equal(eligUnlocked.allowed, true);
  }
);

runTest(
  'P7_REFINEMENT',
  'P7-REF-02_INVALID_TAB_GROUPS_BY_SKU_WITH_BULK_DELETE_AND_DETAIL_DRILLDOWN',
  () => {
    const { repo } = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const soldEpcs = snap.epcs.filter((e) => e.lifecycleState === 'SOLD');
    const foreignWhB = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === 'WH-B' &&
        !e.activeTransferId
    )!;

    const batch = validateDisposalScanBatch(
      snap,
      [
        ...soldEpcs.slice(0, 2).map((e) => e.epcCode),
        foreignWhB.epcCode,
        'EPC-UNKNOWN-7777',
      ],
      'WH-A'
    );

    const groups = groupRejectedDisposalEpcsBySku(batch.invalidItems);
    assert.ok(groups.length >= 2, 'Expected grouped invalid SKU buckets');
    const unknownBucket = groups.find(
      (g) => g.skuKey === UNKNOWN_INVALID_SKU_KEY
    );
    assert.ok(unknownBucket, 'Unknown EPC should group into unidentified SKU bucket');
    assert.equal(unknownBucket.skuCode, 'SKU chưa xác định');
    assert.equal(unknownBucket.epcCount, 1);

    const detailSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx'
      ),
      'utf8'
    );
    const epcDetailSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx'
      ),
      'utf8'
    );
    assert.ok(
      detailSrc.includes('groupRejectedDisposalEpcsBySku') &&
        detailSrc.includes('handleOpenInvalidSkuDetail') &&
        detailSrc.includes('BulkInvalidEpcRemovalDialog'),
      'DisposalDocumentDetailScreen must group invalid EPCs by SKU with bulk invalid EPC deletion & drill-down'
    );
    assert.ok(
      epcDetailSrc.includes("selectedSkuMode === 'INVALID'") &&
        epcDetailSrc.includes('removeRejectedEpcsFromActiveDraft'),
      'DisposalEpcDetailScreen must support INVALID SKU drill-down with single & bulk EPC deletion'
    );
  }
);

runTest(
  'P7_REFINEMENT',
  'P7-REF-03_RAW_SCAN_RECORDING_POPUP_WORDING_AND_CREATE_REASON_GATE',
  () => {
    const dialogSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/components/ValidOnlyRecordingDialog.tsx'
      ),
      'utf8'
    );
    const createSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/screens/DisposalCreateScreen.tsx'
      ),
      'utf8'
    );

    assert.ok(
      !dialogSrc.includes('Hệ thống chỉ ghi nhận các EPC hợp lệ'),
      'Raw scanning confirmation popup must NOT state "Hệ thống chỉ ghi nhận các EPC hợp lệ"'
    );
    assert.ok(
      dialogSrc.includes('Ghi nhận EPC đã quét?') &&
        dialogSrc.includes('bg-[#155DFC]'),
      'Raw scanning confirmation popup must use neutral raw-scan title and HMK Primary Blue CTA'
    );

    assert.ok(
      createSrc.includes('isValidDisposalReasonSelection') &&
        createSrc.includes('disabled={!canStartScan}'),
      'DisposalCreateScreen must disable Quét EPC until a valid Lý do is selected'
    );
  }
);

runTest(
  'P7_REFINEMENT',
  'P7-REF-04_SUPPLIER_BATCH_AND_LIFECYCLE_INVALID_RULES_ALIGNMENT',
  () => {
    const { repo } = createSeededTestRepo();
    repo.commitDomainUpdateWithResult((working) => {
      const rfidSku = working.skus.find((s) => s.trackingMode === TrackingMode.RFID)!;
      working.epcs.push(
        {
          id: 'EPC-REF-RETURNED',
          epcCode: 'EPC-RET-001',
          skuId: rfidSku.id,
          warehouseId: 'WH-A',
          locationId: null,
          lifecycleState: 'RETURNED',
        },
        {
          id: 'EPC-REF-LOST-WHB',
          epcCode: 'EPC-LOST-WHB-001',
          skuId: rfidSku.id,
          warehouseId: null,
          locationId: null,
          lifecycleState: 'LOST',
          lastKnownSourceWarehouseId: 'WH-B',
        }
      );

      working.epcBatches.push(
        {
          id: 'BATCH-REF-SENT',
          documentCode: 'LO-REF-SENT',
          documentType: 'EPC_BATCH',
          warehouseId: 'WH-A',
          status: EpcBatchStatus.SENT_TO_SUPPLIER,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          supplierId: 'SUP-1',
          supplierCode: 'NCC-01',
          supplierName: 'NCC Test',
          receivedDate: null,
          reconciliationStartedAt: null,
          expectedEpcMemberships: [
            {
              tagId: 'TAG-SENT-1',
              canonicalEpcCode: 'EPC-BATCH-SENT-001',
              batchId: 'BATCH-REF-SENT',
              receiptState: BatchTagReceiptState.CREATED,
              originalReceiptState: BatchTagReceiptState.CREATED,
              createdAt: new Date().toISOString(),
              confirmedAt: null,
              confirmedSessionId: null,
              previousStateBeforeConfirmation: null,
              cancelledByCompletionId: null,
            },
          ],
          recordedValidResults: [],
          recordedInvalidResults: [],
          recordedSessionEvidence: [],
          completionHistory: [],
          completedAt: null,
          finalCompletionEvidence: null,
        } as any,
        {
          id: 'BATCH-REF-REC',
          documentCode: 'LO-REF-REC',
          documentType: 'EPC_BATCH',
          warehouseId: 'WH-A',
          status: EpcBatchStatus.RECONCILING,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          supplierId: 'SUP-1',
          supplierCode: 'NCC-01',
          supplierName: 'NCC Test',
          receivedDate: null,
          reconciliationStartedAt: new Date().toISOString(),
          expectedEpcMemberships: [
            {
              tagId: 'TAG-CREATED-1',
              canonicalEpcCode: 'EPC-BATCH-CREATED-001',
              batchId: 'BATCH-REF-REC',
              receiptState: BatchTagReceiptState.CREATED,
              originalReceiptState: BatchTagReceiptState.CREATED,
              createdAt: new Date().toISOString(),
              confirmedAt: null,
              confirmedSessionId: null,
              previousStateBeforeConfirmation: null,
              cancelledByCompletionId: null,
            },
            {
              tagId: 'TAG-CXL-1',
              canonicalEpcCode: 'EPC-BATCH-CXL-001',
              batchId: 'BATCH-REF-REC',
              receiptState: BatchTagReceiptState.CANCELLED_BY_BATCH,
              originalReceiptState: BatchTagReceiptState.CREATED,
              createdAt: new Date().toISOString(),
              confirmedAt: null,
              confirmedSessionId: null,
              previousStateBeforeConfirmation: null,
              cancelledByCompletionId: 'CMP-1',
            },
            {
              tagId: 'TAG-CONF-1',
              canonicalEpcCode: 'EPC-BATCH-CONF-001',
              batchId: 'BATCH-REF-REC',
              receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
              originalReceiptState: BatchTagReceiptState.CREATED,
              createdAt: new Date().toISOString(),
              confirmedAt: new Date().toISOString(),
              confirmedSessionId: 'SES-1',
              previousStateBeforeConfirmation: BatchTagReceiptState.CREATED,
              cancelledByCompletionId: null,
            },
          ],
          recordedValidResults: [],
          recordedInvalidResults: [],
          recordedSessionEvidence: [],
          completionHistory: [],
          completedAt: null,
          finalCompletionEvidence: null,
        } as any
      );
      return working;
    });

    const snap = repo.getSnapshot();

    assert.equal(getDisposalLifecycleLabel('CANCELLED_OPERATIONAL'), 'Hủy (Tác nghiệp)');
    assert.equal(getDisposalLifecycleLabel('RETURNED'), 'Đã trả hàng');
    assert.equal(getDisposalLifecycleLabel('CREATED'), 'Đã tạo');
    assert.equal(getDisposalLifecycleLabel('CANCELLED_BY_BATCH'), 'Hủy (Lô)');
    assert.equal(getDisposalLifecycleLabel('RECEIPT_CONFIRMED'), 'Xác nhận nhận');
    assert.equal(getDisposalLifecycleLabel('SENT_TO_SUPPLIER'), 'Gửi NCC');

    const retRes = validateEpcForDisposal(snap, 'EPC-RET-001', 'WH-A');
    assert.equal(retRes.isValid, false);
    assert.ok(retRes.validationReason?.includes('Đã trả hàng'));

    const foreignLostRes = validateEpcForDisposal(snap, 'EPC-LOST-WHB-001', 'WH-A');
    assert.equal(foreignLostRes.isValid, false);
    assert.equal(
      foreignLostRes.validationOutcome,
      P7EpcValidationOutcome.INVALID_FOREIGN_WAREHOUSE
    );

    const sentRes = validateEpcForDisposal(snap, 'EPC-BATCH-SENT-001', 'WH-A');
    assert.equal(sentRes.isValid, false);
    assert.equal(sentRes.observedLifecycle, 'SENT_TO_SUPPLIER');
    assert.ok(sentRes.validationReason?.includes('Gửi NCC'));

    const createdRes = validateEpcForDisposal(snap, 'EPC-BATCH-CREATED-001', 'WH-A');
    assert.equal(createdRes.isValid, false);
    assert.equal(createdRes.observedLifecycle, 'CREATED');
    assert.ok(createdRes.validationReason?.includes('Đã tạo'));

    const cxlBatchRes = validateEpcForDisposal(snap, 'EPC-BATCH-CXL-001', 'WH-A');
    assert.equal(cxlBatchRes.isValid, false);
    assert.equal(cxlBatchRes.observedLifecycle, 'CANCELLED_BY_BATCH');
    assert.ok(cxlBatchRes.validationReason?.includes('Hủy (Lô)'));

    const confRes = validateEpcForDisposal(snap, 'EPC-BATCH-CONF-001', 'WH-A');
    assert.equal(confRes.isValid, false);
    assert.equal(confRes.observedLifecycle, 'RECEIPT_CONFIRMED');
    assert.ok(confRes.validationReason?.includes('Xác nhận nhận'));
  }
);

runTest(
  'P7_REFINEMENT',
  'P7-REF-05_INVALID_TAB_WORDING_AND_CROSS_MODULE_STATUS_PLUS_REASON_STANDARD',
  () => {
    const detailSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx'
      ),
      'utf8'
    );
    const epcDetailSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx'
      ),
      'utf8'
    );

    // #1: Hide "Xem chi tiết" text on Invalid SKU cards in P7
    assert.ok(
      !detailSrc.includes('Xem chi tiết'),
      'DisposalDocumentDetailScreen must hide "Xem chi tiết" text on Invalid SKU cards'
    );

    // #2: Wording "X EPC không hợp lệ" -> "X EPC lỗi" on Invalid SKU cards in P7
    assert.ok(
      detailSrc.includes('{group.epcCount} EPC lỗi') &&
        !detailSrc.includes('{group.epcCount} EPC không hợp lệ'),
      'DisposalDocumentDetailScreen Invalid SKU cards must display "{group.epcCount} EPC lỗi"'
    );

    // #3: Wording "X EPC không hợp lệ" -> "X EPC lỗi" on Invalid SKU summary card in P7 EPC Detail
    assert.ok(
      epcDetailSrc.includes('{invalidSkuGroup.epcCount} EPC lỗi') &&
        !epcDetailSrc.includes('{invalidSkuGroup.epcCount} EPC không hợp lệ'),
      'DisposalEpcDetailScreen Invalid SKU summary card must display "{invalidSkuGroup.epcCount} EPC lỗi"'
    );

    // #3.1: Shared status + context resolver covers Product EPC, Supplier Batch EPC, and Unknown EPC
    const { repo } = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const foreignActive = snap.epcs.find(
      (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === 'WH-B'
    )!;
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;

    const metaForeign = resolveInvalidEpcStatusMeta(snap, foreignActive.epcCode);
    assert.equal(metaForeign.statusLabel, 'Active');
    assert.equal(metaForeign.contextLabel, 'Kho B');

    const metaSold = resolveInvalidEpcStatusMeta(snap, soldEpc.epcCode);
    assert.equal(metaSold.statusLabel, 'Đã bán');
    assert.ok(metaSold.contextLabel);

    const metaUnknown = resolveInvalidEpcStatusMeta(
      snap,
      'EPC-TOTALLY-UNREGISTERED-999'
    );
    assert.equal(metaUnknown.statusLabel, 'Không tồn tại');
    assert.equal(metaUnknown.contextLabel, null);

    // #3.1: Static verification across all applicable Invalid EPC surfaces (P1, P2, P3, P5, P7, P8/P9, P10)
    const crossModuleInvalidSurfaces = [
      'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
      'src/modules/epc-batch/components/EpcBatchTagCard.tsx',
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
    ];
    for (const relPath of crossModuleInvalidSurfaces) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      assert.ok(
        src.includes('InvalidEpcStatusContextRow') ||
          src.includes('resolveInvalidEpcStatusMeta'),
        `${relPath} must wire current EPC status + context display alongside rejection reason`
      );
    }
  }
);

// Honest NOT_RUN records for interactive headless browser QC
recordNotRun(
  'P7_RESPONSIVE_BROWSER_QC',
  'P7-QC-BROWSER_320_392_440',
  'Interactive headless browser responsive verification (320px / 392px / 440px) NOT_RUN in CLI test runner.'
);
recordNotRun(
  'P7_R11_BROWSER_FLOW',
  'P7-R11-AC07_SUCCESS_DIALOG_TO_READONLY_DETAIL_2885_838_TO_2885_670',
  'Interactive browser verification of Đồng ý (2885:838 -> 2885:670 read-only detail) NOT_RUN in CLI test runner; source handler verified.'
);

// ============================================================================
// RUNNER OUTPUT
// ============================================================================
const passed = results.filter((r) => r.status === 'PASS');
const failed = results.filter((r) => r.status === 'FAIL');
const notRun = results.filter((r) => r.status === 'NOT_RUN');

console.log(
  '\n=== HMK RFID MOBILE APP v1.6.1 — PHASE 05A R1.1 P7 EPC DISPOSAL TEST SUITE ==='
);
for (const r of results) {
  if (r.status === 'PASS') {
    console.log(`  [PASS] ${r.id}`);
  } else if (r.status === 'NOT_RUN') {
    console.log(`  [NOT_RUN] ${r.id} — ${r.detail}`);
  } else {
    console.error(`  [FAIL] ${r.id} — ${r.error}`);
  }
}

console.log(
  `\nSummary: ${passed.length} PASS, ${failed.length} FAIL, ${notRun.length} NOT_RUN (Executable: ${passed.length}/${passed.length + failed.length})\n`
);

if (failed.length > 0) {
  process.exit(1);
}
