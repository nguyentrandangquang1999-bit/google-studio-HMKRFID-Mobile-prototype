import assert from 'node:assert/strict';
import {
  MODULE_REGISTRY,
  ModuleId,
  ModuleImplementationStatus,
  ModuleRegistryEntry,
} from '../app/ModuleRegistry';
import {
  defaultRouteRegistry,
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
  RouteRegistrationError,
  RouteRegistryManager,
} from '../app/RouteRegistry';
import { resolveActiveRouteForWarehouse } from '../app/Router';
import {
  createPhaseBaseline,
  PHASE_01_R1_1_BASELINE,
  PHASE_01_R1_2_BASELINE,
  PHASE_02A_BASELINE,
  PHASE_02B_BASELINE,
  PHASE_03A_BASELINE,
  PHASE_03B_BASELINE,
  PHASE_04_BASELINE,
  PHASE_05A_BASELINE,
  PHASE_05B_BASELINE,
  PHASE_05C_BASELINE,
  PHASE_06_BASELINE,
  verifyFoundationInvariants,
  verifyPermanentFoundationInvariants,
  verifyPhaseModuleReadiness,
} from '../docs/implementationStatus';
import {
  createInitialDomainDataset,
  DOMAIN_SCHEMA_VERSION,
} from '../data/mock/seedData';
import {
  DocumentReference,
  SharedDomainDataset,
  TrackingMode,
} from '../domain/models/types';
import {
  DISCREPANCY_SUBMENU_ITEMS,
  MAIN_MENU_ITEMS,
} from '../modules/foundation/menuRegistry';
import {
  DomainValidationError,
  validateDomainDataset,
} from '../services/repositories/domainValidation';
import {
  DOMAIN_STORAGE_KEY,
  MockDomainRepository,
  PersistenceOutcome,
  RepositoryInitializationStatus,
  RepositoryTransactionError,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
} from '../services/scanner/scannerContracts';
import {
  InvalidScanStateTransitionError,
  ScanSimulationService,
} from '../services/scanner/scanSimulationService';
import { deepClone } from '../services/utils/cloneData';

interface TestRecord {
  id: string;
  group: string;
  passed: boolean;
  error?: string;
}

class InMemoryTestStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public failNextWrite = false;
  public failAllWrites = false;
  public writeCount = 0;

  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  public setItem(key: string, value: string): void {
    if (this.failAllWrites || this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('Simulated storage quota/write failure');
    }
    this.writeCount += 1;
    this.map.set(key, value);
  }

  public removeItem(key: string): void {
    this.map.delete(key);
  }

  public seedRaw(key: string, raw: string): void {
    this.map.set(key, raw);
  }
}

interface ExtendedTransferDocument extends DocumentReference {
  lines: Array<{
    skuId: string;
    nestedMeta: { note: string; tags: string[] };
  }>;
}

function createValidPopulatedDataset(): SharedDomainDataset {
  const base = createInitialDomainDataset();
  base.skus.push({
    id: 'SKU-001',
    code: 'MK-001',
    name: 'Gọng kính HMK 001',
    trackingMode: TrackingMode.RFID,
  });
  base.epcs.push({
    id: 'EPC-001',
    epcCode: 'E28011700000020100000001',
    skuId: 'SKU-001',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    lifecycleState: 'IN_STOCK_PROVISIONAL',
  });
  base.inventoryRecords.push({
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    skuId: 'SKU-001',
    quantity: 12,
  });
  const transferDoc: ExtendedTransferDocument = {
    id: 'DOC-TRF-001',
    documentCode: 'CK-2026-0001',
    documentType: 'TRANSFER',
    status: 'DRAFT_PROVISIONAL',
    warehouseId: 'WH-A',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    lines: [
      {
        skuId: 'SKU-001',
        nestedMeta: { note: 'Original Note', tags: ['fragile'] },
      },
    ],
  };
  base.transferDocuments.push(transferDoc);
  return base;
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
// 0. ORIGINAL FOUNDATION INVARIANT REGRESSION SUITE (PRESERVED)
// ============================================================================
runTest('FOUNDATION_REGRESSION', 'BASE-01_FOUNDATION_INVARIANTS', () => {
  const check = verifyFoundationInvariants(PHASE_06_BASELINE);
  assert.equal(
    check.allPassed,
    true,
    `Foundation invariants failed: ${JSON.stringify(
      check.results.filter((r) => !r.passed)
    )}`
  );
  // Verify derived menu status matches MODULE_REGISTRY
  const p1Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_TRANSFER_OUT');
  assert.equal(p1Menu?.implementationStatus, MODULE_REGISTRY.P1.implementationStatus);
  const p2Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_TRANSFER_IN');
  assert.equal(p2Menu?.implementationStatus, MODULE_REGISTRY.P2.implementationStatus);
  const p3Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_LOCATION_TRANSFER');
  assert.equal(p3Menu?.implementationStatus, MODULE_REGISTRY.P3.implementationStatus);
  const p4Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_EPC_RADAR');
  assert.equal(p4Menu?.implementationStatus, MODULE_REGISTRY.P4.implementationStatus);
  const p5Menu = MAIN_MENU_ITEMS.find((m) => m.id === 'MENU_STOCKTAKE');
  assert.equal(p5Menu?.implementationStatus, MODULE_REGISTRY.P5.implementationStatus);
  const p6Sub = DISCREPANCY_SUBMENU_ITEMS.find(
    (s) => s.id === 'SUBMENU_TRANSFER_ADJUSTMENT'
  );
  assert.equal(
    p6Sub?.implementationStatus,
    ModuleImplementationStatus.DISABLED_CANCELLED
  );
  const p7Sub = DISCREPANCY_SUBMENU_ITEMS.find(
    (s) => s.id === 'SUBMENU_EPC_DISPOSAL'
  );
  assert.equal(p7Sub?.implementationStatus, MODULE_REGISTRY.P7.implementationStatus);
});

// ============================================================================
// 1. FINDING F01 — REPOSITORY REFERENCE ISOLATION (PRESERVED 5/5)
// ============================================================================
runTest('F01_ISOLATION', 'F01-T01_MUTATE_GET_SNAPSHOT', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  const snapshot = repo.getSnapshot();
  snapshot.warehouses[0].name = 'MUTATED';
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F01_ISOLATION', 'F01-T02_MUTATE_GET_WAREHOUSE_BY_ID', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  const wh = repo.getWarehouseById('WH-A');
  assert.ok(wh);
  wh.name = 'MUTATED_WH';
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F01_ISOLATION', 'F01-T03_MUTATE_NESTED_DOCUMENT_FROM_GETTER', () => {
  const repo = new MockDomainRepository({
    storage: new InMemoryTestStorage(),
    initialSeed: createValidPopulatedDataset,
  });
  const docs = repo.getTransferDocumentsByWarehouse(
    'WH-A'
  ) as ExtendedTransferDocument[];
  assert.equal(docs.length, 1);
  docs[0].lines[0].nestedMeta.note = 'CORRUPTED_NOTE';
  docs[0].lines[0].nestedMeta.tags.push('injected');

  const freshDocs = repo.getTransferDocumentsByWarehouse(
    'WH-A'
  ) as ExtendedTransferDocument[];
  assert.equal(freshDocs[0].lines[0].nestedMeta.note, 'Original Note');
  assert.deepEqual(freshDocs[0].lines[0].nestedMeta.tags, ['fragile']);
});

runTest('F01_ISOLATION', 'F01-T04_MUTATE_SUBSCRIBER_PAYLOAD', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let secondSubscriberObservedName = '';

  repo.subscribe((payload) => {
    payload.warehouses[0].name = 'SUBSCRIBER_CORRUPTED';
  });
  repo.subscribe((payload) => {
    secondSubscriberObservedName = payload.warehouses[0].name;
  });

  repo.commitDomainUpdate((draft) => {
    draft.skus.push({
      id: 'SKU-SUB',
      code: 'S-1',
      name: 'Sample SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });

  assert.equal(secondSubscriberObservedName, 'Kho A');
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F01_ISOLATION', 'F01-T05_MUTATE_RETAINED_UPDATER_REFERENCES', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  const externalSku = {
    id: 'SKU-EXT',
    code: 'EXT-01',
    name: 'Original SKU Name',
    trackingMode: TrackingMode.RFID,
  };
  let retainedDraft: SharedDomainDataset | null = null;

  const commitReturn = repo.commitDomainUpdate((draft) => {
    draft.skus.push(externalSku);
    retainedDraft = draft;
    return draft;
  });

  externalSku.name = 'MUTATED_EXTERNAL';
  if (retainedDraft) {
    (retainedDraft as SharedDomainDataset).skus[0].name = 'MUTATED_DRAFT';
  }
  commitReturn.skus[0].name = 'MUTATED_RETURN';

  assert.equal(repo.getSkus()[0].name, 'Original SKU Name');
});

// ============================================================================
// 2. FINDING F02 — ATOMIC TRANSACTION & ROLLBACK (PRESERVED 5/5)
// ============================================================================
runTest('F02_TRANSACTIONS', 'F02-T01_UPDATER_MUTATES_THEN_THROWS', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);

  assert.throws(() => {
    repo.commitDomainUpdate((draft) => {
      draft.warehouses[0].name = 'BROKEN';
      throw new Error('Transaction failed');
    });
  }, /Transaction failed/);

  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
});

runTest('F02_TRANSACTIONS', 'F02-T02_MULTI_COLLECTION_FAILS_VALIDATION', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);

  assert.throws(() => {
    repo.commitDomainUpdate((draft) => {
      draft.skus.push({
        id: 'SKU-PARTIAL',
        code: 'P-1',
        name: 'Should Rollback',
        trackingMode: TrackingMode.NON_RFID,
      });
      draft.inventoryRecords.push({
        warehouseId: 'UNKNOWN-WH',
        skuId: 'SKU-PARTIAL',
        quantity: 5,
      });
      return draft;
    });
  }, DomainValidationError);

  assert.equal(repo.getSkus().length, 0);
  assert.equal(repo.getInventoryByWarehouse('WH-A').length, 0);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
});

runTest('F02_TRANSACTIONS', 'F02-T03_SUCCESSFUL_MULTI_COLLECTION_COMMIT', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });

  const result = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-MULTI',
      code: 'M-01',
      name: 'Multi Commit SKU',
      trackingMode: TrackingMode.RFID,
    });
    draft.epcs.push({
      id: 'EPC-MULTI-1',
      epcCode: 'E280-MULTI-001',
      skuId: 'SKU-MULTI',
      warehouseId: 'WH-A',
      locationId: 'LOC-A-01',
      lifecycleState: 'AVAILABLE',
    });
    draft.inventoryRecords.push({
      warehouseId: 'WH-A',
      locationId: 'LOC-A-01',
      skuId: 'SKU-MULTI',
      quantity: 1,
    });
    return draft;
  });

  assert.equal(result.committed, true);
  assert.equal(result.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
  assert.equal(repo.getSkus().length, 1);
  assert.equal(repo.getEpcsByWarehouse('WH-A').length, 1);
  assert.equal(repo.getInventoryByWarehouse('WH-A').length, 1);
});

runTest('F02_TRANSACTIONS', 'F02-T04_REJECTED_TRANSACTION_NO_NOTIFICATION', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let notificationCount = 0;
  repo.subscribe(() => {
    notificationCount += 1;
  });

  const throwResult = repo.commitDomainUpdateWithResult(() => {
    throw new Error('Boom');
  });
  const invalidResult = repo.commitDomainUpdateWithResult((draft) => {
    draft.inventoryRecords.push({
      warehouseId: 'WH-A',
      skuId: 'MISSING-SKU',
      quantity: -5,
    });
    return draft;
  });

  assert.equal(throwResult.committed, false);
  assert.equal(invalidResult.committed, false);
  assert.equal(notificationCount, 0);
});

runTest('F02_TRANSACTIONS', 'F02-T05_SUBSCRIBER_THROWS_AFTER_COMMIT', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let secondSubscriberCalled = false;

  repo.subscribe(() => {
    throw new Error('UI subscriber exploded');
  });
  repo.subscribe(() => {
    secondSubscriberCalled = true;
  });

  const result = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-OK',
      code: 'OK-1',
      name: 'Committed SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });

  assert.equal(result.committed, true);
  assert.equal(result.updaterError, undefined);
  assert.equal(result.subscriberErrors.length, 1);
  assert.match(result.subscriberErrors[0], /UI subscriber exploded/);
  assert.equal(secondSubscriberCalled, true);
  assert.equal(repo.getSkus().length, 1);
});

// ============================================================================
// 3. FINDING F03 — STRUCTURAL DATA INTEGRITY (PRESERVED 6/6)
// ============================================================================
runTest('F03_VALIDATION', 'F03-T01_REJECT_UNKNOWN_WAREHOUSE_REFERENCE', () => {
  const candidate = createValidPopulatedDataset();
  candidate.inventoryRecords.push({
    warehouseId: 'unknown',
    skuId: 'SKU-001',
    quantity: 1,
  });
  const res = validateDomainDataset(candidate);
  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === 'UNKNOWN_WAREHOUSE_REFERENCE'));
});

runTest('F03_VALIDATION', 'F03-T02_REJECT_UNKNOWN_SKU_REFERENCE', () => {
  const candidate = createValidPopulatedDataset();
  candidate.inventoryRecords.push({
    warehouseId: 'WH-A',
    skuId: 'unknown-sku',
    quantity: 2,
  });
  const res = validateDomainDataset(candidate);
  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === 'UNKNOWN_SKU_REFERENCE'));
});

runTest('F03_VALIDATION', 'F03-T03_REJECT_INVALID_QUANTITY', () => {
  for (const badQty of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const candidate = createValidPopulatedDataset();
    candidate.inventoryRecords[0].quantity = badQty;
    const res = validateDomainDataset(candidate);
    assert.equal(res.valid, false);
    assert.ok(res.issues.some((i) => i.code === 'INVALID_QUANTITY'));
  }
});

runTest('F03_VALIDATION', 'F03-T04_REJECT_DUPLICATE_ENTITY_IDS', () => {
  const candidate = createValidPopulatedDataset();
  candidate.skus.push({
    id: 'SKU-001',
    code: 'DUP',
    name: 'Duplicate SKU',
    trackingMode: TrackingMode.NON_RFID,
  });
  const res = validateDomainDataset(candidate);
  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === 'DUPLICATE_ENTITY_ID'));
});

runTest('F03_VALIDATION', 'F03-T05_REJECT_INCONSISTENT_LOCATION_REFERENCE', () => {
  const candidate = createValidPopulatedDataset();
  candidate.epcs[0].locationId = 'LOC-B-01';
  const res = validateDomainDataset(candidate);
  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === 'LOCATION_WAREHOUSE_MISMATCH'));
});

runTest('F03_VALIDATION', 'F03-T06_ACCEPT_STRUCTURALLY_VALID_DATASET', () => {
  const candidate = createValidPopulatedDataset();
  candidate.epcs.push({
    id: 'EPC-IN-TRANSIT',
    epcCode: 'E280-TRANSIT-002',
    skuId: 'SKU-001',
    warehouseId: null,
    locationId: null,
    lifecycleState: 'IN_TRANSIT_FUTURE_P1',
  });
  const res = validateDomainDataset(candidate);
  assert.equal(res.valid, true);
  assert.equal(res.issues.length, 0);
});

// ============================================================================
// 4. FINDING F04 — NON-DESTRUCTIVE PERSISTENCE & MIGRATION (PRESERVED 9/9)
// ============================================================================
runTest('F04_PERSISTENCE', 'F04-T01_FRESH_STORAGE_INITIALIZATION', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const diag = repo.getDiagnostics();
  assert.equal(diag.initializationStatus, RepositoryInitializationStatus.SEEDED_FRESH);
  assert.equal(diag.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
  assert.equal(diag.storageKey, DOMAIN_STORAGE_KEY);
  assert.ok(storage.getItem(DOMAIN_STORAGE_KEY));
});

runTest('F04_PERSISTENCE', 'F04-T02_RELOAD_EXISTING_VALID_DATASET', () => {
  const storage = new InMemoryTestStorage();
  const populated = createValidPopulatedDataset();
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(populated));

  const repo = new MockDomainRepository({ storage });
  const diag = repo.getDiagnostics();
  assert.equal(
    diag.initializationStatus,
    RepositoryInitializationStatus.LOADED_EXISTING
  );
  assert.equal(repo.getEpcsByWarehouse('WH-A').length, 1);
  assert.equal(repo.getTransferDocumentsByWarehouse('WH-A').length, 1);
});

runTest('F04_PERSISTENCE', 'F04-T03_SUCCESSFUL_SUPPORTED_MIGRATION', () => {
  const storage = new InMemoryTestStorage();
  const v1 = createValidPopulatedDataset();
  v1.schemaVersion = 1;
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(v1));

  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
    migrations: {
      2: (raw) => ({
        ...raw,
        migrationAppliedMarker: 'v1_to_v2_ok',
      }),
    },
  });

  const diag = repo.getDiagnostics();
  assert.equal(diag.initializationStatus, RepositoryInitializationStatus.MIGRATED);
  assert.equal(diag.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
  const snapshot = repo.getSnapshot() as SharedDomainDataset & {
    migrationAppliedMarker?: string;
  };
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.migrationAppliedMarker, 'v1_to_v2_ok');
  assert.equal(snapshot.epcs.length, 1);
});

runTest('F04_PERSISTENCE', 'F04-T04_MISSING_MIGRATION_DOES_NOT_ADVANCE', () => {
  const storage = new InMemoryTestStorage();
  const v1 = createValidPopulatedDataset();
  v1.schemaVersion = 1;
  const originalRaw = JSON.stringify(v1);
  storage.seedRaw(DOMAIN_STORAGE_KEY, originalRaw);

  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
    migrations: {},
  });

  const diag = repo.getDiagnostics();
  assert.equal(
    diag.initializationStatus,
    RepositoryInitializationStatus.MIGRATION_FAILED_MISSING
  );
  assert.equal(diag.persistenceBlocked, true);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), originalRaw);
  assert.equal(JSON.parse(storage.getItem(DOMAIN_STORAGE_KEY)!).schemaVersion, 1);
});

runTest('F04_PERSISTENCE', 'F04-T05_MIGRATION_THROWS_PRESERVES_ORIGINAL', () => {
  const storage = new InMemoryTestStorage();
  const v1 = createValidPopulatedDataset();
  const originalRaw = JSON.stringify(v1);
  storage.seedRaw(DOMAIN_STORAGE_KEY, originalRaw);

  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
    migrations: {
      2: () => {
        throw new Error('Migration v2 failed');
      },
    },
  });

  const diag = repo.getDiagnostics();
  assert.equal(
    diag.initializationStatus,
    RepositoryInitializationStatus.MIGRATION_FAILED_ERROR
  );
  assert.equal(diag.persistenceBlocked, true);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), originalRaw);
});

runTest('F04_PERSISTENCE', 'F04-T06_NEWER_UNSUPPORTED_SCHEMA_NOT_OVERWRITTEN', () => {
  const storage = new InMemoryTestStorage();
  const futurePayload = {
    ...createValidPopulatedDataset(),
    schemaVersion: DOMAIN_SCHEMA_VERSION + 1,
    futureP8AuditTrail: [{ id: 'AUD-1', note: 'Must not be lost' }],
  };
  const originalRaw = JSON.stringify(futurePayload);
  storage.seedRaw(DOMAIN_STORAGE_KEY, originalRaw);

  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: DOMAIN_SCHEMA_VERSION,
  });

  const diag = repo.getDiagnostics();
  assert.equal(
    diag.initializationStatus,
    RepositoryInitializationStatus.UNSUPPORTED_FUTURE_SCHEMA
  );
  assert.equal(diag.persistenceBlocked, true);
  assert.equal(diag.preservedRawPayload, originalRaw);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), originalRaw);
  assert.equal(storage.writeCount, 0);
});

runTest('F04_PERSISTENCE', 'F04-T07_INVALID_JSON_NO_DESTRUCTIVE_RESEED', () => {
  const storage = new InMemoryTestStorage();
  const corruptedRaw = '{broken-json:::[1,2';
  storage.seedRaw(DOMAIN_STORAGE_KEY, corruptedRaw);

  const repo = new MockDomainRepository({ storage });
  const diag = repo.getDiagnostics();

  assert.equal(
    diag.initializationStatus,
    RepositoryInitializationStatus.CORRUPTED_STORAGE
  );
  assert.equal(diag.persistenceBlocked, true);
  assert.equal(diag.preservedRawPayload, corruptedRaw);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), corruptedRaw);
  assert.equal(storage.writeCount, 0);

  const recovered = repo.recoverWithFreshSeed({ authorizeOverwrite: true });
  assert.equal(recovered.recovered, true);
  assert.equal(
    recovered.initializationStatus,
    RepositoryInitializationStatus.SEEDED_FRESH
  );
  assert.equal(recovered.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
});

runTest('F04_PERSISTENCE', 'F04-T08_STORAGE_WRITE_FAILURE_TRUTHFUL_OUTCOME', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });

  storage.failNextWrite = true;
  const commitRes = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-FAIL-WRITE',
      code: 'FW-1',
      name: 'Write Fail SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });

  assert.equal(commitRes.committed, true);
  assert.equal(commitRes.persistenceOutcome, PersistenceOutcome.PERSISTENCE_FAILED);
  assert.ok(commitRes.persistenceError);
  assert.equal(
    repo.getDiagnostics().persistenceOutcome,
    PersistenceOutcome.PERSISTENCE_FAILED
  );

  const memRepo = new MockDomainRepository({ storage: null });
  assert.equal(
    memRepo.getDiagnostics().persistenceOutcome,
    PersistenceOutcome.MEMORY_ONLY
  );
});

runTest('F04_PERSISTENCE', 'F04-T09_RECORDS_AND_EXTENSION_FIELDS_SURVIVE', () => {
  const storage = new InMemoryTestStorage();
  const extendedPayload = {
    ...createValidPopulatedDataset(),
    customExtensionRecords: [{ key: 'keep-me', count: 42 }],
  };
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(extendedPayload));

  const repo = new MockDomainRepository({ storage });
  const snap = repo.getSnapshot() as SharedDomainDataset & {
    customExtensionRecords?: Array<{ key: string; count: number }>;
  };

  assert.equal(snap.epcs.length, 1);
  assert.equal(snap.epcs[0].id, 'EPC-001');
  assert.equal(snap.transferDocuments.length, 1);
  assert.equal(snap.transferDocuments[0].id, 'DOC-TRF-001');
  assert.deepEqual(snap.customExtensionRecords, [{ key: 'keep-me', count: 42 }]);
});

// ============================================================================
// 5. FINDING F05 — SCANNER STATE INTEGRITY (PRESERVED 8/8)
// ============================================================================
runTest('F05_SCANNER', 'F05-T01_NORMAL_START_PAUSE_RESUME_STOP', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  assert.equal(s.state, ScanSessionState.IDLE);
  assert.equal(scanner.start(s.sessionId).state, ScanSessionState.SCANNING);
  assert.equal(scanner.pause(s.sessionId).state, ScanSessionState.PAUSED);
  assert.equal(scanner.resume(s.sessionId).state, ScanSessionState.SCANNING);
  assert.equal(scanner.stop(s.sessionId).state, ScanSessionState.STOPPED);
});

runTest('F05_SCANNER', 'F05-T02_CANCEL_SESSION', () => {
  const scanner = new ScanSimulationService();
  const s1 = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.QR,
    warehouseId: 'WH-A',
  });
  assert.equal(scanner.cancel(s1.sessionId).state, ScanSessionState.CANCELLED);

  const s2 = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-B',
  });
  scanner.start(s2.sessionId);
  assert.equal(scanner.cancel(s2.sessionId).state, ScanSessionState.CANCELLED);
});

runTest('F05_SCANNER', 'F05-T03_CANCEL_THEN_STOP_REJECTED', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  scanner.start(s.sessionId);
  scanner.cancel(s.sessionId);

  assert.throws(
    () => scanner.stop(s.sessionId),
    InvalidScanStateTransitionError
  );
  assert.equal(
    scanner.getSession(s.sessionId)?.state,
    ScanSessionState.CANCELLED
  );
});

runTest('F05_SCANNER', 'F05-T04_STOP_THEN_CANCEL_REJECTED', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  scanner.start(s.sessionId);
  scanner.stop(s.sessionId);

  assert.throws(
    () => scanner.cancel(s.sessionId),
    InvalidScanStateTransitionError
  );
  assert.equal(scanner.getSession(s.sessionId)?.state, ScanSessionState.STOPPED);
});

runTest('F05_SCANNER', 'F05-T05_CAPTURE_WHILE_NOT_SCANNING_REJECTED', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });

  assert.throws(() =>
    scanner.injectScanEvent({ sessionId: s.sessionId, rawValue: 'EPC-1' })
  );

  scanner.start(s.sessionId);
  scanner.pause(s.sessionId);
  assert.throws(() =>
    scanner.injectScanEvent({ sessionId: s.sessionId, rawValue: 'EPC-1' })
  );

  scanner.stop(s.sessionId);
  assert.throws(() =>
    scanner.injectScanEvent({ sessionId: s.sessionId, rawValue: 'EPC-1' })
  );
});

runTest('F05_SCANNER', 'F05-T06_CAPTURE_EMPTY_OR_WHITESPACE_RAW_VALUE', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  scanner.start(s.sessionId);

  for (const badRaw of ['', '   ', '\t\n  ']) {
    assert.throws(() =>
      scanner.injectScanEvent({ sessionId: s.sessionId, rawValue: badRaw })
    );
  }
  assert.equal(scanner.getSessionEvents(s.sessionId).length, 0);
});

runTest('F05_SCANNER', 'F05-T07_MUTATE_EVENT_METADATA_ISOLATED', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P4',
    mode: ScannerMode.RADAR,
    warehouseId: 'WH-A',
  });
  scanner.start(s.sessionId);

  const inputMeta = { antenna: 1, nested: { rssiBand: 'STRONG' } };
  const returnedEvt = scanner.injectScanEvent({
    sessionId: s.sessionId,
    rawValue: 'EPC-RADAR-01',
    metadata: inputMeta,
  });

  inputMeta.nested.rssiBand = 'CORRUPTED_INPUT';
  (returnedEvt.metadata as { nested: { rssiBand: string } }).nested.rssiBand =
    'CORRUPTED_RETURN';

  const storedEvents = scanner.getSessionEvents(s.sessionId);
  assert.equal(storedEvents.length, 1);
  assert.equal(
    (storedEvents[0].metadata as { nested: { rssiBand: string } }).nested
      .rssiBand,
    'STRONG'
  );
});

runTest('F05_SCANNER', 'F05-T08_SCANNER_NEVER_MUTATES_REPOSITORY', () => {
  const repo = new MockDomainRepository({
    storage: new InMemoryTestStorage(),
    initialSeed: createValidPopulatedDataset,
  });
  const before = JSON.stringify(repo.getSnapshot());

  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  scanner.start(s.sessionId);
  scanner.injectScanEvent({
    sessionId: s.sessionId,
    rawValue: 'E28011700000020100000001',
  });
  scanner.pause(s.sessionId);
  scanner.resume(s.sessionId);
  scanner.stop(s.sessionId);

  assert.equal(JSON.stringify(repo.getSnapshot()), before);
});

// ============================================================================
// 6. FINDING F06 — PHASE-AWARE REGRESSION CONTRACT (PRESERVED 5/5)
// ============================================================================
runTest('F06_PHASE_REGRESSION', 'F06-T01_CURRENT_PHASE_01_BASELINE_PASSES', () => {
  // Verify historical Phase 01 baseline against Phase 01 registry snapshot
  const phase01Snapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase01Snapshot.P1.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P2.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P3.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P4.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase01Snapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;

  const resHistorical = verifyFoundationInvariants(
    PHASE_01_R1_1_BASELINE,
    phase01Snapshot
  );
  assert.equal(resHistorical.allPassed, true);
  assert.equal(resHistorical.phaseId, 'PHASE_01_R1_1');

  const resHistoricalR12 = verifyFoundationInvariants(
    PHASE_01_R1_2_BASELINE,
    phase01Snapshot
  );
  assert.equal(resHistoricalR12.allPassed, true);

  // Verify historical Phase 02A baseline against Phase 02A registry snapshot
  const phase02ASnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase02ASnapshot.P2.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P3.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P4.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02ASnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical02A = verifyFoundationInvariants(
    PHASE_02A_BASELINE,
    phase02ASnapshot
  );
  assert.equal(resHistorical02A.allPassed, true);
  assert.equal(resHistorical02A.phaseId, 'PHASE_02A');

  // Verify historical Phase 02B baseline against Phase 02B registry snapshot
  const phase02BSnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase02BSnapshot.P3.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P4.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase02BSnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical02B = verifyFoundationInvariants(
    PHASE_02B_BASELINE,
    phase02BSnapshot
  );
  assert.equal(resHistorical02B.allPassed, true);
  assert.equal(resHistorical02B.phaseId, 'PHASE_02B');

  // Verify historical Phase 03A baseline against Phase 03A registry snapshot
  const phase03ASnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase03ASnapshot.P4.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03ASnapshot.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03ASnapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03ASnapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03ASnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03ASnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical03A = verifyFoundationInvariants(
    PHASE_03A_BASELINE,
    phase03ASnapshot
  );
  assert.equal(resHistorical03A.allPassed, true);
  assert.equal(resHistorical03A.phaseId, 'PHASE_03A');

  // Verify historical Phase 03B baseline against Phase 03B registry snapshot
  const phase03BSnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase03BSnapshot.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03BSnapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03BSnapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03BSnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase03BSnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical03B = verifyFoundationInvariants(
    PHASE_03B_BASELINE,
    phase03BSnapshot
  );
  assert.equal(resHistorical03B.allPassed, true);
  assert.equal(resHistorical03B.phaseId, 'PHASE_03B');

  // Verify historical Phase 04 baseline against Phase 04 registry snapshot
  const phase04Snapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase04Snapshot.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase04Snapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase04Snapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase04Snapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical04 = verifyFoundationInvariants(
    PHASE_04_BASELINE,
    phase04Snapshot
  );
  assert.equal(resHistorical04.allPassed, true);
  assert.equal(resHistorical04.phaseId, 'PHASE_04');

  // Verify historical Phase 05A baseline against Phase 05A registry snapshot
  const phase05ASnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase05ASnapshot.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase05ASnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase05ASnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical05A = verifyFoundationInvariants(
    PHASE_05A_BASELINE,
    phase05ASnapshot
  );
  assert.equal(resHistorical05A.allPassed, true);
  assert.equal(resHistorical05A.phaseId, 'PHASE_05A');

  // Verify historical Phase 05B baseline against Phase 05B registry snapshot
  const phase05BSnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase05BSnapshot.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  phase05BSnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical05B = verifyFoundationInvariants(
    PHASE_05B_BASELINE,
    phase05BSnapshot
  );
  assert.equal(resHistorical05B.allPassed, true);
  assert.equal(resHistorical05B.phaseId, 'PHASE_05B');

  // Verify historical Phase 05C baseline against Phase 05C registry snapshot
  const phase05CSnapshot = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  phase05CSnapshot.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  const resHistorical05C = verifyFoundationInvariants(
    PHASE_05C_BASELINE,
    phase05CSnapshot
  );
  assert.equal(resHistorical05C.allPassed, true);
  assert.equal(resHistorical05C.phaseId, 'PHASE_05C');

  // Verify live Phase 06 baseline passes against live MODULE_REGISTRY
  const resActive = verifyFoundationInvariants(PHASE_06_BASELINE);
  assert.equal(resActive.allPassed, true);
  assert.equal(resActive.phaseId, 'PHASE_06');
});

runTest('F06_PHASE_REGRESSION', 'F06-T02_SIMULATED_PHASE_02A_BASELINE_PASSES', () => {
  const phase02ABaseline = createPhaseBaseline(
    'PHASE_02A',
    'Simulated Phase 02A — P1 Transfer Out Implemented',
    { P1: ModuleImplementationStatus.IMPLEMENTED }
  );

  const simulatedRegistry = deepClone(MODULE_REGISTRY) as Record<
    ModuleId,
    ModuleRegistryEntry
  >;
  simulatedRegistry.P1.implementationStatus =
    ModuleImplementationStatus.IMPLEMENTED;
  simulatedRegistry.P2.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P3.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P4.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P5.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P7.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P8.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P9.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;
  simulatedRegistry.P10.implementationStatus =
    ModuleImplementationStatus.PENDING_MODULE;

  const phaseRes = verifyPhaseModuleReadiness(
    phase02ABaseline,
    simulatedRegistry
  );
  assert.equal(phaseRes.allPassed, true);
  assert.equal(phaseRes.mismatches.length, 0);
});

runTest(
  'F06_PHASE_REGRESSION',
  'F06-T03_UNEXPECTED_MODULE_IMPLEMENTATION_DETECTED',
  () => {
    const rogueRegistry = deepClone(MODULE_REGISTRY) as Record<
      ModuleId,
      ModuleRegistryEntry
    >;
    rogueRegistry.NEW_EPC_HISTORY.implementationStatus =
      ModuleImplementationStatus.IMPLEMENTED;

    const phaseRes = verifyPhaseModuleReadiness(
      PHASE_06_BASELINE,
      rogueRegistry
    );
    assert.equal(phaseRes.allPassed, false);
    assert.ok(
      phaseRes.mismatches.some((m) => m.startsWith('NEW_EPC_HISTORY:'))
    );
  }
);

runTest(
  'F06_PHASE_REGRESSION',
  'F06-T04_P6_ACCIDENTAL_REACTIVATION_DETECTED',
  () => {
    const reactivatedRegistry = deepClone(MODULE_REGISTRY) as Record<
      ModuleId,
      ModuleRegistryEntry
    >;
    reactivatedRegistry.P6.implementationStatus =
      ModuleImplementationStatus.IMPLEMENTED;

    const permRes = verifyPermanentFoundationInvariants(reactivatedRegistry);
    assert.equal(permRes.allPassed, false);
    assert.ok(
      permRes.results.some(
        (r) => r.id === 'PERM_P6_CANCELLED_GUARD' && !r.passed
      )
    );

    const phaseRes = verifyPhaseModuleReadiness(
      PHASE_06_BASELINE,
      reactivatedRegistry
    );
    assert.equal(phaseRes.allPassed, false);
    assert.ok(
      phaseRes.results.some(
        (r) => r.id === 'PHASE_P6_NO_REACTIVATION' && !r.passed
      )
    );
  }
);

runTest(
  'F06_PHASE_REGRESSION',
  'F06-T05_PERMANENT_INVARIANTS_ACTIVE_ACROSS_PHASES',
  () => {
    const phase02ABaseline = createPhaseBaseline(
      'PHASE_02A',
      'Simulated Phase 02A — P1 Transfer Out Implemented',
      { P1: ModuleImplementationStatus.IMPLEMENTED }
    );
    const simulatedRegistry = deepClone(MODULE_REGISTRY) as Record<
      ModuleId,
      ModuleRegistryEntry
    >;
    simulatedRegistry.P1.implementationStatus =
      ModuleImplementationStatus.IMPLEMENTED;
    simulatedRegistry.P2.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P3.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P4.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P5.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P7.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P8.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P9.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;
    simulatedRegistry.P10.implementationStatus =
      ModuleImplementationStatus.PENDING_MODULE;

    const combined = verifyFoundationInvariants(
      phase02ABaseline,
      simulatedRegistry
    );
    assert.equal(combined.allPassed, true);
    assert.ok(
      combined.results.some((r) => r.category === 'PERMANENT_FOUNDATION')
    );
    assert.ok(combined.results.some((r) => r.category === 'PHASE_READINESS'));
  }
);

// ============================================================================
// 7. FINDING F08 — SCHEMA VERSION BYPASS (NEW 5/5)
// ============================================================================
runTest('F08_SCHEMA_VERSION', 'F08-T01_REJECT_SCHEMA_VERSION_UPGRADE', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  let notifications = 0;
  repo.subscribe(() => {
    notifications += 1;
  });

  const result = repo.commitDomainUpdateWithResult((dataset) => ({
    ...dataset,
    schemaVersion: 2,
  }));

  assert.equal(result.committed, false);
  assert.equal(result.rejectionCode, 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED');
  assert.ok(
    result.validationIssues?.some(
      (i) => i.code === 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED'
    )
  );
  assert.equal(repo.getSnapshot().schemaVersion, 1);
  assert.equal(notifications, 0);
});

runTest('F08_SCHEMA_VERSION', 'F08-T02_REJECT_SCHEMA_VERSION_DOWNGRADE', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
  });

  const result = repo.commitDomainUpdateWithResult((dataset) => ({
    ...dataset,
    schemaVersion: 1,
  }));

  assert.equal(result.committed, false);
  assert.equal(result.rejectionCode, 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED');
  assert.equal(repo.getSnapshot().schemaVersion, 2);
});

runTest('F08_SCHEMA_VERSION', 'F08-T03_REJECTED_MUTATION_LEAVES_PERSISTENCE_INTACT', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);
  const diagBefore = repo.getDiagnostics();

  assert.throws(() => {
    repo.commitDomainUpdate((dataset) => ({
      ...dataset,
      schemaVersion: 99,
    }));
  }, DomainValidationError);

  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
  assert.deepEqual(repo.getDiagnostics(), diagBefore);

  // Reloading from storage must still succeed as LOADED_EXISTING (never UNSUPPORTED_FUTURE_SCHEMA)
  const reloaded = new MockDomainRepository({ storage });
  assert.equal(
    reloaded.getDiagnostics().initializationStatus,
    RepositoryInitializationStatus.LOADED_EXISTING
  );
});

runTest('F08_SCHEMA_VERSION', 'F08-T04_CONSTRUCTOR_MIGRATION_STILL_WORKS', () => {
  const storage = new InMemoryTestStorage();
  const v1 = createValidPopulatedDataset();
  v1.schemaVersion = 1;
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(v1));

  const migratedRepo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
    migrations: {
      2: (raw) => ({ ...raw, migratedByEngine: true }),
    },
  });

  assert.equal(
    migratedRepo.getDiagnostics().initializationStatus,
    RepositoryInitializationStatus.MIGRATED
  );
  assert.equal(migratedRepo.getSnapshot().schemaVersion, 2);
});

runTest('F08_SCHEMA_VERSION', 'F08-T05_VALID_BUSINESS_TX_PRESERVES_VERSION', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });

  const result = repo.commitDomainUpdateWithResult((dataset) => {
    dataset.skus.push({
      id: 'SKU-F08',
      code: 'F08-01',
      name: 'Valid Version Preserved SKU',
      trackingMode: TrackingMode.RFID,
    });
    return dataset;
  });

  assert.equal(result.committed, true);
  assert.equal(result.snapshot.schemaVersion, DOMAIN_SCHEMA_VERSION);
  assert.equal(repo.getSkus().length, 1);
});

// ============================================================================
// 8. FINDING F09 — VALIDATOR MUTATION BYPASS (NEW 6/6)
// ============================================================================
runTest('F09_VALIDATOR_ISOLATION', 'F09-T01_VALIDATOR_CANNOT_MUTATE_WAREHOUSE_ID', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });

  // Exact independent reproduction: validator attempts direct mutation
  repo.registerValidatorExtension((dataset) => {
    (dataset.warehouses[0] as { id: string }).id = '';
    return [];
  });

  const result = repo.commitDomainUpdateWithResult((dataset) => dataset);
  assert.equal(result.committed, false);
  assert.ok(
    result.validationIssues?.some((i) => i.code === 'VALIDATOR_EXECUTION_ERROR')
  );
  assert.equal(repo.getWarehouses()[0].id, 'WH-A');

  // Even if a validator catches the freeze TypeError, detached clone prevents bypass
  const repo2 = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  repo2.registerValidatorExtension((dataset) => {
    try {
      (dataset.warehouses[0] as { id: string }).id = '';
    } catch {
      // swallow freeze error
    }
    return [];
  });
  const res2 = repo2.commitDomainUpdateWithResult((dataset) => dataset);
  assert.equal(res2.committed, true);
  assert.equal(repo2.getWarehouses()[0].id, 'WH-A');
});

runTest('F09_VALIDATOR_ISOLATION', 'F09-T02_VALIDATOR_CANNOT_MUTATE_NESTED_DOC', () => {
  const repo = new MockDomainRepository({
    storage: new InMemoryTestStorage(),
    initialSeed: createValidPopulatedDataset,
  });

  repo.registerValidatorExtension((dataset) => {
    const docs = dataset.transferDocuments as ExtendedTransferDocument[];
    try {
      docs[0].lines[0].nestedMeta.note = 'HACKED_BY_VALIDATOR';
    } catch {
      // swallow freeze error
    }
    return [];
  });

  const res = repo.commitDomainUpdateWithResult((dataset) => dataset);
  assert.equal(res.committed, true);
  const storedDocs = repo.getTransferDocumentsByWarehouse(
    'WH-A'
  ) as ExtendedTransferDocument[];
  assert.equal(storedDocs[0].lines[0].nestedMeta.note, 'Original Note');
});

runTest('F09_VALIDATOR_ISOLATION', 'F09-T03_SECOND_VALIDATOR_SEES_UNMODIFIED_CANDIDATE', () => {
  const repo = new MockDomainRepository({
    storage: new InMemoryTestStorage(),
    initialSeed: createValidPopulatedDataset,
  });
  let secondObservedWarehouseId = '';
  let secondObservedDocNote = '';

  repo.registerValidatorExtension((dataset) => {
    try {
      (dataset.warehouses[0] as { id: string }).id = 'TAMPERED';
      const docs = dataset.transferDocuments as ExtendedTransferDocument[];
      docs[0].lines[0].nestedMeta.note = 'TAMPERED_NOTE';
    } catch {
      // swallow freeze TypeError
    }
    return [];
  });

  repo.registerValidatorExtension((dataset) => {
    secondObservedWarehouseId = dataset.warehouses[0].id;
    const docs = dataset.transferDocuments as ExtendedTransferDocument[];
    secondObservedDocNote = docs[0].lines[0].nestedMeta.note;
    return [];
  });

  const res = repo.commitDomainUpdateWithResult((dataset) => dataset);
  assert.equal(res.committed, true);
  assert.equal(secondObservedWarehouseId, 'WH-A');
  assert.equal(secondObservedDocNote, 'Original Note');
});

runTest('F09_VALIDATOR_ISOLATION', 'F09-T04_VALIDATOR_THROW_REJECTS_SAFELY', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);
  let notifications = 0;
  repo.subscribe(() => {
    notifications += 1;
  });

  repo.registerValidatorExtension(() => {
    throw new Error('Validator crashed');
  });

  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-SHOULD-NOT-COMMIT',
      code: 'V-1',
      name: 'Blocked SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });

  assert.equal(res.committed, false);
  assert.equal(res.rejectionCode, 'VALIDATION_FAILED');
  assert.ok(
    res.validationIssues?.some((i) => i.code === 'VALIDATOR_EXECUTION_ERROR')
  );
  assert.equal(repo.getSkus().length, 0);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
  assert.equal(notifications, 0);
});

runTest('F09_VALIDATOR_ISOLATION', 'F09-T05_VALIDATOR_ISSUE_REJECTS_CANDIDATE', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);

  repo.registerValidatorExtension((dataset) => {
    if (dataset.skus.some((s) => s.code.startsWith('FORBIDDEN'))) {
      return [
        {
          code: 'CUSTOM_SKU_PREFIX_REJECTED',
          path: '$.skus',
          message: 'Forbidden SKU prefix detected.',
        },
      ];
    }
    return [];
  });

  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-BAD',
      code: 'FORBIDDEN-1',
      name: 'Forbidden',
      trackingMode: TrackingMode.NON_RFID,
    });
    return draft;
  });

  assert.equal(res.committed, false);
  assert.ok(
    res.validationIssues?.some((i) => i.code === 'CUSTOM_SKU_PREFIX_REJECTED')
  );
  assert.equal(repo.getSkus().length, 0);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
});

runTest('F09_VALIDATOR_ISOLATION', 'F09-T06_READONLY_VALIDATOR_SUCCEEDS', () => {
  const storage = new InMemoryTestStorage();
  const populated = createValidPopulatedDataset();
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(populated));

  let observedOnHydration = false;
  let observedOnCommit = false;

  const repo = new MockDomainRepository({
    storage,
    validatorExtensions: [
      (dataset) => {
        if (dataset.skus.length === 1) observedOnHydration = true;
        if (dataset.skus.length === 2) observedOnCommit = true;
        return [];
      },
    ],
  });

  assert.equal(observedOnHydration, true);
  assert.equal(
    repo.getDiagnostics().initializationStatus,
    RepositoryInitializationStatus.LOADED_EXISTING
  );

  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-002',
      code: 'MK-002',
      name: 'Second SKU',
      trackingMode: TrackingMode.NON_RFID,
    });
    return draft;
  });

  assert.equal(res.committed, true);
  assert.equal(observedOnCommit, true);
  assert.equal(repo.getSkus().length, 2);
});

// ============================================================================
// 9. FINDING F10 — NESTED TRANSACTION ROLLBACK VIOLATION (NEW 6/6)
// ============================================================================
runTest('F10_REENTRANCY', 'F10-T01_NESTED_COMMIT_FROM_UPDATER_REJECTED', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let innerRejectionCode: string | undefined;

  const outerResult = repo.commitDomainUpdateWithResult((outer) => {
    const innerRes = repo.commitDomainUpdateWithResult((inner) => {
      inner.warehouses[0].name = 'INNER';
      return inner;
    });
    innerRejectionCode = innerRes.rejectionCode;
    return outer;
  });

  assert.equal(innerRejectionCode, 'REENTRANT_TRANSACTION_NOT_ALLOWED');
  assert.equal(outerResult.committed, true);
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F10_REENTRANCY', 'F10-T02_OUTER_THROWS_AFTER_NESTED_WRITE_ATTEMPT', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });

  // Exact independent reproduction from F10
  const result = repo.commitDomainUpdateWithResult(() => {
    repo.commitDomainUpdate((inner) => {
      inner.warehouses[0].name = 'INNER';
      return inner;
    });
    throw new Error('Outer transaction failed');
  });

  assert.equal(result.committed, false);
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F10_REENTRANCY', 'F10-T03_NESTED_ROLLBACK_PRESERVES_PERSISTED_PAYLOAD', () => {
  const storage = new InMemoryTestStorage();
  const repo = new MockDomainRepository({ storage });
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);

  const result = repo.commitDomainUpdateWithResult(() => {
    try {
      repo.commitDomainUpdate((inner) => {
        inner.warehouses[0].name = 'INNER';
        return inner;
      });
    } catch {
      // even if caught, outer throws next
    }
    throw new Error('Outer failed');
  });

  assert.equal(result.committed, false);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
});

runTest('F10_REENTRANCY', 'F10-T04_NO_NOTIFICATION_ON_REJECTED_OUTER_TX', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let notifications = 0;
  repo.subscribe(() => {
    notifications += 1;
  });

  const result = repo.commitDomainUpdateWithResult(() => {
    repo.commitDomainUpdate((inner) => {
      inner.warehouses[0].name = 'INNER';
      return inner;
    });
    throw new Error('Outer failed');
  });

  assert.equal(result.committed, false);
  assert.equal(notifications, 0);
});

runTest('F10_REENTRANCY', 'F10-T05_REENTRANT_WRITE_FROM_VALIDATOR_AND_SUBSCRIBER', () => {
  // Part A: Reentrant write from validator rejected
  const repoA = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let validatorNestedRejection: string | undefined;
  repoA.registerValidatorExtension(() => {
    const nested = repoA.commitDomainUpdateWithResult((d) => {
      d.warehouses[0].name = 'FROM_VALIDATOR';
      return d;
    });
    validatorNestedRejection = nested.rejectionCode;
    return [];
  });
  repoA.commitDomainUpdateWithResult((d) => d);
  assert.equal(validatorNestedRejection, 'REENTRANT_TRANSACTION_NOT_ALLOWED');
  assert.equal(repoA.getWarehouseById('WH-A')?.name, 'Kho A');

  // Part B: Subscriber may read committed snapshot, but nested write is rejected safely
  const repoB = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  let subscriberReadSkuCount = -1;
  let subscriberNestedRejection: string | undefined;

  repoB.subscribe(() => {
    // Reading committed snapshot is allowed
    subscriberReadSkuCount = repoB.getSkus().length;
    // Nested commit must be rejected
    const nested = repoB.commitDomainUpdateWithResult((d) => {
      d.warehouses[0].name = 'FROM_SUBSCRIBER';
      return d;
    });
    subscriberNestedRejection = nested.rejectionCode;
  });

  const commitRes = repoB.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-SUB-READ',
      code: 'SR-1',
      name: 'Readable SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });

  assert.equal(commitRes.committed, true);
  assert.equal(subscriberReadSkuCount, 1);
  assert.equal(subscriberNestedRejection, 'REENTRANT_TRANSACTION_NOT_ALLOWED');
  assert.equal(repoB.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F10_REENTRANCY', 'F10-T06_VALID_TX_SUCCEEDS_AFTER_REJECTED_NESTED_TX', () => {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });

  const failedOuter = repo.commitDomainUpdateWithResult(() => {
    repo.commitDomainUpdate((inner) => {
      inner.warehouses[0].name = 'INNER';
      return inner;
    });
    throw new Error('Outer failed');
  });
  assert.equal(failedOuter.committed, false);

  // Subsequent top-level valid commit must succeed cleanly
  const validCommit = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-AFTER-REENTRY',
      code: 'AR-1',
      name: 'Clean Post-Rejection Commit',
      trackingMode: TrackingMode.NON_RFID,
    });
    return draft;
  });

  assert.equal(validCommit.committed, true);
  assert.equal(repo.getSkus().length, 1);
});

// ============================================================================
// 10. FINDING F11 — PROTECTED STORAGE WRITE POLICY (NEW 8/8)
// ============================================================================
runTest('F11_PROTECTED_STORAGE', 'F11-T01_UNSUPPORTED_FUTURE_SCHEMA_BLOCKS_COMMIT', () => {
  const storage = new InMemoryTestStorage();
  const futurePayload = {
    ...createValidPopulatedDataset(),
    schemaVersion: DOMAIN_SCHEMA_VERSION + 1,
    futureCollection: [{ id: 'F-1' }],
  };
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(futurePayload));

  const repo = new MockDomainRepository({ storage });
  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.warehouses[0].name = 'modified fallback';
    return draft;
  });

  assert.equal(res.committed, false);
  assert.equal(res.rejectionCode, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');

  assert.throws(() => {
    repo.commitDomainUpdate((draft) => {
      draft.warehouses[0].name = 'modified fallback';
      return draft;
    });
  }, RepositoryTransactionError);
});

runTest('F11_PROTECTED_STORAGE', 'F11-T02_CORRUPTED_STORAGE_BLOCKS_COMMIT', () => {
  const storage = new InMemoryTestStorage();
  storage.seedRaw(DOMAIN_STORAGE_KEY, '{invalid-json');

  const repo = new MockDomainRepository({ storage });
  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.warehouses[0].name = 'SHOULD_BLOCK';
    return draft;
  });

  assert.equal(res.committed, false);
  assert.equal(res.rejectionCode, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F11_PROTECTED_STORAGE', 'F11-T03_MISSING_MIGRATION_BLOCKS_COMMIT', () => {
  const storage = new InMemoryTestStorage();
  const v1 = createValidPopulatedDataset();
  storage.seedRaw(DOMAIN_STORAGE_KEY, JSON.stringify(v1));

  const repo = new MockDomainRepository({
    storage,
    supportedSchemaVersion: 2,
    migrations: {},
  });

  const res = repo.commitDomainUpdateWithResult((draft) => {
    draft.warehouses[0].name = 'SHOULD_BLOCK';
    return draft;
  });

  assert.equal(res.committed, false);
  assert.equal(res.rejectionCode, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');
  assert.equal(repo.getWarehouseById('WH-A')?.name, 'Kho A');
});

runTest('F11_PROTECTED_STORAGE', 'F11-T04_PROTECTED_RAW_PAYLOAD_UNCHANGED', () => {
  const storage = new InMemoryTestStorage();
  const rawFuture = JSON.stringify({
    ...createValidPopulatedDataset(),
    schemaVersion: 3,
    futureData: 'do-not-touch',
  });
  storage.seedRaw(DOMAIN_STORAGE_KEY, rawFuture);

  const repo = new MockDomainRepository({ storage });
  repo.commitDomainUpdateWithResult((draft) => {
    draft.warehouses[0].name = 'ATTEMPT';
    return draft;
  });

  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawFuture);
  assert.equal(storage.writeCount, 0);
  assert.equal(repo.getDiagnostics().preservedRawPayload, rawFuture);
});

runTest('F11_PROTECTED_STORAGE', 'F11-T05_PROTECTED_REJECT_EMITS_NO_NOTIFICATION', () => {
  const storage = new InMemoryTestStorage();
  storage.seedRaw(DOMAIN_STORAGE_KEY, '{bad-json');

  const repo = new MockDomainRepository({ storage });
  let notifications = 0;
  repo.subscribe(() => {
    notifications += 1;
  });

  const res = repo.commitDomainUpdateWithResult((draft) => draft);
  assert.equal(res.committed, false);
  assert.equal(notifications, 0);
});

runTest('F11_PROTECTED_STORAGE', 'F11-T06_EXPLICIT_RECOVERY_SUCCEEDS_AND_UNBLOCKS', () => {
  const storage = new InMemoryTestStorage();
  storage.seedRaw(DOMAIN_STORAGE_KEY, '{corrupt');

  const repo = new MockDomainRepository({ storage });
  assert.equal(repo.getDiagnostics().persistenceBlocked, true);

  const recovery = repo.recoverWithFreshSeed({ authorizeOverwrite: true });
  assert.equal(recovery.recovered, true);
  assert.equal(recovery.persistenceBlocked, false);
  assert.equal(
    recovery.initializationStatus,
    RepositoryInitializationStatus.SEEDED_FRESH
  );
  assert.equal(
    recovery.persistenceOutcome,
    PersistenceOutcome.DURABLY_PERSISTED
  );

  // Subsequent normal write succeeds
  const postRecoveryCommit = repo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-RECOVERED',
      code: 'REC-1',
      name: 'Post-Recovery SKU',
      trackingMode: TrackingMode.RFID,
    });
    return draft;
  });
  assert.equal(postRecoveryCommit.committed, true);
});

runTest('F11_PROTECTED_STORAGE', 'F11-T07_FAILED_RECOVERY_PERSISTENCE_TRUTHFUL', () => {
  const storage = new InMemoryTestStorage();
  const rawCorrupt = '{corrupt-raw-keep-me';
  storage.seedRaw(DOMAIN_STORAGE_KEY, rawCorrupt);

  const repo = new MockDomainRepository({ storage });
  let notifications = 0;
  repo.subscribe(() => {
    notifications += 1;
  });

  storage.failNextWrite = true;
  const recovery = repo.recoverWithFreshSeed({ authorizeOverwrite: true });

  assert.equal(recovery.recovered, false);
  assert.equal(recovery.persistenceOutcome, PersistenceOutcome.PERSISTENCE_FAILED);
  assert.equal(recovery.persistenceBlocked, true);
  assert.equal(
    recovery.initializationStatus,
    RepositoryInitializationStatus.CORRUPTED_STORAGE
  );
  assert.equal(recovery.preservedRawPayload, rawCorrupt);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawCorrupt);
  assert.equal(notifications, 0);
});

runTest('F11_PROTECTED_STORAGE', 'F11-T08_NO_STORAGE_MEMORY_ONLY_OPERATION', () => {
  const memRepo = new MockDomainRepository({ storage: null });
  assert.equal(
    memRepo.getDiagnostics().persistenceOutcome,
    PersistenceOutcome.MEMORY_ONLY
  );
  assert.equal(memRepo.getDiagnostics().persistenceBlocked, false);

  const res = memRepo.commitDomainUpdateWithResult((draft) => {
    draft.skus.push({
      id: 'SKU-MEM',
      code: 'MEM-1',
      name: 'Memory Only SKU',
      trackingMode: TrackingMode.NON_RFID,
    });
    return draft;
  });

  assert.equal(res.committed, true);
  assert.equal(res.persistenceOutcome, PersistenceOutcome.MEMORY_ONLY);
  assert.equal(memRepo.getSkus().length, 1);
});

// ============================================================================
// 11. FINDING F12 — EXTENDED MODULE ROUTE INTEGRATION (NEW 10/10)
// ============================================================================
runTest('F12_EXTENDED_ROUTES', 'F12-T01_REGISTER_ISOLATED_EXTENDED_ROUTE', () => {
  const registry = new RouteRegistryManager();
  const registered = registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  assert.equal(registered.routeId, 'P1_CREATE');
  assert.equal(registered.path, '/transfers/outbound/create');
  assert.equal(registered.isExtended, true);
});

runTest('F12_EXTENDED_ROUTES', 'F12-T02_RESOLVE_REGISTERED_EXTENDED_ROUTE', () => {
  const registry = new RouteRegistryManager();
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  const resolved = registry.resolveRouteDefinition('/transfers/outbound/create');
  assert.equal(resolved.routeId, 'P1_CREATE');
  assert.equal(resolved.path, '/transfers/outbound/create');
});

runTest('F12_EXTENDED_ROUTES', 'F12-T03_VERIFY_MODULE_AND_PARENT_ROUTE', () => {
  const registry = new RouteRegistryManager();
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  const resolved = registry.resolveRouteDefinition('/transfers/outbound/create');
  assert.equal(resolved.moduleId, 'P1');
  assert.equal(resolved.parentPath, '/transfers/outbound');
  // Parent resolves back to P1 entry route
  const parent = registry.resolveRouteDefinition(resolved.parentPath!);
  assert.equal(parent.routeId, 'ROUTE_TRANSFERS_OUTBOUND');
});

runTest('F12_EXTENDED_ROUTES', 'F12-T04_WAREHOUSE_REQUIRED_ENFORCEMENT', () => {
  const registry = new RouteRegistryManager();

  // Registration cannot bypass warehouseRequired for warehouse-dependent module
  assert.throws(
    () =>
      registry.registerExtendedModuleRoute({
        routeId: 'P1_BYPASS',
        path: '/transfers/outbound/bypass',
        title: 'Bypass',
        moduleId: 'P1',
        parentPath: '/transfers/outbound',
        warehouseRequired: false,
      }),
    (err: unknown) =>
      err instanceof RouteRegistrationError &&
      err.code === 'WAREHOUSE_GUARD_BYPASS_NOT_ALLOWED'
  );

  // Valid warehouseRequired: true route enforces warehouse context in AppRouter resolver
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  const whenUnselected = resolveActiveRouteForWarehouse(
    '/transfers/outbound/create',
    null,
    registry
  );
  assert.equal(whenUnselected.path, '/');

  const whenSelected = resolveActiveRouteForWarehouse(
    '/transfers/outbound/create',
    'WH-A',
    registry
  );
  assert.equal(whenSelected.routeId, 'P1_CREATE');
  assert.equal(whenSelected.path, '/transfers/outbound/create');
});

runTest('F12_EXTENDED_ROUTES', 'F12-T05_REJECT_DUPLICATE_ROUTE_PATH', () => {
  const registry = new RouteRegistryManager();
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  assert.throws(
    () =>
      registry.registerExtendedModuleRoute({
        routeId: 'P1_CREATE_DUP',
        path: '/transfers/outbound/create',
        title: 'Duplicate Path',
        moduleId: 'P1',
        parentPath: '/transfers/outbound',
        warehouseRequired: true,
      }),
    (err: unknown) =>
      err instanceof RouteRegistrationError &&
      err.code === 'DUPLICATE_ROUTE_PATH'
  );

  // Also reject overwriting a Foundation route
  assert.throws(
    () =>
      registry.registerExtendedModuleRoute({
        routeId: 'P1_OVERRIDE',
        path: '/transfers/outbound',
        title: 'Overwrite',
        moduleId: 'P1',
        parentPath: '/',
        warehouseRequired: true,
      }),
    (err: unknown) =>
      err instanceof RouteRegistrationError &&
      err.code === 'FOUNDATION_ROUTE_OVERWRITE_NOT_ALLOWED'
  );
});

runTest('F12_EXTENDED_ROUTES', 'F12-T06_REJECT_DUPLICATE_ROUTE_ID', () => {
  const registry = new RouteRegistryManager();
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  assert.throws(
    () =>
      registry.registerExtendedModuleRoute({
        routeId: 'P1_CREATE',
        path: '/transfers/outbound/other',
        title: 'Duplicate ID',
        moduleId: 'P1',
        parentPath: '/transfers/outbound',
        warehouseRequired: true,
      }),
    (err: unknown) =>
      err instanceof RouteRegistrationError && err.code === 'DUPLICATE_ROUTE_ID'
  );

  // Also reject reusing a Foundation routeId
  assert.throws(
    () =>
      registry.registerExtendedModuleRoute({
        routeId: 'ROUTE_TRANSFERS_OUTBOUND',
        path: '/transfers/outbound/reuse-id',
        title: 'Reuse Foundation ID',
        moduleId: 'P1',
        parentPath: '/transfers/outbound',
        warehouseRequired: true,
      }),
    (err: unknown) =>
      err instanceof RouteRegistrationError && err.code === 'DUPLICATE_ROUTE_ID'
  );
});

runTest(
  'F12_EXTENDED_ROUTES',
  'F12-T07_REJECT_INVALID_PARENT_CIRCULAR_AND_SCOPE_BYPASS',
  () => {
    const registry = new RouteRegistryManager();

    // Non-existent parent
    assert.throws(
      () =>
        registry.registerExtendedModuleRoute({
          routeId: 'P1_ORPHAN',
          path: '/transfers/outbound/orphan',
          title: 'Orphan',
          moduleId: 'P1',
          parentPath: '/transfers/outbound/does-not-exist',
          warehouseRequired: true,
        }),
      (err: unknown) =>
        err instanceof RouteRegistrationError &&
        err.code === 'INVALID_PARENT_ROUTE'
    );

    // Self-referential circular parent
    assert.throws(
      () =>
        registry.registerExtendedModuleRoute({
          routeId: 'P1_SELF',
          path: '/transfers/outbound/self',
          title: 'Self',
          moduleId: 'P1',
          parentPath: '/transfers/outbound/self',
          warehouseRequired: true,
        }),
      (err: unknown) =>
        err instanceof RouteRegistrationError &&
        err.code === 'CIRCULAR_PARENT_ROUTE'
    );

    // Module scope restriction: P6 (DISABLED_CANCELLED) and EPC History (OUT_OF_SCOPE) blocked
    assert.throws(
      () =>
        registry.registerExtendedModuleRoute({
          routeId: 'P6_SNEAK',
          path: '/discrepancy/adjustment-sneak',
          title: 'Sneak P6',
          moduleId: 'P6',
          parentPath: '/discrepancy',
          warehouseRequired: true,
        }),
      (err: unknown) =>
        err instanceof RouteRegistrationError &&
        err.code === 'MODULE_SCOPE_RESTRICTED'
    );

    assert.throws(
      () =>
        registry.registerExtendedModuleRoute({
          routeId: 'EPC_HIST_DETAIL',
          path: '/epc/history/detail',
          title: 'Sneak History',
          moduleId: 'NEW_EPC_HISTORY',
          parentPath: '/epc/history',
          warehouseRequired: true,
        }),
      (err: unknown) =>
        err instanceof RouteRegistrationError &&
        err.code === 'MODULE_SCOPE_RESTRICTED'
    );
  }
);

runTest('F12_EXTENDED_ROUTES', 'F12-T08_UNKNOWN_ROUTE_FALLBACK_FUNCTIONAL', () => {
  const registry = new RouteRegistryManager();
  registry.registerExtendedModuleRoute({
    routeId: 'P1_CREATE',
    path: '/transfers/outbound/create',
    title: 'Create',
    moduleId: 'P1',
    parentPath: '/transfers/outbound',
    warehouseRequired: true,
  });

  const unknown = registry.resolveRouteDefinition('/completely/unknown/path');
  assert.equal(unknown.path, '/');
  assert.equal(unknown.routeId, 'ROUTE_HOME');
});

runTest('F12_EXTENDED_ROUTES', 'F12-T09_ORIGINAL_13_FOUNDATION_ROUTES_INTACT', () => {
  const foundationPaths = Object.keys(ROUTE_REGISTRY);
  assert.equal(foundationPaths.length, 13);

  const registry = new RouteRegistryManager();
  for (const path of foundationPaths) {
    const expected = ROUTE_REGISTRY[path as keyof typeof ROUTE_REGISTRY];
    const resolved = registry.resolveRouteDefinition(path);
    assert.equal(resolved.routeId, expected.routeId);
    assert.equal(resolved.moduleId, expected.moduleId);
    assert.equal(resolved.parentPath, expected.parentPath);
    assert.equal(resolved.warehouseRequired, expected.warehouseRequired);
  }
});

runTest('F12_EXTENDED_ROUTES', 'F12-T10_NO_SPECULATIVE_ROUTES_IN_RUNNING_APP', () => {
  // No speculative P6, EPC History, or Job Monitoring extended routes registered in defaultRouteRegistry
  const extended = listExtendedModuleRoutes();
  assert.ok(
    extended.every(
      (r) =>
        r.moduleId === 'P1' ||
        r.moduleId === 'P2' ||
        r.moduleId === 'P3' ||
        r.moduleId === 'P4' ||
        r.moduleId === 'P5' ||
        r.moduleId === 'P7' ||
        r.moduleId === 'P8' ||
        r.moduleId === 'P10'
    ),
    'Only authorized P1, P2, P3, P4, P5, P7, P8, and P10 routes may exist in Phase 06'
  );
  const speculativeP9 = defaultRouteRegistry.resolveRouteDefinition(
    '/epc-batches/reopen-speculative'
  );
  assert.equal(speculativeP9.path, '/');
  assert.equal(
    MODULE_REGISTRY.P1.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P2.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P3.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P4.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P5.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P6.implementationStatus,
    ModuleImplementationStatus.DISABLED_CANCELLED
  );
  assert.equal(
    MODULE_REGISTRY.P7.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P8.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P9.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P10.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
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
        'HMK RFID Mobile App v1.9.0 — Foundation Regression & Boundary Hardening Suite',
      total: results.length,
      passed: passedCount,
      failed: failedTests.length,
      results,
    },
    null,
    2
  )
);

if (failedTests.length > 0) {
  process.exit(1);
}
