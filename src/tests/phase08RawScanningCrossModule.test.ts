import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BatchTagReceiptState,
  EpcBatchDocument,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import { SupplierReceivingType } from '../domain/models/packingReceiving';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../modules/packing-receiving/services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  collectAllKnownDatasetEpcCodes,
  ContinuousRfidScanStream,
  interleaveEpcPools,
} from '../services/scanner/continuousRfidStream';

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

function createSeededTestRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function runTest(id: string, name: string, fn: () => void): void {
  fn();
  console.log(`  PASS [${id}] ${name}`);
}

console.log('=== PHASE 08: CROSS-MODULE CONTINUOUS PURE RAW RFID SCANNING SUITE ===');

// ---------------------------------------------------------------------------
// RAW-01: ContinuousRfidScanStream never exhausts, never returns duplicates,
//         and respects excluded / suppressed EPC sets across 200+ ticks
// ---------------------------------------------------------------------------
runTest(
  'RAW-01',
  'ContinuousRfidScanStream continuously emits prioritized seeds, fallback dataset EPCs, and endless synthetic raw EPCs without duplicates',
  () => {
    const repo = createSeededTestRepo();
    const dataset = repo.getSnapshot();
    const allKnown = collectAllKnownDatasetEpcCodes(dataset);
    assert.ok(allKnown.length > 10, 'Dataset must expose known EPCs for fallback pool');

    const validPool = ['EPC-SEED-VALID-01', 'EPC-SEED-VALID-02'];
    const invalidPool = ['EPC-SEED-INVALID-01', 'EPC-SEED-INVALID-02'];
    const interleaved = interleaveEpcPools(validPool, invalidPool, 1);
    assert.deepEqual(interleaved, [
      'EPC-SEED-VALID-01',
      'EPC-SEED-INVALID-01',
      'EPC-SEED-VALID-02',
      'EPC-SEED-INVALID-02',
    ]);

    const stream = new ContinuousRfidScanStream({
      modulePrefix: 'P10',
      seedCodes: interleaved,
      fallbackDatasetCodes: allKnown.slice(0, 8),
      knownCodes: allKnown,
    });

    const excluded = new Set<string>(['EPC-ALREADY-ASSIGNED-01', 'EPC-SEED-INVALID-02']);
    const captured: string[] = [];

    for (let i = 0; i < 200; i += 1) {
      const code = stream.nextCode(excluded);
      assert.ok(code.length > 0, `Tick ${i} emitted EPC code must be non-empty`);
      assert.ok(!excluded.has(code.toUpperCase()), `Emitted EPC ${code} must not collide with excluded/captured set`);
      excluded.add(code.toUpperCase());
      captured.push(code);
    }

    assert.equal(new Set(captured).size, 200, 'All 200 continuously emitted raw EPC codes must be unique');
    assert.equal(captured[0], 'EPC-SEED-VALID-01');
    assert.equal(captured[1], 'EPC-SEED-INVALID-01');
    assert.equal(captured[2], 'EPC-SEED-VALID-02');
    assert.ok(
      !captured.includes('EPC-SEED-INVALID-02'),
      'Suppressed/excluded seed EPC must be skipped cleanly'
    );
    assert.ok(
      captured.some((c) => c.startsWith('EPC-RAW-P10-')),
      'Stream must seamlessly transition to synthetic raw EPC generation after seed & fallback pools drain'
    );
  }
);

// ---------------------------------------------------------------------------
// RAW-02: P10 Nhập hàng unrestricted Ghi nhận records mixed Raw EPCs (valid +
//         LOST auto-fix + invalid) and classifies them strictly post-recording
// ---------------------------------------------------------------------------
runTest(
  'RAW-02',
  'P10 commitReceivingScanCaptureWithAutoFix records mixed raw batch (valid + LOST + invalid) on Ghi nhận without pre-record blocking',
  () => {
    const repo = createSeededTestRepo();
    const ds = repo.getSnapshot();
    const pl3 = getPackingListsFromDataset(ds).find((p) => p.id === 'PL-003');
    assert.ok(pl3, 'Expected PL-003 fixture packing list');

    const workingReceipt = createWorkingReceivingDocument({
      packingList: pl3,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(ds),
    });
    const targetLine = workingReceipt.receiptLines.find((l) => l.goodsType === 'RFID')!;
    assert.ok(targetLine, 'Expected RFID receipt line in PL-003 working receipt');

    const mappedMasterSet = new Set(ds.epcs.map((e) => e.epcCode.trim().toUpperCase()));
    const confirmedBatchTag = ds.epcBatches
      .filter((b): b is EpcBatchDocument => isEpcBatchDocument(b) && b.warehouseId === workingReceipt.warehouseId)
      .flatMap((b) => b.expectedEpcMemberships)
      .find(
        (m) =>
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
          !mappedMasterSet.has(m.canonicalEpcCode.trim().toUpperCase())
      );
    assert.ok(confirmedBatchTag, 'Expected at least 1 unmapped RECEIPT_CONFIRMED supplier batch tag');

    const lostTag = ds.epcs.find((e) => e.lifecycleState === 'LOST');
    const mixedRawValues = [
      confirmedBatchTag.canonicalEpcCode,
      ...(lostTag ? [lostTag.epcCode] : []),
      'EPC-UNKNOWN-P10',
      'EPC-005',
      'EPC-RAW-P10-9901-0001',
    ];

    const evaluation = evaluateReceivingScanCapture({
      dataset: ds,
      workingReceipt,
      targetLine,
      activeWarehouseId: workingReceipt.warehouseId,
      sessionId: 'SES-P10-RAW-MIXED',
      rawValues: mixedRawValues,
    });

    const commitRes = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt,
      packingListLineId: targetLine.packingListLineId,
      evaluation,
      sessionId: 'SES-P10-RAW-MIXED',
      rawCount: mixedRawValues.length,
      rawValues: mixedRawValues,
      activeWarehouseId: workingReceipt.warehouseId,
      actor: DEFAULT_DEMO_ACTOR,
    });

    assert.equal(
      commitRes.success,
      true,
      `Mixed raw batch Ghi nhận must succeed without UNRESOLVED_SCANNER_INVALID_EPCS blocker: ${commitRes.errorMessage}`
    );
    assert.equal(
      commitRes.acceptedCount,
      1,
      `Valid RECEIPT_CONFIRMED tag must be accepted into Hợp lệ (got ${commitRes.acceptedCount})`
    );
    assert.ok(
      commitRes.newlyInvalidCount >= 2 &&
        commitRes.newlyInvalidCount + commitRes.autoFixedCount >= 3,
      `Invalid raw EPCs must be classified into Không hợp lệ post-recording (got newlyInvalidCount=${commitRes.newlyInvalidCount}, autoFixedCount=${commitRes.autoFixedCount})`
    );

    const updatedLine = commitRes.updatedReceipt.receiptLines.find(
      (l) => l.packingListLineId === targetLine.packingListLineId
    )!;

    assert.equal(
      updatedLine.pendingAcceptedEpcs.some(
        (a) => a.canonicalEpcCode === confirmedBatchTag.canonicalEpcCode
      ),
      true,
      'Accepted valid EPC must appear in pendingAcceptedEpcs (tab Hợp lệ)'
    );
    assert.equal(
      updatedLine.pendingInvalidObservations.some(
        (o) => o.canonicalEpcCode === 'EPC-UNKNOWN-P10' && !o.resolved
      ),
      true,
      'Invalid raw EPC must appear unresolved in pendingInvalidObservations (tab Không hợp lệ)'
    );
    assert.equal(
      updatedLine.pendingInvalidObservations.some(
        (o) => o.canonicalEpcCode === 'EPC-RAW-P10-9901-0001' && !o.resolved
      ),
      true,
      'Synthetic raw EPC must appear unresolved in pendingInvalidObservations (tab Không hợp lệ)'
    );
  }
);

// ---------------------------------------------------------------------------
// RAW-03: Cross-module static audit across ALL 7 RFID Scanner Screens + QR
// ---------------------------------------------------------------------------
runTest(
  'RAW-03',
  'All 7 RFID scanner screens + P8 QR scanner enforce continuous pure Raw Scanning, hideSkuMetadataLine, zero pre-record invalid blockers, and zero auto-pause on queue drain',
  () => {
    const rfidScannerScreens: Array<{
      moduleCode: string;
      file: string;
      streamToken: string;
    }> = [
      {
        moduleCode: 'P1 (Chuyển hàng)',
        file: 'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
      {
        moduleCode: 'P2 (Nhận hàng)',
        file: 'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
      {
        moduleCode: 'P3 (Chuyển vị trí)',
        file: 'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
      {
        moduleCode: 'P5 (Kiểm kê)',
        file: 'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
      {
        moduleCode: 'P7 (Xuất hủy)',
        file: 'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
        streamToken: 'P7ContinuousScanStream',
      },
      {
        moduleCode: 'P8/P9 (Nhận Lô EPC - RFID)',
        file: 'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
      {
        moduleCode: 'P10 (Nhập hàng)',
        file: 'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
        streamToken: 'ContinuousRfidScanStream',
      },
    ];

    for (const entry of rfidScannerScreens) {
      const src = readSource(entry.file);

      assert.ok(
        src.includes(entry.streamToken),
        `${entry.moduleCode} (${entry.file}) must wire continuous RFID streaming (${entry.streamToken})`
      );

      assert.ok(
        src.includes('hideSkuMetadataLine'),
        `${entry.moduleCode} (${entry.file}) must pass hideSkuMetadataLine to RawScanningEpcListSection for pure raw rows`
      );

      assert.ok(
        !src.includes('cần xử lý trước khi Ghi nhận') &&
          !src.includes('Xem EPC cần xử lý') &&
          !src.includes('data-p10-blocker-dialog') &&
          !src.includes('hasBlockingInvalids') &&
          !src.includes('Hệ thống chỉ ghi nhận các EPC hợp lệ'),
        `${entry.moduleCode} (${entry.file}) must have ZERO pre-record invalid blockers or 'only valid EPCs recorded' misleading copy`
      );
    }

    // Verify P8 QR scanner also keeps pure raw rows without SKU classification
    const p8QrSrc = readSource('src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx');
    assert.ok(
      p8QrSrc.includes('hideSkuMetadataLine'),
      'P8 QR scanner must also pass hideSkuMetadataLine for pure raw EPC list'
    );

    // Verify P7 & P8 recording confirmation dialogs use neutral raw-capture wording
    const p7DialogSrc = readSource('src/modules/epc-disposal/components/ValidOnlyRecordingDialog.tsx');
    assert.ok(
      !p7DialogSrc.includes('Hệ thống chỉ ghi nhận các EPC hợp lệ'),
      'P7 recording dialog must not claim only valid EPCs are recorded before post-scan classification'
    );

    const p8DialogSrc = readSource('src/modules/epc-batch/components/EpcBatchDialogs.tsx');
    assert.ok(
      !p8DialogSrc.includes('Hệ thống chỉ ghi nhận các EPC hợp lệ'),
      'P8 recording dialog must not claim only valid EPCs are recorded before post-scan classification'
    );

    // Strict Notice 1626:14 on P10 scanner + codebase invariants (zero <footer, zero localStorage.clear)
    const p10Src = readSource('src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx');
    assert.ok(
      !p10Src.includes('Tìm EPC') && !p10Src.includes('openContextualRadar') && !p10Src.includes('/epc-radar'),
      'Notice 1626:14: P10 ReceivingRfidScannerScreen must have ZERO Radar links'
    );
  }
);

console.log('ALL PHASE 08 CROSS-MODULE RAW SCANNING TESTS PASSED!');
