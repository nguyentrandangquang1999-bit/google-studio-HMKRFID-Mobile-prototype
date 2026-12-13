import assert from 'node:assert/strict';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  defaultRouteRegistry,
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import { verifyPermanentFoundationInvariants } from '../docs/implementationStatus';
import {
  RadarDeviceCapability,
  RadarEligibilityOutcome,
  RadarSearchState,
  RadarSignalBand,
} from '../domain/models/epcRadar';
import { LocationScanMode } from '../domain/models/locationTransfer';
import { TransferGoodsType } from '../domain/models/transfer';
import {
  P4_FIGMA_SOURCE_META,
  P4_PROTOTYPE_DECISIONS,
  P4_SOURCE_NODE_REGISTRY,
  P4_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/epc-radar/docs/p4Traceability';
import {
  P4_ROUTE_IDS,
  P4_ROUTE_PATHS,
  registerP4Routes,
} from '../modules/epc-radar/p4Routes';
import {
  getAudioCadenceSpec,
  RadarAudioController,
} from '../modules/epc-radar/services/radarAudioController';
import {
  evaluateRadarEligibility,
  formatNotActiveAtWarehouseWarning,
  formatUnknownEpcErrorMessage,
} from '../modules/epc-radar/services/radarEligibilityPolicy';
import { RadarSessionController } from '../modules/epc-radar/services/radarSessionController';
import {
  classifyRadarSignal,
  getRadarSignalPresentation,
  normalizeRadarSignalStrength,
} from '../modules/epc-radar/services/radarSignalPolicy';
import {
  pickRadarDemoCandidates,
  resolveQrPayloadForRadarTarget,
  resolveTargetEpcByCode,
  searchSelectableRadarEpcs,
} from '../modules/epc-radar/services/radarTargetResolver';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer as rawCompleteLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import {
  mergeP2ValidatedEpcs,
  validateScannedBatchForReceipt,
} from '../modules/transfer-in/services/receivingValidation';
import { completeRfidReceipt as rawCompleteRfidReceipt } from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound as rawCompleteTransferOutbound,
  createWorkingDraftFromSetup,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';

// R21-F05: Legacy test harness passes explicit authorized actor
const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeRfidReceipt: typeof rawCompleteRfidReceipt = (repo, params) =>
  rawCompleteRfidReceipt(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeTransferOutbound: typeof rawCompleteTransferOutbound = (
  repo,
  draft,
  actor = DEFAULT_DEMO_ACTOR,
  options
) => rawCompleteTransferOutbound(repo, draft, actor, options);
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
} from '../services/scanner/scannerContracts';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';

interface TestRecord {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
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
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function recordNotRun(group: string, id: string, detail: string): void {
  results.push({ id, group, status: 'NOT_RUN', detail });
}

function createSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: null });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

registerP4Routes();

// ============================================================================
// 1. KNOWN EPC SEARCH & SELECTION ACROSS ALL WAREHOUSES & LIFECYCLES
// ============================================================================
runTest(
  'P4_TARGET_SELECTION',
  'P4-T01_KNOWN_EPC_SEARCH_AND_SELECTION_ACROSS_ALL_WAREHOUSES',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    // Exact match with trimmed whitespace
    const exact = resolveTargetEpcByCode(snap, '  EPC-0008  ');
    assert.equal(exact.status, 'EXACT_MATCH');
    assert.equal(exact.target?.epcCode, 'EPC-0008');

    // Unambiguous case-insensitive match preserves canonical epcCode
    const lower = resolveTargetEpcByCode(snap, 'epc79661087');
    assert.equal(lower.status, 'EXACT_MATCH');
    assert.equal(lower.target?.epcCode, 'EPC79661087');

    // Partial code NEVER auto-selects an EPC
    const partial = resolveTargetEpcByCode(snap, 'EPC7966');
    assert.equal(partial.status, 'NOT_FOUND');
    assert.equal(partial.target, undefined);

    // Search dropdown includes EPCs across warehouses and lifecycles (SOLD, WH-B, IN_TRANSIT, LOST)
    const allOptions = searchSelectableRadarEpcs(snap, '', 'WH-A');
    assert.ok(allOptions.some((o) => o.epcCode === 'EPC79667098' && o.lifecycleState === 'SOLD'));
    assert.ok(allOptions.some((o) => o.warehouseId === 'WH-B'));
    assert.ok(allOptions.some((o) => o.lifecycleState === 'IN_TRANSIT'));
    // Active EPCs in activeWarehouseId are sorted ahead of non-active/other-warehouse EPCs
    assert.equal(allOptions[0].warehouseId, 'WH-A');
    assert.equal(allOptions[0].lifecycleState, 'ACTIVE');
  }
);

// ============================================================================
// 2. TH1 — UNKNOWN EPC BLOCKING ERROR (NO BYPASS VIA VẪN TÌM)
// ============================================================================
runTest(
  'P4_ELIGIBILITY',
  'P4-T02_UNKNOWN_EPC_BLOCKING_ERROR_NO_BYPASS',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    const blocked = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: null,
      enteredCode: 'EPC-FAKE',
      warningAccepted: false,
    });
    assert.equal(blocked.outcome, RadarEligibilityOutcome.BLOCKED_EPC_NOT_FOUND);
    assert.equal(blocked.allowedToStartDirectly, false);
    assert.equal(blocked.requiresWarning, false);
    assert.equal(blocked.errorMessage, formatUnknownEpcErrorMessage('EPC-FAKE'));

    // Even if warningAccepted = true is forced, unknown EPC remains strictly blocked
    const bypassAttempt = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: null,
      enteredCode: 'EPC-FAKE',
      warningAccepted: true,
    });
    assert.equal(
      bypassAttempt.outcome,
      RadarEligibilityOutcome.BLOCKED_EPC_NOT_FOUND
    );
    assert.equal(bypassAttempt.allowedToStartDirectly, false);
  }
);

// ============================================================================
// 3. TH2 — UNSUPPORTED DEVICE CAPABILITY DISABLES FEATURE (NO BYPASS)
// ============================================================================
runTest(
  'P4_ELIGIBILITY',
  'P4-T03_UNSUPPORTED_DEVICE_DISABLES_ALL_AND_NO_BYPASS',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const valid = resolveTargetEpcByCode(snap, 'EPC79661087').target!;

    const blocked = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_UNSUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: valid.epcId,
      enteredCode: valid.epcCode,
      warningAccepted: true,
    });
    assert.equal(
      blocked.outcome,
      RadarEligibilityOutcome.BLOCKED_DEVICE_UNSUPPORTED
    );
    assert.equal(blocked.allowedToStartDirectly, false);
    assert.equal(blocked.requiresWarning, false);
  }
);

// ============================================================================
// 4. ACTIVE SAME-WAREHOUSE ELIGIBILITY (INCLUDING UNASSIGNED LOCATION)
// ============================================================================
runTest(
  'P4_ELIGIBILITY',
  'P4-T04_ACTIVE_SAME_WAREHOUSE_ELIGIBILITY_INCLUDING_UNASSIGNED',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    // Assigned location EPC
    const assigned = resolveTargetEpcByCode(snap, 'EPC79661087').target!;
    assert.ok(assigned.locationId);
    const assignedRes = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: assigned.epcId,
      enteredCode: assigned.epcCode,
    });
    assert.equal(assignedRes.outcome, RadarEligibilityOutcome.ALLOWED_STANDARD);
    assert.equal(assignedRes.allowedToStartDirectly, true);
    assert.equal(assignedRes.requiresWarning, false);

    // Unassigned location EPC (locationId = null) is equally eligible for standard Radar
    const unassigned = resolveTargetEpcByCode(snap, 'EPC79669901').target!;
    assert.equal(unassigned.locationId, null);
    const unassignedRes = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: unassigned.epcId,
      enteredCode: unassigned.epcCode,
    });
    assert.equal(
      unassignedRes.outcome,
      RadarEligibilityOutcome.ALLOWED_STANDARD
    );
    assert.equal(unassignedRes.allowedToStartDirectly, true);
  }
);

// ============================================================================
// 5. TH3 — NON-ACTIVE OR WRONG-WAREHOUSE WARNING + VẪN TÌM
// ============================================================================
runTest(
  'P4_ELIGIBILITY',
  'P4-T05_NON_ACTIVE_AND_WRONG_WAREHOUSE_WARNING_AND_STILL_SEARCH',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    // 1. SOLD EPC
    const sold = resolveTargetEpcByCode(snap, 'EPC79667098').target!;
    assert.equal(sold.lifecycleState, 'SOLD');
    const soldWarn = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: sold.epcId,
      enteredCode: sold.epcCode,
      warningAccepted: false,
    });
    assert.equal(
      soldWarn.outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );
    assert.equal(
      soldWarn.warningMessage,
      formatNotActiveAtWarehouseWarning(sold.epcCode, sold.lifecycleState)
    );

    const soldContinue = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: sold.epcId,
      enteredCode: sold.epcCode,
      warningAccepted: true,
    });
    assert.equal(
      soldContinue.outcome,
      RadarEligibilityOutcome.ALLOWED_WITH_WARNING
    );
    assert.equal(soldContinue.allowedToStartDirectly, true);

    // 2. Wrong-warehouse ACTIVE EPC (WH-B searched while in WH-A)
    const whBEpc = resolveTargetEpcByCode(snap, 'EPC-B-79661087').target!;
    assert.equal(whBEpc.warehouseId, 'WH-B');
    const wrongWhWarn = evaluateRadarEligibility(snap, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: whBEpc.epcId,
      enteredCode: whBEpc.epcCode,
    });
    assert.equal(
      wrongWhWarn.outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );

    // 3. LOST and IN_TRANSIT EPCs both trigger warning (not unknown error)
    const lost = snap.epcs.find((e) => e.lifecycleState === 'LOST');
    const inTransit = snap.epcs.find((e) => e.lifecycleState === 'IN_TRANSIT');
    assert.ok(lost && inTransit);

    assert.equal(
      evaluateRadarEligibility(snap, {
        deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
        activeWarehouseId: 'WH-A',
        targetEpcId: lost.id,
        enteredCode: lost.epcCode,
      }).outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );
    assert.equal(
      evaluateRadarEligibility(snap, {
        deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
        activeWarehouseId: 'WH-A',
        targetEpcId: inTransit.id,
        enteredCode: inTransit.epcCode,
      }).outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );
  }
);

// ============================================================================
// 6. QR TARGET RESOLUTION (VALID, UNKNOWN, MALFORMED — ISOLATED FROM P3 QR)
// ============================================================================
runTest(
  'P4_QR_RESOLUTION',
  'P4-T06_QR_TARGET_RESOLUTION_VALID_UNKNOWN_MALFORMED',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    const validQr = resolveQrPayloadForRadarTarget(snap, 'EPC79661087');
    assert.equal(validQr.status, 'VALID');
    assert.equal(validQr.target?.epcCode, 'EPC79661087');

    // Known SOLD EPC QR still resolves as VALID selection (warning evaluated on Bật radar)
    const soldQr = resolveQrPayloadForRadarTarget(snap, 'EPC79667098');
    assert.equal(soldQr.status, 'VALID');
    assert.equal(soldQr.target?.lifecycleState, 'SOLD');

    // Unknown well-formed EPC QR -> UNKNOWN_EPC
    const unknownQr = resolveQrPayloadForRadarTarget(snap, 'EPC-FAKE');
    assert.equal(unknownQr.status, 'UNKNOWN_EPC');
    assert.equal(unknownQr.normalizedCode, 'EPC-FAKE');

    // P3 location QR code and malformed strings -> MALFORMED_QR (never calls P3 location validator)
    const p3LocQr = resolveQrPayloadForRadarTarget(snap, 'QR-LOC-A-R3-S2-B1');
    assert.equal(p3LocQr.status, 'MALFORMED_QR');

    const malformed = resolveQrPayloadForRadarTarget(snap, 'MALFORMED QR ###');
    assert.equal(malformed.status, 'MALFORMED_QR');
  }
);

// ============================================================================
// 7. SIGNAL NORMALIZATION & CLASSIFICATION BANDS (0 / 1-49 / 50-99 / 100)
// ============================================================================
runTest(
  'P4_SIGNAL_POLICY',
  'P4-T07_SIGNAL_NORMALIZATION_AND_BAND_CLASSIFICATION',
  () => {
    assert.equal(normalizeRadarSignalStrength(0), 0);
    assert.equal(normalizeRadarSignalStrength(30), 30);
    assert.equal(normalizeRadarSignalStrength(80), 80);
    assert.equal(normalizeRadarSignalStrength(100), 100);
    assert.equal(normalizeRadarSignalStrength(-1), null);
    assert.equal(normalizeRadarSignalStrength(101), null);
    assert.equal(normalizeRadarSignalStrength(Number.NaN), null);
    assert.equal(normalizeRadarSignalStrength(Number.POSITIVE_INFINITY), null);

    assert.equal(classifyRadarSignal(0), RadarSignalBand.NO_SIGNAL);
    assert.equal(classifyRadarSignal(1), RadarSignalBand.WEAK_SIGNAL);
    assert.equal(classifyRadarSignal(30), RadarSignalBand.WEAK_SIGNAL);
    assert.equal(classifyRadarSignal(49), RadarSignalBand.WEAK_SIGNAL);
    assert.equal(classifyRadarSignal(50), RadarSignalBand.STRONG_SIGNAL);
    assert.equal(classifyRadarSignal(80), RadarSignalBand.STRONG_SIGNAL);
    assert.equal(classifyRadarSignal(99), RadarSignalBand.STRONG_SIGNAL);
    assert.equal(classifyRadarSignal(100), RadarSignalBand.FOUND);

    assert.equal(
      getRadarSignalPresentation(RadarSignalBand.NO_SIGNAL).label,
      'Chưa phát hiện tín hiệu'
    );
    assert.equal(
      getRadarSignalPresentation(RadarSignalBand.WEAK_SIGNAL).beepCaption,
      '*Bíp chậm*'
    );
    assert.equal(
      getRadarSignalPresentation(RadarSignalBand.STRONG_SIGNAL).beepCaption,
      '*Bíp nhanh*'
    );
    assert.equal(
      getRadarSignalPresentation(RadarSignalBand.FOUND).label,
      'Đã tìm thấy!'
    );
  }
);

// ============================================================================
// 8. AUDIO CADENCE SPEC & NON-BROWSER SAFE LIFECYCLE
// ============================================================================
runTest(
  'P4_AUDIO_LOGIC',
  'P4-T08_AUDIO_CADENCE_SPEC_AND_SAFE_STOP',
  () => {
    const silent = getAudioCadenceSpec(RadarSignalBand.NO_SIGNAL);
    const weak = getAudioCadenceSpec(RadarSignalBand.WEAK_SIGNAL);
    const strong = getAudioCadenceSpec(RadarSignalBand.STRONG_SIGNAL);
    const found = getAudioCadenceSpec(RadarSignalBand.FOUND);

    assert.equal(silent.mode, 'SILENT');
    assert.equal(weak.mode, 'INTERMITTENT');
    assert.equal(strong.mode, 'INTERMITTENT');
    assert.ok(
      weak.intervalMs !== null &&
        strong.intervalMs !== null &&
        weak.intervalMs > strong.intervalMs,
      'Weak signal beep cadence must be distinctly slower than Strong signal cadence'
    );
    assert.equal(found.mode, 'CONTINUOUS');

    // Controller reports unavailability truthfully in headless Node without throwing
    const audio = new RadarAudioController();
    const init = audio.initFromUserGesture();
    assert.equal(init.available, false);
    assert.ok(init.unavailableReason);
    audio.setSignalBand(RadarSignalBand.STRONG_SIGNAL);
    audio.stopAll();
    assert.equal(audio.getStatus().playing, false);
    assert.equal(audio.getStatus().activeBand, RadarSignalBand.NO_SIGNAL);
    audio.dispose();
  }
);

// ============================================================================
// 9. RADAR SESSION FILTERING, FLUCTUATION & REPEATED MEASUREMENTS
// ============================================================================
runTest(
  'P4_RADAR_SESSION',
  'P4-T09_RADAR_SESSION_FILTERING_AND_REPEATED_UPDATES',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const target = resolveTargetEpcByCode(snap, 'EPC79661087').target!;
    const scanner = new ScanSimulationService();
    const controller = new RadarSessionController(scanner);

    const session = controller.startSession({
      activeWarehouseId: 'WH-A',
      target,
      warningMode: false,
      warningAccepted: false,
    });
    assert.equal(session.searchState, RadarSearchState.SEARCHING);
    assert.equal(session.signalStrength, 0);
    assert.equal(
      scanner.getSession(session.sharedScanSessionId)?.mode,
      ScannerMode.RADAR
    );

    // Reject wrong EPC, wrong session, wrong warehouse, and invalid signal
    assert.equal(
      controller.ingestMeasurement({
        radarSessionId: session.radarSessionId,
        epcCode: 'EPC79664093',
        warehouseId: 'WH-A',
        signalStrength: 80,
      }).reason,
      'TARGET_EPC_MISMATCH'
    );
    assert.equal(
      controller.ingestMeasurement({
        radarSessionId: 'RADAR-WRONG-SESSION',
        epcCode: target.epcCode,
        warehouseId: 'WH-A',
        signalStrength: 80,
      }).reason,
      'SESSION_MISMATCH'
    );
    assert.equal(
      controller.ingestMeasurement({
        radarSessionId: session.radarSessionId,
        epcCode: target.epcCode,
        warehouseId: 'WH-B',
        signalStrength: 80,
      }).reason,
      'WAREHOUSE_MISMATCH'
    );
    assert.equal(
      controller.ingestMeasurement({
        radarSessionId: session.radarSessionId,
        epcCode: target.epcCode,
        warehouseId: 'WH-A',
        signalStrength: 150,
      }).reason,
      'INVALID_SIGNAL_VALUE'
    );

    // Repeated measurements of the same target EPC fluctuate cleanly: 30 -> 80 -> 30 -> 0
    for (const [val, expectedBand] of [
      [30, RadarSignalBand.WEAK_SIGNAL],
      [80, RadarSignalBand.STRONG_SIGNAL],
      [30, RadarSignalBand.WEAK_SIGNAL],
      [0, RadarSignalBand.NO_SIGNAL],
    ] as const) {
      const res = controller.ingestMeasurement({
        radarSessionId: session.radarSessionId,
        epcCode: target.epcCode,
        warehouseId: 'WH-A',
        signalStrength: val,
      });
      assert.equal(res.accepted, true);
      assert.equal(res.snapshot?.signalStrength, val);
      assert.equal(res.snapshot?.signalBand, expectedBand);
      assert.equal(res.snapshot?.searchState, RadarSearchState.SEARCHING);
    }

    assert.equal(controller.getSnapshot()?.measurementCount, 4);
    assert.equal(scanner.getSessionEvents(session.sharedScanSessionId).length, 4);
  }
);

// ============================================================================
// 10. FOUND FREEZE & STOP / FRESH SESSION ISOLATION
// ============================================================================
runTest(
  'P4_RADAR_SESSION',
  'P4-T10_FOUND_FREEZES_RESULT_AND_STOP_CREATES_FRESH_SESSION',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const target = resolveTargetEpcByCode(snap, 'EPC79661087').target!;
    const scanner = new ScanSimulationService();
    const controller = new RadarSessionController(scanner);

    const s1 = controller.startSession({
      activeWarehouseId: 'WH-A',
      target,
      warningMode: false,
      warningAccepted: false,
    });

    const found = controller.ingestMeasurement({
      radarSessionId: s1.radarSessionId,
      epcCode: target.epcCode,
      warehouseId: 'WH-A',
      signalStrength: 100,
    });
    assert.equal(found.accepted, true);
    assert.equal(found.snapshot?.searchState, RadarSearchState.FOUND);
    assert.equal(found.snapshot?.signalBand, RadarSignalBand.FOUND);
    assert.equal(
      scanner.getSession(s1.sharedScanSessionId)?.state,
      ScanSessionState.STOPPED
    );

    // Further late measurements after FOUND are ignored
    const late = controller.ingestMeasurement({
      radarSessionId: s1.radarSessionId,
      epcCode: target.epcCode,
      warehouseId: 'WH-A',
      signalStrength: 30,
    });
    assert.equal(late.accepted, false);
    assert.equal(late.reason, 'SESSION_NOT_SEARCHING');
    assert.equal(controller.getSnapshot()?.signalStrength, 100);

    // Stop and restart creates a brand-new shared session starting at 0% (never resumes STOPPED)
    controller.stopSession();
    const s2 = controller.startSession({
      activeWarehouseId: 'WH-A',
      target,
      warningMode: false,
      warningAccepted: false,
    });
    assert.notEqual(s2.radarSessionId, s1.radarSessionId);
    assert.notEqual(s2.sharedScanSessionId, s1.sharedScanSessionId);
    assert.equal(s2.signalStrength, 0);
    assert.equal(s2.searchState, RadarSearchState.SEARCHING);

    // Late event from s1 cannot contaminate s2
    const staleEvent = controller.ingestMeasurement({
      radarSessionId: s1.radarSessionId,
      epcCode: target.epcCode,
      warehouseId: 'WH-A',
      signalStrength: 80,
    });
    assert.equal(staleEvent.accepted, false);
    assert.equal(staleEvent.reason, 'SESSION_MISMATCH');
    assert.equal(controller.getSnapshot()?.signalStrength, 0);
  }
);

// ============================================================================
// 11. FULL P1 -> P2 -> P3 -> P4 CROSS-MODULE INTEGRATION (READ-ONLY RADAR)
// ============================================================================
runTest(
  'P4_CROSS_MODULE',
  'P4-T11_P1_TO_P2_TO_P3_TO_P4_FULL_LIFECYCLE_INTEGRATION',
  () => {
    const repo = createSeededRepo();
    const initialSnap = repo.getSnapshot();
    const epcCode = 'EPC-0008';

    // Step 1 (P1): Dispatch EPC-0008 WH-A -> WH-B
    const p1Draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    p1Draft.recordedEpcs = [classifyEpcForP1(initialSnap, epcCode, 'WH-A')];
    const p1Res = completeTransferOutbound(repo, p1Draft);
    assert.equal(p1Res.success, true, p1Res.errorMessage);
    const dispatched = p1Res.document!;

    // Step 2 (P2): Receive EPC-0008 at WH-B (ACTIVE with locationId = null)
    const p2Val = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatched,
      [epcCode]
    );
    const p2Merged = mergeP2ValidatedEpcs([], [], p2Val);
    const p2Res = completeRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Merged.recordedValidEpcs,
      recordedInvalidEpcs: p2Merged.recordedInvalidEpcs,
    });
    assert.equal(p2Res.success, true, p2Res.errorMessage);

    // Step 2b (P4 on P2 unassigned EPC): Normal Radar eligibility at WH-B without locationId
    const snapAfterP2 = repo.getSnapshot();
    const targetAfterP2 = resolveTargetEpcByCode(snapAfterP2, epcCode).target!;
    assert.equal(targetAfterP2.warehouseId, 'WH-B');
    assert.equal(targetAfterP2.locationId, 'RECEIVING-BAY-B');
    assert.equal(
      evaluateRadarEligibility(snapAfterP2, {
        deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
        activeWarehouseId: 'WH-B',
        targetEpcId: targetAfterP2.epcId,
        enteredCode: epcCode,
      }).outcome,
      RadarEligibilityOutcome.ALLOWED_STANDARD
    );

    // Step 3 (P3): Assign EPC-0008 to WH-B bin LOC-B-R3-S2-B1
    const p3Batch = validateScannedBatchForLocationTransfer(snapAfterP2, {
      rawEpcCodes: [epcCode],
      activeWarehouseId: 'WH-B',
      destinationLocationId: 'LOC-B-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-FOR-P4-E2E',
      activeWarehouseId: 'WH-B',
      destinationLocationId: 'LOC-B-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true, p3Res.errorMessage);

    const snapBeforeP4 = repo.getSnapshot();
    const snapBeforeP4Json = JSON.stringify(snapBeforeP4);

    // Step 4a (P4 at WH-B): Normal Radar eligibility & simulated find to 100%
    const targetAtWhB = resolveTargetEpcByCode(snapBeforeP4, epcCode).target!;
    assert.equal(targetAtWhB.locationId, 'LOC-B-R3-S2-B1');
    const whBElig = evaluateRadarEligibility(snapBeforeP4, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-B',
      targetEpcId: targetAtWhB.epcId,
      enteredCode: epcCode,
    });
    assert.equal(whBElig.outcome, RadarEligibilityOutcome.ALLOWED_STANDARD);

    const scanner = new ScanSimulationService();
    const controller = new RadarSessionController(scanner);
    const sWhB = controller.startSession({
      activeWarehouseId: 'WH-B',
      target: targetAtWhB,
      warningMode: false,
      warningAccepted: false,
    });
    controller.ingestMeasurement({
      radarSessionId: sWhB.radarSessionId,
      epcCode,
      warehouseId: 'WH-B',
      signalStrength: 100,
    });
    assert.equal(controller.getSnapshot()?.searchState, RadarSearchState.FOUND);

    // Step 4b (P4 switched to WH-A): Triggers warning, allows Vẫn tìm, never transfers EPC back to WH-A
    const whAWarn = evaluateRadarEligibility(snapBeforeP4, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: targetAtWhB.epcId,
      enteredCode: epcCode,
      warningAccepted: false,
    });
    assert.equal(
      whAWarn.outcome,
      RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION
    );

    const whAContinue = evaluateRadarEligibility(snapBeforeP4, {
      deviceCapability: RadarDeviceCapability.RADAR_SUPPORTED,
      activeWarehouseId: 'WH-A',
      targetEpcId: targetAtWhB.epcId,
      enteredCode: epcCode,
      warningAccepted: true,
    });
    assert.equal(
      whAContinue.outcome,
      RadarEligibilityOutcome.ALLOWED_WITH_WARNING
    );

    // Complete shared domain dataset (EPC, location, inventory, P1/P2/P3 history) is 100% UNCHANGED
    assert.equal(JSON.stringify(repo.getSnapshot()), snapBeforeP4Json);
  }
);

// ============================================================================
// 12. STRICT READ-ONLY GUARANTEE (ZERO DOMAIN MUTATION ACROSS ALL FLOWS)
// ============================================================================
runTest(
  'P4_READ_ONLY',
  'P4-T12_STRICT_ZERO_DOMAIN_MUTATION_ACROSS_ALL_P4_FLOWS',
  () => {
    const repo = createSeededRepo();
    const beforeJson = JSON.stringify(repo.getSnapshot());
    const snap = repo.getSnapshot();

    // Run QR scan, unknown lookup, SOLD warning + found, stop, and demo picker
    resolveQrPayloadForRadarTarget(snap, 'EPC79667098');
    resolveQrPayloadForRadarTarget(snap, 'EPC-FAKE');
    resolveQrPayloadForRadarTarget(snap, 'MALFORMED ###');
    pickRadarDemoCandidates(snap, 'WH-A');

    const sold = resolveTargetEpcByCode(snap, 'EPC79667098').target!;
    const scanner = new ScanSimulationService();
    const controller = new RadarSessionController(scanner);
    const s = controller.startSession({
      activeWarehouseId: 'WH-A',
      target: sold,
      warningMode: true,
      warningAccepted: true,
    });
    controller.ingestMeasurement({
      radarSessionId: s.radarSessionId,
      epcCode: sold.epcCode,
      warehouseId: 'WH-A',
      signalStrength: 30,
    });
    controller.ingestMeasurement({
      radarSessionId: s.radarSessionId,
      epcCode: sold.epcCode,
      warehouseId: 'WH-A',
      signalStrength: 100,
    });
    controller.stopSession();
    controller.clearSession();

    const after = repo.getSnapshot();
    assert.equal(JSON.stringify(after), beforeJson);
    assert.equal(
      after.epcs.find((e) => e.epcCode === 'EPC79667098')?.lifecycleState,
      'SOLD'
    );
  }
);

// ============================================================================
// 13. DYNAMIC DEMO CANDIDATES DERIVED FROM LIVE SHARED DATASET
// ============================================================================
runTest(
  'P4_DEMO_CANDIDATES',
  'P4-T13_DEMO_CANDIDATES_DERIVED_FROM_SHARED_DATASET',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const candidatesA = pickRadarDemoCandidates(snap, 'WH-A');

    assert.ok(candidatesA.activeInWarehouse);
    assert.equal(candidatesA.activeInWarehouse?.warehouseId, 'WH-A');
    assert.equal(candidatesA.activeInWarehouse?.lifecycleState, 'ACTIVE');
    assert.ok(candidatesA.unassignedActiveInWarehouse);
    assert.equal(candidatesA.unassignedActiveInWarehouse?.locationId, null);
    assert.ok(candidatesA.soldEpc);
    assert.equal(candidatesA.soldEpc?.lifecycleState, 'SOLD');
    assert.ok(candidatesA.wrongWarehouseEpc);
    assert.notEqual(candidatesA.wrongWarehouseEpc?.warehouseId, 'WH-A');
    assert.ok(candidatesA.lostOrInTransitEpc);
    assert.equal(
      resolveTargetEpcByCode(snap, candidatesA.unknownCode).status,
      'NOT_FOUND'
    );
  }
);

// ============================================================================
// 14. ROUTES, MODULE REGISTRY, PHASE 03B BASELINE & 15-NODE TRACEABILITY
// ============================================================================
runTest(
  'P4_TRACEABILITY_AND_BASELINE',
  'P4-T14_ROUTES_REGISTRY_PHASE_03B_AND_15_NODE_TRACEABILITY',
  () => {
    // Foundation entry route preserved
    assert.equal(ROUTE_REGISTRY['/epc/radar'].routeId, P4_ROUTE_IDS.SETUP);
    assert.equal(ROUTE_REGISTRY['/epc/radar'].moduleId, 'P4');

    // Extended P4 routes registered cleanly
    const p4Extended = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P4'
    );
    assert.equal(p4Extended.length, 2);
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P4_ROUTE_PATHS.QR_SCANNER)
        .routeId,
      P4_ROUTE_IDS.QR_SCANNER
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P4_ROUTE_PATHS.SEARCHING)
        .routeId,
      P4_ROUTE_IDS.SEARCHING
    );

    // MODULE_REGISTRY & permanent Foundation invariants (phase-resilient across Phase 03B+)
    assert.equal(
      MODULE_REGISTRY.P4.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(MODULE_REGISTRY.P4.sourceNodeIds.length, 15);
    assert.equal(
      MODULE_REGISTRY.P6.implementationStatus,
      ModuleImplementationStatus.DISABLED_CANCELLED
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );
    const permanentCheck = verifyPermanentFoundationInvariants();
    assert.equal(permanentCheck.allPassed, true);

    // Traceability registry: 15 source frames, 22 decisions, 15 unresolved production rules, no 29/04 override
    assert.equal(P4_FIGMA_SOURCE_META.hasUpdate2904Override, false);
    assert.equal(P4_SOURCE_NODE_REGISTRY.length, 15);
    assert.equal(P4_PROTOTYPE_DECISIONS.length, 22);
    assert.equal(P4_UNRESOLVED_PRODUCTION_RULES.length, 15);
  }
);

// ============================================================================
// 15. HONEST NON-EXECUTED RUNTIME CHECKS (NOT_RUN)
// ============================================================================
recordNotRun(
  'INTERACTIVE_BROWSER_QC',
  'P4-B01_INTERACTIVE_BROWSER_RESPONSIVE_320_392_440',
  'Headless browser runtime is not available in this CLI environment; interactive UI and responsive viewport inspection at 320px/392px/440px remain NOT_RUN and require manual Preview verification.'
);

recordNotRun(
  'BROWSER_AUDIO_RUNTIME_QC',
  'P4-B02_AUDIBLE_WEB_AUDIO_RUNTIME_PLAYBACK',
  'Audible Web Audio API playback and browser autoplay/mute behavior cannot be verified in headless Node execution; audible verification remains NOT_RUN until tested interactively in Preview.'
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const executableResults = results.filter((r) => r.status !== 'NOT_RUN');
const passedCount = executableResults.filter((r) => r.status === 'PASS').length;
const failedTests = executableResults.filter((r) => r.status === 'FAIL');
const notRunTests = results.filter((r) => r.status === 'NOT_RUN');

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.4.0 — Phase 03B P4 EPC Radar Search Suite',
      executableTotal: executableResults.length,
      passed: passedCount,
      failed: failedTests.length,
      notRun: notRunTests.length,
      results,
    },
    null,
    2
  )
);

if (failedTests.length > 0) {
  process.exit(1);
}
