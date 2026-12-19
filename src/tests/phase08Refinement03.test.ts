/**
 * Phase 08 — Human-Led UI/UX Refinement #03 Executable Test Suite
 *
 * Verifies all four Human BA-approved requirements (REQ-01 .. REQ-04) & AC-01 .. AC-21:
 * - REQ-01: Global removal of visible simulation scenario selectors from all 8 Scanning Screens
 *   & automatic simulation diversity without compromising authoritative business validation,
 *   session stability, Draft Recovery, P8/P9 real-time confirmation/revocation, or P10 guards.
 * - REQ-02: P10 EPC Detail SKU Information Block visual prominence & hierarchy.
 * - REQ-03: Global Adaptive Floating Action Menu (default expanded, scroll-aware collapse &
 *   500ms auto-expand on scroll stop, zero darkened backdrop, modal & keyboard safeguards).
 * - REQ-04: Complete removal of redundant manual save confirmation checkbox on P10 EPC Detail.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ADAPTIVE_FAB_SCROLL_IDLE_MS,
  isMeaningfulVerticalScroll,
} from '../components/shared/useAdaptiveFloatingMenu';
import {
  BatchScanMethod,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  createSeededRandom,
  resetAutoScanSimulationHistory,
  selectAutomaticScanScenario,
} from '../services/scanner/autoScanSimulationService';
import {
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  extractRetainedEpcCodes,
  removeRawScanObservations,
} from '../services/scanner/rawScanSessionUtils';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import {
  ensureP1MasterFixturesSeeded,
  P1_SCAN_SCENARIOS,
} from '../modules/transfer-out/services/transferFixtureProvider';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { validateDisposalScanBatch } from '../modules/epc-disposal/services/disposalEpcValidator';
import { buildP7ScanScenarios } from '../modules/epc-disposal/services/disposalFixtureProvider';
import { BatchRealtimeScannerController } from '../modules/epc-batch/services/batchRealtimeScannerController';
import {
  buildP8ScanScenarios,
  ensureP8BatchFixturesSeeded,
} from '../modules/epc-batch/services/batchFixtureProvider';
import { startBatchReconciliation } from '../modules/epc-batch/services/batchReconciliationService';
import {
  buildP10RfidScanScenarios,
  ensureP10FixturesSeeded,
} from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  buildP5ScanScenarios,
  P5ScanScenarioId,
} from '../modules/stocktake/services/stocktakeFixtureProvider';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  StocktakeDocument,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../domain/models/stocktake';

function buildSeededTestRepo(): MockDomainRepository {
  const repo = new MockDomainRepository();
  ensureP1MasterFixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

const WORKSPACE_ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(WORKSPACE_ROOT, relPath), 'utf8');
}

function listFilesRecursive(dirRelPath: string, ext: string): string[] {
  const results: string[] = [];
  const root = path.join(WORKSPACE_ROOT, dirRelPath);
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(ext)) {
        results.push(path.relative(WORKSPACE_ROOT, full));
      }
    }
  };
  walk(root);
  return results;
}

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(id: string, name: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, name, passed: true });
    console.log(`  PASS  ${id}: ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, error: msg });
    console.error(`  FAIL  ${id}: ${name}\n        ${msg}`);
  }
}

console.log(
  '\n=== Phase 08 Refinement #03 — Global Raw Simulation, Adaptive FAB & P10 EPC Detail ===\n'
);

const ALL_EIGHT_SCANNER_FILES = [
  'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
  'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
  'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
  'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
  'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
  'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
];

// ---------------------------------------------------------------------------
// R03-T01 (AC-01, AC-02): Zero visible scenario selectors across ALL 8 scanners
// ---------------------------------------------------------------------------
runTest(
  'R03-T01',
  'All 8 applicable Scanning Screens remove visible scenario selectors and wire selectAutomaticScanScenario',
  () => {
    for (const filePath of ALL_EIGHT_SCANNER_FILES) {
      const src = readSource(filePath);
      assert(
        !src.includes('Kịch bản mô phỏng'),
        `${filePath} still exposes visible "Kịch bản mô phỏng" text`
      );
      assert(
        !src.includes('Chọn kịch bản'),
        `${filePath} still exposes visible "Chọn kịch bản" text`
      );
      assert(
        !src.includes('<select'),
        `${filePath} still renders a visible <select> scenario dropdown`
      );
      assert(
        !src.includes('qrQuickScenarios'),
        `${filePath} still renders named QR quick scenario buttons`
      );
      assert(
        src.includes('selectAutomaticScanScenario'),
        `${filePath} must use selectAutomaticScanScenario for automatic simulation diversity`
      );
    }

    // Verify P8 QR Scanner keeps a single neutral automatic trigger + manual input + isolated QR Search
    const p8QrSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8QrSrc.includes('Quét mã QR mô phỏng') &&
        p8QrSrc.includes('Nhập mã EPC từ QR...') &&
        p8QrSrc.includes('applyQrSearchResult'),
      'EpcBatchQrScannerScreen must expose neutral automatic QR trigger, manual QR input, and isolated QR search'
    );

    // Verify P1 scanner also removed transient validation toast banner during raw scanning
    const p1Src = readSource(
      'src/modules/transfer-out/screens/TransferScannerScreen.tsx'
    );
    assert(
      !p1Src.includes('lastFeedback'),
      'TransferScannerScreen must not show validation feedback toast during raw scanning'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T02 (AC-01 / Scope Boundary): Excluded workflows untouched
// ---------------------------------------------------------------------------
runTest(
  'R03-T02',
  'Excluded screens (P4 Radar, P3/P5 QR Location, QR Search Modal) remain intact',
  () => {
    const radarSrc = readSource(
      'src/modules/epc-radar/screens/RadarSearchingScreen.tsx'
    );
    assert(
      radarSrc.includes('RadarSimulationControls'),
      'P4 Radar Simulation Controls are explicitly excluded by REQ-01 and must remain intact'
    );

    const qrSearchModalSrc = readSource(
      'src/components/shared/EpcQrSearchModal.tsx'
    );
    assert(
      qrSearchModalSrc.includes('EPC_QR_SEARCH_INTENT') &&
        qrSearchModalSrc.includes('Quét QR tìm EPC'),
      'QR-assisted Search modal must remain untouched'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T03 (AC-02, AC-04, AC-06): Automatic simulation diversity & exclusion rules
// ---------------------------------------------------------------------------
runTest(
  'R03-T03',
  'selectAutomaticScanScenario diversifies consecutive sessions, excludes unavailable/failure-injection presets, and supports seeded determinism',
  () => {
    resetAutoScanSimulationHistory();

    // 1. Diversity across independent sessions for P1
    const p1Candidates = Object.values(P1_SCAN_SCENARIOS);
    assert(p1Candidates.length >= 2, 'P1 must have multiple realistic scenarios');
    const rng = createSeededRandom(20260410);
    const chosenIds: string[] = [];
    for (let i = 0; i < p1Candidates.length; i++) {
      const picked = selectAutomaticScanScenario(p1Candidates, {
        moduleKey: 'TEST_P1_DIVERSITY',
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
        randomFn: rng,
      });
      assert(picked !== null, 'Expected a non-null P1 scenario');
      chosenIds.push(picked!.id);
    }
    const uniqueCount = new Set(chosenIds).size;
    assert(
      uniqueCount === p1Candidates.length,
      `Expected full cycle diversity (${p1Candidates.length} unique scenarios), got ${uniqueCount}: ${chosenIds.join(', ')}`
    );

    // Next session after full cycle must not immediately repeat the last scenario
    const nextAfterCycle = selectAutomaticScanScenario(p1Candidates, {
      moduleKey: 'TEST_P1_DIVERSITY',
      hasObservations: (sc) =>
        sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      randomFn: rng,
    });
    assert(
      nextAfterCycle !== null &&
        nextAfterCycle.id !== chosenIds[chosenIds.length - 1],
      'Post-cycle session should avoid immediate back-to-back repeat'
    );

    // 2. Artificial failure injection & unavailable filtering (P5)
    const repo = buildSeededTestRepo();
    const dataset = repo.getSnapshot();
    const whId = dataset.warehouses[0].id;
    const sampleLoc =
      dataset.locations.find((l) => l.warehouseId === whId) ??
      dataset.locations[0];
    const locEpcs = dataset.epcs.filter(
      (e) => e.warehouseId === whId && e.locationId === sampleLoc.id
    );
    const mockDraftStocktake: StocktakeDocument = {
      id: 'ST-TEST-R03',
      documentCode: 'KK-R03-001',
      documentType: 'STOCKTAKE',
      warehouseId: whId,
      status: StocktakeStatus.DRAFT,
      createdAt: '2026-04-10T08:00:00.000Z',
      updatedAt: '2026-04-10T08:00:00.000Z',
      snapshotCapturedAt: '2026-04-10T08:00:00.000Z',
      completedAt: null,
      finalSummary: null,
      correctionIntents: [],
      selectedLocations: [
        {
          locationId: sampleLoc.id,
          binName: sampleLoc.name,
          parentLocationPath: sampleLoc.code,
          locationPathSnapshot: sampleLoc.name,
          expectedEpcs: locEpcs.map((e) => ({
            epcId: e.id,
            epcCode: e.epcCode,
            skuId: e.skuId,
            skuCode: e.skuId,
            productName: e.skuId,
            warehouseIdAtSnapshot: whId,
            locationIdAtSnapshot: sampleLoc.id,
            lifecycleStateAtSnapshot: e.lifecycleState,
          })),
          expectedSkuGroups: [],
          snapshotIntegrityIssues: [],
          progressStatus: StocktakeLocationProgressStatus.NOT_SCANNED,
          confirmedResult: null,
          confirmedAt: null,
        },
      ],
    };
    const p5Candidates = buildP5ScanScenarios(dataset, {
      activeWarehouseId: whId,
      document: mockDraftStocktake,
      locationEntry: mockDraftStocktake.selectedLocations[0],
    });
    for (let i = 0; i < 12; i++) {
      const picked = selectAutomaticScanScenario(p5Candidates, {
        moduleKey: 'TEST_P5_EXCLUDE',
        excludeIds: [
          P5ScanScenarioId.P5_ANALYSIS_FAILURE,
          P5ScanScenarioId.P5_EMPTY_LOCATION,
        ],
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
        randomFn: createSeededRandom(100 + i),
      });
      assert(picked !== null, 'Expected eligible P5 scenario');
      assert(
        !picked!.injectAnalysisFailure &&
          picked!.id !== P5ScanScenarioId.P5_ANALYSIS_FAILURE &&
          picked!.id !== P5ScanScenarioId.P5_EMPTY_LOCATION,
        `Automatic P5 simulation must never select artificial failure/empty preset (got ${picked!.id})`
      );
    }

    // 3. Deterministic seeded reproducibility
    resetAutoScanSimulationHistory('TEST_SEED_A');
    resetAutoScanSimulationHistory('TEST_SEED_B');
    const runA = selectAutomaticScanScenario(p1Candidates, {
      moduleKey: 'TEST_SEED_A',
      randomFn: createSeededRandom(999),
    });
    const runB = selectAutomaticScanScenario(p1Candidates, {
      moduleKey: 'TEST_SEED_B',
      randomFn: createSeededRandom(999),
    });
    assert(
      runA?.id === runB?.id,
      'Same seed must produce deterministic scenario selection for automated QC'
    );

    resetAutoScanSimulationHistory();
  }
);

// ---------------------------------------------------------------------------
// R03-T04 (AC-03, AC-04, AC-06): Authoritative validation invariance & removal exclusion
// ---------------------------------------------------------------------------
runTest(
  'R03-T04',
  'Authoritative validation stays deterministic regardless of automatic simulation and strictly excludes removed EPCs',
  () => {
    const repo = buildSeededTestRepo();
    const dataset = repo.getSnapshot();
    const snapshotBefore = JSON.stringify(dataset.epcs);

    // P1: Classify every EPC from an automatically picked scenario twice -> exact same outcome
    const p1Chosen = selectAutomaticScanScenario(
      Object.values(P1_SCAN_SCENARIOS),
      {
        moduleKey: 'TEST_P1_VALID',
        randomFn: createSeededRandom(42),
      }
    )!;
    const sampleCode = p1Chosen.initialBurst[0];
    const whId = dataset.warehouses[0].id;
    const eval1 = classifyEpcForP1(
      dataset,
      sampleCode,
      whId,
      '2026-04-10T10:00:00.000Z',
      null
    );
    const eval2 = classifyEpcForP1(
      dataset,
      sampleCode,
      whId,
      '2026-04-10T10:00:00.000Z',
      null
    );
    assert(
      eval1.validationOutcome === eval2.validationOutcome &&
        eval1.validationReason === eval2.validationReason,
      'P1 authoritative validation must be 100% deterministic'
    );

    // P7: Removal from raw scan buffer strictly excludes removed EPC from downstream validation
    const p7Scenarios = buildP7ScanScenarios(dataset, whId);
    const p7Chosen = selectAutomaticScanScenario(p7Scenarios, {
      moduleKey: 'TEST_P7_VALID',
      hasObservations: (sc) => sc.epcCodes.length >= 2,
      randomFn: createSeededRandom(7),
    })!;
    let buf = createEmptyRawScanSessionBuffer();
    for (const code of p7Chosen.epcCodes) {
      buf = appendRawScanObservation(
        buf,
        { epcCode: code },
        { deduplicateByEpc: true, newestFirst: true }
      ).state;
    }
    const removedObs = buf.observations[0];
    buf = removeRawScanObservations(buf, [removedObs.observationId]).state;
    const retained = extractRetainedEpcCodes(buf.observations);
    assert(
      !retained.includes(removedObs.epcCode),
      'Removed EPC must not appear in retained recorded codes'
    );
    const disposalValidation = validateDisposalScanBatch(
      dataset,
      retained,
      whId
    );
    assert(
      !disposalValidation.items.some((i) => i.epcCode === removedObs.epcCode),
      'Removed EPC must never enter P7 downstream validation payload'
    );

    // Verify zero mutation of canonical EPC Master during automatic simulation & validation
    const snapshotAfter = JSON.stringify(dataset.epcs);
    assert(
      snapshotBefore === snapshotAfter,
      'Automatic simulation and validation must never mutate canonical EPC Master'
    );

    // Verify P10 fixture provider still yields valid scenarios for automatic selection
    const p10Scenarios = buildP10RfidScanScenarios(dataset, whId);
    const p10Picked = selectAutomaticScanScenario(p10Scenarios, {
      moduleKey: 'TEST_P10_VALID',
      hasObservations: (sc) =>
        sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      randomFn: createSeededRandom(11),
    });
    assert(
      p10Picked !== null && p10Picked.initialBurst.length > 0,
      'P10 automatic scenario selection must pick a populated realistic scenario'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T05 (AC-05, AC-06): P8/P9 real-time confirmation & atomic revocation preserved
// ---------------------------------------------------------------------------
runTest(
  'R03-T05',
  'P8/P9 real-time durable confirmation & atomic revocation work seamlessly with automatically selected scenarios',
  () => {
    const repo = buildSeededTestRepo();
    const scanner = new ScanSimulationService();
    const actor = DEFAULT_DEMO_ACTOR;
    let dataset = repo.getSnapshot();
    const typedBatches = dataset.epcBatches.filter(isEpcBatchDocument);
    let batch = typedBatches.find(
      (b) => b.status === EpcBatchStatus.RECONCILING
    );
    if (!batch) {
      const sentBatch = typedBatches.find(
        (b) => b.status === EpcBatchStatus.SENT_TO_SUPPLIER
      );
      assert(sentBatch, 'Seed dataset must include an EPC Batch');
      const startRes = startBatchReconciliation(repo, {
        batchId: sentBatch!.id,
        activeWarehouseId: sentBatch!.warehouseId,
        actor,
      });
      assert(
        startRes.success,
        `Failed to start batch reconciliation: ${startRes.errorMessage ?? ''}`
      );
      dataset = repo.getSnapshot();
      batch = dataset.epcBatches
        .filter(isEpcBatchDocument)
        .find((b) => b.id === sentBatch!.id);
    }
    assert(
      batch && batch.status === EpcBatchStatus.RECONCILING,
      'Test batch must be in RECONCILING state'
    );

    const scenarios = buildP8ScanScenarios(dataset, batch!).filter(
      (s) => s.id !== 'P8_QR_VALID' && s.id !== 'P8_QR_INVALID'
    );
    const chosen = selectAutomaticScanScenario(scenarios, {
      moduleKey: 'TEST_P8_RT',
      hasObservations: (sc) => sc.events.length > 0,
      randomFn: createSeededRandom(3),
    });
    assert(chosen && chosen.events.length > 0, 'Expected eligible P8 RFID scenario');

    const controller = new BatchRealtimeScannerController({
      repository: repo,
      scannerService: scanner,
      batchId: batch!.id,
      activeWarehouseId: batch!.warehouseId,
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: getBatchReconciliationRevision(batch!),
      actor,
      autoStart: true,
    });

    for (const evt of chosen!.events) {
      controller.injectScan(evt.rawValue, Boolean(evt.explicitLogicalDuplicate));
    }

    const stateAfterScan = controller.getState();
    assert(
      stateAfterScan.confirmedValidResults.length +
        stateAfterScan.uncommittedInvalidObservations.length >
        0,
      'P8 real-time scanner must process automatically simulated events immediately'
    );

    // If any tag was confirmed valid, verify atomic revocation restores prior state
    if (stateAfterScan.confirmedValidResults.length > 0) {
      const target = stateAfterScan.confirmedValidResults[0];
      const revokeRes = controller.revokeConfirmedTags([target.tagId]);
      assert(
        revokeRes.success && revokeRes.revokedCount === 1,
        'Confirmed tag must remain atomically revocable after automatic simulation'
      );
      const afterRevoke = controller.getState();
      assert(
        !afterRevoke.confirmedValidResults.some((r) => r.tagId === target.tagId),
        'Revoked tag must be removed from current session confirmed list'
      );
    }

    controller.dispose();
  }
);

// ---------------------------------------------------------------------------
// R03-T06 (AC-06, AC-21): P10 pure Raw Scanning + Notice 1626:14 & P5 zero-capture
// ---------------------------------------------------------------------------
runTest(
  'R03-T06',
  'P10 pure Raw Scanning + Notice 1626:14 (NO Radar) and P5 immutable snapshot / zero-capture confirmation remain intact',
  () => {
    const p10ScannerSrc = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      p10ScannerSrc.includes('ContinuousRfidScanStream') &&
        p10ScannerSrc.includes('hideSkuMetadataLine') &&
        !p10ScannerSrc.includes('hasBlockingInvalids') &&
        !p10ScannerSrc.includes('Xem EPC cần xử lý') &&
        !p10ScannerSrc.includes('data-p10-blocker-dialog="true"'),
      'P10 scanner must use pure Raw Scanning without pre-record invalid blockers'
    );
    assert(
      !p10ScannerSrc.includes('Tìm EPC') &&
        !p10ScannerSrc.includes('openContextualRadar'),
      'P10 scanner must remain strictly Notice 1626:14 compliant (NO Radar)'
    );

    const p5ScannerSrc = readSource(
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx'
    );
    assert(
      p5ScannerSrc.includes('zeroConfirmOpen') &&
        p5ScannerSrc.includes('isZeroCaptureConfirmed') &&
        p5ScannerSrc.includes('P5ScanScenarioId.P5_ANALYSIS_FAILURE'),
      'P5 scanner must preserve zero-capture confirmation and exclude P5_ANALYSIS_FAILURE from auto simulation'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T07 (AC-07, AC-08, AC-09): P10 EPC Detail SKU Information Block polish
// ---------------------------------------------------------------------------
runTest(
  'R03-T07',
  'P10 ReceivingEpcDetailScreen SKU Information Block has distinct light-blue prominence, clear typography, and semantic bold metrics',
  () => {
    const detailSrc = readSource(
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx'
    );
    assert(
      detailSrc.includes('data-p10-sku-info-block="true"') &&
        detailSrc.includes('bg-[#EFF6FF]') &&
        detailSrc.includes('border-[#93C5FD]') &&
        detailSrc.includes('border-[#BFDBFE]'),
      'SKU Info Block must render a clearly distinguished light-blue card with visible blue border and subtle divider'
    );
    assert(
      detailSrc.includes('text-[17px]') &&
        detailSrc.includes('font-bold text-[#0F172A]') &&
        detailSrc.includes('text-[18px]') &&
        detailSrc.includes('tabular-nums'),
      'SKU Info Block must display strong SKU code hierarchy and large bold tabular quantity metrics'
    );
    assert(
      detailSrc.includes('Dự kiến') &&
        detailSrc.includes('Đã nhận') &&
        detailSrc.includes('Còn lại') &&
        detailSrc.includes('text-[#008236]') &&
        detailSrc.includes("text-[#EA580C]"),
      'SKU Info Block must preserve all 3 semantic metrics with green Đã nhận and orange Còn lại when positive'
    );
    assert(
      detailSrc.includes('Hợp lệ (') &&
        detailSrc.includes('Không hợp lệ (') &&
        detailSrc.includes('EpcListSearchBar') &&
        detailSrc.includes('Tìm EPC'),
      'EPC Detail tabs, search bar, and row actions must remain untouched'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T08 (AC-10..AC-15): Adaptive Floating Action Menu hook pure behavior & contract
// ---------------------------------------------------------------------------
runTest(
  'R03-T08',
  'useAdaptiveFloatingMenu enforces default expanded state, meaningful vertical scroll detection (up & down), 500ms idle re-expand, and modal/keyboard safeguards',
  () => {
    assert(
      ADAPTIVE_FAB_SCROLL_IDLE_MS === 500,
      `Expected scroll idle re-expand delay of 500ms, got ${ADAPTIVE_FAB_SCROLL_IDLE_MS}`
    );

    // Scroll down & scroll up meaningful delta checks
    assert(
      isMeaningfulVerticalScroll(0, 12) === true,
      'Downward scroll of 12px must count as meaningful vertical scroll'
    );
    assert(
      isMeaningfulVerticalScroll(120, 95) === true,
      'Upward scroll of 25px must count as meaningful vertical scroll'
    );
    assert(
      isMeaningfulVerticalScroll(50, 51) === false,
      'Sub-threshold 1px micro-jitter must not trigger collapse'
    );
    assert(
      isMeaningfulVerticalScroll(undefined, 0) === false,
      'Initial scrollTop=0 must not trigger collapse'
    );
    assert(
      isMeaningfulVerticalScroll(undefined, 10) === true,
      'First scroll event moving to 10px must trigger collapse'
    );

    const hookSrc = readSource(
      'src/components/shared/useAdaptiveFloatingMenu.ts'
    );
    assert(
      hookSrc.includes('useState<boolean>(!hidden)') &&
        hookSrc.includes("document.addEventListener('scroll', handleScrollEvent") &&
        hookSrc.includes('capture: true') &&
        hookSrc.includes('visualViewport') &&
        hookSrc.includes("e.key === 'Escape'") &&
        hookSrc.includes('isInsideDialogOrModal'),
      'useAdaptiveFloatingMenu must default expanded, listen on window + capturing document scroll, guard dialogs & virtual keyboard, and handle Escape'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T09 (AC-10..AC-15): Global Adaptive FAB coverage across shared + 4 list FABs
// ---------------------------------------------------------------------------
runTest(
  'R03-T09',
  'GlobalFloatingActionMenu and all 4 list-screen Speed-Dial FABs adopt Adaptive Floating Menu with ZERO darkened backdrop',
  () => {
    const ALL_FAB_FILES = [
      'src/components/shared/GlobalFloatingActionMenu.tsx',
      'src/modules/packing-receiving/components/P10CreateReceiptSpeedDialFab.tsx',
      'src/modules/transfer-out/screens/TransferOutboundListScreen.tsx',
      'src/modules/stocktake/screens/StocktakeListScreen.tsx',
      'src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx',
    ];

    for (const filePath of ALL_FAB_FILES) {
      const src = readSource(filePath);
      assert(
        src.includes('useAdaptiveFloatingMenu'),
        `${filePath} must use shared useAdaptiveFloatingMenu hook`
      );
      assert(
        src.includes('data-adaptive-fab="true"') &&
          src.includes('data-fab-state='),
        `${filePath} must expose data-adaptive-fab and data-fab-state attributes`
      );
      assert(
        !src.includes('bg-black/35') &&
          !src.includes('bg-black/25') &&
          !src.includes('backdrop-blur') &&
          !src.includes('global-fab-backdrop'),
        `${filePath} must NOT render any darkened backdrop or dimmed overlay behind expanded floating actions`
      );
      assert(
        src.includes('pointer-events-none') &&
          src.includes('pointer-events-auto'),
        `${filePath} must keep outer floating wrapper non-blocking (pointer-events-none)`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// R03-T10 (AC-16, AC-17, AC-18): Redundant manual save confirmation checkbox removed
// ---------------------------------------------------------------------------
runTest(
  'R03-T10',
  'Redundant "Chế độ xác nhận lưu thủ công" checkbox is completely removed while explicit "Lưu & Tiếp tục" save action is preserved',
  () => {
    const allTsxFiles = listFilesRecursive('src', '.tsx');
    for (const filePath of allTsxFiles) {
      const src = readSource(filePath);
      assert(
        !src.includes('Chế độ xác nhận lưu thủ công'),
        `${filePath} still renders redundant manual save confirmation checkbox`
      );
    }

    const detailSrc = readSource(
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx'
    );
    assert(
      detailSrc.includes("label: 'Lưu & Tiếp tục'") &&
        !detailSrc.includes('setEpcDetailStrictEditMode'),
      'ReceivingEpcDetailScreen must preserve explicit "Lưu & Tiếp tục" action and remove checkbox toggle'
    );
  }
);

// ---------------------------------------------------------------------------
// R03-T11 (AC-19, AC-20, AC-21): Global governance & preservation of Phase 08 #01/#01.1/#02
// ---------------------------------------------------------------------------
runTest(
  'R03-T11',
  'Preserves zero <footer> tags, zero localStorage.clear(), version 2.0.8, and Phase 08 Refinements #01/#01.1/#02',
  () => {
    const pkg = JSON.parse(readSource('package.json'));
    assert(
      pkg.version === '2.0.8',
      `package.json version must stay 2.0.8, got ${pkg.version}`
    );

    const moduleFiles = listFilesRecursive('src/modules', '.tsx');
    for (const filePath of moduleFiles) {
      const src = readSource(filePath);
      assert(
        !/<footer[\s>]/.test(src),
        `${filePath} must not reintroduce <footer> elements`
      );
    }

    const allSrcFiles = [
      ...listFilesRecursive('src', '.ts'),
      ...listFilesRecursive('src', '.tsx'),
    ];
    for (const filePath of allSrcFiles) {
      if (filePath.startsWith('src/tests/') || filePath.startsWith('src/docs/'))
        continue;
      const codeOnly = readSource(filePath)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      assert(
        !codeOnly.includes('localStorage.clear('),
        `${filePath} must never call localStorage.clear()`
      );
    }

    // Confirm Phase 08 #01.1/#05 PackingListCard & #02/#04 SupplierReceivingEditorScreen remain intact
    const plCardSrc = readSource(
      'src/modules/packing-receiving/components/PackingListCard.tsx'
    );
    assert(
      plCardSrc.includes("'data-packing-list-card': 'true'") &&
        plCardSrc.includes('P10DocumentListCard'),
      'Phase 08 #05 Unified PackingListCard must remain preserved'
    );

    const editorSrc = readSource(
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx'
    );
    assert(
      editorSrc.includes('Thông tin phiếu nhập') &&
        editorSrc.includes('Danh sách SKU RFID cần nhập'),
      'Phase 08 #02/#04 SupplierReceivingEditorScreen RFID visual refinement must remain preserved'
    );
  }
);

const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;
console.log(
  `\nResult: ${passedCount}/${results.length} passed, ${failedCount} failed.\n`
);
if (failedCount > 0) {
  process.exit(1);
}
