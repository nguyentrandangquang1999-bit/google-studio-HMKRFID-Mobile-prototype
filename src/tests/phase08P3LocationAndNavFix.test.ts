/**
 * Phase 08 Follow-up Regression Suite — P3 Location Transfer:
 * 1. Same-Warehouse Sub-Location Diversification & Inventory Bucket Accounting Integrity
 * 2. Current Location Summary (`Vị trí hiện tại:`) on Scanned Result SKU Cards & Valid Detail Summary Card
 * 3. Deterministic P3 Navigation (Arrow Back, Close, Cancel, Về danh sách, & Empty-State Auto-Redirects)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { InventoryType } from '../domain/models/inventoryAccounting';
import { LocationScanMode } from '../domain/models/locationTransfer';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { LocationType } from '../domain/models/types';
import { P3_ROUTE_PATHS } from '../modules/location-transfer/p3Routes';
import {
  buildP3LocalScanScenarios,
  buildP3ScanScenarios,
  ensureP3FixturesSeeded,
  ensureP3SubLocationDiversityMigrated,
  interleaveP3EpcsByLocationAndSku,
} from '../modules/location-transfer/services/locationFixtureProvider';
import { resolveP3EpcCurrentLocationPresentation } from '../modules/location-transfer/services/locationHierarchyService';
import { evaluateLocationNavigationGuard } from '../modules/location-transfer/services/locationNavigationGuard';
import { commitP3ScanRecordAutoFix } from '../modules/location-transfer/services/locationTransferService';
import {
  buildP3LocationScopeSnapshot,
  buildP3WarehouseMovableSkuCatalog,
  groupP3RecordedEpcsBySku,
} from '../modules/location-transfer/services/locationTransferValidation';
import {
  ensureP1BulkDemoFixturesSeeded,
  ensureP1MasterFixturesSeeded,
} from '../modules/transfer-out/services/transferFixtureProvider';
import { MockDomainRepository } from '../services/repositories/mockRepository';

let passed = 0;
let failed = 0;

function runTest(id: string, title: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${id} — ${title}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${id} — ${title}`);
    console.error(err);
  }
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createRuntimeSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository(undefined);
  ensureP1MasterFixturesSeeded(repo);
  ensureP1BulkDemoFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

console.log(
  '=== PHASE 08 FOLLOW-UP: P3 SUB-LOCATION DIVERSITY, RESULT CARD LOCATION SUMMARY & NAVIGATION ==='
);

runTest(
  'P3-LOC-01',
  'Active EPCs in WH-A & WH-B are diversified across varied sub-levels strictly within their own warehouse with 1:1 ACTIVE_RFID inventory bucket parity',
  () => {
    const repo = createRuntimeSeededRepo();
    const snap = repo.getSnapshot();
    const locById = new Map(snap.locations.map((l) => [l.id, l]));

    // 1. Every EPC with a non-null locationId MUST belong to a location in the EXACT same warehouseId
    for (const epc of snap.epcs) {
      if (epc.locationId != null) {
        const loc = locById.get(epc.locationId);
        assert.ok(
          loc,
          `EPC ${epc.epcCode} references unknown location ${epc.locationId}`
        );
        assert.equal(
          loc.warehouseId,
          epc.warehouseId,
          `Cross-warehouse location leakage on EPC ${epc.epcCode}: warehouse=${epc.warehouseId}, loc.warehouse=${loc.warehouseId}`
        );
      }
    }

    // 2. SKU-RFID-A active EPCs in WH-A span >= 8 distinct current locations across ROOM, SHELF, BIN, flat zone, and unassigned null
    const skuAActiveWhA = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.skuId === 'SKU-RFID-A' &&
        e.lifecycleState === 'ACTIVE'
    );
    const skuADistinctBuckets = new Set(
      skuAActiveWhA.map((e) => e.locationId ?? '__UNASSIGNED__')
    );
    assert.ok(
      skuADistinctBuckets.size >= 8,
      `Expected SKU-RFID-A in WH-A to span >= 8 distinct sub-locations, got ${skuADistinctBuckets.size}`
    );
    assert.ok(
      skuADistinctBuckets.has('__UNASSIGNED__'),
      'Expected at least one unassigned (warehouse-level null) EPC in WH-A'
    );

    const skuALocationTypes = new Set<string>();
    for (const epc of skuAActiveWhA) {
      if (epc.locationId) {
        const loc = locById.get(epc.locationId);
        if (loc) {
          skuALocationTypes.add(loc.locationType ?? 'FLAT_ZONE');
        }
      }
    }
    assert.ok(skuALocationTypes.has(LocationType.ROOM), 'Missing ROOM level');
    assert.ok(skuALocationTypes.has(LocationType.SHELF), 'Missing SHELF level');
    assert.ok(skuALocationTypes.has(LocationType.BIN), 'Missing BIN level');
    assert.ok(skuALocationTypes.has('FLAT_ZONE'), 'Missing FLAT_ZONE level');

    // 3. WH-B active EPCs also span >= 7 distinct sub-locations strictly inside WH-B
    const whBActive = snap.epcs.filter(
      (e) => e.warehouseId === 'WH-B' && e.lifecycleState === 'ACTIVE'
    );
    const whBDistinctBuckets = new Set(
      whBActive.map((e) => e.locationId ?? '__UNASSIGNED__')
    );
    assert.ok(
      whBDistinctBuckets.size >= 7,
      `Expected WH-B active EPCs to span >= 7 distinct sub-locations, got ${whBDistinctBuckets.size}`
    );

    // 4. Seed invariants preserved: LOC-A-R3* remains empty (0 EPCs), LOC-A-R1-S1-B1 retains its 3 P3_FIXTURE_EPCS
    const r3Snap = buildP3LocationScopeSnapshot(snap, 'WH-A', 'LOC-A-R3');
    assert.ok(r3Snap);
    assert.equal(r3Snap.totalEpcCount, 0);

    const r1Bin1Epcs = snap.epcs.filter(
      (e) => e.locationId === 'LOC-A-R1-S1-B1'
    );
    assert.equal(r1Bin1Epcs.length, 3);

    // 5. 1:1 ACTIVE_RFID InventoryRecord bucket parity for every (warehouseId, locationId, skuId)
    const activeEpcBucketCounts = new Map<string, number>();
    for (const epc of snap.epcs) {
      if (
        epc.lifecycleState === 'ACTIVE' &&
        !epc.activeTransferId &&
        epc.warehouseId &&
        epc.skuId
      ) {
        const key = `${epc.warehouseId}::${epc.locationId ?? 'NULL'}::${epc.skuId}`;
        activeEpcBucketCounts.set(key, (activeEpcBucketCounts.get(key) ?? 0) + 1);
      }
    }

    const invBucketCounts = new Map<string, number>();
    for (const rec of snap.inventoryRecords) {
      const isRfidSku = snap.skus.some(
        (s) => s.id === rec.skuId && s.trackingMode === 'RFID'
      );
      if (
        isRfidSku &&
        (!rec.inventoryType || rec.inventoryType === InventoryType.ACTIVE_RFID) &&
        rec.quantity > 0
      ) {
        const key = `${rec.warehouseId}::${rec.locationId ?? 'NULL'}::${rec.skuId}`;
        invBucketCounts.set(key, (invBucketCounts.get(key) ?? 0) + rec.quantity);
      }
    }

    assert.deepEqual(
      Object.fromEntries([...invBucketCounts.entries()].sort()),
      Object.fromEntries([...activeEpcBucketCounts.entries()].sort()),
      'ACTIVE_RFID inventory bucket quantities must match active EPC locations 1:1'
    );

    // 6. Idempotency: re-running ensureP3FixturesSeeded / ensureP3SubLocationDiversityMigrated does not drift state
    const beforeEpcsJson = JSON.stringify(
      snap.epcs.map((e) => [e.id, e.warehouseId, e.locationId])
    );
    ensureP3FixturesSeeded(repo);
    ensureP3SubLocationDiversityMigrated(repo);
    const afterSnap = repo.getSnapshot();
    const afterEpcsJson = JSON.stringify(
      afterSnap.epcs.map((e) => [e.id, e.warehouseId, e.locationId])
    );
    assert.equal(afterEpcsJson, beforeEpcsJson);
  }
);

runTest(
  'P3-LOC-02',
  'interleaveP3EpcsByLocationAndSku and P3 scan scenarios yield diverse current locations in Global & Local Scan batches',
  () => {
    const repo = createRuntimeSeededRepo();
    const snap = repo.getSnapshot();

    const skuAEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.skuId === 'SKU-RFID-A' &&
        e.lifecycleState === 'ACTIVE'
    );
    const interleaved = interleaveP3EpcsByLocationAndSku(skuAEpcs);
    assert.equal(interleaved.length, skuAEpcs.length);

    const firstEightLocations = new Set(
      interleaved
        .slice(0, 8)
        .map(
          (e) =>
            resolveP3EpcCurrentLocationPresentation(
              snap,
              e.warehouseId,
              e.locationId
            ).fullHierarchyPath
        )
    );
    assert.ok(
      firstEightLocations.size >= 7,
      `Expected first 8 interleaved SKU-RFID-A EPCs to cover >= 7 distinct hierarchy paths, got ${firstEightLocations.size}`
    );

    const globalScenarios = buildP3ScanScenarios(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(globalScenarios.length, 12);

    const localScenarios = buildP3LocalScanScenarios(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1',
      selectedSkuId: 'SKU-RFID-A',
    });
    assert.ok(localScenarios.length > 0);
  }
);

runTest(
  'P3-LOC-03',
  'groupP3RecordedEpcsBySku computes validDistinctLocationCount & validCurrentLocationSummary (single path vs NN vị trí) matching movable SKU catalog format even for destination Kho A > Phòng 1',
  () => {
    const repo = createRuntimeSeededRepo();
    const snap = repo.getSnapshot();

    // Check movable catalog for destination Kho A > Phòng 1 (user screenshot case!)
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R1');
    assert.ok(catalog);
    const skuACatalog = catalog.skuItems.find(
      (item) => item.skuId === 'SKU-RFID-A'
    );
    assert.ok(skuACatalog);
    assert.ok(
      skuACatalog.distinctCurrentLocationCount >= 8,
      `Expected movable catalog SKU-RFID-A for destination Phòng 1 to show >= 8 locations, got ${skuACatalog.distinctCurrentLocationCount}`
    );
    assert.match(skuACatalog.currentLocationSummary, /^\d{2} vị trí$/);

    // Case 1: Global Scan recording 9 interleaved movable EPCs of SKU-RFID-A into destination Kho A > Phòng 1
    const skuACodes = interleaveP3EpcsByLocationAndSku(
      snap.epcs.filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.skuId === 'SKU-RFID-A' &&
          e.lifecycleState === 'ACTIVE' &&
          !String(e.locationId ?? '').startsWith('LOC-A-R1')
      )
    )
      .slice(0, 9)
      .map((e) => e.epcCode);

    const multiCommit = commitP3ScanRecordAutoFix(repo, {
      operationId: 'OP-TEST-MULTI',
      rawEpcCodes: skuACodes,
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      actor: DEFAULT_DEMO_ACTOR,
      capturedAt: '2026-12-22T10:00:00.000Z',
    });
    assert.ok(multiCommit.success);
    assert.equal(multiCommit.recordedValidEpcs.length, 9);

    const multiGrouping = groupP3RecordedEpcsBySku(
      multiCommit.recordedValidEpcs,
      multiCommit.recordedInvalidEpcs,
      {
        dataset: repo.getSnapshot(),
        activeWarehouseId: 'WH-A',
      }
    );
    assert.equal(multiGrouping.validGroups.length, 1);
    const multiGroup = multiGrouping.validGroups[0];
    assert.ok(
      (multiGroup.validDistinctLocationCount ?? 0) >= 8,
      `Expected >= 8 distinct locations on scanned SKU-RFID-A card, got ${multiGroup.validDistinctLocationCount}`
    );
    assert.match(
      multiGroup.validCurrentLocationSummary ?? '',
      /^\d{2} vị trí$/
    );

    // Case 2: Single EPC recorded -> displays single inline hierarchy path
    const singleCommit = commitP3ScanRecordAutoFix(repo, {
      operationId: 'OP-TEST-SINGLE',
      rawEpcCodes: [skuACodes[0]],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      actor: DEFAULT_DEMO_ACTOR,
      capturedAt: '2026-12-22T10:05:00.000Z',
    });
    assert.ok(singleCommit.success);
    const singleGrouping = groupP3RecordedEpcsBySku(
      singleCommit.recordedValidEpcs,
      singleCommit.recordedInvalidEpcs,
      {
        dataset: repo.getSnapshot(),
        activeWarehouseId: 'WH-A',
      }
    );
    const singleGroup = singleGrouping.validGroups[0];
    assert.equal(singleGroup.validDistinctLocationCount, 1);
    assert.ok(
      singleGroup.validCurrentLocationSummary &&
        singleGroup.validCurrentLocationSummary.includes('Kho A'),
      `Expected single-location inline path containing 'Kho A', got ${singleGroup.validCurrentLocationSummary}`
    );
  }
);

runTest(
  'P3-NAV-01',
  'P3 Navigation Guard & Router synchronous Back prevent false discard prompts and cross-origin iframe history.back() blank screens',
  () => {
    // 1. Internal working transitions must NEVER be blocked by P3_ACTIVE_RESULTS
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.RESULTS,
        toPath: P3_ROUTE_PATHS.EPC_DETAIL,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: false, reason: null }
    );
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.EPC_DETAIL,
        toPath: P3_ROUTE_PATHS.RESULTS,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: false, reason: null }
    );
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.SETUP,
        toPath: P3_ROUTE_PATHS.EPC_DETAIL,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: false, reason: null }
    );
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.EPC_DETAIL,
        toPath: P3_ROUTE_PATHS.SETUP,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: false, reason: null }
    );
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.RESULTS,
        toPath: P3_ROUTE_PATHS.EPC_SCANNER,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: false, reason: null }
    );

    // 2. Leaving RESULTS to SETUP or LIST while active results exist remains properly guarded
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.RESULTS,
        toPath: P3_ROUTE_PATHS.SETUP,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: true, reason: 'P3_ACTIVE_RESULTS' }
    );
    assert.deepEqual(
      evaluateLocationNavigationGuard({
        fromPath: P3_ROUTE_PATHS.RESULTS,
        toPath: P3_ROUTE_PATHS.LIST,
        hasPendingScanAttempt: false,
        hasActiveResults: true,
      }),
      { blocked: true, reason: 'P3_ACTIVE_RESULTS' }
    );

    // 3. Router executeBackImmediate updates state synchronously without relying on window.history.back()
    const routerSrc = readSource('src/app/Router.tsx');
    assert.ok(
      !routerSrc.includes('window.history.back()'),
      'Router.tsx must not rely on async window.history.back() inside preview iframe'
    );
  }
);

runTest(
  'P3-NAV-02',
  'All P3 screens wire current-location summaries, origin-aware Back/Close navigation, full Về danh sách state cleanup, and empty-context auto-redirects',
  () => {
    const resultPanelSrc = readSource(
      'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
    );
    const resultScreenSrc = readSource(
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx'
    );
    const epcDetailSrc = readSource(
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx'
    );
    const setupScreenSrc = readSource(
      'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx'
    );
    const qrScannerSrc = readSource(
      'src/modules/location-transfer/screens/LocationQrScannerScreen.tsx'
    );
    const rfidScannerSrc = readSource(
      'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx'
    );
    const detailScreenSrc = readSource(
      'src/modules/location-transfer/screens/LocationTransferDetailScreen.tsx'
    );

    // Result panel renders Vị trí hiện tại summary on scanned SKU cards
    assert.ok(
      resultPanelSrc.includes('data-p3-scanned-sku-location-summary') &&
        resultPanelSrc.includes('group.validCurrentLocationSummary'),
      'LocationTransferResultPanel must display group.validCurrentLocationSummary on scanned SKU cards'
    );

    // Result screen passes dataset & warehouse into groupP3RecordedEpcsBySku and resets before navigating to LIST
    assert.ok(
      resultScreenSrc.includes('originPath: P3_ROUTE_PATHS.RESULTS') &&
        resultScreenSrc.includes('prepareGlobalScan(P3_ROUTE_PATHS.RESULTS)') &&
        resultScreenSrc.includes('onBack={handleHeaderBack}') &&
        resultScreenSrc.includes('onNavigate(P3_ROUTE_PATHS.LIST)'),
      'LocationTransferResultScreen must wire originPath, deterministic handleHeaderBack, and LIST navigation'
    );

    // Setup screen passes originPath: P3_ROUTE_PATHS.SETUP when opening EPC Detail or Scanner
    assert.ok(
      setupScreenSrc.includes('originPath: P3_ROUTE_PATHS.SETUP') &&
        setupScreenSrc.includes('prepareGlobalScan(P3_ROUTE_PATHS.SETUP)'),
      'LocationTransferSetupScreen must tag SETUP originPath on drilldowns and scans'
    );

    // EPC Detail screen uses handleClose across ALL 3 AppHeaders (zero raw onBack={onBack}) and shows validCurrentLocationSummary
    assert.ok(
      !epcDetailSrc.includes('onBack={onBack}'),
      'LocationEpcDetailScreen must not pass static parentPath onBack={onBack} to AppHeader'
    );
    assert.ok(
      epcDetailSrc.includes('resolvedBackPath') &&
        epcDetailSrc.includes('group.validCurrentLocationSummary') &&
        epcDetailSrc.includes('startNewLocationTransfer()'),
      'LocationEpcDetailScreen must resolve origin-aware back path, render validCurrentLocationSummary, and reset workflow on Về danh sách'
    );

    // QR Scanner & RFID Scanner & History Detail screens have deterministic Back and Về danh sách
    assert.ok(
      qrScannerSrc.includes('handleBackToSetup') &&
        qrScannerSrc.includes('createReturnToListFabAction'),
      'LocationQrScannerScreen must provide deterministic Back to SETUP and Về danh sách FAB'
    );
    assert.ok(
      rfidScannerSrc.includes('onBack={handleHeaderBack}') &&
        rfidScannerSrc.includes('scannerOriginPath'),
      'LocationRfidScannerScreen must wire origin-aware handleHeaderBack'
    );
    assert.ok(
      detailScreenSrc.includes('if (!summary)') &&
        detailScreenSrc.includes('onNavigate(P3_ROUTE_PATHS.LIST)'),
      'LocationTransferDetailScreen must auto-redirect to LIST when summary is absent'
    );
  }
);

console.log(
  `\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})`
);
if (failed > 0) {
  process.exit(1);
}
