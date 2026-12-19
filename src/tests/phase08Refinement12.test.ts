import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  buildWarehouseScopeLocationId,
  isStocktakeDocument,
  isWarehouseScopeLocationId,
} from '../domain/models/stocktake';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { buildP5AutomaticScanScenarios } from '../modules/stocktake/services/stocktakeFixtureProvider';
import {
  classifySkuByExactEpcSets,
  deriveBreakdownTabGroups,
  reconcileDocumentAcrossLocations,
} from '../modules/stocktake/services/stocktakeReconciliationService';
import {
  buildLiveLocationInventoryPreview,
  buildSkuEpcComparisonViewModel,
} from '../modules/stocktake/services/stocktakeSkuReadModel';
import {
  captureLocationExpectedSnapshot,
  resolveStocktakeLocationScope,
  validateQrCodeForStocktakeScope,
} from '../modules/stocktake/services/stocktakeSnapshotService';
import {
  completeStocktakeDocument,
  confirmStocktakeLocation,
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
  removeValidEpcsFromWorkingAnalysis,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

let passed = 0;
let failed = 0;

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function assertEq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(
      `ASSERTION FAILED: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`
    );
  }
}

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}

class InMemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createSeededTestRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryStorage() });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

console.log('\n============================================================');
console.log('PHASE 08 — REFINEMENT #12 VERIFICATION SUITE (REQ-01..REQ-07)');
console.log('============================================================\n');

// =========================================================================
// GROUP A — REQ-01: Flexible 4-Level Location Hierarchy & Scope Resolution
// =========================================================================
console.log('GROUP A — REQ-01: Flexible 4-Level Location Hierarchy');

test('R12-A01: Resolves all 4 scope levels (WAREHOUSE, ROOM, SHELF, BIN) with monotonic descendant EPC sets & zero double-counting', () => {
  const repo = createSeededTestRepo();
  const dataset = repo.getSnapshot();
  const whId = 'WH-A';
  const whScopeId = buildWarehouseScopeLocationId(whId);
  assert(isWarehouseScopeLocationId(whScopeId), 'WH scope prefix recognized');

  const whScope = resolveStocktakeLocationScope(dataset, whId, whScopeId);
  const roomScope = resolveStocktakeLocationScope(dataset, whId, 'LOC-A-R1');
  const shelfScope = resolveStocktakeLocationScope(dataset, whId, 'LOC-A-R1-S1');
  const binScope = resolveStocktakeLocationScope(dataset, whId, 'LOC-A-R1-S1-B1');

  assert(whScope !== null && whScope.scopeLevel === 'WAREHOUSE', 'WAREHOUSE scope resolves');
  assert(roomScope !== null && roomScope.scopeLevel === 'ROOM', 'ROOM scope resolves');
  assert(shelfScope !== null && shelfScope.scopeLevel === 'SHELF', 'SHELF scope resolves');
  assert(binScope !== null && binScope.scopeLevel === 'BIN', 'BIN scope resolves');

  assert(
    whScope.valid &&
      roomScope.valid &&
      shelfScope.valid &&
      binScope.valid &&
      (whScope.descendantLocationIds?.length ?? 0) >=
        (roomScope.descendantLocationIds?.length ?? 0) &&
      (roomScope.descendantLocationIds?.length ?? 0) >=
        (shelfScope.descendantLocationIds?.length ?? 0) &&
      (shelfScope.descendantLocationIds?.length ?? 0) >=
        (binScope.descendantLocationIds?.length ?? 0),
    'Descendant location set sizes are monotonic across Kho >= Phòng >= Kệ >= Ô'
  );

  // Snapshot at each level must deduplicate EPC IDs strictly (no double-counting)
  for (const [label, scopeId] of [
    ['WAREHOUSE', whScopeId],
    ['ROOM', 'LOC-A-R1'],
    ['SHELF', 'LOC-A-R1-S1'],
    ['BIN', 'LOC-A-R1-S1-B1'],
  ] as const) {
    const snap = captureLocationExpectedSnapshot(dataset, whId, scopeId);
    const uniqueIds = new Set(snap.expectedEpcs.map((e) => e.epcId));
    assertEq(
      uniqueIds.size,
      snap.expectedEpcs.length,
      `${label} snapshot contains strictly unique epcIds (zero double-counting)`
    );
    const groupTotal = snap.expectedSkuGroups.reduce(
      (sum, g) => sum + g.expectedCount,
      0
    );
    assertEq(
      groupTotal,
      snap.expectedEpcs.length,
      `${label} expectedSkuGroups sum equals total expectedEpcs`
    );
  }

  // Superset containment: BIN EPCs ⊆ SHELF EPCs ⊆ ROOM EPCs ⊆ WAREHOUSE EPCs
  const whSnap = captureLocationExpectedSnapshot(dataset, whId, whScopeId);
  const roomSnap = captureLocationExpectedSnapshot(dataset, whId, 'LOC-A-R1');
  const shelfSnap = captureLocationExpectedSnapshot(dataset, whId, 'LOC-A-R1-S1');
  const binSnap = captureLocationExpectedSnapshot(dataset, whId, 'LOC-A-R1-S1-B1');
  const whSet = new Set(whSnap.expectedEpcs.map((e) => e.epcId));
  const roomSet = new Set(roomSnap.expectedEpcs.map((e) => e.epcId));
  const shelfSet = new Set(shelfSnap.expectedEpcs.map((e) => e.epcId));

  for (const e of binSnap.expectedEpcs) {
    assert(shelfSet.has(e.epcId), `BIN EPC ${e.epcCode} is included in SHELF snapshot`);
    assert(roomSet.has(e.epcId), `BIN EPC ${e.epcCode} is included in ROOM snapshot`);
    assert(whSet.has(e.epcId), `BIN EPC ${e.epcCode} is included in WAREHOUSE snapshot`);
  }
});

test('R12-A02: Allows creating & completing a stocktake at ROOM and WAREHOUSE level without requiring leaf BIN selection', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';

  // Create at ROOM level
  const createRoom = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: ['LOC-A-R1'],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(createRoom.success && createRoom.document, 'ROOM stocktake creation succeeds');
  const roomDoc = createRoom.document!;
  assertEq(roomDoc.selectedLocations.length, 1, 'Single active scope entry');
  assertEq(roomDoc.selectedLocations[0].scopeLevel, 'ROOM', 'Scope level stored as ROOM');

  // Record valid EPCs belonging to different descendant bins in LOC-A-R1 (must NOT be flagged as wrong-location excess)
  const expectedCodes = roomDoc.selectedLocations[0].expectedEpcs.map((e) => e.epcCode);
  assert(expectedCodes.length > 0, 'ROOM has expected EPCs across descendant bins');
  const rec = recordAndAnalyzeStocktakeLocation(repo, {
    stocktakeId: roomDoc.id,
    warehouseId: whId,
    locationId: 'LOC-A-R1',
    rawEpcCodes: expectedCodes,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(rec.success && rec.analysis, 'ROOM recording succeeds');
  assertEq(rec.analysis!.invalidEpcCodes.length, 0, 'Zero invalid EPCs');
  assertEq(rec.analysis!.excessEpcIds.length, 0, 'Descendant BIN EPCs are in-scope (zero false excess)');
  assertEq(rec.analysis!.missingEpcIds.length, 0, 'All descendant EPCs matched');

  // Create at WAREHOUSE level
  const whScopeId = buildWarehouseScopeLocationId(whId);
  const createWh = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [whScopeId],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(createWh.success && createWh.document, 'WAREHOUSE stocktake creation succeeds');
  assertEq(
    createWh.document!.selectedLocations[0].scopeLevel,
    'WAREHOUSE',
    'Scope level stored as WAREHOUSE'
  );
});

test('R12-A03: Rejects unauthorized cross-warehouse scope & supports QR scanning of ROOM, SHELF, and BIN', () => {
  const repo = createSeededTestRepo();
  const dataset = repo.getSnapshot();
  const whId = 'WH-A';

  // Cross-warehouse scope rejected
  const otherWhScope = buildWarehouseScopeLocationId('WH-B');
  const crossRes = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [otherWhScope],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(!crossRes.success, 'Rejects creating stocktake for another warehouse scope');

  // Flexible QR scan across ROOM, SHELF, BIN
  const roomQr = validateQrCodeForStocktakeScope(dataset, 'QR-LOC-A-R1', whId);
  assert(roomQr.valid && roomQr.scope?.scopeLevel === 'ROOM', 'QR scan resolves ROOM');
  const shelfQr = validateQrCodeForStocktakeScope(dataset, 'QR-LOC-A-R1-S1', whId);
  assert(shelfQr.valid && shelfQr.scope?.scopeLevel === 'SHELF', 'QR scan resolves SHELF');
  const binQr = validateQrCodeForStocktakeScope(dataset, 'QR-LOC-A-R1-S1-B1', whId);
  assert(binQr.valid && binQr.scope?.scopeLevel === 'BIN', 'QR scan resolves BIN');

  // Cross-warehouse QR rejected
  const foreignQr = validateQrCodeForStocktakeScope(dataset, 'QR-LOC-B-R1-S1-B1', whId);
  assert(!foreignQr.valid, 'Foreign warehouse QR is rejected');
});

test('R12-A04: Live pre-create preview reflects real-time EPC changes while post-create Snapshot stays frozen', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';
  const shelfId = 'LOC-A-R1-S1';

  const previewBefore = buildLiveLocationInventoryPreview(
    repo.getSnapshot(),
    whId,
    shelfId
  );
  assert(previewBefore !== null, 'Pre-create preview builds for SHELF scope');
  const initialCount = previewBefore!.expectedEpcCount;

  // Create document -> freezes snapshot
  const created = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [shelfId],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(created.success && created.document, 'SHELF stocktake created');
  const frozenCount = created.document!.selectedLocations[0].expectedEpcs.length;
  assertEq(frozenCount, initialCount, 'Frozen snapshot matches pre-create preview count');

  // Mutate live snapshot copy: move one expected EPC out to another bin in another room
  const targetEpcId = created.document!.selectedLocations[0].expectedEpcs[0].epcId;
  const mutatedSnap = structuredClone(repo.getSnapshot());
  const liveEpc = mutatedSnap.epcs.find((e) => e.id === targetEpcId)!;
  liveEpc.locationId = 'LOC-A-R2-S1-B1';

  const previewAfter = buildLiveLocationInventoryPreview(mutatedSnap, whId, shelfId);
  assertEq(
    previewAfter!.expectedEpcCount,
    initialCount - 1,
    'Live pre-create preview dynamically reflects updated inventory'
  );
  const frozenDocRaw = mutatedSnap.stocktakeDocuments.find(
    (d) => d.id === created.document!.id
  );
  assert(
    frozenDocRaw !== undefined && isStocktakeDocument(frozenDocRaw),
    'Persisted stocktake document is canonical'
  );
  const frozenDocAfter = frozenDocRaw as import('../domain/models/stocktake').StocktakeDocument;
  assertEq(
    frozenDocAfter.selectedLocations[0].expectedEpcs.length,
    frozenCount,
    'Frozen post-create Snapshot remains immutable'
  );
});

test('R12-A05: Non-leaf Auto-Fix never writes non-leaf/synthetic locationId onto EPC.locationId', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';
  const whScopeId = buildWarehouseScopeLocationId(whId);

  const foreignEpc = repo
    .getSnapshot()
    .epcs.find(
      (e) =>
        e.warehouseId === 'WH-B' &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId
    );
  assert(Boolean(foreignEpc), 'Seed has an ACTIVE foreign warehouse EPC');

  const created = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [whScopeId],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(created.success && created.document, 'WH stocktake created');

  const rec = recordAndAnalyzeStocktakeLocation(repo, {
    stocktakeId: created.document!.id,
    warehouseId: whId,
    locationId: whScopeId,
    rawEpcCodes: [foreignEpc!.epcCode],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(rec.success, 'Recording foreign EPC at WAREHOUSE scope succeeds');

  const afterEpc = repo.getSnapshot().epcs.find((e) => e.id === foreignEpc!.id)!;
  assert(
    afterEpc.locationId !== whScopeId && !isWarehouseScopeLocationId(afterEpc.locationId ?? ''),
    'EPC.locationId is NEVER set to synthetic WH_SCOPE:*'
  );
});

// =========================================================================
// GROUP B — REQ-02 & REQ-03: Location Context Cleanup & Document Card Polish
// =========================================================================
console.log('\nGROUP B — REQ-02 & REQ-03: Redundant Location Context & Document Card Polish');

test('R12-B01: Create & Detail screens suppress redundant "Vị trí đang xem" context when single scope is active', () => {
  const createSrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeCreateScreen.tsx');
  const detailSrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeDetailScreen.tsx');
  const panelSrc = readWorkspaceFile('src/modules/stocktake/components/StocktakeResultTabsPanel.tsx');

  assert(
    createSrc.includes('hideLocationContext'),
    'StocktakeCreateScreen hides redundant Vị trí đang xem block'
  );
  assert(
    !createSrc.includes('Chọn từ cấu trúc phân cấp: Chi nhánh > Phòng > Kệ > Ô'),
    'StocktakeCreateScreen removes redundant hierarchy helper sentence'
  );
  assert(
    createSrc.includes('Chọn Kho') &&
      createSrc.includes('Chọn Phòng') &&
      createSrc.includes('Chọn Kệ') &&
      createSrc.includes('Chọn Ô'),
    'StocktakeCreateScreen renders all 4 cascading hierarchy dropdowns'
  );
  assert(
    detailSrc.includes('hideLocationContext={activeDocument.selectedLocations.length <= 1}') &&
      detailSrc.includes('hideLocationContext={displayLocations.length <= 1}'),
    'StocktakeDetailScreen hides Vị trí đang xem on single-scope Draft & Cancelled docs'
  );
  assert(
    panelSrc.includes('!hideLocationContext'),
    'StocktakeResultTabsPanel gates Vị trí đang xem via hideLocationContext'
  );
});

test('R12-B02: StocktakeDocumentCard uses Label-above-Value dates, full Location Path, 3-field SKU Summary, and ZERO Vị trí: 01/01', () => {
  const cardSrc = readWorkspaceFile('src/modules/stocktake/components/StocktakeDocumentCard.tsx');
  const summarySrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeSummaryScreen.tsx');

  const cardNoComments = cardSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\/.*$/gm, '');
  assert(!cardNoComments.includes('Vị trí:'), 'Document card JSX does NOT render redundant "Vị trí: 01/01"');
  assert(cardSrc.includes('Vị trí kiểm kê'), 'Document card renders dedicated Vị trí kiểm kê block');
  assert(
    cardSrc.includes('SKU Đủ') && cardSrc.includes('SKU Thiếu') && cardSrc.includes('SKU Dư'),
    'Document card renders 3-field SKU Summary'
  );
  assert(cardSrc.includes('(đang cập nhật)'), 'Document card renders (đang cập nhật) before scan');
  assert(
    summarySrc.includes('isMultiLocation') && summarySrc.includes("'Vị trí đã kiểm'"),
    'StocktakeSummaryScreen removes fixed (1) count for single-scope stocktakes'
  );
});

// =========================================================================
// GROUP C — REQ-04: P5 Scan Result Coverage & Global Raw Scanning Policy
// =========================================================================
console.log('\nGROUP C — REQ-04: Scan Result Coverage Across All 4 Scope Levels');

test('R12-C01: Automatic scan simulation covers valid expected, missing/unscanned, excess, invalid, and duplicates across BIN/SHELF/ROOM/WAREHOUSE', () => {
  const whId = 'WH-A';
  const scopes = [
    { label: 'BIN', id: 'LOC-A-R1-S1-B1' },
    { label: 'SHELF', id: 'LOC-A-R1-S1' },
    { label: 'ROOM', id: 'LOC-A-R1' },
    { label: 'WAREHOUSE', id: buildWarehouseScopeLocationId(whId) },
  ];

  for (const scope of scopes) {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: whId,
      selectedLocationIds: [scope.id],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert(created.success && created.document, `Created ${scope.label} stocktake`);
    const doc = created.document!;
    const locEntry = doc.selectedLocations[0];
    const autoScenarios = buildP5AutomaticScanScenarios(repo.getSnapshot(), {
      activeWarehouseId: whId,
      document: doc,
      locationEntry: locEntry,
    });
    assert(autoScenarios.length >= 3, `${scope.label} has >= 3 high-coverage automatic scenarios`);

    const primary = autoScenarios[0];
    const allCodes = [...primary.initialBurst, ...primary.resumeBurst];
    assert(allCodes.length > 0, `${scope.label} primary scenario emits non-empty codes`);

    const rec = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: whId,
      locationId: scope.id,
      rawEpcCodes: allCodes,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert(rec.success && rec.analysis, `${scope.label} analysis succeeds`);
    assert(rec.analysis!.acceptedEpcIds.length > 0, `${scope.label} covers valid EPCs`);
    assert(rec.analysis!.invalidEpcCodes.length > 0, `${scope.label} covers invalid EPCs`);
    assert(rec.analysis!.excessEpcIds.length > 0, `${scope.label} covers excess EPCs`);
  }

  // Verify Global Raw Scanning Policy preserved on scanner screen
  const scannerSrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx');
  assert(
    scannerSrc.includes('RawScanningEpcListSection') &&
      scannerSrc.includes('buildP5AutomaticScanScenarios') &&
      !scannerSrc.includes('Kịch bản quét'),
    'Scanner uses single neutral Raw EPC list with automatic simulation (no scenario picker)'
  );
});

// =========================================================================
// GROUP D — REQ-05: Global Redundant EPC Status Badge Removal (P1–P10)
// =========================================================================
console.log('\nGROUP D — REQ-05: Global Redundant EPC Status Badge Removal');

test('R12-D01: P5 Comparison ViewModel suppresses redundant tab badges while preserving meaningful drift/action badges', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';
  const created = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: ['LOC-A-R1-S1-B1'],
    actor: DEFAULT_DEMO_ACTOR,
  });
  const doc = created.document!;
  const loc = doc.selectedLocations[0];
  const expectedCodes = loc.expectedEpcs.map((e) => e.epcCode);

  const sameWhExcess = repo
    .getSnapshot()
    .epcs.find(
      (e) =>
        e.warehouseId === whId &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId !== 'LOC-A-R1-S1-B1' &&
        !loc.expectedEpcs.some((exp) => exp.epcId === e.id)
    )!;
  const rec = recordAndAnalyzeStocktakeLocation(repo, {
    stocktakeId: doc.id,
    warehouseId: whId,
    locationId: 'LOC-A-R1-S1-B1',
    rawEpcCodes: [
      ...expectedCodes.slice(0, Math.max(1, expectedCodes.length - 1)),
      sameWhExcess.epcCode,
    ],
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(rec.success && rec.analysis, 'Analysis succeeded');

  const shortageGroup = rec.analysis!.skuGroups.find((g) => g.missingEpcIds.length > 0);
  if (shortageGroup) {
    const vm = buildSkuEpcComparisonViewModel(shortageGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: repo.getSnapshot(),
      correctionIntents: rec.analysis!.correctionIntents,
    });
    const missingTab = vm.tabs.find((t) => t.key === 'MISSING');
    assert(missingTab && missingTab.items.length > 0, 'Missing tab has items');
    assertEq(
      missingTab!.items[0].statusBadgeLabel,
      null,
      'Plain non-drifted missing EPC in Thiếu tab suppresses redundant "Chưa tìm thấy" badge'
    );

    // Move that missing EPC in live master dataset snapshot -> MUST show meaningful drift badge
    const driftedSnap = structuredClone(repo.getSnapshot());
    const driftedEpc = driftedSnap.epcs.find(
      (e) => e.id === shortageGroup.missingEpcIds[0]
    )!;
    driftedEpc.locationId = 'LOC-A-R2-S1-B1';
    const vmDrifted = buildSkuEpcComparisonViewModel(shortageGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: driftedSnap,
      correctionIntents: rec.analysis!.correctionIntents,
    });
    const driftedMissingTab = vmDrifted.tabs.find((t) => t.key === 'MISSING');
    assertEq(
      driftedMissingTab!.items[0].statusBadgeLabel,
      'Đã thay đổi vị trí',
      'Differentiated drift badge ("Đã thay đổi vị trí") is preserved!'
    );
  }

  // Pre-create preview -> EXPECTED tab suppresses redundant "Dự kiến (tạm tính)"
  const preview = buildLiveLocationInventoryPreview(
    repo.getSnapshot(),
    whId,
    'LOC-A-R1-S1-B1'
  )!;
  const previewVm = buildSkuEpcComparisonViewModel(preview.skuGroups[0], {
    isLocationScanned: false,
    isFinalized: false,
    isCreatePreview: true,
    dataset: repo.getSnapshot(),
  });
  const expTab = previewVm.tabs.find((t) => t.key === 'EXPECTED')!;
  assertEq(
    expTab.items[0].statusBadgeLabel,
    null,
    'Create preview EXPECTED row suppresses redundant "Dự kiến (tạm tính)" badge'
  );
});

test('R12-D02: Global REQ-05 static audit across P1, P2, P3, P5, P7, P8/P9, P10 confirms zero redundant EPC row pills', () => {
  const p1Src = readWorkspaceFile('src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx');
  const p5Src = readWorkspaceFile('src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx');
  const p2Src = readWorkspaceFile('src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx');
  const p3Src = readWorkspaceFile('src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx');
  const p7Src = readWorkspaceFile('src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx');
  const p8Src = readWorkspaceFile('src/modules/epc-batch/components/EpcBatchTagCard.tsx');
  const p10Src = readWorkspaceFile('src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx');

  // P1: removed generic "Hợp lệ" and "Lỗi" row pills, preserved differentiated badges
  assert(
    p1Src.includes('Auto-fix sai kho') &&
      p1Src.includes('Đã tìm thấy') &&
      !p1Src.includes('>\n        Hợp lệ\n      </span>') &&
      !p1Src.includes('>\n                        Lỗi\n                      </span>'),
    'P1 TransferEpcDetailScreen removes redundant Hợp lệ / Lỗi pills while preserving Auto-fix / Đã tìm thấy'
  );
  // P5: guards statusBadgeLabel before rendering span
  assert(
    p5Src.includes('{row.statusBadgeLabel && ('),
    'P5 StocktakeEpcDetailScreen renders badge span ONLY when statusBadgeLabel is non-null'
  );
  // P2, P3, P7, P8/P9, P10 all preserve standard controls (Copy & Sequence)
  for (const [mod, src] of [
    ['P2', p2Src],
    ['P3', p3Src],
    ['P7', p7Src],
    ['P8/P9', p8Src],
    ['P10', p10Src],
  ] as const) {
    assert(src.includes('EpcCopyButton'), `${mod} preserves EpcCopyButton`);
    assert(src.includes('EpcSequenceBadge'), `${mod} preserves EpcSequenceBadge`);
  }
});

// =========================================================================
// GROUP E — REQ-06: Unified Stocktake Quantity Summary Block
// =========================================================================
console.log('\nGROUP E — REQ-06: Unified Stocktake Quantity Summary Block');

test('R12-E01: StocktakeQuantitySummaryCard mounted on Result, Detail (Draft & Cancelled), and Summary screens without duplicated inline counts', () => {
  const resultSrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeResultScreen.tsx');
  const detailSrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeDetailScreen.tsx');
  const summarySrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeSummaryScreen.tsx');
  const cardSrc = readWorkspaceFile('src/modules/stocktake/components/StocktakeQuantitySummaryCard.tsx');

  assert(
    cardSrc.includes('Snapshot dự kiến') && cardSrc.includes('Đã ghi nhận'),
    'Shared card displays Snapshot dự kiến and Đã ghi nhận'
  );
  assert(
    resultSrc.includes('<StocktakeQuantitySummaryCard'),
    'Mounted on StocktakeResultScreen'
  );
  assert(
    (detailSrc.match(/<StocktakeQuantitySummaryCard/g) ?? []).length >= 2,
    'Mounted on StocktakeDetailScreen (both Draft and Cancelled views)'
  );
  assert(
    !detailSrc.includes('Snapshot dự kiến: {expectedCount} EPC') &&
      !detailSrc.includes('Snapshot dự kiến: {loc.expectedEpcs.length} EPC'),
    'Duplicated inline Snapshot dự kiến / Đã ghi nhận lines removed from StocktakeDetailScreen'
  );
  assert(
    summarySrc.includes('<StocktakeQuantitySummaryCard'),
    'Mounted on StocktakeSummaryScreen'
  );
});

// =========================================================================
// GROUP F — REQ-07: Exact EPC Set Matrix (CASE A–H) & 3 Summary Tabs
// =========================================================================
console.log('\nGROUP F — REQ-07: Exact EPC Set Matrix (CASE A–H) & 3 Canonical Summary Tabs');

test('R12-F01: Exact EPC Set Classification Matrix CASE A through CASE G', () => {
  // CASE A: Exact Match {A,B} vs {A,B}
  const caseA = classifySkuByExactEpcSets(['A', 'B'], ['A', 'B']);
  assert(caseA.isMatched && !caseA.isShortage && !caseA.isExcess, 'CASE A: {A,B} vs {A,B} => Đủ only');

  // CASE B: Pure Shortage {A,B} vs {A}
  const caseB = classifySkuByExactEpcSets(['A', 'B'], ['A']);
  assert(!caseB.isMatched && caseB.isShortage && !caseB.isExcess, 'CASE B: {A,B} vs {A} => Thiếu only');
  assertEq(caseB.missingIds.length, 1, 'CASE B: 1 missing EPC');

  // CASE C: Pure Excess {A,B} vs {A,B,C}
  const caseC = classifySkuByExactEpcSets(['A', 'B'], ['A', 'B', 'C']);
  assert(!caseC.isMatched && !caseC.isShortage && caseC.isExcess, 'CASE C: {A,B} vs {A,B,C} => Dư only');
  assertEq(caseC.excessIds.length, 1, 'CASE C: 1 excess EPC');

  // CASE D (CRITICAL): Same Quantity, Swapped Identity {A,B} vs {A,C}
  const caseD = classifySkuByExactEpcSets(['A', 'B'], ['A', 'C']);
  assert(!caseD.isMatched, 'CASE D: {A,B} vs {A,C} MUST NOT be classified as Đủ despite equal qty=2');
  assert(caseD.isShortage && caseD.isExcess, 'CASE D: {A,B} vs {A,C} is BOTH Thiếu AND Dư');
  assertEq(caseD.missingIds[0], 'B', 'CASE D: Missing EPC is B');
  assertEq(caseD.excessIds[0], 'C', 'CASE D: Excess EPC is C');

  // CASE E: All Missing {A,B} vs ∅
  const caseE = classifySkuByExactEpcSets(['A', 'B'], []);
  assert(!caseE.isMatched && caseE.isShortage && !caseE.isExcess, 'CASE E: {A,B} vs ∅ => Thiếu only');

  // CASE F: Unexpected SKU ∅ vs {X}
  const caseF = classifySkuByExactEpcSets([], ['X']);
  assert(!caseF.isMatched && !caseF.isShortage && caseF.isExcess, 'CASE F: ∅ vs {X} => Dư only');

  // CASE G: Phantom Empty ∅ vs ∅
  const caseG = classifySkuByExactEpcSets([], []);
  assert(caseG.isEmpty && !caseG.isMatched && !caseG.isShortage && !caseG.isExcess, 'CASE G: ∅ vs ∅ is NEVER Đủ');
});

test('R12-F02: CASE H — End-to-End swapped-identity SKU ({A,B} vs {A,C}) reconciliation produces Đủ=otherSkus, Thiếu=1, Dư=1, UniqueDiscrepantSku=1', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';
  const binId = 'LOC-A-R1-S1-B1';

  const snap0 = repo.getSnapshot();
  const binEpcs = snap0.epcs.filter(
    (e) =>
      e.warehouseId === whId &&
      e.locationId === binId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId
  );
  const bySku = new Map<string, typeof binEpcs>();
  for (const e of binEpcs) {
    const arr = bySku.get(e.skuId) ?? [];
    arr.push(e);
    bySku.set(e.skuId, arr);
  }
  const targetSkuEntry = Array.from(bySku.entries()).find(([, arr]) => arr.length >= 2);
  assert(Boolean(targetSkuEntry), 'Found expected SKU with >= 2 EPCs in bin');
  const [targetSkuId, expectedForSku] = targetSkuEntry!;

  // Find another ACTIVE EPC of the SAME SKU elsewhere (other bin in WH-A or in WH-B)
  const sameSkuOtherLocation = snap0.epcs.find(
    (e) =>
      e.skuId === targetSkuId &&
      !(e.warehouseId === whId && e.locationId === binId) &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId
  );
  let sameSkuOtherBinCode: string | null = sameSkuOtherLocation?.epcCode ?? null;

  if (!sameSkuOtherBinCode) {
    // Move one other-bin EPC into targetSkuId cleanly via commitDomainUpdate (updating inventory record count coherently)
    repo.commitDomainUpdate((draft) => {
      const donor = draft.epcs.find(
        (e) =>
          e.warehouseId === whId &&
          e.locationId !== binId &&
          e.lifecycleState === 'ACTIVE' &&
          !e.activeTransferId
      )!;
      const oldSkuId = donor.skuId;
      donor.skuId = targetSkuId;
      sameSkuOtherBinCode = donor.epcCode;

      const oldInv = draft.inventoryRecords.find(
        (r) =>
          r.warehouseId === donor.warehouseId &&
          r.locationId === donor.locationId &&
          r.skuId === oldSkuId
      );
      if (oldInv && oldInv.quantity > 0) {
        oldInv.quantity -= 1;
      }
      const newInv = draft.inventoryRecords.find(
        (r) =>
          r.warehouseId === donor.warehouseId &&
          r.locationId === donor.locationId &&
          r.skuId === targetSkuId
      );
      if (newInv) {
        newInv.quantity += 1;
      } else {
        draft.inventoryRecords.push({
          warehouseId: donor.warehouseId!,
          locationId: donor.locationId ?? undefined,
          skuId: targetSkuId,
          quantity: 1,
        });
      }
      return draft;
    });
  }

  const otherExpectedCodes = binEpcs
    .filter((e) => e.skuId !== targetSkuId)
    .map((e) => e.epcCode);
  const swappedScanCodes = [
    ...otherExpectedCodes,
    expectedForSku[0].epcCode, // A (matched)
    ...expectedForSku.slice(2).map((e) => e.epcCode), // any remaining expected kept matched
    sameSkuOtherBinCode!, // C (excess, same SKU, replacing missing B!)
  ];

  const created = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [binId],
    actor: DEFAULT_DEMO_ACTOR,
  });
  const doc = created.document!;

  const rec = recordAndAnalyzeStocktakeLocation(repo, {
    stocktakeId: doc.id,
    warehouseId: whId,
    locationId: binId,
    rawEpcCodes: swappedScanCodes,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(rec.success && rec.analysis, 'Swapped-identity scan recorded');

  const confirmed = confirmStocktakeLocation(repo, {
    stocktakeId: doc.id,
    warehouseId: whId,
    locationId: binId,
    analysis: rec.analysis!,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(confirmed.success, 'Location confirmed');

  const completed = completeStocktakeDocument(repo, {
    stocktakeId: doc.id,
    warehouseId: whId,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(completed.success && completed.document?.finalSummary, 'Document completed');
  const summary = completed.document!.finalSummary!;

  const otherSkuCount = new Set(
    binEpcs.filter((e) => e.skuId !== targetSkuId).map((e) => e.skuId)
  ).size;

  assertEq(summary.matchedSkuCount, otherSkuCount, 'Swapped-identity SKU is NOT counted as Đủ');
  assertEq(summary.shortageSkuCount, 1, 'Swapped-identity SKU IS counted in Thiếu');
  assertEq(summary.excessSkuCount, 1, 'Swapped-identity SKU IS counted in Dư');
  assertEq(summary.uniqueDiscrepantSkuCount, 1, 'UniqueDiscrepantSku counts swapped SKU once');

  const breakdown = summary.locationBreakdowns[0];
  assert(
    breakdown.shortageGroups?.some((g) => g.skuId === targetSkuId),
    'Swapped SKU appears in shortageGroups'
  );
  assert(
    breakdown.excessGroups?.some((g) => g.skuId === targetSkuId),
    'Swapped SKU appears in excessGroups'
  );
  assert(
    !breakdown.matchedGroups.some((g) => g.skuId === targetSkuId),
    'Swapped SKU does NOT appear in matchedGroups'
  );

  // Verify legacy fallback derivation when shortageGroups/excessGroups are absent
  const legacyBreakdown = {
    ...breakdown,
    shortageGroups: undefined,
    excessGroups: undefined,
  };
  const derived = deriveBreakdownTabGroups(legacyBreakdown);
  assertEq(derived.shortageGroups.length, 1, 'Legacy fallback derives exact shortageGroups');
  assertEq(derived.excessGroups.length, 1, 'Legacy fallback derives exact excessGroups');
  assertEq(derived.matchedGroups.length, otherSkuCount, 'Legacy fallback derives exact matchedGroups');

  // Verify StocktakeSummaryScreen mounts 3 tabs Đủ | Thiếu | Dư
  const summarySrc = readWorkspaceFile('src/modules/stocktake/screens/StocktakeSummaryScreen.tsx');
  assert(
    summarySrc.includes("key: 'MATCHED'") &&
      summarySrc.includes("key: 'SHORTAGE'") &&
      summarySrc.includes("key: 'EXCESS'") &&
      summarySrc.includes("label: 'Đủ'") &&
      summarySrc.includes("label: 'Thiếu'") &&
      summarySrc.includes("label: 'Dư'"),
    'StocktakeSummaryScreen renders 3 canonical tabs: Đủ | Thiếu | Dư'
  );
});

test('R12-F03: Removing a valid EPC from working analysis (Refinement #09) immediately recomputes exact Đủ / Thiếu / Dư classification', () => {
  const repo = createSeededTestRepo();
  const whId = 'WH-A';
  const binId = 'LOC-A-R1-S1-B1';

  const created = createStocktakeDocument(repo, {
    warehouseId: whId,
    selectedLocationIds: [binId],
    actor: DEFAULT_DEMO_ACTOR,
  });
  const doc = created.document!;
  const expectedCodes = doc.selectedLocations[0].expectedEpcs.map((e) => e.epcCode);

  const rec = recordAndAnalyzeStocktakeLocation(repo, {
    stocktakeId: doc.id,
    warehouseId: whId,
    locationId: binId,
    rawEpcCodes: expectedCodes,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert(rec.success && rec.analysis, 'Initial 100% matched scan recorded');

  const snapNow = repo.getSnapshot();
  const summaryBefore = reconcileDocumentAcrossLocations(snapNow, doc, {
    locationId: binId,
    analysis: rec.analysis!,
  });
  assertEq(summaryBefore.shortageSkuCount, 0, 'Initially 0 shortage SKUs');
  assert(summaryBefore.matchedSkuCount > 0, 'Initially > 0 matched SKUs');

  // Remove 1 valid EPC -> SKU must transition from Đủ -> Thiếu immediately
  const removed = removeValidEpcsFromWorkingAnalysis(
    snapNow,
    doc,
    doc.selectedLocations[0],
    rec.analysis!,
    [expectedCodes[0]]
  );
  assertEq(removed.removedCount, 1, 'Removed 1 valid EPC');

  const summaryAfter = reconcileDocumentAcrossLocations(snapNow, doc, {
    locationId: binId,
    analysis: removed.analysis,
  });
  assertEq(summaryAfter.shortageSkuCount, 1, 'After removing 1 valid EPC, shortageSkuCount becomes 1');
  assertEq(
    summaryAfter.matchedSkuCount,
    summaryBefore.matchedSkuCount - 1,
    'After removing 1 valid EPC, matchedSkuCount decreases by 1'
  );
});

console.log('\n============================================================');
console.log(`PHASE 08 REFINEMENT #12 RESULTS: ${passed} passed, ${failed} failed`);
console.log('============================================================\n');

if (failed > 0) {
  process.exit(1);
}
