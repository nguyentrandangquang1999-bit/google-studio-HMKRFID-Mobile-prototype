/**
 * Phase 05C — P9: M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile)
 * Comprehensive Automated Verification Suite (v1.8.0).
 *
 * Covers all 18 executable P9 DEMO scenarios & P9 Acceptance Criteria:
 * - P9-T01: Completed Detail UI source verification (452:1625 replaces 1251:1411, no standalone metadata card,
 *           orange warning + Mở lại Lô (Gỡ lỗi) button, green toast normalization, unconditional hooks) [DEMO 01]
 * - P9-T02: Reopen eligibility & confirmation guards (missing/blank/stale signature, foreign warehouse,
 *           non-completed status, unresolved invalid observations, cross-batch/intra-batch conflict) [DEMO 02]
 * - P9-T03: Atomic reopen transition (COMPLETED -> RECONCILING), full state & receiptState preservation,
 *           immutable completionHistory, append-only reopenHistory, monotonic reconciliationRevision [DEMO 03]
 * - P9-T04: Failure simulation (SIMULATED_FAILURE) & storage persistence failure (PERSISTENCE_FAILED)
 *           100% atomic rollback + explicit fresh retry succeeds once [DEMO 04]
 * - P9-T05: Resumed reconciliation detail & scanner progress consistency (persisted confirmed count retained,
 *           resolved errors NOT revived, new session local count = 0, unscanned = |E \ C|) [DEMO 05]
 * - P9-T06_T07: Recovery of CANCELLED_BY_BATCH & LOST tags via supplementary RFID + QR scans with provenance [DEMO 06, 07]
 * - P9-T08_T09_T10: Post-reopen eligibility boundaries: ALREADY_CONFIRMED, CANCELLED_OPERATIONAL, DISPOSED,
 *                   and P8 R1.1 cross-batch canonical EPC membership conflict [DEMO 08, 09, 10]
 * - P9-T11: Recompletion of reopened batch (cycle 1 -> reopen -> recover 2 CANCELLED_BY_BATCH -> cycle 2 complete:
 *           0 newly cancelled, completionHistory.length === 2, cycle 1 immutable) [DEMO 11]
 * - P9-T12: Multiple legitimate reopen & completion cycles (3 completions, 2 reopens, revision 1->2->3) [DEMO 12]
 * - P9-T13_T14_T15: Old-cycle stale completionRequestId, stale reopenRequestId, cycle-safe idempotency,
 *                   old-cycle recordingRequestId & scanner revision/signature drift rejection [DEMO 13, 14, 15]
 * - P9-T16: Durable reload persistence across reopen, supplementary scan, and recompletion [DEMO 16]
 * - P9-T17: Cross-module non-interference (Product EPC Master, SKU Master, InventoryRecord, P1–P7 untouched) [DEMO 17]
 * - P9-T18: Fully received (100% confirmed) batch reopen & recompletion prototype policy [DEMO 18]
 * - P9-T19: Module registry, PHASE_05C_BASELINE, 11-frame P9 traceability, 30 decisions, 15 unresolved rules,
 *           P8 1251:1411 superseded disposition, P6 DISABLED_CANCELLED, P10 PENDING_MODULE, no speculative routes
 * - Honest NOT_RUN record for interactive browser responsive QC (DEMO 19: 320px/392px/440px)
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
  getBatchReconciliationRevision,
  getLatestBatchCompletionRecord,
  isEpcBatchDocument,
  P8TagValidationOutcome,
} from '../domain/models/epcBatch';
import { MAIN_MENU_ITEMS } from '../modules/foundation/menuRegistry';
import { P8_SOURCE_NODE_REGISTRY } from '../modules/epc-batch/docs/p8Traceability';
import {
  P9_BUSINESS_RULE_REGISTER,
  P9_FIGMA_SOURCE_META,
  P9_PROTOTYPE_DECISIONS,
  P9_SOURCE_COVERAGE_MATRIX,
  P9_SOURCE_NODE_REGISTRY,
  P9_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/epc-batch/docs/p9Traceability';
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
import {
  calculateBatchPersistedCounters,
  computeBatchCancellationPlan,
} from '../modules/epc-batch/services/batchCounterCalculator';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  recordBatchScanSession as rawRecordBatchScanSession,
  resolveBatchInvalidObservation as rawResolveBatchInvalidObservation,
  startBatchReconciliation as rawStartBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import {
  buildBatchReopenSignature,
  evaluateBatchReopenEligibility,
  reopenCompletedEpcBatch as rawReopenCompletedEpcBatch,
} from '../modules/epc-batch/services/batchReopenService';
import {
  evaluateBatchScanSession,
  evaluateSingleBatchTag,
  normalizeCanonicalBatchEpc,
  RawBatchScanInput,
} from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';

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
const reopenCompletedEpcBatch: typeof rawReopenCompletedEpcBatch = (
  repo,
  params
) => rawReopenCompletedEpcBatch(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

interface TestResult {
  id: string;
  group: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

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

class InMemoryStorage implements StorageAdapter {
  private readonly store = new Map<string, string>();
  public failNextWrite = false;
  public alwaysFailWrite = false;

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.alwaysFailWrite || this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('QuotaExceededError: Simulated persistent storage failure');
    }
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

function createSeededRepo(storage?: InMemoryStorage): {
  repo: MockDomainRepository;
  storage: InMemoryStorage;
} {
  const mem = storage ?? new InMemoryStorage();
  const repo = new MockDomainRepository({ storage: mem });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  return { repo, storage: mem };
}

function getBatch(repo: MockDomainRepository, batchId: string): EpcBatchDocument {
  const found = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find((b) => b.id === batchId);
  assert.ok(found, `Batch ${batchId} not found`);
  return found;
}

function toRawEvents(codes: string[], sessionId: string): RawBatchScanInput[] {
  const now = new Date().toISOString();
  return codes.map((rawValue, idx) => ({
    eventId: `EVT-${sessionId}-${idx + 1}`,
    rawValue,
    capturedAt: now,
  }));
}

function scanAndRecordCodes(params: {
  repo: MockDomainRepository;
  batchId: string;
  warehouseId: string;
  codes: string[];
  scanMethod: BatchScanMethod;
  sessionId: string;
  recordingRequestId: string;
  expectedReconciliationRevision?: number;
}) {
  const snap = params.repo.getSnapshot();
  const batch = getBatch(params.repo, params.batchId);
  const evalResult = evaluateBatchScanSession(
    snap,
    batch,
    params.sessionId,
    params.scanMethod,
    toRawEvents(params.codes, params.sessionId)
  );

  const rec = recordBatchScanSession(params.repo, {
    batchId: params.batchId,
    activeWarehouseId: params.warehouseId,
    sessionId: params.sessionId,
    recordingRequestId: params.recordingRequestId,
    scanMethod: params.scanMethod,
    validCandidates: evalResult.validCandidates,
    invalidObservations: evalResult.invalidObservations,
    reviewedSessionSignature: evalResult.sessionSignature,
    expectedReconciliationRevision:
      params.expectedReconciliationRevision ??
      getBatchReconciliationRevision(batch),
  });

  return { evalResult, rec, reviewedSessionSignature: evalResult.sessionSignature };
}

function completeCurrentBatch(params: {
  repo: MockDomainRepository;
  batchId: string;
  warehouseId: string;
  completionRequestId: string;
  partialCompletionConfirmed?: boolean;
}) {
  const snap = params.repo.getSnapshot();
  const batch = getBatch(params.repo, params.batchId);
  const elig = evaluateBatchCompletionEligibility(snap, batch, params.warehouseId);
  assert.equal(elig.allowed, true, `Expected completion eligible: ${elig.reason}`);
  assert.ok(elig.completionPlanSignature);

  const needsPartial = (elig.cancellationPlan?.unreceivedCount ?? 0) > 0;
  const res = completeEpcBatch(params.repo, {
    batchId: params.batchId,
    activeWarehouseId: params.warehouseId,
    reviewedCompletionSignature: elig.completionPlanSignature,
    partialCompletionConfirmed:
      params.partialCompletionConfirmed ?? needsPartial,
    completionRequestId: params.completionRequestId,
  });

  return { elig, res };
}

// ============================================================================
// P9-T01: UI SOURCE VERIFICATION (452:1625, 452:1925, 452:1555, 452:1566)
// ============================================================================
runTest('P9_UI_CONTRACT', 'P9-T01_UPDATED_COMPLETED_DETAIL_AND_DIALOGS_SOURCE', () => {
  const completedScreenSrc = fs.readFileSync(
    'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx',
    'utf8'
  );
  const dialogsSrc = fs.readFileSync(
    'src/modules/epc-batch/components/EpcBatchDialogs.tsx',
    'utf8'
  );
  const listScreenSrc = fs.readFileSync(
    'src/modules/epc-batch/screens/EpcBatchListScreen.tsx',
    'utf8'
  );
  const detailScreenSrc = fs.readFileSync(
    'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
    'utf8'
  );

  // Frame 452:1625: orange warning + Mở lại Lô (Gỡ lỗi) button with Wrench icon, NO standalone EpcBatchMetadataCard
  assert.ok(
    completedScreenSrc.includes('Lô đã hoàn thành → Để quét bổ sung cần mở lại lô')
  );
  assert.ok(completedScreenSrc.includes('Mở lại Lô (Gỡ lỗi)'));
  assert.ok(completedScreenSrc.includes('Wrench'));
  assert.equal(
    completedScreenSrc.includes('EpcBatchMetadataCard'),
    false,
    'Standalone EpcBatchMetadataCard must not be rendered on P9 Completed Detail (452:1625)'
  );
  assert.ok(completedScreenSrc.includes('Quay lại'));

  // Frames 452:1925, 452:1555, 452:1566
  assert.ok(dialogsSrc.includes('EpcBatchReopenConfirmDialog'));
  assert.ok(dialogsSrc.includes('Xác nhận Mở lại Lô'));
  assert.ok(dialogsSrc.includes('EpcBatchReopenFailureDialog'));
  assert.ok(dialogsSrc.includes('Lỗi giao dịch'));
  assert.ok(dialogsSrc.includes('EpcBatchReopenSuccessToast'));
  assert.ok(dialogsSrc.includes('#00A63E'));

  // List renders reopen toast and defaults detail tab to VALID when confirmedCount > 0 (452:2103)
  assert.ok(listScreenSrc.includes('EpcBatchReopenSuccessToast'));
  assert.ok(listScreenSrc.includes('counters.confirmedCount > 0'));
  assert.ok(listScreenSrc.includes("'VALID'"));

  // DetailScreen passes activeWarehouseId & completionRequestId without conditional hook violations
  assert.ok(detailScreenSrc.includes('activeWarehouseId={activeWarehouse.id}'));
  assert.ok(detailScreenSrc.includes('completionRequestId'));
});

// ============================================================================
// P9-T02: REOPEN ELIGIBILITY & MANDATORY CONFIRMATION GUARDS [DEMO 02]
// ============================================================================
runTest('P9_ELIGIBILITY_GUARDS', 'P9-T02_REOPEN_GUARDS_SIGNATURE_WAREHOUSE_CONFLICTS', () => {
  const { repo } = createSeededRepo();

  // 1. SENT_TO_SUPPLIER batch cannot be reopened
  const sentBatch = getBatch(repo, 'BATCH-001');
  const sentElig = evaluateBatchReopenEligibility(
    repo.getSnapshot(),
    sentBatch,
    'WH-A'
  );
  assert.equal(sentElig.allowed, false);

  // 2. RECONCILING batch cannot be reopened
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });
  const recBatch = getBatch(repo, 'BATCH-001');
  const recElig = evaluateBatchReopenEligibility(
    repo.getSnapshot(),
    recBatch,
    'WH-A'
  );
  assert.equal(recElig.allowed, false);

  // Scan 2 tags and complete BATCH-001 so it is COMPLETED
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T02-1',
    recordingRequestId: 'REQ-T02-1',
  });
  const { res: cmpRes } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T02-1',
  });
  assert.equal(cmpRes.success, true);

  const completedBatch = getBatch(repo, 'BATCH-001');
  const validElig = evaluateBatchReopenEligibility(
    repo.getSnapshot(),
    completedBatch,
    'WH-A'
  );
  assert.equal(validElig.allowed, true);
  assert.ok(validElig.reopenSignature);

  // 3. Foreign warehouse rejected
  const foreignRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-B',
    reopenRequestId: 'REOPEN-REQ-FOREIGN',
    reviewedReopenSignature: validElig.reopenSignature,
  });
  assert.equal(foreignRes.success, false);
  assert.equal(foreignRes.errorCode, 'INVALID_WAREHOUSE');

  // 4. Missing or blank signature rejected (CONFIRMATION_EVIDENCE_REQUIRED)
  const noSigRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-NOSIG',
  });
  assert.equal(noSigRes.success, false);
  assert.equal(noSigRes.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');

  const blankSigRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-BLANKSIG',
    reviewedReopenSignature: '   ',
  });
  assert.equal(blankSigRes.success, false);
  assert.equal(blankSigRes.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');

  // 5. Stale / mismatched signature rejected (STALE_REOPEN_CONFIRMATION)
  const staleSigRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-STALE',
    reviewedReopenSignature: `${validElig.reopenSignature}||TAMPERED`,
  });
  assert.equal(staleSigRes.success, false);
  assert.equal(staleSigRes.errorCode, 'STALE_REOPEN_CONFIRMATION');

  // 6. Cross-batch canonical EPC conflict blocks reopen eligibility
  repo.commitDomainUpdateWithResult((working) => {
    const b2 = working.epcBatches
      .filter(isEpcBatchDocument)
      .find((b) => b.id === 'BATCH-002');
    assert.ok(b2);
    b2.expectedEpcMemberships[0].canonicalEpcCode = 'EPC-B01-0001';
    return working;
  });
  const conflictElig = evaluateBatchReopenEligibility(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001'),
    'WH-A'
  );
  assert.equal(conflictElig.allowed, false);
  assert.ok(
    conflictElig.reason?.includes(BATCH_MEMBERSHIP_CONFLICT_ERROR) ||
      conflictElig.integrityReport?.hasConflicts
  );

  // Batch must still be COMPLETED with 0 reopenHistory after all rejected attempts
  const stillCompleted = getBatch(repo, 'BATCH-001');
  assert.equal(stillCompleted.status, EpcBatchStatus.COMPLETED);
  assert.equal(stillCompleted.reopenHistory?.length ?? 0, 0);
});

// ============================================================================
// P9-T03: ATOMIC REOPEN TRANSITION & FULL STATE PRESERVATION [DEMO 03]
// ============================================================================
runTest('P9_ATOMIC_REOPEN', 'P9-T03_REOPEN_PRESERVES_MEMBERSHIPS_STATES_AND_COMPLETION_HISTORY', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });

  // Scan 3 CREATED tags + 1 invalid tag, then resolve the invalid tag
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002', 'EPC-B01-0003', 'EPC-UNKNOWN-9999'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T03-1',
    recordingRequestId: 'REQ-T03-1',
  });

  const beforeResolve = getBatch(repo, 'BATCH-001');
  assert.equal(beforeResolve.recordedInvalidResults.length, 1);
  resolveBatchInvalidObservation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    observationId: beforeResolve.recordedInvalidResults[0].observationId,
  });

  // Complete cycle 1 (3 confirmed; 6 remaining CREATED -> CANCELLED_BY_BATCH;
  // EPC-B01-0010 stays CANCELLED_BY_BATCH; EPC-B01-0011 stays LOST; EPC-B01-0012 stays CANCELLED_OPERATIONAL)
  const { res: cmp1 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T03-1',
  });
  assert.equal(cmp1.success, true);

  const beforeReopen = getBatch(repo, 'BATCH-001');
  const originalStartedAt = beforeReopen.reconciliationStartedAt;
  const originalCompletionSnapshot = JSON.stringify(beforeReopen.completionHistory);
  const originalMembershipsSnapshot = JSON.stringify(
    beforeReopen.expectedEpcMemberships
  );
  const originalValidSnapshot = JSON.stringify(beforeReopen.recordedValidResults);
  const originalInvalidSnapshot = JSON.stringify(beforeReopen.recordedInvalidResults);
  const originalSessionsSnapshot = JSON.stringify(
    beforeReopen.recordedSessionEvidence
  );
  const originalSupplierName = beforeReopen.supplierName;

  assert.equal(getBatchReconciliationRevision(beforeReopen), 1);
  assert.equal(beforeReopen.completionHistory.length, 1);

  const sig = buildBatchReopenSignature(repo.getSnapshot(), beforeReopen);
  const reopenRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-T03-1',
    reviewedReopenSignature: sig,
  });

  assert.equal(reopenRes.success, true);
  assert.ok(reopenRes.reopenRecord);
  const reopened = getBatch(repo, 'BATCH-001');

  // Status transitions strictly COMPLETED -> RECONCILING
  assert.equal(reopened.status, EpcBatchStatus.RECONCILING);
  // Active completion pointers cleared, immutable completionHistory 100% preserved
  assert.equal(reopened.completedAt, null);
  assert.equal(reopened.finalCompletionEvidence, null);
  assert.equal(JSON.stringify(reopened.completionHistory), originalCompletionSnapshot);
  assert.equal(
    getLatestBatchCompletionRecord(reopened)?.completionId,
    'CMP-BATCH-001-1'
  );
  // Monotonic revision incremented 1 -> 2
  assert.equal(getBatchReconciliationRevision(reopened), 2);
  // Reopen history appended with exact metadata
  assert.equal(reopened.reopenHistory?.length, 1);
  assert.equal(reopened.reopenHistory?.[0].reopenId, 'REOPEN-BATCH-001-1');
  assert.equal(
    reopened.reopenHistory?.[0].previousCompletionId,
    'CMP-BATCH-001-1'
  );
  assert.equal(reopened.reopenHistory?.[0].previousReconciliationRevision, 1);
  assert.equal(reopened.reopenHistory?.[0].resultingReconciliationRevision, 2);
  assert.equal(reopened.reopenHistory?.[0].confirmedCountAtReopen, 3);
  assert.equal(reopened.reopenHistory?.[0].unreceivedCountAtReopen, 9);
  assert.ok(reopened.reopenedAt);

  // EVERY membership, receiptState, valid result, resolved invalid result, session evidence, supplier & start time preserved
  assert.equal(
    JSON.stringify(reopened.expectedEpcMemberships),
    originalMembershipsSnapshot
  );
  assert.equal(JSON.stringify(reopened.recordedValidResults), originalValidSnapshot);
  assert.equal(
    JSON.stringify(reopened.recordedInvalidResults),
    originalInvalidSnapshot
  );
  assert.equal(
    JSON.stringify(reopened.recordedSessionEvidence),
    originalSessionsSnapshot
  );
  assert.equal(reopened.reconciliationStartedAt, originalStartedAt);
  assert.equal(reopened.supplierName, originalSupplierName);

  // Confirm specific receipt states stayed intact
  const m1 = reopened.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0001'
  );
  const m4 = reopened.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0004'
  );
  const m11 = reopened.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0011'
  );
  const m12 = reopened.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0012'
  );
  assert.equal(m1?.receiptState, BatchTagReceiptState.RECEIPT_CONFIRMED);
  assert.equal(m4?.receiptState, BatchTagReceiptState.CANCELLED_BY_BATCH);
  assert.equal(m4?.cancelledByCompletionId, 'CMP-BATCH-001-1');
  assert.equal(m11?.receiptState, BatchTagReceiptState.LOST);
  assert.equal(m12?.receiptState, BatchTagReceiptState.CANCELLED_OPERATIONAL);
});

// ============================================================================
// P9-T04: FAILURE SIMULATION & PERSISTENCE FAILURE ROLLBACK + RETRY [DEMO 04]
// ============================================================================
runTest('P9_ROLLBACK_RETRY', 'P9-T04_SIMULATED_AND_PERSISTENCE_FAILURE_ROLLBACK_AND_RETRY', () => {
  const { repo, storage } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    codes: ['EPC-B02-0001', 'EPC-B02-0002'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T04-1',
    recordingRequestId: 'REQ-T04-1',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T04-1',
  });

  const snapBefore = JSON.stringify(repo.getSnapshot());
  const batchBefore = getBatch(repo, 'BATCH-002');
  const sig = buildBatchReopenSignature(repo.getSnapshot(), batchBefore);

  // 1. Controlled simulated failure (Source 452:1555)
  const simFail = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T04-FAIL-1',
    reviewedReopenSignature: sig,
    simulateFailure: true,
  });
  assert.equal(simFail.success, false);
  assert.equal(simFail.errorCode, 'SIMULATED_FAILURE');
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.COMPLETED);
  assert.equal(getBatch(repo, 'BATCH-002').reopenHistory?.length ?? 0, 0);

  // 2. Durable storage persistence failure (requireDurablePersistence: true)
  storage.failNextWrite = true;
  const persistFail = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T04-FAIL-2',
    reviewedReopenSignature: sig,
  });
  assert.equal(persistFail.success, false);
  assert.equal(persistFail.errorCode, 'PERSISTENCE_FAILED');
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.COMPLETED);
  assert.equal(getBatch(repo, 'BATCH-002').reopenHistory?.length ?? 0, 0);

  // 3. Explicit retry after dismissal succeeds once
  const retrySig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-002')
  );
  const retryOk = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T04-RETRY-OK',
    reviewedReopenSignature: retrySig,
  });
  assert.equal(retryOk.success, true);
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.RECONCILING);
  assert.equal(getBatch(repo, 'BATCH-002').reopenHistory?.length, 1);
  assert.equal(getBatchReconciliationRevision(getBatch(repo, 'BATCH-002')), 2);
});

// ============================================================================
// P9-T05: RESUMED RECONCILING DETAIL & SCANNER COUNTERS [DEMO 05]
// ============================================================================
runTest('P9_RESUMED_STATE', 'P9-T05_PRESERVED_PROGRESS_AND_NO_REVIVED_ERRORS', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002', 'EPC-WRONG-0001'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T05-1',
    recordingRequestId: 'REQ-T05-1',
  });
  const invObs = getBatch(repo, 'BATCH-001').recordedInvalidResults[0];
  resolveBatchInvalidObservation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    observationId: invObs.observationId,
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T05-1',
  });

  const sig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001')
  );
  const reopenedRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T05-1',
    reviewedReopenSignature: sig,
  });
  assert.equal(reopenedRes.success, true);

  const reopened = getBatch(repo, 'BATCH-001');
  const counters = calculateBatchPersistedCounters(reopened);

  assert.equal(counters.expectedCount, 12);
  assert.equal(counters.confirmedCount, 2);
  assert.equal(counters.unscannedCount, 10);
  assert.equal(counters.unresolvedInvalidCount, 0);
  assert.equal(reopened.recordedValidResults.length, 2);
  assert.equal(counters.unscannedMemberships.length, 10);

  // New empty supplementary session starts with 0 local scans while preserving persisted 2/12
  const emptyEval = evaluateBatchScanSession(
    repo.getSnapshot(),
    reopened,
    'SES-T05-NEW-EMPTY',
    BatchScanMethod.RFID,
    []
  );
  assert.equal(emptyEval.validCandidates.length, 0);
  assert.equal(emptyEval.invalidObservations.length, 0);
});

// ============================================================================
// P9-T06 & P9-T07: RECOVER CANCELLED_BY_BATCH & LOST VIA RFID + QR [DEMO 06, 07]
// ============================================================================
runTest('P9_RECOVERY', 'P9-T06_T07_RECOVER_CANCELLED_BY_BATCH_AND_LOST_WITH_PROVENANCE', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });

  // Cycle 1: confirm 2 CREATED tags (0001, 0002) -> remaining 7 CREATED (0003..0009) become CANCELLED_BY_BATCH
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T06-C1',
    recordingRequestId: 'REQ-T06-C1',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T06-C1',
  });

  // Reopen BATCH-001
  const sig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001')
  );
  reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T06-1',
    reviewedReopenSignature: sig,
  });

  // Supplementary RFID session recovers EPC-B01-0003 (CANCELLED_BY_BATCH from CMP-1) + EPC-B01-0011 (LOST)
  const rfidRecover = scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0003', 'EPC-B01-0011'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T06-C2-RFID',
    recordingRequestId: 'REQ-T06-C2-RFID',
  });
  assert.equal(rfidRecover.rec.success, true);
  assert.equal(rfidRecover.rec.recordedValidCount, 2);

  // Supplementary QR session recovers EPC-B01-0004 (CANCELLED_BY_BATCH from CMP-1) + EPC-B01-0010 (original CANCELLED_BY_BATCH)
  const qrRecover = scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0004', 'EPC-B01-0010'],
    scanMethod: BatchScanMethod.QR,
    sessionId: 'SES-T06-C2-QR',
    recordingRequestId: 'REQ-T06-C2-QR',
  });
  assert.equal(qrRecover.rec.success, true);
  assert.equal(qrRecover.rec.recordedValidCount, 2);

  const afterRecover = getBatch(repo, 'BATCH-001');
  const counters = calculateBatchPersistedCounters(afterRecover);
  assert.equal(counters.confirmedCount, 6);
  assert.equal(counters.unscannedCount, 6);

  // Verify provenance & frozen prior receipt states
  const m3 = afterRecover.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0003'
  );
  assert.equal(m3?.receiptState, BatchTagReceiptState.RECEIPT_CONFIRMED);
  assert.equal(m3?.originalReceiptState, BatchTagReceiptState.CREATED);
  assert.equal(m3?.cancelledByCompletionId, 'CMP-BATCH-001-1');
  assert.equal(
    m3?.previousStateBeforeConfirmation,
    BatchTagReceiptState.CANCELLED_BY_BATCH
  );

  const valid3 = afterRecover.recordedValidResults.find(
    (v) => v.canonicalEpcCode === 'EPC-B01-0003'
  );
  assert.equal(valid3?.previousReceiptState, BatchTagReceiptState.CANCELLED_BY_BATCH);
  assert.equal(valid3?.resultingReceiptState, BatchTagReceiptState.RECEIPT_CONFIRMED);

  const m11 = afterRecover.expectedEpcMemberships.find(
    (m) => m.canonicalEpcCode === 'EPC-B01-0011'
  );
  assert.equal(m11?.receiptState, BatchTagReceiptState.RECEIPT_CONFIRMED);
  assert.equal(m11?.originalReceiptState, BatchTagReceiptState.LOST);
  const valid11 = afterRecover.recordedValidResults.find(
    (v) => v.canonicalEpcCode === 'EPC-B01-0011'
  );
  assert.equal(valid11?.previousReceiptState, BatchTagReceiptState.LOST);
  assert.equal(valid11?.resultingReceiptState, BatchTagReceiptState.RECEIPT_CONFIRMED);

  // Verify session evidence recorded revision 2 for supplementary sessions
  const qrEvidence = afterRecover.recordedSessionEvidence.find(
    (s) => s.recordingRequestId === 'REQ-T06-C2-QR'
  );
  assert.equal(qrEvidence?.reconciliationRevision, 2);
  assert.equal(qrEvidence?.scanMethod, BatchScanMethod.QR);
});

// ============================================================================
// P9-T08, T09, T10: ELIGIBILITY BOUNDARIES AFTER REOPEN [DEMO 08, 09, 10]
// ============================================================================
runTest('P9_ELIGIBILITY_POST_REOPEN', 'P9-T08_T09_T10_ALREADY_CONFIRMED_OPERATIONAL_CANCELLED_CONFLICT_DISPOSED', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T08-C1',
    recordingRequestId: 'REQ-T08-C1',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T08-C1',
  });

  const sig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001')
  );
  reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T08-1',
    reviewedReopenSignature: sig,
  });

  const reopened = getBatch(repo, 'BATCH-001');
  const snap = repo.getSnapshot();

  // DEMO 08: Previously confirmed EPC -> ALREADY_CONFIRMED (no double count)
  const alreadyEval = evaluateSingleBatchTag(snap, reopened, 'EPC-B01-0001', {
    scanMethod: BatchScanMethod.RFID,
  });
  assert.equal(alreadyEval.isValid, false);
  assert.equal(alreadyEval.validationOutcome, P8TagValidationOutcome.ALREADY_CONFIRMED);

  // DEMO 09: CANCELLED_OPERATIONAL -> non-recoverable
  const opCancelEval = evaluateSingleBatchTag(snap, reopened, 'EPC-B01-0012', {
    scanMethod: BatchScanMethod.RFID,
  });
  assert.equal(opCancelEval.isValid, false);
  assert.equal(
    opCancelEval.validationOutcome,
    P8TagValidationOutcome.INVALID_OPERATIONAL_CANCELLED
  );

  // DEMO 10A: DISPOSED product EPC -> INVALID_DISPOSED
  const disposedProductEpc = snap.epcs.find(
    (e) => e.lifecycleState === 'DISPOSED'
  );
  const sampleProductEpcCode = disposedProductEpc?.epcCode ?? snap.epcs[0].epcCode;
  if (!disposedProductEpc) {
    repo.commitDomainUpdateWithResult((w) => {
      w.epcs[0].lifecycleState = 'DISPOSED';
      return w;
    });
  }
  const disposedEval = evaluateSingleBatchTag(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001'),
    sampleProductEpcCode,
    { scanMethod: BatchScanMethod.RFID }
  );
  assert.equal(disposedEval.isValid, false);
  assert.equal(disposedEval.validationOutcome, P8TagValidationOutcome.INVALID_DISPOSED);

  // DEMO 10B: P8 R1.1 cross-batch canonical EPC conflict guard preserved after reopen
  repo.commitDomainUpdateWithResult((w) => {
    const b2 = w.epcBatches
      .filter(isEpcBatchDocument)
      .find((b) => b.id === 'BATCH-002');
    assert.ok(b2);
    b2.expectedEpcMemberships[0].canonicalEpcCode = 'EPC-B01-0005';
    return w;
  });
  const conflictEval = evaluateSingleBatchTag(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001'),
    'EPC-B01-0005',
    { scanMethod: BatchScanMethod.RFID }
  );
  assert.equal(conflictEval.isValid, false);
  assert.equal(
    conflictEval.validationOutcome,
    P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT
  );

  // Confirmed count remains strictly 1 (zero double counts or illegal recoveries)
  assert.equal(
    calculateBatchPersistedCounters(getBatch(repo, 'BATCH-001')).confirmedCount,
    1
  );
});

// ============================================================================
// P9-T11: RECOMPLETION OF REOPENED BATCH [DEMO 11]
// ============================================================================
runTest('P9_RECOMPLETION', 'P9-T11_RECOMPLETION_ZERO_DOUBLE_CANCEL_AND_IMMUTABLE_HISTORY', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });

  // Cycle 1: confirm 5 CREATED tags (0001..0005)
  // Remaining unconfirmed: 4 CREATED (0006..0009) -> cancelled in CMP-1, plus 0010 (CANCELLED_BY_BATCH), 0011 (LOST), 0012 (CANCELLED_OPERATIONAL)
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: [
      'EPC-B01-0001',
      'EPC-B01-0002',
      'EPC-B01-0003',
      'EPC-B01-0004',
      'EPC-B01-0005',
    ],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T11-C1',
    recordingRequestId: 'REQ-T11-C1',
  });
  const { res: cmp1 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T11-1',
  });
  assert.equal(cmp1.success, true);
  assert.equal(cmp1.completionRecord?.completionId, 'CMP-BATCH-001-1');
  assert.equal(cmp1.completionRecord?.finalConfirmedCount, 5);
  assert.equal(cmp1.completionRecord?.finalUnreceivedCount, 7);
  assert.equal(cmp1.completionRecord?.finalNewlyCancelledCount, 4);
  assert.equal(cmp1.completionRecord?.reconciliationRevision, 1);

  const cycle1RecordSnapshot = JSON.stringify(cmp1.completionRecord);

  // Reopen
  const sig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-001')
  );
  const reopen1 = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T11-1',
    reviewedReopenSignature: sig,
  });
  assert.equal(reopen1.success, true);

  // Recover 2 CANCELLED_BY_BATCH tags (0006, 0007)
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0006', 'EPC-B01-0007'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T11-C2',
    recordingRequestId: 'REQ-T11-C2',
  });

  // Verify cancellation plan before cycle 2 completion: 7 confirmed, 5 unreceived, 0 newly cancellable!
  const plan2 = computeBatchCancellationPlan(getBatch(repo, 'BATCH-001'));
  assert.equal(plan2.confirmedCount, 7);
  assert.equal(plan2.unreceivedCount, 5);
  assert.equal(plan2.newlyCancellableCount, 0);

  // Complete cycle 2
  const { res: cmp2 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T11-2',
    partialCompletionConfirmed: true,
  });
  assert.equal(cmp2.success, true);
  assert.equal(cmp2.completionRecord?.completionId, 'CMP-BATCH-001-2');
  assert.equal(cmp2.completionRecord?.finalConfirmedCount, 7);
  assert.equal(cmp2.completionRecord?.finalUnreceivedCount, 5);
  assert.equal(cmp2.completionRecord?.finalNewlyCancelledCount, 0);
  assert.equal(cmp2.completionRecord?.newlyCancelledEpcCodes.length, 0);
  assert.equal(cmp2.completionRecord?.reconciliationRevision, 2);

  const finalBatch = getBatch(repo, 'BATCH-001');
  assert.equal(finalBatch.status, EpcBatchStatus.COMPLETED);
  assert.equal(finalBatch.completionHistory.length, 2);
  assert.equal(finalBatch.reopenHistory?.length, 1);
  // Cycle 1 record remained 100% immutable
  assert.equal(JSON.stringify(finalBatch.completionHistory[0]), cycle1RecordSnapshot);
  assert.equal(finalBatch.finalCompletionEvidence?.completionId, 'CMP-BATCH-001-2');
});

// ============================================================================
// P9-T12: MULTIPLE LEGITIMATE REOPEN / COMPLETION CYCLES [DEMO 12]
// ============================================================================
runTest('P9_MULTI_CYCLE', 'P9-T12_THREE_COMPLETIONS_AND_TWO_REOPENS', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });

  // Cycle 1 (rev 1): confirm 0001..0004 -> complete #1
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002', 'EPC-B01-0003', 'EPC-B01-0004'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T12-C1',
    recordingRequestId: 'REQ-T12-C1',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T12-1',
  });

  // Reopen #1 (rev 1 -> 2), scan 0005, 0006 -> complete #2
  reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T12-1',
    reviewedReopenSignature: buildBatchReopenSignature(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001')
    ),
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0005', 'EPC-B01-0006'],
    scanMethod: BatchScanMethod.QR,
    sessionId: 'SES-T12-C2',
    recordingRequestId: 'REQ-T12-C2',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T12-2',
  });

  // Reopen #2 (rev 2 -> 3), scan 0007, 0008 -> complete #3
  reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T12-2',
    reviewedReopenSignature: buildBatchReopenSignature(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001')
    ),
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0007', 'EPC-B01-0008'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T12-C3',
    recordingRequestId: 'REQ-T12-C3',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T12-3',
  });

  const finalBatch = getBatch(repo, 'BATCH-001');
  assert.equal(finalBatch.status, EpcBatchStatus.COMPLETED);
  assert.equal(getBatchReconciliationRevision(finalBatch), 3);
  assert.equal(finalBatch.completionHistory.length, 3);
  assert.equal(finalBatch.reopenHistory?.length, 2);

  assert.deepEqual(
    finalBatch.completionHistory.map((c) => c.completionId),
    ['CMP-BATCH-001-1', 'CMP-BATCH-001-2', 'CMP-BATCH-001-3']
  );
  assert.deepEqual(
    finalBatch.reopenHistory?.map((r) => r.reopenId),
    ['REOPEN-BATCH-001-1', 'REOPEN-BATCH-001-2']
  );
  assert.equal(
    calculateBatchPersistedCounters(finalBatch).confirmedCount,
    8
  );
  assert.equal(
    new Set(finalBatch.recordedValidResults.map((v) => v.canonicalEpcCode)).size,
    8
  );
});

// ============================================================================
// P9-T13, T14, T15: OLD-CYCLE STALE REPLAY & IDEMPOTENCY GUARDS [DEMO 13, 14, 15]
// ============================================================================
runTest('P9_CYCLE_ISOLATION', 'P9-T13_T14_T15_STALE_COMPLETION_REOPEN_AND_SCAN_REPLAY_PROTECTION', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
  });

  // Cycle 1: scan 0001
  const c1Scan = scanAndRecordCodes({
    repo,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    codes: ['EPC-B02-0001'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T13-C1',
    recordingRequestId: 'REQ-T13-C1',
  });
  assert.equal(c1Scan.rec.success, true);

  // Capture a pending cycle-1 scanner payload BEFORE completion/reopen (simulates delayed old-cycle scanner submit)
  const snapC1 = repo.getSnapshot();
  const batchC1 = getBatch(repo, 'BATCH-002');
  const staleScannerEval = evaluateBatchScanSession(
    snapC1,
    batchC1,
    'SES-T13-STALE-C1',
    BatchScanMethod.RFID,
    toRawEvents(['EPC-B02-0002'], 'SES-T13-STALE-C1')
  );

  // Complete cycle 1 (capture cycle-1 completionRequestId & completionPlanSignature)
  const { elig: c1Elig, res: cmp1 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T13-C1',
  });
  assert.equal(cmp1.success, true);

  // Reopen cycle 1 -> cycle 2 (capture cycle-1 reopenRequestId & reopenSig)
  const reopenSig1 = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-002')
  );
  const reopen1 = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-T13-C1',
    reviewedReopenSignature: reopenSig1,
  });
  assert.equal(reopen1.success, true);

  // DEMO 14A: Same-cycle reopenRequestId replay while still in rev 2 RECONCILING is idempotent
  const reopenIdempotent = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-T13-C1',
    reviewedReopenSignature: reopenSig1,
  });
  assert.equal(reopenIdempotent.success, true);
  assert.equal(reopenIdempotent.alreadyReopened, true);
  assert.equal(getBatch(repo, 'BATCH-002').reopenHistory?.length, 1);

  // DEMO 13: Replaying cycle-1 completionRequestId & signature in cycle 2 MUST be rejected (STALE_COMPLETION_PLAN)
  const staleCompleteRes = completeEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reviewedCompletionSignature: c1Elig.completionPlanSignature,
    partialCompletionConfirmed: true,
    completionRequestId: 'CMP-REQ-T13-C1',
  });
  assert.equal(staleCompleteRes.success, false);
  assert.equal(staleCompleteRes.errorCode, 'STALE_COMPLETION_PLAN');
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.RECONCILING);

  // DEMO 15A: Replaying already-recorded cycle-1 recordingRequestId after reopen is idempotent (zero duplicates)
  const dupRecordingRes = recordBatchScanSession(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    sessionId: 'SES-T13-C1',
    recordingRequestId: 'REQ-T13-C1',
    scanMethod: BatchScanMethod.RFID,
    validCandidates: c1Scan.evalResult.validCandidates,
    invalidObservations: c1Scan.evalResult.invalidObservations,
    reviewedSessionSignature: c1Scan.reviewedSessionSignature,
    expectedReconciliationRevision: 1,
  });
  assert.equal(dupRecordingRes.success, true);
  assert.equal(dupRecordingRes.alreadyRecorded, true);
  assert.equal(getBatch(repo, 'BATCH-002').recordedValidResults.length, 1);

  // DEMO 15B: Submitting an unrecorded cycle-1 scanner session (rev 1) into cycle 2 (rev 2) MUST be rejected
  const staleSessionRes = recordBatchScanSession(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    sessionId: 'SES-T13-STALE-C1',
    recordingRequestId: 'REQ-T13-STALE-C1',
    scanMethod: BatchScanMethod.RFID,
    validCandidates: staleScannerEval.validCandidates,
    invalidObservations: staleScannerEval.invalidObservations,
    reviewedSessionSignature: staleScannerEval.sessionSignature,
    expectedReconciliationRevision: 1,
  });
  assert.equal(staleSessionRes.success, false);
  assert.equal(staleSessionRes.errorCode, 'SESSION_STATE_DRIFT');

  // Also rejected even if expectedReconciliationRevision omitted, because reviewedSessionSignature binds REV:1 vs REV:2
  const staleSessionSigRes = recordBatchScanSession(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    sessionId: 'SES-T13-STALE-C1',
    recordingRequestId: 'REQ-T13-STALE-C1-NOSPEC',
    scanMethod: BatchScanMethod.RFID,
    validCandidates: staleScannerEval.validCandidates,
    invalidObservations: staleScannerEval.invalidObservations,
    reviewedSessionSignature: staleScannerEval.sessionSignature,
  });
  assert.equal(staleSessionSigRes.success, false);
  assert.equal(staleSessionSigRes.errorCode, 'SESSION_STATE_DRIFT');

  // Now legitimately complete cycle 2
  const { res: cmp2 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-REQ-T13-C2',
  });
  assert.equal(cmp2.success, true);

  // DEMO 14B: Replaying cycle-1 reopenRequestId after cycle 2 completion MUST be rejected (STALE_REOPEN_REQUEST)
  const staleReopenReplay = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-T13-C1',
    reviewedReopenSignature: reopenSig1,
  });
  assert.equal(staleReopenReplay.success, false);
  assert.equal(staleReopenReplay.errorCode, 'STALE_REOPEN_REQUEST');
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.COMPLETED);
  assert.equal(getBatch(repo, 'BATCH-002').reopenHistory?.length, 1);

  // And using cycle-1 reopenSignature with a new requestId is ALSO rejected (STALE_REOPEN_CONFIRMATION)
  const staleReopenSigReplay = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-REQ-T13-NEW-WITH-OLD-SIG',
    reviewedReopenSignature: reopenSig1,
  });
  assert.equal(staleReopenSigReplay.success, false);
  assert.equal(staleReopenSigReplay.errorCode, 'STALE_REOPEN_CONFIRMATION');
  assert.equal(getBatch(repo, 'BATCH-002').status, EpcBatchStatus.COMPLETED);
});

// ============================================================================
// P9-T16: DURABLE RELOAD PERSISTENCE ACROSS REOPEN, SCAN & RECOMPLETION [DEMO 16]
// ============================================================================
runTest('P9_PERSISTENCE', 'P9-T16_RELOAD_PERSISTENCE_ACROSS_REOPEN_AND_RECOMPLETION', () => {
  const storage = new InMemoryStorage();
  const { repo: repo1 } = createSeededRepo(storage);

  startBatchReconciliation(repo1, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
  });
  scanAndRecordCodes({
    repo: repo1,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    codes: ['EPC-B02-0001', 'EPC-B02-0002'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T16-C1',
    recordingRequestId: 'REQ-T16-C1',
  });
  completeCurrentBatch({
    repo: repo1,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T16-1',
  });
  reopenCompletedEpcBatch(repo1, {
    batchId: 'BATCH-002',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T16-1',
    reviewedReopenSignature: buildBatchReopenSignature(
      repo1.getSnapshot(),
      getBatch(repo1, 'BATCH-002')
    ),
  });

  // Reload #1 right after reopen
  const repo2 = new MockDomainRepository({ storage });
  ensureP8BatchFixturesSeeded(repo2);
  const reloadedReopened = getBatch(repo2, 'BATCH-002');
  assert.equal(reloadedReopened.status, EpcBatchStatus.RECONCILING);
  assert.equal(getBatchReconciliationRevision(reloadedReopened), 2);
  assert.equal(reloadedReopened.completionHistory.length, 1);
  assert.equal(reloadedReopened.reopenHistory?.length, 1);
  assert.equal(
    calculateBatchPersistedCounters(reloadedReopened).confirmedCount,
    2
  );

  // Supplementary scan & recompletion after reload
  scanAndRecordCodes({
    repo: repo2,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    codes: ['EPC-B02-0003'],
    scanMethod: BatchScanMethod.QR,
    sessionId: 'SES-T16-C2',
    recordingRequestId: 'REQ-T16-C2',
  });
  completeCurrentBatch({
    repo: repo2,
    batchId: 'BATCH-002',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T16-2',
  });

  // Reload #2 after recompletion
  const repo3 = new MockDomainRepository({ storage });
  ensureP8BatchFixturesSeeded(repo3);
  const reloadedFinal = getBatch(repo3, 'BATCH-002');
  assert.equal(reloadedFinal.status, EpcBatchStatus.COMPLETED);
  assert.equal(reloadedFinal.completionHistory.length, 2);
  assert.equal(reloadedFinal.reopenHistory?.length, 1);
  assert.equal(
    calculateBatchPersistedCounters(reloadedFinal).confirmedCount,
    3
  );
  assert.equal(reloadedFinal.finalCompletionEvidence?.completionId, 'CMP-BATCH-002-2');
});

// ============================================================================
// P9-T17: CROSS-MODULE NON-INTERFERENCE (PRODUCT EPC / SKU / INVENTORY / P1–P7) [DEMO 17]
// ============================================================================
runTest('P9_ISOLATION', 'P9-T17_ZERO_PRODUCT_INVENTORY_AND_P1_P7_MUTATION', () => {
  const { repo } = createSeededRepo();
  const initialSnap = repo.getSnapshot();

  const beforeProductEpcs = JSON.stringify(initialSnap.epcs);
  const beforeSkus = JSON.stringify(initialSnap.skus);
  const beforeInventory = JSON.stringify(initialSnap.inventoryRecords);
  const beforeTransfers = JSON.stringify(initialSnap.transferDocuments);
  const beforeReceivings = JSON.stringify(initialSnap.receivingDocuments);
  const beforeStocktakes = JSON.stringify(initialSnap.stocktakeDocuments);
  const beforeDisposals = JSON.stringify(initialSnap.disposalDocuments);
  const beforePackingLists = JSON.stringify(initialSnap.packingLists);

  // Run full multi-cycle P9 flow on BATCH-001
  startBatchReconciliation(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0001', 'EPC-B01-0002'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T17-1',
    recordingRequestId: 'REQ-T17-1',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T17-1',
  });
  reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-001',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T17-1',
    reviewedReopenSignature: buildBatchReopenSignature(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001')
    ),
  });
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    codes: ['EPC-B01-0003', 'EPC-B01-0011'],
    scanMethod: BatchScanMethod.QR,
    sessionId: 'SES-T17-2',
    recordingRequestId: 'REQ-T17-2',
  });
  completeCurrentBatch({
    repo,
    batchId: 'BATCH-001',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T17-2',
  });

  const finalSnap = repo.getSnapshot();
  assert.equal(JSON.stringify(finalSnap.epcs), beforeProductEpcs);
  assert.equal(JSON.stringify(finalSnap.skus), beforeSkus);
  assert.equal(JSON.stringify(finalSnap.inventoryRecords), beforeInventory);
  assert.equal(JSON.stringify(finalSnap.transferDocuments), beforeTransfers);
  assert.equal(JSON.stringify(finalSnap.receivingDocuments), beforeReceivings);
  assert.equal(JSON.stringify(finalSnap.stocktakeDocuments), beforeStocktakes);
  assert.equal(JSON.stringify(finalSnap.disposalDocuments), beforeDisposals);
  assert.equal(JSON.stringify(finalSnap.packingLists), beforePackingLists);
});

// ============================================================================
// P9-T18: FULLY RECEIVED (100% CONFIRMED) BATCH REOPEN POLICY [DEMO 18]
// ============================================================================
runTest('P9_FULL_BATCH', 'P9-T18_FULLY_RECEIVED_BATCH_REOPEN_AND_RECOMPLETION', () => {
  const { repo } = createSeededRepo();
  startBatchReconciliation(repo, {
    batchId: 'BATCH-003',
    activeWarehouseId: 'WH-A',
  });

  // Confirm all 4 tags in BATCH-003 (100%)
  scanAndRecordCodes({
    repo,
    batchId: 'BATCH-003',
    warehouseId: 'WH-A',
    codes: ['EPC-B03-0001', 'EPC-B03-0002', 'EPC-B03-0003', 'EPC-B03-0004'],
    scanMethod: BatchScanMethod.RFID,
    sessionId: 'SES-T18-C1',
    recordingRequestId: 'REQ-T18-C1',
  });
  const { res: cmp1 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-003',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T18-1',
    partialCompletionConfirmed: false,
  });
  assert.equal(cmp1.success, true);
  assert.equal(cmp1.completionRecord?.finalConfirmedCount, 4);
  assert.equal(cmp1.completionRecord?.finalUnreceivedCount, 0);

  // Reopen 100%-confirmed batch
  const sig = buildBatchReopenSignature(
    repo.getSnapshot(),
    getBatch(repo, 'BATCH-003')
  );
  const reopenRes = reopenCompletedEpcBatch(repo, {
    batchId: 'BATCH-003',
    activeWarehouseId: 'WH-A',
    reopenRequestId: 'REOPEN-T18-1',
    reviewedReopenSignature: sig,
  });
  assert.equal(reopenRes.success, true);

  const reopened = getBatch(repo, 'BATCH-003');
  const counters = calculateBatchPersistedCounters(reopened);
  assert.equal(counters.confirmedCount, 4);
  assert.equal(counters.unscannedCount, 0);

  // Re-scanning an already-confirmed tag must NOT duplicate
  const dupEval = evaluateSingleBatchTag(
    repo.getSnapshot(),
    reopened,
    normalizeCanonicalBatchEpc('EPC-B03-0001'),
    { scanMethod: BatchScanMethod.RFID }
  );
  assert.equal(dupEval.isValid, false);
  assert.equal(dupEval.validationOutcome, P8TagValidationOutcome.ALREADY_CONFIRMED);

  // Recomplete cleanly without partial cancellation
  const { res: cmp2 } = completeCurrentBatch({
    repo,
    batchId: 'BATCH-003',
    warehouseId: 'WH-A',
    completionRequestId: 'CMP-T18-2',
    partialCompletionConfirmed: false,
  });
  assert.equal(cmp2.success, true);
  assert.equal(cmp2.completionRecord?.finalConfirmedCount, 4);
  assert.equal(cmp2.completionRecord?.finalUnreceivedCount, 0);
  assert.equal(cmp2.completionRecord?.finalNewlyCancelledCount, 0);
  assert.equal(getBatch(repo, 'BATCH-003').completionHistory.length, 2);
});

// ============================================================================
// P9-T19: ARCHITECTURE, REGISTRY, BASELINES & 11-FRAME TRACEABILITY
// ============================================================================
runTest('P9_ARCHITECTURE', 'P9-T19_REGISTRY_PHASE_05C_BASELINE_AND_11_NODE_TRACEABILITY', () => {
  registerP8Routes();

  // P9 reuses P8 routes — no standalone P9 routes or extra Main Menu items
  const extendedRoutes = listExtendedModuleRoutes();
  assert.equal(
    extendedRoutes.filter((r) => r.moduleId === 'P9').length,
    0
  );
  assert.equal(ROUTE_REGISTRY['/epc-batches'].routeId, P8_ROUTE_IDS.LIST);
  assert.equal(
    defaultRouteRegistry.resolveRouteDefinition(P8_ROUTE_PATHS.DETAIL).routeId,
    P8_ROUTE_IDS.DETAIL
  );
  assert.equal(
    MAIN_MENU_ITEMS.filter((m) => m.entryRoute === '/epc-batches').length,
    1
  );

  // MODULE_REGISTRY statuses
  assert.equal(
    MODULE_REGISTRY.P8.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P9.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(MODULE_REGISTRY.P9.sourceNodeIds.length, 11);
  assert.equal(MODULE_REGISTRY.P9.implementationVersion, '1.8.0-phase05c');
  assert.equal(
    MODULE_REGISTRY.P6.implementationStatus,
    ModuleImplementationStatus.DISABLED_CANCELLED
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

  // Live PHASE_06_BASELINE passes against live MODULE_REGISTRY
  const liveCheck = verifyFoundationInvariants(PHASE_06_BASELINE);
  assert.equal(
    liveCheck.allPassed,
    true,
    `PHASE_06_BASELINE failed: ${JSON.stringify(
      liveCheck.results.filter((r) => !r.passed)
    )}`
  );

  // Historical PHASE_05C_BASELINE still verifiable against historical snapshot
  const phase05CSnapshot = {
    ...MODULE_REGISTRY,
    P10: {
      ...MODULE_REGISTRY.P10,
      implementationStatus: ModuleImplementationStatus.PENDING_MODULE,
    },
  };
  assert.equal(
    verifyFoundationInvariants(PHASE_05C_BASELINE, phase05CSnapshot).allPassed,
    true
  );

  // Historical PHASE_05B_BASELINE still verifiable against historical snapshot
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
  assert.equal(
    verifyFoundationInvariants(PHASE_05B_BASELINE, phase05BSnapshot).allPassed,
    true
  );

  // P8 1251:1411 disposition explicitly updated to SUPERSEDED_BY_P9_COMPLETED_DETAIL
  const p8S26 = P8_SOURCE_NODE_REGISTRY.find((n) => n.nodeId === '1251:1411');
  assert.equal(p8S26?.disposition, 'SUPERSEDED_BY_P9_COMPLETED_DETAIL');

  // P9 11-frame traceability, 30 decisions, 15 unresolved production rules
  assert.equal(P9_FIGMA_SOURCE_META.fileKey, 'm9VMYDPKzomJGauf7cBuSq');
  assert.equal(P9_FIGMA_SOURCE_META.pageNodeId, '429:7');
  assert.equal(P9_FIGMA_SOURCE_META.sectionNodeId, '429:4036');
  assert.equal(P9_FIGMA_SOURCE_META.frameCount, 11);
  assert.equal(P9_SOURCE_NODE_REGISTRY.length, 11);
  assert.equal(P9_SOURCE_COVERAGE_MATRIX.length, 11);
  assert.equal(P9_PROTOTYPE_DECISIONS.length, 30);
  assert.equal(P9_UNRESOLVED_PRODUCTION_RULES.length, 15);
  assert.ok(P9_BUSINESS_RULE_REGISTER.length >= 9);
});

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const passedCount = results.filter((r) => r.passed).length;
const failedTests = results.filter((r) => !r.passed);

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.8.0 — Phase 05C P9 (M4-F7 Mở lại lô Hoàn thành) Automated Verification Suite',
      total: results.length,
      passed: passedCount,
      failed: failedTests.length,
      notRun: 1,
      interactiveBrowserQc: {
        id: 'P9-QC-BROWSER_DEMO19_320_392_440',
        status: 'NOT_RUN',
        reason:
          'CLI test environment does not run an interactive headless browser viewport check (320px/392px/440px). Visual responsiveness verified structurally in TSX; interactive browser QC remains NOT_RUN.',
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
