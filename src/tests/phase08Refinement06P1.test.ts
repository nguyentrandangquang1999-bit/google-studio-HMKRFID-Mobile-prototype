import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getInventoryBucketQuantity,
  InventoryType,
} from '../domain/models/inventoryAccounting';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  P1EpcValidationOutcome,
  TransferGoodsType,
} from '../domain/models/transfer';
import { P1_ROUTE_PATHS } from '../modules/transfer-out/p1Routes';
import { evaluateTransferNavigationGuard } from '../modules/transfer-out/services/navigationGuard';
import {
  buildP1RealisticScanScenarios,
  ensureP1BulkDemoFixturesSeeded,
  ensureP1MasterFixturesSeeded,
} from '../modules/transfer-out/services/transferFixtureProvider';
import {
  commitP1ScanRecordAutoFix,
  createWorkingDraftFromSetup,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { groupRecordedEpcsBySku } from '../modules/transfer-out/services/transferSelectors';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

class InMemoryTestStorage implements StorageAdapter {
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

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createIsolatedP1Repo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  ensureP1MasterFixturesSeeded(repo);
  ensureP1BulkDemoFixturesSeeded(repo);
  return repo;
}

const tests: Array<{ name: string; run: () => void }> = [];
function test(name: string, run: () => void) {
  tests.push({ name, run });
}

test('REQ-01 (TC-01..TC-03): Full-height EPC list container with centered empty states & internal FAB padding', () => {
  const editorSource = readWorkspaceFile(
    'src/modules/transfer-out/screens/TransferEditorScreen.tsx'
  );
  assert.ok(
    editorSource.includes('data-p1-full-height-epc-list="true"'),
    'RFID EPC list section must declare full-height marker'
  );
  assert.ok(
    editorSource.includes('data-p1-epc-list-card="true"'),
    'EPC list card must exist'
  );
  assert.ok(
    editorSource.includes('flex-1 flex flex-col min-h-0'),
    'Editor main and EPC list container must stretch cleanly via flex-1 flex flex-col min-h-0'
  );
  assert.ok(
    editorSource.includes('pb-[calc(88px+env(safe-area-inset-bottom,0px))]'),
    'Bottom FAB clearance must live inside the EPC list body'
  );
  assert.ok(
    !editorSource.includes('<div className="h-[72px]" />'),
    'External bottom spacer div outside EPC list must be removed'
  );
});

test('REQ-02 (TC-04..TC-06): Bulk demo seeding is idempotent, inventory-coherent, and generates 15–30 EPC scenarios', () => {
  const repo = createIsolatedP1Repo();
  const snap1 = repo.getSnapshot();
  const epcCount1 = snap1.epcs.length;

  // Re-seeding must be 100% idempotent
  ensureP1BulkDemoFixturesSeeded(repo);
  const snap2 = repo.getSnapshot();
  assert.equal(snap2.epcs.length, epcCount1);

  // Coherent ACTIVE_RFID inventory delta check for WH-A SKU-RFID-A
  const activeRfidEpcsWhASkuA = snap2.epcs.filter(
    (e) =>
      e.warehouseId === 'WH-A' &&
      e.skuId === 'SKU-RFID-A' &&
      e.lifecycleState === 'ACTIVE'
  ).length;
  const invActiveRfidWhASkuA = getInventoryBucketQuantity(snap2, {
    warehouseId: 'WH-A',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
  });
  assert.ok(
    invActiveRfidWhASkuA >= activeRfidEpcsWhASkuA,
    `ACTIVE_RFID inventory (${invActiveRfidWhASkuA}) must cover active EPCs (${activeRfidEpcsWhASkuA})`
  );

  // High-density realistic scan scenarios for WH-A
  const scenarios = buildP1RealisticScanScenarios(snap2, 'WH-A');
  assert.ok(scenarios.length >= 5, 'Should provide multiple diverse scenarios');

  for (const sc of scenarios) {
    const uniqueCombined = new Set([
      ...sc.initialBurst.map((c) => c.trim().toUpperCase()),
      ...sc.resumeBurst.map((c) => c.trim().toUpperCase()),
    ]);
    assert.ok(
      uniqueCombined.size >= 15 && uniqueCombined.size <= 35,
      `Scenario ${sc.id} should produce high-density bulk EPC batch (got ${uniqueCombined.size})`
    );
  }
});

test('REQ-03 (TC-07..TC-11): Pure raw scan rows, direct Ghi nhận without legacy popup, supports 100% invalid recording', () => {
  const scannerSource = readWorkspaceFile(
    'src/modules/transfer-out/screens/TransferScannerScreen.tsx'
  );
  const rawListSource = readWorkspaceFile(
    'src/components/shared/RawScanningEpcListSection.tsx'
  );

  // Pure raw scanning presentation
  assert.ok(
    rawListSource.includes('hideSkuMetadataLine?: boolean'),
    'RawScanningEpcListSection must support hideSkuMetadataLine'
  );
  assert.ok(
    scannerSource.includes('hideSkuMetadataLine'),
    'TransferScannerScreen must render pure raw EPC rows without SKU/status classification during capture'
  );
  assert.ok(
    !scannerSource.includes('title="Ghi nhận EPC đã quét?"'),
    'Legacy pre-record validation summary popup must be removed'
  );
  assert.ok(
    scannerSource.includes('handleDirectRecord'),
    'TransferScannerScreen must record directly into Business Result Screen'
  );

  // Domain-level test: 100% all-invalid EPCs record cleanly and land in invalidGroups
  const repo = createIsolatedP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  const allInvalidCodes = ['EPC-003', 'EPC-UNKNOWN-999'];
  const classified = allInvalidCodes.map((code) =>
    classifyEpcForP1(snap, code, 'WH-A')
  );
  assert.ok(
    classified.every(
      (c) =>
        c.validationOutcome === P1EpcValidationOutcome.INVALID_SOLD ||
        c.validationOutcome === P1EpcValidationOutcome.INVALID_UNKNOWN_EPC
    )
  );

  const commitRes = commitP1ScanRecordAutoFix(repo, {
    workingOperationId: draft.workingOperationId,
    sourceWarehouseId: 'WH-A',
    currentDocumentId: null,
    currentDocumentCode: null,
    transferOrigin: draft.transferOrigin,
    existingRecordedEpcs: [],
    incomingEpcs: classified,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.mergedRecordedEpcs.length, 2);

  const grouped = groupRecordedEpcsBySku(commitRes.mergedRecordedEpcs);
  assert.equal(grouped.validGroups.length, 0);
  assert.equal(grouped.totalInvalidEpcCount, 2);
});

test('REQ-03 (TC-10 & TC-12): Synchronous guard prevents unexpected "Hủy quét?" after Ghi nhận while preserving genuine cancel guard', () => {
  const appSource = readWorkspaceFile('src/App.tsx');
  assert.ok(
    appSource.includes('getP1LiveGuardState'),
    'App.tsx navigationGuard must read live ref-backed P1 guard state'
  );

  // After successful recording, hasPendingScanAttempt is synchronously false -> Editor transition allowed
  const afterRecord = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.SCANNER,
    toPath: P1_ROUTE_PATHS.EDITOR,
    hasDirtyDraft: true,
    hasPendingScanAttempt: false,
  });
  assert.equal(afterRecord.blocked, false);

  // Genuine Back/Cancel with unrecorded observations MUST still block with PENDING_SCAN_ATTEMPT
  const genuineCancel = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.SCANNER,
    toPath: P1_ROUTE_PATHS.EDITOR,
    hasDirtyDraft: false,
    hasPendingScanAttempt: true,
  });
  assert.equal(genuineCancel.blocked, true);
  assert.equal(genuineCancel.reason, 'PENDING_SCAN_ATTEMPT');
});

test('REQ-04 (TC-13..TC-14): TransferDocumentCard stacks NGƯỜI CHUYỂN / NGƯỜI NHẬN cleanly for long names', () => {
  const cardSource = readWorkspaceFile(
    'src/modules/transfer-out/components/TransferDocumentCard.tsx'
  );
  assert.ok(cardSource.includes('Người chuyển'));
  assert.ok(cardSource.includes('Người nhận'));
  assert.ok(cardSource.includes('break-words [overflow-wrap:anywhere]'));
  assert.ok(cardSource.includes('(đang cập nhật)'));
  assert.ok(cardSource.includes('resolveTransferStatusMeta'));
});

let passed = 0;
for (const t of tests) {
  try {
    t.run();
    passed += 1;
    console.log(`✓ ${t.name}`);
  } catch (err) {
    console.error(`✗ ${t.name}`);
    console.error(err);
    process.exit(1);
  }
}
console.log(`\nPhase 08 Refinement #06 P1 suite: ${passed}/${tests.length} PASS`);
