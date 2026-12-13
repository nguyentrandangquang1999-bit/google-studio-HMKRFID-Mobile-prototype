/**
 * Phase 05B — P8: M4-F5 Đối soát lô EPC & M4-F6 Hoàn thành lô EPC (Mobile)
 * Comprehensive Automated Verification Suite (v1.7.1 — includes Phase 05B R1.1 P8-F01 & P8-F02).
 *
 * Covers:
 * - Non-destructive Web-created batch fixture seeding & reload preservation
 * - Warehouse scoping, diacritic-insensitive search, status & receivedDate filters (no createdAt fabrication)
 * - Opening transition (SENT_TO_SUPPLIER -> RECONCILING), idempotency, persistence failure rollback
 * - Full P8 tag eligibility matrix & deterministic precedence (CREATED, CANCELLED_BY_BATCH, LOST,
 *   CANCELLED_OPERATIONAL, Khác lô, Tồn tại trong hệ thống, Unknown, DISPOSED, product EPC conflict, ALREADY_CONFIRMED)
 * - Raw RFID coalescing vs explicit logical duplicate ("Trùng phiên") & QR duplicate behavior
 * - Dual valid + invalid session recording, Chưa quét invariant, frozen prior state transitions, idempotency, rollback
 * - Invalid observation resolution preserving valid EPCs, expected membership, and EPC master
 * - Supplementary multi-session RFID & QR scans
 * - Completion guards (0 confirmed, unresolved invalid, partial confirmation required, stale completion plan)
 * - Partial completion (cancels ONLY unconfirmed CREATED -> CANCELLED_BY_BATCH; preserves LOST/CANCELLED_BY_BATCH/CANCELLED_OPERATIONAL)
 * - Full completion (0 cancellations, direct commit without partial popup)
 * - Failure simulation & storage persistence failure rollback (DEMO 16)
 * - Completed immutability, searchable frozen valid evidence, and full P9 handoff contract (no premature P9 reopen)
 * - Zero product inventory / SKU / EPC / P1–P7 mutation
 * - Routes, MODULE_REGISTRY, PHASE_05B_BASELINE, 26-frame traceability, 35 decisions, 22 unresolved rules
 * - Honest NOT_RUN record for interactive browser responsive QC (DEMO 22: 320px/392px/440px)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  PHASE_05B_BASELINE,
  PHASE_05C_BASELINE,
  PHASE_06_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  BATCH_MEMBERSHIP_CONFLICT_ERROR,
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  isEpcBatchDocument,
  P8TagValidationOutcome,
} from '../domain/models/epcBatch';
import {
  P8_BUSINESS_RULE_REGISTER,
  P8_FIGMA_SOURCE_META,
  P8_PROTOTYPE_DECISIONS,
  P8_SOURCE_COVERAGE_MATRIX,
  P8_SOURCE_NODE_REGISTRY,
  P8_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/epc-batch/docs/p8Traceability';
import {
  P8_ROUTE_IDS,
  P8_ROUTE_PATHS,
  registerP8Routes,
} from '../modules/epc-batch/p8Routes';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeEpcBatch as rawCompleteEpcBatch,
  evaluateBatchCompletionEligibility,
} from '../modules/epc-batch/services/batchCompletionService';
import { calculateBatchPersistedCounters } from '../modules/epc-batch/services/batchCounterCalculator';
import {
  buildP8ScanScenarios,
  ensureP8BatchFixturesSeeded,
} from '../modules/epc-batch/services/batchFixtureProvider';
import { evaluateBatchNavigationGuard } from '../modules/epc-batch/services/batchNavigationGuard';
import {
  recordBatchScanSession as rawRecordBatchScanSession,
  resolveBatchInvalidObservation as rawResolveBatchInvalidObservation,
  startBatchReconciliation as rawStartBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import {
  DEFAULT_BATCH_LIST_FILTERS,
  filterCompletedValidEvidence,
  filterEpcBatches,
  validateBatchDateFilterRange,
} from '../modules/epc-batch/services/batchSelectors';
import {
  evaluateBatchMembershipIntegrity,
  evaluateBatchScanSession,
  evaluateSingleBatchTag,
} from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import { MAIN_MENU_ITEMS } from '../modules/foundation/menuRegistry';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  MockDomainRepository,
  PersistenceOutcome,
  StorageAdapter,
} from '../services/repositories/mockRepository';

// R21-F05: Legacy test harness passes explicit authorized actor
const startBatchReconciliation: typeof rawStartBatchReconciliation = (
  repo,
  params
) =>
  rawStartBatchReconciliation(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const recordBatchScanSession: typeof rawRecordBatchScanSession = (
  repo,
  params
) => rawRecordBatchScanSession(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const resolveBatchInvalidObservation: typeof rawResolveBatchInvalidObservation =
  (repo, params) =>
    rawResolveBatchInvalidObservation(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      ...params,
    });
const completeEpcBatch: typeof rawCompleteEpcBatch = (repo, params) =>
  rawCompleteEpcBatch(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

interface TestRecord {
  id: string;
  group: string;
  passed: boolean;
  error?: string;
}

class InMemoryStorage implements StorageAdapter {
  private store = new Map<string, string>();
  public failNextWrite = false;
  public failAllWrites = false;

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    if (this.failAllWrites || this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('Simulated storage write failure');
    }
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

function createSeededP8Repo() {
  const storage = new InMemoryStorage();
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  return { repo, storage };
}

function getBatch(repo: MockDomainRepository, batchId: string): EpcBatchDocument {
  const found = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find((b) => b.id === batchId);
  assert.ok(found, `Expected batch ${batchId} to exist`);
  return found;
}

const results: TestRecord[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, group, passed: true });
  } catch (err) {
    results.push({
      id,
      group,
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ============================================================================
// 1. SEEDING, RELOAD PRESERVATION, WAREHOUSE SCOPING & FILTERS
// ============================================================================
runTest(
  'P8_SEED_AND_LIST',
  'P8-T01_SEED_NON_DESTRUCTIVE_AND_RELOAD_PRESERVATION',
  () => {
    const storage = new InMemoryStorage();
    const repo = new MockDomainRepository({ storage });

    const beforeEpcs = repo.getSnapshot().epcs.length;
    const beforeSkus = repo.getSnapshot().skus.length;
    const beforeInv = repo.getSnapshot().inventoryRecords.length;

    const firstSeeded = ensureP8BatchFixturesSeeded(repo);
    assert.equal(firstSeeded, true);

    // Must not create product EPCs, fake SKUs, or inventory rows
    assert.equal(repo.getSnapshot().epcs.length, beforeEpcs);
    assert.equal(repo.getSnapshot().skus.length, beforeSkus);
    assert.equal(repo.getSnapshot().inventoryRecords.length, beforeInv);

    const batches = repo.getSnapshot().epcBatches.filter(isEpcBatchDocument);
    assert.equal(batches.length, 4);

    // Transition BATCH-001 to RECONCILING
    const started = startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(started.success, true);

    // Calling seeder again must be a no-op and never reset progress
    const secondSeeded = ensureP8BatchFixturesSeeded(repo);
    assert.equal(secondSeeded, false);

    // Simulated reload from durable storage preserves RECONCILING state
    const reloadedRepo = new MockDomainRepository({ storage });
    const reloadedSeed = ensureP8BatchFixturesSeeded(reloadedRepo);
    assert.equal(reloadedSeed, false);
    assert.equal(getBatch(reloadedRepo, 'BATCH-001').status, EpcBatchStatus.RECONCILING);
  }
);

runTest(
  'P8_SEED_AND_LIST',
  'P8-T02_WAREHOUSE_SCOPING_SEARCH_AND_RECEIVED_DATE_FILTERS',
  () => {
    const { repo } = createSeededP8Repo();
    const batches = repo.getSnapshot().epcBatches.filter(isEpcBatchDocument);

    const whA = filterEpcBatches(batches, 'WH-A', DEFAULT_BATCH_LIST_FILTERS);
    const whB = filterEpcBatches(batches, 'WH-B', DEFAULT_BATCH_LIST_FILTERS);
    assert.equal(whA.length, 3);
    assert.equal(whB.length, 1);
    assert.equal(whB[0].id, 'BATCH-004');

    // Vietnamese diacritic-insensitive search on batch code and supplier code
    const byCode = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      searchQuery: 'lo 002',
    });
    assert.equal(byCode.length, 1);
    assert.equal(byCode[0].id, 'BATCH-002');

    const bySupplier = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      searchQuery: 'ncc-z',
    });
    assert.equal(bySupplier.length, 1);
    assert.equal(bySupplier[0].id, 'BATCH-003');

    // Date filter strictly uses receivedDate and excludes null receivedDate (BATCH-003) unless opted in
    const rangeOnly = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      receivedDateFrom: '2026-04-26',
      receivedDateTo: '2026-04-28',
      includeUnknownReceivedDate: false,
    });
    assert.deepEqual(
      rangeOnly.map((b) => b.id).sort(),
      ['BATCH-001', 'BATCH-002']
    );

    const rangePlusUnknown = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      receivedDateFrom: '2026-04-26',
      receivedDateTo: '2026-04-28',
      includeUnknownReceivedDate: true,
    });
    assert.deepEqual(
      rangePlusUnknown.map((b) => b.id).sort(),
      ['BATCH-001', 'BATCH-002', 'BATCH-003']
    );

    // Invalid date range caught cleanly
    const badRange = validateBatchDateFilterRange('2026-04-30', '2026-04-25');
    assert.equal(badRange.valid, false);
  }
);

// ============================================================================
// 2. OPENING TRANSITION & TAG ELIGIBILITY MATRIX
// ============================================================================
runTest(
  'P8_TRANSITION_AND_ELIGIBILITY',
  'P8-T03_OPENING_TRANSITION_SENT_TO_RECONCILING_AND_PERSISTENCE_ROLLBACK',
  () => {
    const { repo, storage } = createSeededP8Repo();

    // Wrong warehouse rejected
    const wrongWh = startBatchReconciliation(repo, {
      batchId: 'BATCH-004',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(wrongWh.success, false);
    assert.equal(wrongWh.errorCode, 'INVALID_WAREHOUSE');

    // Persistence failure rolls back in-memory state cleanly
    storage.failNextWrite = true;
    const failedPersist = startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(failedPersist.success, false);
    assert.equal(failedPersist.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(getBatch(repo, 'BATCH-001').status, EpcBatchStatus.SENT_TO_SUPPLIER);

    // Retry succeeds cleanly and is idempotent
    const ok = startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(ok.success, true);
    assert.equal(ok.batch?.status, EpcBatchStatus.RECONCILING);
    assert.ok(ok.batch?.reconciliationStartedAt);

    const idempotent = startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(idempotent.success, true);
    assert.equal(idempotent.alreadyReconciling, true);
  }
);

runTest(
  'P8_TRANSITION_AND_ELIGIBILITY',
  'P8-T04_TAG_ELIGIBILITY_MATRIX_AND_PRECEDENCE',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    // Prepare a DISPOSED product EPC to prove P8 never reactivates disposed product EPCs
    const snapBefore = repo.getSnapshot();
    const activeProductEpc = snapBefore.epcs.find((e) => e.lifecycleState === 'ACTIVE')!;
    const disposedProductCode = 'EPC-PROD-DISPOSED-CHECK';
    const addDisposed = repo.commitDomainUpdateWithResult((working) => {
      working.epcs.push({
        id: 'EPC-ID-DISPOSED-CHECK',
        epcCode: disposedProductCode,
        skuId: activeProductEpc.skuId,
        warehouseId: activeProductEpc.warehouseId,
        locationId: activeProductEpc.locationId,
        lifecycleState: 'DISPOSED',
      });
      return working;
    });
    assert.equal(addDisposed.committed, true);

    const snap = repo.getSnapshot();
    const batch1 = getBatch(repo, 'BATCH-001');

    // CASE A: CREATED -> VALID_CREATED
    const caseA = evaluateSingleBatchTag(snap, batch1, 'EPC-B01-0001');
    assert.equal(caseA.isValid, true);
    assert.equal(caseA.validationOutcome, P8TagValidationOutcome.VALID_CREATED);

    // CASE B: CANCELLED_BY_BATCH -> VALID_BATCH_CANCELLED_RECOVERY
    const caseB = evaluateSingleBatchTag(snap, batch1, 'EPC-B01-0010');
    assert.equal(caseB.isValid, true);
    assert.equal(
      caseB.validationOutcome,
      P8TagValidationOutcome.VALID_BATCH_CANCELLED_RECOVERY
    );

    // CASE C: LOST -> VALID_LOST_TAG_RECOVERY
    const caseC = evaluateSingleBatchTag(snap, batch1, 'EPC-B01-0011');
    assert.equal(caseC.isValid, true);
    assert.equal(
      caseC.validationOutcome,
      P8TagValidationOutcome.VALID_LOST_TAG_RECOVERY
    );

    // CASE D: CANCELLED_OPERATIONAL -> strictly INVALID ("Hủy tác nghiệp")
    const caseD = evaluateSingleBatchTag(snap, batch1, 'EPC-B01-0012');
    assert.equal(caseD.isValid, false);
    assert.equal(
      caseD.validationOutcome,
      P8TagValidationOutcome.INVALID_OPERATIONAL_CANCELLED
    );
    assert.equal(caseD.reason, 'Hủy tác nghiệp');

    // CASE E: Same-WH unconfirmed other batch -> INVALID_OTHER_BATCH ("Khác lô")
    const caseE = evaluateSingleBatchTag(snap, batch1, 'EPC-B02-0001');
    assert.equal(caseE.isValid, false);
    assert.equal(
      caseE.validationOutcome,
      P8TagValidationOutcome.INVALID_OTHER_BATCH
    );
    assert.equal(caseE.reason, 'Khác lô');

    // CASE F: Cross-warehouse other batch -> INVALID_EXISTING_OTHER_BATCH
    const caseF = evaluateSingleBatchTag(snap, batch1, 'EPC-B04-0001');
    assert.equal(caseF.isValid, false);
    assert.equal(
      caseF.validationOutcome,
      P8TagValidationOutcome.INVALID_EXISTING_OTHER_BATCH
    );

    // CASE I: Unknown EPC
    const caseI = evaluateSingleBatchTag(snap, batch1, 'EPC-UNKNOWN-9999');
    assert.equal(caseI.isValid, false);
    assert.equal(
      caseI.validationOutcome,
      P8TagValidationOutcome.INVALID_UNKNOWN_EPC
    );

    // CASE J: Product EPC DISPOSED -> INVALID_DISPOSED & Active product EPC -> INVALID_PRODUCT_EPC_CONFLICT
    const caseDisposed = evaluateSingleBatchTag(snap, batch1, disposedProductCode);
    assert.equal(caseDisposed.isValid, false);
    assert.equal(
      caseDisposed.validationOutcome,
      P8TagValidationOutcome.INVALID_DISPOSED
    );

    const caseProdActive = evaluateSingleBatchTag(
      snap,
      batch1,
      activeProductEpc.epcCode
    );
    assert.equal(caseProdActive.isValid, false);
    assert.equal(
      caseProdActive.validationOutcome,
      P8TagValidationOutcome.INVALID_PRODUCT_EPC_CONFLICT
    );
  }
);

runTest(
  'P8_TRANSITION_AND_ELIGIBILITY',
  'P8-T05_RAW_RFID_COALESCING_VS_EXPLICIT_LOGICAL_DUPLICATE_AND_QR',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const snap = repo.getSnapshot();
    const batch1 = getBatch(repo, 'BATCH-001');
    const now = new Date().toISOString();

    // Routine repeated RFID hardware reads coalesce silently (0 errors, 1 valid)
    const rfidCoalesced = evaluateBatchScanSession(
      snap,
      batch1,
      'SES-RFID-COALESCE',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E3', rawValue: 'EPC-B01-0001', capturedAt: now },
      ]
    );
    assert.equal(rfidCoalesced.validCandidates.length, 1);
    assert.equal(rfidCoalesced.invalidObservations.length, 0);
    assert.equal(rfidCoalesced.coalescedRawDuplicateCount, 2);

    // Explicit logical duplicate in RFID -> 1 valid preserved + 1 Trùng phiên error
    const rfidExplicitDup = evaluateBatchScanSession(
      snap,
      batch1,
      'SES-RFID-DUP',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        {
          eventId: 'E2',
          rawValue: 'EPC-B01-0001',
          capturedAt: now,
          explicitLogicalDuplicate: true,
        },
      ]
    );
    assert.equal(rfidExplicitDup.validCandidates.length, 1);
    assert.equal(rfidExplicitDup.invalidObservations.length, 1);
    assert.equal(rfidExplicitDup.invalidObservations[0].reason, 'Trùng phiên');

    // Repeated deliberate QR scan -> 1 valid preserved + 1 Trùng phiên error
    const qrDup = evaluateBatchScanSession(
      snap,
      batch1,
      'SES-QR-DUP',
      BatchScanMethod.QR,
      [
        { eventId: 'Q1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'Q2', rawValue: 'EPC-B01-0001', capturedAt: now },
      ]
    );
    assert.equal(qrDup.validCandidates.length, 1);
    assert.equal(qrDup.invalidObservations.length, 1);
    assert.equal(qrDup.invalidObservations[0].reason, 'Trùng phiên');
  }
);

// ============================================================================
// 3. RECORDING, COUNTERS, ERROR RESOLUTION & MULTI-SESSION ACCUMULATION
// ============================================================================
runTest(
  'P8_RECORDING_AND_COUNTERS',
  'P8-T06_DUAL_RECORDING_AND_COUNTER_INVARIANTS_DEMO02_DEMO09',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    const snap = repo.getSnapshot();
    const batch1 = getBatch(repo, 'BATCH-001');
    const scenarios = buildP8ScanScenarios(snap, batch1);
    const mixed = scenarios.find((s) => s.id === 'P8_DEFAULT_MIXED')!;
    assert.equal(mixed.available, true);

    const now = new Date().toISOString();
    const evaluated = evaluateBatchScanSession(
      snap,
      batch1,
      'SES-MIXED-01',
      BatchScanMethod.RFID,
      mixed.events.map((e, i) => ({
        eventId: `EVT-${i + 1}`,
        rawValue: e.rawValue,
        capturedAt: now,
        explicitLogicalDuplicate: e.explicitLogicalDuplicate,
      }))
    );

    assert.equal(evaluated.validCandidates.length, 5);
    assert.equal(evaluated.invalidObservations.length, 4);

    const recRes = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-MIXED-01',
      recordingRequestId: 'REQ-MIXED-01',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: evaluated.sessionSignature,
    });
    assert.equal(recRes.success, true);
    assert.equal(recRes.recordedValidCount, 5);
    assert.equal(recRes.recordedInvalidCount, 4);

    // Verify exact counters: Expected=12, Confirmed=5, Unscanned=7 (invalid never reduces Chưa quét!), Invalid=4
    const updated = getBatch(repo, 'BATCH-001');
    const counters = calculateBatchPersistedCounters(updated);
    assert.equal(counters.expectedCount, 12);
    assert.equal(counters.confirmedCount, 5);
    assert.equal(counters.unscannedCount, 7);
    assert.equal(counters.unresolvedInvalidCount, 4);

    // Verify frozen previous receipt states preserved for CREATED, CANCELLED_BY_BATCH, and LOST
    const prevStates = new Set(
      updated.recordedValidResults.map((r) => r.previousReceiptState)
    );
    assert.ok(prevStates.has(BatchTagReceiptState.CREATED));
    assert.ok(prevStates.has(BatchTagReceiptState.CANCELLED_BY_BATCH));
    assert.ok(prevStates.has(BatchTagReceiptState.LOST));

    // Idempotent duplicate recordingRequestId produces zero double-counting
    const duplicateCommit = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-MIXED-01',
      recordingRequestId: 'REQ-MIXED-01',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
    });
    assert.equal(duplicateCommit.success, true);
    assert.equal(duplicateCommit.alreadyRecorded, true);
    assert.equal(calculateBatchPersistedCounters(getBatch(repo, 'BATCH-001')).confirmedCount, 5);
    assert.equal(
      calculateBatchPersistedCounters(getBatch(repo, 'BATCH-001')).unresolvedInvalidCount,
      4
    );
  }
);

runTest(
  'P8_RECORDING_AND_COUNTERS',
  'P8-T07_RECORDING_PERSISTENCE_FAILURE_AND_DRIFT_ROLLBACK_DEMO17',
  () => {
    const { repo, storage } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    const snap = repo.getSnapshot();
    const batch1 = getBatch(repo, 'BATCH-001');
    const now = new Date().toISOString();
    const evaluated = evaluateBatchScanSession(
      snap,
      batch1,
      'SES-FAIL-01',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now }]
    );

    // 1. Storage write failure leaves in-memory state untouched
    const snapBeforeFail = repo.getSnapshot();
    storage.failNextWrite = true;
    const failed = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-FAIL-01',
      recordingRequestId: 'REQ-FAIL-01',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: evaluated.sessionSignature,
    });
    assert.equal(failed.success, false);
    assert.equal(failed.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(failed.persistenceOutcome, PersistenceOutcome.PERSISTENCE_FAILED);
    assert.deepEqual(repo.getSnapshot(), snapBeforeFail);

    // 2. Stale session signature rejected cleanly
    const drifted = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-FAIL-01',
      recordingRequestId: 'REQ-FAIL-02',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: 'STALE-SIGNATURE-MISMATCH',
    });
    assert.equal(drifted.success, false);
    assert.equal(drifted.errorCode, 'SESSION_STATE_DRIFT');
    assert.deepEqual(repo.getSnapshot(), snapBeforeFail);
  }
);

runTest(
  'P8_RECORDING_AND_COUNTERS',
  'P8-T08_INVALID_ERROR_RESOLUTION_PRESERVES_VALID_AND_MASTER_DEMO08_DEMO12',
  () => {
    const { repo, storage } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    const now = new Date().toISOString();
    const evaluated = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-ERR-01',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        {
          eventId: 'E2',
          rawValue: 'EPC-B01-0001',
          capturedAt: now,
          explicitLogicalDuplicate: true,
        },
        { eventId: 'E3', rawValue: 'EPC-B01-0012', capturedAt: now }, // CANCELLED_OPERATIONAL
        { eventId: 'E4', rawValue: 'EPC-B02-0001', capturedAt: now }, // Other batch
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-ERR-01',
      recordingRequestId: 'REQ-ERR-01',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: evaluated.sessionSignature,
    });

    const beforeErrors = getBatch(repo, 'BATCH-001').recordedInvalidResults;
    assert.equal(beforeErrors.length, 3);

    // Persistence failure on delete must not resolve error in memory
    storage.failNextWrite = true;
    const failedDel = resolveBatchInvalidObservation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      observationId: beforeErrors[0].observationId,
    });
    assert.equal(failedDel.success, false);
    assert.equal(failedDel.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(
      calculateBatchPersistedCounters(getBatch(repo, 'BATCH-001')).unresolvedInvalidCount,
      3
    );

    // Resolve all 3 errors one by one
    for (const obs of beforeErrors) {
      const res = resolveBatchInvalidObservation(repo, {
        batchId: 'BATCH-001',
        activeWarehouseId: 'WH-A',
        observationId: obs.observationId,
      });
      assert.equal(res.success, true);
    }

    const after = getBatch(repo, 'BATCH-001');
    const counters = calculateBatchPersistedCounters(after);
    assert.equal(counters.unresolvedInvalidCount, 0);
    // Valid EPC-B01-0001 preserved even after deleting its duplicate-session error!
    assert.equal(counters.confirmedCount, 1);
    assert.equal(counters.unscannedCount, 11);
    assert.equal(after.expectedEpcMemberships.length, 12);
    // Operational cancelled tag remains CANCELLED_OPERATIONAL untouched
    const opTag = after.expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0012'
    )!;
    assert.equal(opTag.receiptState, BatchTagReceiptState.CANCELLED_OPERATIONAL);
  }
);

runTest(
  'P8_RECORDING_AND_COUNTERS',
  'P8-T09_MULTI_SESSION_RFID_AND_QR_SUPPLEMENTARY_SCANS_DEMO10_DEMO11',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();

    // Session 1 (RFID): 2 valid EPCs
    const ses1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-1',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-B01-0002', capturedAt: now },
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-1',
      recordingRequestId: 'REQ-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses1.validCandidates,
      invalidObservations: ses1.invalidObservations,
      reviewedSessionSignature: ses1.sessionSignature,
    });

    // Session 2 (QR): 1 new valid EPC + 1 previously confirmed EPC (ALREADY_CONFIRMED)
    const ses2 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-2',
      BatchScanMethod.QR,
      [
        { eventId: 'Q1', rawValue: 'EPC-B01-0003', capturedAt: now },
        { eventId: 'Q2', rawValue: 'EPC-B01-0001', capturedAt: now },
      ]
    );
    assert.equal(ses2.validCandidates.length, 1);
    assert.equal(ses2.invalidObservations.length, 1);
    assert.equal(
      ses2.invalidObservations[0].validationOutcome,
      P8TagValidationOutcome.ALREADY_CONFIRMED
    );

    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-2',
      recordingRequestId: 'REQ-2',
      scanMethod: BatchScanMethod.QR,
      validCandidates: ses2.validCandidates,
      invalidObservations: ses2.invalidObservations,
      reviewedSessionSignature: ses2.sessionSignature,
    });

    const batchAfter = getBatch(repo, 'BATCH-001');
    const counters = calculateBatchPersistedCounters(batchAfter);
    assert.equal(counters.confirmedCount, 3);
    assert.equal(counters.unscannedCount, 9);
    assert.equal(counters.unresolvedInvalidCount, 1);
    assert.equal(batchAfter.recordedSessionEvidence.length, 2);
    assert.equal(batchAfter.recordedSessionEvidence[1].scanMethod, BatchScanMethod.QR);
  }
);

// ============================================================================
// 4. COMPLETION ELIGIBILITY, PARTIAL/FULL CANCELLATION & RECOVERY
// ============================================================================
runTest(
  'P8_COMPLETION',
  'P8-T10_COMPLETION_ELIGIBILITY_GUARDS_ZERO_CONFIRMED_AND_UNRESOLVED_ERRORS',
  () => {
    const { repo } = createSeededP8Repo();

    // SENT_TO_SUPPLIER cannot complete
    const sentCheck = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(sentCheck.allowed, false);

    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    // 0 confirmed -> blocked
    const zeroCheck = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(zeroCheck.allowed, false);

    // Record 1 valid + 1 invalid -> still blocked by unresolved invalid
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-G1',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-UNKNOWN-9999', capturedAt: now },
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-G1',
      recordingRequestId: 'REQ-G1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: ses.invalidObservations,
      reviewedSessionSignature: ses.sessionSignature,
    });

    const errBlocked = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(errBlocked.allowed, false);

    // Direct complete call also blocked
    const directBlocked = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: errBlocked.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(directBlocked.success, false);
    assert.equal(directBlocked.errorCode, 'NOT_ELIGIBLE');

    // Resolve error -> completion becomes allowed
    const errId = getBatch(repo, 'BATCH-001').recordedInvalidResults[0].observationId;
    resolveBatchInvalidObservation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      observationId: errId,
    });

    const allowedCheck = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(allowedCheck.allowed, true);
  }
);

runTest(
  'P8_COMPLETION',
  'P8-T11_PARTIAL_COMPLETION_CREATED_ONLY_CANCELLATION_AND_PRESERVATION_DEMO13',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    // Confirm 3 CREATED tags out of 12 expected:
    // Remaining unconfirmed = 6 CREATED + 1 CANCELLED_BY_BATCH (0010) + 1 LOST (0011) + 1 CANCELLED_OPERATIONAL (0012)
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-PARTIAL',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-B01-0002', capturedAt: now },
        { eventId: 'E3', rawValue: 'EPC-B01-0003', capturedAt: now },
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-PARTIAL',
      recordingRequestId: 'REQ-PARTIAL',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const eligibility = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(eligibility.allowed, true);
    assert.equal(eligibility.cancellationPlan?.requiresPartialConfirmation, true);
    assert.equal(eligibility.cancellationPlan?.unreceivedCount, 9);
    // Strictly 6 CREATED tags are cancellable (NOT 9!)
    assert.equal(eligibility.cancellationPlan?.newlyCancellableCount, 6);

    // Direct call without partialCompletionConfirmed: true MUST be rejected
    const bypassAttempt = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligibility.completionPlanSignature,
      partialCompletionConfirmed: false,
    });
    assert.equal(bypassAttempt.success, false);
    assert.equal(bypassAttempt.errorCode, 'PARTIAL_CONFIRMATION_REQUIRED');

    // Confirmed partial completion succeeds atomically
    const completed = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligibility.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(completed.success, true);
    assert.equal(completed.batch?.status, EpcBatchStatus.COMPLETED);
    assert.equal(completed.completionRecord?.completionKind, 'PARTIAL');
    assert.equal(completed.completionRecord?.finalConfirmedCount, 3);
    assert.equal(completed.completionRecord?.finalUnreceivedCount, 9);
    assert.equal(completed.completionRecord?.finalNewlyCancelledCount, 6);
    assert.equal(completed.completionRecord?.newlyCancelledTagIds.length, 6);
    assert.equal(
      completed.completionRecord?.preservedNonCancelledUnreceived.length,
      3
    );

    // Verify per-tag state preservation
    const finalBatch = getBatch(repo, 'BATCH-001');
    const tag04 = finalBatch.expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0004'
    )!;
    assert.equal(tag04.receiptState, BatchTagReceiptState.CANCELLED_BY_BATCH);
    assert.equal(
      tag04.cancelledByCompletionId,
      completed.completionRecord?.completionId
    );

    const tag10 = finalBatch.expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0010'
    )!;
    assert.equal(tag10.receiptState, BatchTagReceiptState.CANCELLED_BY_BATCH);
    assert.equal(tag10.cancelledByCompletionId, null); // Previously cancelled, NOT newly cancelled!

    const tag11 = finalBatch.expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0011'
    )!;
    assert.equal(tag11.receiptState, BatchTagReceiptState.LOST); // Preserved!

    const tag12 = finalBatch.expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0012'
    )!;
    assert.equal(tag12.receiptState, BatchTagReceiptState.CANCELLED_OPERATIONAL); // Preserved!
  }
);

runTest(
  'P8_COMPLETION',
  'P8-T12_FULL_COMPLETION_ZERO_CANCELLATIONS_DEMO14',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    const batch2 = getBatch(repo, 'BATCH-002');
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      batch2,
      'SES-FULL',
      BatchScanMethod.RFID,
      batch2.expectedEpcMemberships.map((m, i) => ({
        eventId: `F-${i + 1}`,
        rawValue: m.canonicalEpcCode,
        capturedAt: now,
      }))
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-FULL',
      recordingRequestId: 'REQ-FULL',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const elig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.cancellationPlan?.completionKind, 'FULL');
    assert.equal(elig.cancellationPlan?.requiresPartialConfirmation, false);
    assert.equal(elig.cancellationPlan?.newlyCancellableCount, 0);

    // Full completion does NOT require partialCompletionConfirmed
    const done = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: elig.completionPlanSignature,
    });
    assert.equal(done.success, true);
    assert.equal(done.completionRecord?.completionKind, 'FULL');
    assert.equal(done.completionRecord?.finalConfirmedCount, 6);
    assert.equal(done.completionRecord?.finalNewlyCancelledCount, 0);
  }
);

runTest(
  'P8_COMPLETION',
  'P8-T13_PARTIAL_COMPLETION_WITH_ZERO_CANCELLABLE_CREATED_TAGS',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });

    // Confirm all 11 eligible tags (9 CREATED + 1 CANCELLED_BY_BATCH + 1 LOST), leaving only CANCELLED_OPERATIONAL (0012)
    const batch1 = getBatch(repo, 'BATCH-001');
    const eligibleCodes = batch1.expectedEpcMemberships
      .filter((m) => m.receiptState !== BatchTagReceiptState.CANCELLED_OPERATIONAL)
      .map((m) => m.canonicalEpcCode);

    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      batch1,
      'SES-11',
      BatchScanMethod.RFID,
      eligibleCodes.map((c, i) => ({ eventId: `E-${i}`, rawValue: c, capturedAt: now }))
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-11',
      recordingRequestId: 'REQ-11',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const elig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.cancellationPlan?.unreceivedCount, 1);
    assert.equal(elig.cancellationPlan?.newlyCancellableCount, 0);
    assert.equal(elig.cancellationPlan?.requiresPartialConfirmation, true);

    const done = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: elig.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(done.success, true);
    assert.equal(done.completionRecord?.finalConfirmedCount, 11);
    assert.equal(done.completionRecord?.finalNewlyCancelledCount, 0);
    const opTag = getBatch(repo, 'BATCH-001').expectedEpcMemberships.find(
      (m) => m.canonicalEpcCode === 'EPC-B01-0012'
    )!;
    assert.equal(opTag.receiptState, BatchTagReceiptState.CANCELLED_OPERATIONAL);
  }
);

runTest(
  'P8_COMPLETION',
  'P8-T14_COMPLETION_FAILURE_SIMULATION_AND_PERSISTENCE_ROLLBACK_DEMO16',
  () => {
    const { repo, storage } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-F16',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-F16',
      recordingRequestId: 'REQ-F16',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const snapBefore = repo.getSnapshot();
    const eligF16 = evaluateBatchCompletionEligibility(
      snapBefore,
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(eligF16.allowed, true);

    // 1. Controlled simulated failure -> zero mutation
    const simFail = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligF16.completionPlanSignature,
      partialCompletionConfirmed: true,
      simulateFailure: true,
    });
    assert.equal(simFail.success, false);
    assert.equal(simFail.errorCode, 'SIMULATED_FAILURE');
    assert.equal(simFail.errorMessage, 'Lỗi mất kết nối dữ liệu');
    assert.deepEqual(repo.getSnapshot(), snapBefore);

    // 2. Durable storage write failure -> zero mutation in memory
    storage.failNextWrite = true;
    const persistFail = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligF16.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(persistFail.success, false);
    assert.equal(persistFail.errorCode, 'PERSISTENCE_FAILED');
    assert.deepEqual(repo.getSnapshot(), snapBefore);

    // 3. Subsequent retry succeeds cleanly
    const retryOk = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligF16.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(retryOk.success, true);
    assert.equal(retryOk.batch?.status, EpcBatchStatus.COMPLETED);
  }
);

runTest(
  'P8_COMPLETION',
  'P8-T15_STALE_COMPLETION_PLAN_GUARD_AND_IDEMPOTENT_COMPLETION_DEMO18',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    const now = new Date().toISOString();
    const ses1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-STALE-1',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-STALE-1',
      recordingRequestId: 'REQ-STALE-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses1.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses1.sessionSignature,
    });

    const staleSignature = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    ).completionPlanSignature!;

    // Another scan modifies batch membership state before completion commit
    const ses2 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-STALE-2',
      BatchScanMethod.RFID,
      [{ eventId: 'E2', rawValue: 'EPC-B02-0002', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-STALE-2',
      recordingRequestId: 'REQ-STALE-2',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses2.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses2.sessionSignature,
    });

    const staleReject = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: staleSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(staleReject.success, false);
    assert.equal(staleReject.errorCode, 'STALE_COMPLETION_PLAN');

    // Fresh signature succeeds
    const freshSig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    ).completionPlanSignature!;
    const ok = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: freshSig,
      partialCompletionConfirmed: true,
    });
    assert.equal(ok.success, true);

    const snapAfterComplete = repo.getSnapshot();
    const repeat = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
    });
    assert.equal(repeat.success, true);
    assert.equal(repeat.alreadyCompleted, true);
    assert.deepEqual(repo.getSnapshot(), snapAfterComplete);
  }
);

// ============================================================================
// 5. IMMUTABILITY, CROSS-MODULE NON-INTERFERENCE, P9 HANDOFF & ARCHITECTURE
// ============================================================================
runTest(
  'P8_POST_COMPLETION_AND_INTEGRITY',
  'P8-T16_COMPLETED_IMMUTABILITY_AND_READONLY_SEARCH_DEMO19',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-IMM',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-B02-0002', capturedAt: now },
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-IMM',
      recordingRequestId: 'REQ-IMM',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });
    const eligImm = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligImm.completionPlanSignature,
      partialCompletionConfirmed: true,
    });

    const completed = getBatch(repo, 'BATCH-002');
    assert.equal(completed.status, EpcBatchStatus.COMPLETED);

    // Completed batch strictly blocks re-entry / scan recording / error edits
    assert.equal(
      startBatchReconciliation(repo, {
        batchId: 'BATCH-002',
        activeWarehouseId: 'WH-A',
      }).success,
      false
    );
    assert.equal(
      recordBatchScanSession(repo, {
        batchId: 'BATCH-002',
        activeWarehouseId: 'WH-A',
        sessionId: 'SES-LATE',
        recordingRequestId: 'REQ-LATE',
        scanMethod: BatchScanMethod.RFID,
        validCandidates: [],
        invalidObservations: [],
        reviewedSessionSignature: 'POST-COMPLETION',
      }).success,
      false
    );
    assert.equal(
      resolveBatchInvalidObservation(repo, {
        batchId: 'BATCH-002',
        activeWarehouseId: 'WH-A',
        observationId: 'ANY',
      }).success,
      false
    );

    // Searchable frozen valid evidence never alters underlying count
    const evidence = completed.finalCompletionEvidence!.confirmedEvidence;
    assert.equal(evidence.length, 2);
    const filtered = filterCompletedValidEvidence(evidence, '0002');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].canonicalEpcCode, 'EPC-B02-0002');
    assert.equal(evidence.length, 2);
  }
);

runTest(
  'P8_POST_COMPLETION_AND_INTEGRITY',
  'P8-T17_CROSS_MODULE_PRODUCT_INVENTORY_AND_P1_P7_PRESERVATION_DEMO20',
  () => {
    const { repo } = createSeededP8Repo();
    const snapBefore = repo.getSnapshot();

    // Run full P8 lifecycle on BATCH-001 (including LOST & CANCELLED_BY_BATCH recovery)
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-ISO',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-B01-0010', capturedAt: now }, // CANCELLED_BY_BATCH
        { eventId: 'E3', rawValue: 'EPC-B01-0011', capturedAt: now }, // LOST
      ]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-ISO',
      recordingRequestId: 'REQ-ISO',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });
    const eligIso = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    const done = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligIso.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(done.success, true);

    const snapAfter = repo.getSnapshot();
    // P8 MUST NOT touch product EPCs, SKUs, InventoryRecords, or P1–P7 documents!
    assert.deepEqual(snapAfter.epcs, snapBefore.epcs);
    assert.deepEqual(snapAfter.skus, snapBefore.skus);
    assert.deepEqual(snapAfter.inventoryRecords, snapBefore.inventoryRecords);
    assert.deepEqual(snapAfter.transferDocuments, snapBefore.transferDocuments);
    assert.deepEqual(snapAfter.stocktakeDocuments, snapBefore.stocktakeDocuments);
    assert.deepEqual(snapAfter.disposalDocuments, snapBefore.disposalDocuments);
  }
);

runTest(
  'P8_POST_COMPLETION_AND_INTEGRITY',
  'P8-T18_P9_HANDOFF_CONTRACT_AND_NO_PREMATURE_P9_REOPEN_DEMO21',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-P9',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P9',
      recordingRequestId: 'REQ-P9',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const eligP9 = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    const completed = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligP9.completionPlanSignature,
      partialCompletionConfirmed: true,
    });
    assert.equal(completed.success, true);

    const handoff = completed.batch?.finalCompletionEvidence;
    assert.ok(handoff);
    assert.equal(completed.batch?.completionHistory.length, 1);
    assert.equal(handoff.completionId, 'CMP-BATCH-001-1');
    assert.equal(handoff.expectedCount, 12);
    assert.equal(handoff.finalConfirmedCount, 1);
    assert.equal(handoff.finalUnreceivedCount, 11);
    assert.equal(handoff.finalNewlyCancelledCount, 8);
    assert.equal(handoff.newlyCancelledEpcCodes.length, 8);
    assert.equal(handoff.preservedNonCancelledUnreceived.length, 3);
    assert.ok(handoff.completedAt);
    assert.ok(handoff.completedById);

    // P9 is now IMPLEMENTED in Phase 05C and consumes this exact handoff contract
    assert.equal(
      MODULE_REGISTRY.P9.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
  }
);

runTest(
  'P8_ARCHITECTURE',
  'P8-T19_NAVIGATION_GUARD_AND_SCAN_SESSION_CLEANUP',
  () => {
    const blockedRfid = evaluateBatchNavigationGuard({
      fromPath: P8_ROUTE_PATHS.RFID_SCANNER,
      toPath: P8_ROUTE_PATHS.DETAIL,
      hasPendingScanAttempt: true,
    });
    assert.equal(blockedRfid.blocked, true);
    assert.equal(blockedRfid.reason, 'P8_PENDING_SCAN_ATTEMPT');

    const blockedQr = evaluateBatchNavigationGuard({
      fromPath: P8_ROUTE_PATHS.QR_SCANNER,
      toPath: P8_ROUTE_PATHS.DETAIL,
      hasPendingScanAttempt: true,
    });
    assert.equal(blockedQr.blocked, true);
    assert.equal(blockedQr.reason, 'P8_PENDING_SCAN_ATTEMPT');

    const allowedClean = evaluateBatchNavigationGuard({
      fromPath: P8_ROUTE_PATHS.RFID_SCANNER,
      toPath: P8_ROUTE_PATHS.DETAIL,
      hasPendingScanAttempt: false,
    });
    assert.equal(allowedClean.blocked, false);

    const allowedDetail = evaluateBatchNavigationGuard({
      fromPath: P8_ROUTE_PATHS.DETAIL,
      toPath: P8_ROUTE_PATHS.LIST,
      hasPendingScanAttempt: true,
    });
    assert.equal(allowedDetail.blocked, false);
  }
);

runTest(
  'P8_ARCHITECTURE',
  'P8-T20_ROUTES_REGISTRY_TRACEABILITY_AND_PHASE_05B_BASELINE',
  () => {
    registerP8Routes();
    const p8Extended = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P8'
    );
    assert.equal(p8Extended.length, 3);

    assert.equal(ROUTE_REGISTRY['/epc-batches'].routeId, P8_ROUTE_IDS.LIST);
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P8_ROUTE_PATHS.DETAIL).routeId,
      P8_ROUTE_IDS.DETAIL
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P8_ROUTE_PATHS.RFID_SCANNER)
        .routeId,
      P8_ROUTE_IDS.RFID_SCANNER
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P8_ROUTE_PATHS.QR_SCANNER)
        .routeId,
      P8_ROUTE_IDS.QR_SCANNER
    );

    // MODULE_REGISTRY & Main Menu & PHASE_05B_BASELINE
    assert.equal(
      MODULE_REGISTRY.P8.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(MODULE_REGISTRY.P8.sourceNodeIds.length, 26);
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

    const p8Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_EPC_BATCH');
    assert.equal(
      p8Menu?.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(p8Menu?.entryRoute, '/epc-batches');

    // Historical PHASE_05B_BASELINE passes against historical snapshot where P9 & P10 were PENDING_MODULE
    const phase05BSnapshot = {
      ...MODULE_REGISTRY,
      P9: {
        ...MODULE_REGISTRY.P9,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
      P10: {
        ...MODULE_REGISTRY.P10,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
    };
    const baseline05BCheck = verifyFoundationInvariants(
      PHASE_05B_BASELINE,
      phase05BSnapshot
    );
    assert.equal(
      baseline05BCheck.allPassed,
      true,
      `PHASE_05B_BASELINE failed: ${JSON.stringify(
        baseline05BCheck.results.filter((r) => !r.passed)
      )}`
    );

    // Historical PHASE_05C_BASELINE passes against historical snapshot where P10 was PENDING_MODULE
    const phase05CSnapshot = {
      ...MODULE_REGISTRY,
      P10: {
        ...MODULE_REGISTRY.P10,
        implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
      },
    };
    const baseline05CCheck = verifyFoundationInvariants(
      PHASE_05C_BASELINE,
      phase05CSnapshot
    );
    assert.equal(
      baseline05CCheck.allPassed,
      true,
      `PHASE_05C_BASELINE failed: ${JSON.stringify(
        baseline05CCheck.results.filter((r) => !r.passed)
      )}`
    );

    // Live PHASE_06_BASELINE passes against live MODULE_REGISTRY
    const baseline06Check = verifyFoundationInvariants(PHASE_06_BASELINE);
    assert.equal(
      baseline06Check.allPassed,
      true,
      `PHASE_06_BASELINE failed: ${JSON.stringify(
        baseline06Check.results.filter((r) => !r.passed)
      )}`
    );

    // Traceability completeness: REMASTERED P8 (NO 29/04 override), 26 nodes, 35 decisions, 22 unresolved rules
    assert.equal(P8_FIGMA_SOURCE_META.sourceAuthority, 'P8 REMASTERED');
    assert.equal(P8_FIGMA_SOURCE_META.hasUpdate2904Override, false);
    assert.equal(P8_FIGMA_SOURCE_META.frameCount, 26);
    assert.equal(P8_SOURCE_NODE_REGISTRY.length, 26);
    assert.equal(P8_SOURCE_COVERAGE_MATRIX.length, 26);
    assert.equal(P8_PROTOTYPE_DECISIONS.length, 35);
    assert.equal(P8_UNRESOLVED_PRODUCTION_RULES.length, 22);
    assert.ok(P8_BUSINESS_RULE_REGISTER.length >= 8);
  }
);

// ============================================================================
// 6. PHASE 05B R1.1 — P8-F01 & P8-F02 BUSINESS INTEGRITY REMEDIATION TESTS
// ============================================================================

runTest(
  'P8_R11_CONFIRMATION_INTEGRITY',
  'P8-R11-T01_PARTIAL_AND_FULL_COMPLETION_REQUIRE_VALID_SIGNATURE_AC01',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();

    // Partial: confirm 1 of 6 EPCs
    const ses1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-R11-01',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    const rec1 = recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-01',
      recordingRequestId: 'REQ-R11-01',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses1.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses1.sessionSignature,
    });
    assert.equal(rec1.success, true);

    const snapBeforePartial = repo.getSnapshot();

    // Missing reviewedCompletionSignature MUST reject even with partialCompletionConfirmed: true
    const partialNoSig = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
    });
    assert.equal(partialNoSig.success, false);
    assert.equal(partialNoSig.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');
    assert.deepEqual(repo.getSnapshot(), snapBeforePartial);

    // Blank whitespace signature MUST also reject with zero mutation
    const partialBlankSig = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
      reviewedCompletionSignature: '   ',
    });
    assert.equal(partialBlankSig.success, false);
    assert.equal(partialBlankSig.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');
    assert.deepEqual(repo.getSnapshot(), snapBeforePartial);

    // Confirm remaining 5 EPCs so batch becomes FULL completion (6/6)
    const remaining = getBatch(repo, 'BATCH-002').expectedEpcMemberships
      .filter((m) => m.receiptState === BatchTagReceiptState.CREATED)
      .map((m) => m.canonicalEpcCode);
    const ses2 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-R11-02',
      BatchScanMethod.RFID,
      remaining.map((c, i) => ({ eventId: `R-${i}`, rawValue: c, capturedAt: now }))
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-02',
      recordingRequestId: 'REQ-R11-02',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses2.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses2.sessionSignature,
    });

    const snapBeforeFull = repo.getSnapshot();

    // Full completion WITHOUT reviewedCompletionSignature MUST reject cleanly
    const fullNoSig = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
    });
    assert.equal(fullNoSig.success, false);
    assert.equal(fullNoSig.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');
    assert.deepEqual(repo.getSnapshot(), snapBeforeFull);

    // Full completion WITH valid reviewedCompletionSignature succeeds without partialCompletionConfirmed
    const fullElig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(fullElig.allowed, true);
    assert.equal(fullElig.cancellationPlan?.requiresPartialConfirmation, false);
    const fullOk = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: fullElig.completionPlanSignature,
    });
    assert.equal(fullOk.success, true);
    assert.equal(fullOk.completionRecord?.completionKind, 'FULL');
  }
);

runTest(
  'P8_R11_CONFIRMATION_INTEGRITY',
  'P8-R11-T02_EXACT_LOO_002_STALE_PLAN_REJECTION_AND_FRESH_COMPLETION_AC02_AC03',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();

    // Confirmed = 1 -> Cancellation plan = 5 EPCs
    const ses1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-R11-L2-1',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-L2-1',
      recordingRequestId: 'REQ-R11-L2-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses1.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses1.sessionSignature,
    });

    const stalePlanCheck = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(stalePlanCheck.cancellationPlan?.confirmedCount, 1);
    assert.equal(stalePlanCheck.cancellationPlan?.newlyCancellableCount, 5);

    // Supplementary session confirms another EPC -> Confirmed = 2, Cancellation plan = 4 EPCs
    const ses2 = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-R11-L2-2',
      BatchScanMethod.QR,
      [{ eventId: 'E2', rawValue: 'EPC-B02-0002', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-L2-2',
      recordingRequestId: 'REQ-R11-L2-2',
      scanMethod: BatchScanMethod.QR,
      validCandidates: ses2.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses2.sessionSignature,
    });

    const snapBeforeStaleAttempt = repo.getSnapshot();

    // Calling with stale signature (plan for 5) MUST reject with zero mutation
    const staleAttempt = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
      reviewedCompletionSignature: stalePlanCheck.completionPlanSignature,
    });
    assert.equal(staleAttempt.success, false);
    assert.equal(staleAttempt.errorCode, 'STALE_COMPLETION_PLAN');
    assert.deepEqual(repo.getSnapshot(), snapBeforeStaleAttempt);

    // Fresh signature (plan for 4) succeeds with exact reviewed plan
    const freshCheck = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(freshCheck.cancellationPlan?.confirmedCount, 2);
    assert.equal(freshCheck.cancellationPlan?.newlyCancellableCount, 4);

    const freshOk = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
      reviewedCompletionSignature: freshCheck.completionPlanSignature,
    });
    assert.equal(freshOk.success, true);
    assert.equal(freshOk.completionRecord?.finalConfirmedCount, 2);
    assert.equal(freshOk.completionRecord?.finalNewlyCancelledCount, 4);
  }
);

runTest(
  'P8_R11_CONFIRMATION_INTEGRITY',
  'P8-R11-T03_RECORD_SESSION_REQUIRES_SIGNATURE_AND_REVALIDATES_OUTCOMES_AC04_AC05',
  () => {
    const { repo } = createSeededP8Repo();
    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const now = new Date().toISOString();

    const evaluated = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'SES-R11-REC-1',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-UNKNOWN-9999', capturedAt: now },
      ]
    );
    const snapInitial = repo.getSnapshot();

    // 1. Missing reviewedSessionSignature on new recording MUST fail cleanly with zero mutation
    const missingSig = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-REC-1',
      recordingRequestId: 'REQ-R11-MISSING-SIG',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
    });
    assert.equal(missingSig.success, false);
    assert.equal(missingSig.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');
    assert.deepEqual(repo.getSnapshot(), snapInitial);

    // 2. Method mismatch / sessionId drift MUST fail cleanly with SESSION_STATE_DRIFT
    const wrongMethod = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-REC-1',
      recordingRequestId: 'REQ-R11-WRONG-METHOD',
      scanMethod: BatchScanMethod.QR,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: evaluated.sessionSignature,
    });
    assert.equal(wrongMethod.success, false);
    assert.equal(wrongMethod.errorCode, 'SESSION_STATE_DRIFT');
    assert.deepEqual(repo.getSnapshot(), snapInitial);

    // 3. If an invalid observation's live outcome changes (e.g. EPC-UNKNOWN-9999 enters another batch), signature detects drift!
    const { repo: repoDrift } = createSeededP8Repo();
    startBatchReconciliation(repoDrift, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    const driftSession = evaluateBatchScanSession(
      repoDrift.getSnapshot(),
      getBatch(repoDrift, 'BATCH-001'),
      'SES-DRIFT-OBS',
      BatchScanMethod.RFID,
      [
        { eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now },
        { eventId: 'E2', rawValue: 'EPC-SHARED-DRIFT', capturedAt: now },
      ]
    );
    // Add EPC-SHARED-DRIFT to BATCH-002 before committing BATCH-001's reviewed session
    repoDrift.commitDomainUpdateWithResult((working) => {
      const b2 = working.epcBatches.find((b) => b.id === 'BATCH-002') as EpcBatchDocument;
      b2.expectedEpcMemberships.push({
        tagId: 'TAG-DRIFT-B2',
        canonicalEpcCode: 'EPC-SHARED-DRIFT',
        batchId: 'BATCH-002',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });
    const driftInvalidRes = recordBatchScanSession(repoDrift, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DRIFT-OBS',
      recordingRequestId: 'REQ-DRIFT-OBS',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: driftSession.validCandidates,
      invalidObservations: driftSession.invalidObservations,
      reviewedSessionSignature: driftSession.sessionSignature,
    });
    assert.equal(driftInvalidRes.success, false);
    assert.equal(driftInvalidRes.errorCode, 'SESSION_STATE_DRIFT');

    // 4. Valid signature commits once, and replay with same recordingRequestId remains idempotent (AC-05)
    const okCommit = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-REC-1',
      recordingRequestId: 'REQ-R11-OK',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
      reviewedSessionSignature: evaluated.sessionSignature,
    });
    assert.equal(okCommit.success, true);
    const snapAfterCommit = repo.getSnapshot();

    const replayCommit = recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R11-REC-1',
      recordingRequestId: 'REQ-R11-OK',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evaluated.validCandidates,
      invalidObservations: evaluated.invalidObservations,
    });
    assert.equal(replayCommit.success, true);
    assert.equal(replayCommit.alreadyRecorded, true);
    assert.deepEqual(repo.getSnapshot(), snapAfterCommit);
  }
);

runTest(
  'P8_R11_MEMBERSHIP_INTEGRITY',
  'P8-R11-T04_CROSS_BATCH_SAME_WAREHOUSE_CONFLICT_BLOCKS_BOTH_BATCHES_AC06',
  () => {
    const { repo } = createSeededP8Repo();
    const now = new Date().toISOString();

    // Introduce overlapping canonical EPC (' epc-b01-0001 ') into BATCH-002 (same warehouse WH-A)
    repo.commitDomainUpdateWithResult((working) => {
      const b2 = working.epcBatches.find((b) => b.id === 'BATCH-002') as EpcBatchDocument;
      b2.expectedEpcMemberships.push({
        tagId: 'TAG-B02-OVERLAP-99',
        canonicalEpcCode: ' epc-b01-0001 ',
        batchId: 'BATCH-002',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });

    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    const snap = repo.getSnapshot();
    const evalB1 = evaluateSingleBatchTag(snap, getBatch(repo, 'BATCH-001'), 'EPC-B01-0001');
    assert.equal(evalB1.isValid, false);
    assert.equal(evalB1.validationOutcome, P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT);
    assert.equal(evalB1.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    const evalB2 = evaluateSingleBatchTag(snap, getBatch(repo, 'BATCH-002'), 'EPC-B01-0001');
    assert.equal(evalB2.isValid, false);
    assert.equal(evalB2.validationOutcome, P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT);
    assert.equal(evalB2.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    // Neither batch auto-accepts EPC-B01-0001 as a valid candidate in scan session
    const sesB1 = evaluateBatchScanSession(
      snap,
      getBatch(repo, 'BATCH-001'),
      'SES-OVERLAP-B1',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B01-0001', capturedAt: now }]
    );
    assert.equal(sesB1.validCandidates.length, 0);
    assert.equal(sesB1.invalidObservations.length, 1);
    assert.equal(
      sesB1.invalidObservations[0].validationOutcome,
      P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT
    );
    assert.equal(sesB1.invalidObservations[0].reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    // Both batches preserve existing memberships without deleting or transferring ownership
    assert.ok(
      getBatch(repo, 'BATCH-001').expectedEpcMemberships.some(
        (m) => m.canonicalEpcCode === 'EPC-B01-0001'
      )
    );
    assert.ok(
      getBatch(repo, 'BATCH-002').expectedEpcMemberships.some(
        (m) => m.tagId === 'TAG-B02-OVERLAP-99'
      )
    );
  }
);

runTest(
  'P8_R11_MEMBERSHIP_INTEGRITY',
  'P8-R11-T05_CROSS_WAREHOUSE_CONFLICT_DETECTED_AND_BLOCKED_AC07',
  () => {
    const { repo } = createSeededP8Repo();
    const now = new Date().toISOString();

    // Add EPC-B04-0001 (from WH-B BATCH-004) into WH-A BATCH-001
    repo.commitDomainUpdateWithResult((working) => {
      const b1 = working.epcBatches.find((b) => b.id === 'BATCH-001') as EpcBatchDocument;
      b1.expectedEpcMemberships.push({
        tagId: 'TAG-B01-CROSSWH-01',
        canonicalEpcCode: 'EPC-B04-0001',
        batchId: 'BATCH-001',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });

    startBatchReconciliation(repo, { batchId: 'BATCH-001', activeWarehouseId: 'WH-A' });
    startBatchReconciliation(repo, { batchId: 'BATCH-004', activeWarehouseId: 'WH-B' });

    const snap = repo.getSnapshot();
    const evalB1 = evaluateSingleBatchTag(snap, getBatch(repo, 'BATCH-001'), 'EPC-B04-0001');
    const evalB4 = evaluateSingleBatchTag(snap, getBatch(repo, 'BATCH-004'), 'EPC-B04-0001');

    assert.equal(evalB1.isValid, false);
    assert.equal(evalB1.validationOutcome, P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT);
    assert.equal(evalB1.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    assert.equal(evalB4.isValid, false);
    assert.equal(evalB4.validationOutcome, P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT);
    assert.equal(evalB4.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    const reportB1 = evaluateBatchMembershipIntegrity(snap, getBatch(repo, 'BATCH-001'));
    assert.equal(reportB1.hasConflicts, true);
    assert.ok(reportB1.crossBatchConflictEpcs.includes('EPC-B04-0001'));
  }
);

runTest(
  'P8_R11_MEMBERSHIP_INTEGRITY',
  'P8-R11-T06_INTRA_BATCH_DUPLICATE_CANONICAL_DISTINCT_TAG_IDS_BLOCKED_AC08',
  () => {
    const { repo } = createSeededP8Repo();
    const now = new Date().toISOString();

    // Same canonical EPC 'EPC-B02-0001' appears under a second distinct tagId within BATCH-002
    repo.commitDomainUpdateWithResult((working) => {
      const b2 = working.epcBatches.find((b) => b.id === 'BATCH-002') as EpcBatchDocument;
      b2.expectedEpcMemberships.push({
        tagId: 'TAG-B02-SECOND-ROW',
        canonicalEpcCode: ' epc-b02-0001 ',
        batchId: 'BATCH-002',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });

    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });
    const snap = repo.getSnapshot();
    const b2 = getBatch(repo, 'BATCH-002');

    const evalTag = evaluateSingleBatchTag(snap, b2, 'EPC-B02-0001');
    assert.equal(evalTag.isValid, false);
    assert.equal(evalTag.validationOutcome, P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT);
    assert.equal(evalTag.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    const integrity = evaluateBatchMembershipIntegrity(snap, b2);
    assert.equal(integrity.hasConflicts, true);
    assert.ok(integrity.intraBatchDuplicateEpcs.includes('EPC-B02-0001'));
    assert.equal(integrity.summaryMessage, BATCH_MEMBERSHIP_CONFLICT_ERROR);
  }
);

runTest(
  'P8_R11_MEMBERSHIP_INTEGRITY',
  'P8-R11-T07_UNRESOLVED_MEMBERSHIP_CONFLICT_BLOCKS_COMPLETION_AC09',
  () => {
    const { repo } = createSeededP8Repo();
    const now = new Date().toISOString();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    // Confirm EPC-B02-0001 cleanly first (1 confirmed)
    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-CLEAN-FIRST',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-CLEAN-FIRST',
      recordingRequestId: 'REQ-CLEAN-FIRST',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });

    const eligibleBeforeConflict = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(eligibleBeforeConflict.allowed, true);

    // Now introduce an overlapping membership between BATCH-002 (EPC-B02-0002) and BATCH-001
    repo.commitDomainUpdateWithResult((working) => {
      const b1 = working.epcBatches.find((b) => b.id === 'BATCH-001') as EpcBatchDocument;
      b1.expectedEpcMemberships.push({
        tagId: 'TAG-B01-DUP-FROM-B2',
        canonicalEpcCode: 'EPC-B02-0002',
        batchId: 'BATCH-001',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });

    // Completion eligibility MUST be blocked with meaningful business error
    const blockedElig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    assert.equal(blockedElig.allowed, false);
    assert.equal(blockedElig.reason, BATCH_MEMBERSHIP_CONFLICT_ERROR);

    // Even direct completeEpcBatch using previous signature MUST reject without completing!
    const snapBefore = repo.getSnapshot();
    const blockedComplete = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
      reviewedCompletionSignature: eligibleBeforeConflict.completionPlanSignature,
    });
    assert.equal(blockedComplete.success, false);
    assert.equal(blockedComplete.errorCode, 'NOT_ELIGIBLE');
    assert.equal(blockedComplete.errorMessage, BATCH_MEMBERSHIP_CONFLICT_ERROR);
    assert.deepEqual(repo.getSnapshot(), snapBefore);
  }
);

runTest(
  'P8_R11_MEMBERSHIP_INTEGRITY',
  'P8-R11-T08_COMPLETED_BATCH_PRESERVED_UNREWRITTEN_WHILE_TRUTHFULLY_REPORTING_CONFLICT',
  () => {
    const { repo } = createSeededP8Repo();
    const now = new Date().toISOString();
    startBatchReconciliation(repo, { batchId: 'BATCH-002', activeWarehouseId: 'WH-A' });

    const ses = evaluateBatchScanSession(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'SES-PRE-COMP',
      BatchScanMethod.RFID,
      [{ eventId: 'E1', rawValue: 'EPC-B02-0001', capturedAt: now }]
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-PRE-COMP',
      recordingRequestId: 'REQ-PRE-COMP',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: ses.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: ses.sessionSignature,
    });
    const elig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-002'),
      'WH-A'
    );
    const done = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      partialCompletionConfirmed: true,
      reviewedCompletionSignature: elig.completionPlanSignature,
    });
    assert.equal(done.success, true);

    const frozenBatchBeforeConflict = structuredClone(getBatch(repo, 'BATCH-002'));

    // Later batch dataset has conflicting duplicate of EPC-B02-0001 in BATCH-001
    repo.commitDomainUpdateWithResult((working) => {
      const b1 = working.epcBatches.find((b) => b.id === 'BATCH-001') as EpcBatchDocument;
      b1.expectedEpcMemberships.push({
        tagId: 'TAG-LATE-CONFLICT',
        canonicalEpcCode: 'EPC-B02-0001',
        batchId: 'BATCH-001',
        receiptState: BatchTagReceiptState.CREATED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: now,
        confirmedAt: null,
        confirmedSessionId: null,
        previousStateBeforeConfirmation: null,
        cancelledByCompletionId: null,
      });
      return working;
    });

    const completedAfter = getBatch(repo, 'BATCH-002');
    // Frozen historical records MUST NOT be rewritten
    assert.deepEqual(completedAfter, frozenBatchBeforeConflict);

    // Integrity check truthfully reports existing conflict for UI banner display
    const report = evaluateBatchMembershipIntegrity(repo.getSnapshot(), completedAfter);
    assert.equal(report.hasConflicts, true);
    assert.equal(report.summaryMessage, BATCH_MEMBERSHIP_CONFLICT_ERROR);
    assert.ok(report.crossBatchConflictEpcs.includes('EPC-B02-0001'));
  }
);

runTest(
  'P8_R11_UI_SAFEGUARD',
  'P8-R11-T09_DETAIL_SCREEN_HOOK_ORDERING_BEFORE_EARLY_RETURNS',
  () => {
    const source = fs.readFileSync(
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'utf8'
    );
    const firstEarlyReturnIdx = source.indexOf('if (!activeBatch');
    const lastHookIdx = Math.max(
      source.lastIndexOf('useState('),
      source.lastIndexOf('useRef('),
      source.lastIndexOf('useEffect('),
      source.lastIndexOf('useMemo(')
    );
    assert.ok(firstEarlyReturnIdx > 0, 'Expected early return in EpcBatchDetailScreen');
    assert.ok(lastHookIdx > 0, 'Expected hooks in EpcBatchDetailScreen');
    assert.ok(
      lastHookIdx < firstEarlyReturnIdx,
      `React hook found after early return in EpcBatchDetailScreen (lastHookIdx=${lastHookIdx}, firstEarlyReturnIdx=${firstEarlyReturnIdx})`
    );
  }
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const passedCount = results.filter((r) => r.passed).length;
const failedTests = results.filter((r) => !r.passed);

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.7.1 — Phase 05B R1.1 P8 EPC Batch Business Integrity Suite',
      total: results.length,
      passed: passedCount,
      failed: failedTests.length,
      interactiveBrowserQc: {
        id: 'P8-QC-BROWSER_DEMO22_320_392_440',
        status: 'NOT_RUN',
        note: 'Automated CLI test environment only; interactive browser viewport QC (320px/392px/440px) must be executed manually or via browser QA.',
      },
      results,
    },
    null,
    2
  )
);

if (failedTests.length > 0) {
  process.exit(1);
}
