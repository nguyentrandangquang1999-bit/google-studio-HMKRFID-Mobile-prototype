import {
  createInitialDomainDataset,
  DOMAIN_SCHEMA_VERSION,
} from '../../data/mock/seedData';
import {
  DocumentReference,
  EPC,
  InventoryRecord,
  Location,
  SharedDomainDataset,
  SKU,
  Warehouse,
} from '../../domain/models/types';
import { deepClone } from '../utils/cloneData';
import {
  DomainDatasetValidatorExtension,
  DomainValidationError,
  DomainValidationIssue,
  validateDomainDataset,
} from './domainValidation';

/**
 * Preserved namespaced storage key strictly separated from transient session state.
 */
export const DOMAIN_STORAGE_KEY = 'hmk-rfid-prototype:v1:domain';

export type RepositorySubscriber = (snapshot: SharedDomainDataset) => void;
export type DomainMigrationFn = (
  raw: Record<string, unknown>
) => Record<string, unknown>;

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export enum PersistenceOutcome {
  DURABLY_PERSISTED = 'DURABLY_PERSISTED',
  MEMORY_ONLY = 'MEMORY_ONLY',
  PERSISTENCE_FAILED = 'PERSISTENCE_FAILED',
}

export enum RepositoryInitializationStatus {
  SEEDED_FRESH = 'SEEDED_FRESH',
  LOADED_EXISTING = 'LOADED_EXISTING',
  MIGRATED = 'MIGRATED',
  MIGRATION_FAILED_MISSING = 'MIGRATION_FAILED_MISSING',
  MIGRATION_FAILED_ERROR = 'MIGRATION_FAILED_ERROR',
  UNSUPPORTED_FUTURE_SCHEMA = 'UNSUPPORTED_FUTURE_SCHEMA',
  CORRUPTED_STORAGE = 'CORRUPTED_STORAGE',
}

export type TransactionRejectionCode =
  | 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED'
  | 'REENTRANT_TRANSACTION_NOT_ALLOWED'
  | 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
  | 'VALIDATION_FAILED'
  | 'UPDATER_THREW'
  | 'PERSISTENCE_FAILED';

export class RepositoryTransactionError extends Error {
  public readonly code: TransactionRejectionCode;

  constructor(code: TransactionRejectionCode, message: string) {
    super(message);
    this.name = 'RepositoryTransactionError';
    this.code = code;
  }
}

export interface RepositoryDiagnostics {
  storageKey: string;
  supportedSchemaVersion: number;
  initializationStatus: RepositoryInitializationStatus;
  persistenceOutcome: PersistenceOutcome;
  persistenceBlocked: boolean;
  persistenceBlockedReason: string | null;
  lastError: string | null;
  preservedRawPayload: string | null;
}

export interface RepositoryRecoveryResult extends RepositoryDiagnostics {
  recovered: boolean;
}

export interface CommitTransactionResult {
  committed: boolean;
  rejectionCode?: TransactionRejectionCode;
  snapshot: SharedDomainDataset;
  persistenceOutcome: PersistenceOutcome;
  persistenceError?: string;
  validationIssues?: DomainValidationIssue[];
  updaterError?: string;
  subscriberErrors: string[];
}

export interface CommitTransactionOptions {
  /**
   * Opt-in strict persistence policy (Phase 05A R1.1 — P7-F01).
   * When true and a storage adapter is present, any storage write failure aborts
   * the transaction without mutating in-memory state or notifying subscribers.
   */
  requireDurablePersistence?: boolean;
}

export interface MockRepositoryOptions {
  storage?: StorageAdapter | null;
  storageKey?: string;
  supportedSchemaVersion?: number;
  migrations?: Record<number, DomainMigrationFn>;
  initialSeed?: () => SharedDomainDataset;
  validatorExtensions?: DomainDatasetValidatorExtension[];
}

type ActiveTransactionPhase =
  | 'NONE'
  | 'UPDATING'
  | 'VALIDATING'
  | 'PERSISTING'
  | 'NOTIFYING'
  | 'RECOVERING';

function resolveDefaultStorage(): StorageAdapter | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Centralized In-Memory Prototype Repository with Local Persistence (Phase 01 R1.2 / v1.0.2).
 *
 * Local Prototype Transaction Boundary (F01, F02, F03, F04, F08, F09, F10, F11):
 * - Non-reentrant write guard prevents nested commits from updaters, validators, or subscribers.
 * - Protected storage guard blocks normal business writes when storage requires explicit recovery.
 * - Repository-owned schemaVersion cannot be mutated by normal business transactions.
 * - Extension validators execute as read-only observers on per-validator deep-frozen clones.
 * - Subscriber callbacks may read committed snapshots without corrupting committed state or
 *   triggering nested commits.
 */
export class MockDomainRepository {
  private dataset: SharedDomainDataset;
  private readonly storage: StorageAdapter | null;
  private readonly storageKey: string;
  private readonly supportedSchemaVersion: number;
  private readonly initialSeed: () => SharedDomainDataset;
  private readonly migrations: Map<number, DomainMigrationFn>;
  private readonly validatorExtensions: DomainDatasetValidatorExtension[];
  private readonly subscribers: Set<RepositorySubscriber> = new Set();

  private activeTransactionPhase: ActiveTransactionPhase = 'NONE';
  private initializationStatus: RepositoryInitializationStatus =
    RepositoryInitializationStatus.SEEDED_FRESH;
  private persistenceOutcome: PersistenceOutcome =
    PersistenceOutcome.MEMORY_ONLY;
  private persistenceBlocked = false;
  private persistenceBlockedReason: string | null = null;
  private lastError: string | null = null;
  private preservedRawPayload: string | null = null;
  private lastSubscriberErrors: string[] = [];

  constructor(options: MockRepositoryOptions = {}) {
    this.storage =
      options.storage !== undefined ? options.storage : resolveDefaultStorage();
    this.storageKey = options.storageKey ?? DOMAIN_STORAGE_KEY;
    this.supportedSchemaVersion =
      options.supportedSchemaVersion ?? DOMAIN_SCHEMA_VERSION;
    this.initialSeed = options.initialSeed ?? createInitialDomainDataset;
    this.migrations = new Map<number, DomainMigrationFn>();
    this.validatorExtensions = options.validatorExtensions
      ? [...options.validatorExtensions]
      : [];

    if (options.migrations) {
      for (const [versionKey, migrationFn] of Object.entries(options.migrations)) {
        const parsedVersion = Number(versionKey);
        if (Number.isInteger(parsedVersion) && parsedVersion >= 2) {
          this.migrations.set(parsedVersion, migrationFn);
        }
      }
    }

    this.dataset = this.hydrateOrSeed();
  }

  private createFallbackSeed(): SharedDomainDataset {
    const seed = deepClone(this.initialSeed());
    seed.schemaVersion = this.supportedSchemaVersion;
    return seed;
  }

  private writeToStorage(
    payload: SharedDomainDataset
  ): { outcome: PersistenceOutcome; error?: string } {
    if (this.persistenceBlocked) {
      const reason =
        this.persistenceBlockedReason ??
        'Persistence is blocked to protect preserved raw storage payload.';
      this.persistenceOutcome = PersistenceOutcome.PERSISTENCE_FAILED;
      this.lastError = reason;
      return {
        outcome: PersistenceOutcome.PERSISTENCE_FAILED,
        error: reason,
      };
    }

    if (!this.storage) {
      this.persistenceOutcome = PersistenceOutcome.MEMORY_ONLY;
      return { outcome: PersistenceOutcome.MEMORY_ONLY };
    }

    try {
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
      this.persistenceOutcome = PersistenceOutcome.DURABLY_PERSISTED;
      this.lastError = null;
      return { outcome: PersistenceOutcome.DURABLY_PERSISTED };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Storage write failed.';
      this.persistenceOutcome = PersistenceOutcome.PERSISTENCE_FAILED;
      this.lastError = message;
      return {
        outcome: PersistenceOutcome.PERSISTENCE_FAILED,
        error: message,
      };
    }
  }

  private hydrateOrSeed(): SharedDomainDataset {
    if (!this.storage) {
      const seed = this.createFallbackSeed();
      this.initializationStatus = RepositoryInitializationStatus.SEEDED_FRESH;
      this.persistenceOutcome = PersistenceOutcome.MEMORY_ONLY;
      return seed;
    }

    let serialized: string | null = null;
    try {
      serialized = this.storage.getItem(this.storageKey);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Storage read failed.';
      this.initializationStatus = RepositoryInitializationStatus.CORRUPTED_STORAGE;
      this.persistenceOutcome = PersistenceOutcome.PERSISTENCE_FAILED;
      this.persistenceBlocked = true;
      this.persistenceBlockedReason =
        'Storage read failed; writes blocked until explicit recovery.';
      this.lastError = message;
      return this.createFallbackSeed();
    }

    // Fresh storage: no persisted dataset exists -> seed deterministically
    if (serialized === null) {
      const seed = this.createFallbackSeed();
      this.initializationStatus = RepositoryInitializationStatus.SEEDED_FRESH;
      this.writeToStorage(seed);
      return seed;
    }

    // Parse raw persisted payload without overwriting it on failure
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Invalid JSON in persisted storage.';
      this.blockPersistenceForProtectedPayload(
        RepositoryInitializationStatus.CORRUPTED_STORAGE,
        serialized,
        'Persisted storage contains invalid JSON; original payload preserved.',
        message
      );
      return this.createFallbackSeed();
    }

    if (
      !isPlainRecord(parsed) ||
      typeof parsed.schemaVersion !== 'number' ||
      !Number.isInteger(parsed.schemaVersion) ||
      parsed.schemaVersion < 1
    ) {
      this.blockPersistenceForProtectedPayload(
        RepositoryInitializationStatus.CORRUPTED_STORAGE,
        serialized,
        'Persisted storage is missing a valid schemaVersion; original payload preserved.',
        'Invalid persisted dataset root or schemaVersion.'
      );
      return this.createFallbackSeed();
    }

    // F04-C: Future Schema Protection — NEVER downgrade, strip fields, or overwrite
    if (parsed.schemaVersion > this.supportedSchemaVersion) {
      this.blockPersistenceForProtectedPayload(
        RepositoryInitializationStatus.UNSUPPORTED_FUTURE_SCHEMA,
        serialized,
        `Persisted schemaVersion (${parsed.schemaVersion}) is newer than supported schemaVersion (${this.supportedSchemaVersion}); original payload preserved.`,
        `Unsupported future schema version: ${parsed.schemaVersion}`
      );
      return this.createFallbackSeed();
    }

    // F04-B: Migration Integrity — only advance schemaVersion after migration succeeds
    let workingRecord: Record<string, unknown> = deepClone(parsed);
    let didMigrate = false;

    if (parsed.schemaVersion < this.supportedSchemaVersion) {
      let currentVersion = parsed.schemaVersion;
      while (currentVersion < this.supportedSchemaVersion) {
        const targetVersion = currentVersion + 1;
        const migrationFn = this.migrations.get(targetVersion);
        if (!migrationFn) {
          this.blockPersistenceForProtectedPayload(
            RepositoryInitializationStatus.MIGRATION_FAILED_MISSING,
            serialized,
            `Missing migration handler for schemaVersion ${currentVersion} -> ${targetVersion}; original payload preserved.`,
            `Missing migration for version ${targetVersion}.`
          );
          return this.createFallbackSeed();
        }

        try {
          const migratedStep = migrationFn(deepClone(workingRecord));
          if (!isPlainRecord(migratedStep)) {
            throw new Error(
              `Migration to version ${targetVersion} did not return an object.`
            );
          }
          workingRecord = {
            ...migratedStep,
            schemaVersion: targetVersion,
          };
          currentVersion = targetVersion;
          didMigrate = true;
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : `Migration to version ${targetVersion} failed.`;
          this.blockPersistenceForProtectedPayload(
            RepositoryInitializationStatus.MIGRATION_FAILED_ERROR,
            serialized,
            `Migration to schemaVersion ${targetVersion} threw an error; original payload preserved.`,
            message
          );
          return this.createFallbackSeed();
        }
      }
    }

    // F04-D: Hydration Preservation — preserve unknown extension fields alongside core collections
    const seedDefaults = this.createFallbackSeed();
    const hydratedCandidate: Record<string, unknown> = {
      ...workingRecord,
      schemaVersion: workingRecord.schemaVersion,
      seededAt:
        typeof workingRecord.seededAt === 'string' &&
        workingRecord.seededAt.trim().length > 0
          ? workingRecord.seededAt
          : seedDefaults.seededAt,
      warehouses: workingRecord.warehouses,
      locations: workingRecord.locations,
      skus: workingRecord.skus ?? [],
      epcs: workingRecord.epcs ?? [],
      inventoryRecords: workingRecord.inventoryRecords ?? [],
      transferDocuments: workingRecord.transferDocuments ?? [],
      receivingDocuments: workingRecord.receivingDocuments ?? [],
      stocktakeDocuments: workingRecord.stocktakeDocuments ?? [],
      disposalDocuments: workingRecord.disposalDocuments ?? [],
      packingLists: workingRecord.packingLists ?? [],
      epcBatches: workingRecord.epcBatches ?? [],
    };

    // F09: Extension validators run isolated as read-only observers during hydration/migration too
    const validation = validateDomainDataset(
      hydratedCandidate,
      this.validatorExtensions
    );
    if (!validation.valid) {
      const failureStatus = didMigrate
        ? RepositoryInitializationStatus.MIGRATION_FAILED_ERROR
        : RepositoryInitializationStatus.CORRUPTED_STORAGE;
      this.blockPersistenceForProtectedPayload(
        failureStatus,
        serialized,
        'Persisted dataset failed structural integrity validation; original payload preserved.',
        validation.issues.map((i) => `${i.path}:${i.code}`).join('; ')
      );
      return this.createFallbackSeed();
    }

    const validatedDataset = deepClone(
      hydratedCandidate as unknown as SharedDomainDataset
    );

    if (didMigrate) {
      this.initializationStatus = RepositoryInitializationStatus.MIGRATED;
      this.writeToStorage(validatedDataset);
    } else {
      this.initializationStatus = RepositoryInitializationStatus.LOADED_EXISTING;
      this.persistenceOutcome = PersistenceOutcome.DURABLY_PERSISTED;
    }

    return validatedDataset;
  }

  private blockPersistenceForProtectedPayload(
    status: RepositoryInitializationStatus,
    rawPayload: string,
    blockedReason: string,
    errorDetail: string
  ): void {
    this.initializationStatus = status;
    this.persistenceOutcome = PersistenceOutcome.MEMORY_ONLY;
    this.persistenceBlocked = true;
    this.persistenceBlockedReason = blockedReason;
    this.preservedRawPayload = rawPayload;
    this.lastError = errorDetail;
  }

  /**
   * Explicit authorized recovery path for protected/corrupted persisted storage (F11-E).
   * - Non-reentrant (F10).
   * - Validates fresh seed candidate before publishing.
   * - Never falsely reports durable recovery if storage write fails; preserves original
   *   recovery diagnostics and raw payload until storage write succeeds.
   */
  public recoverWithFreshSeed(authorization: {
    authorizeOverwrite: true;
  }): RepositoryRecoveryResult {
    if (this.activeTransactionPhase !== 'NONE') {
      throw new RepositoryTransactionError(
        'REENTRANT_TRANSACTION_NOT_ALLOWED',
        `Reentrant recovery is not allowed while transaction phase "${this.activeTransactionPhase}" is active.`
      );
    }

    if (!authorization || authorization.authorizeOverwrite !== true) {
      throw new Error(
        'Explicit { authorizeOverwrite: true } is required to overwrite preserved storage.'
      );
    }

    this.activeTransactionPhase = 'RECOVERING';
    try {
      const seed = this.createFallbackSeed();
      const validation = validateDomainDataset(seed, this.validatorExtensions);
      if (!validation.valid) {
        throw new DomainValidationError(validation.issues);
      }

      if (this.storage) {
        try {
          this.storage.setItem(this.storageKey, JSON.stringify(seed));
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Storage write failed during recovery.';
          // Preserve original initializationStatus, persistenceBlocked, and preservedRawPayload
          this.persistenceOutcome = PersistenceOutcome.PERSISTENCE_FAILED;
          this.lastError = message;
          return {
            ...this.getDiagnostics(),
            recovered: false,
          };
        }
        this.persistenceOutcome = PersistenceOutcome.DURABLY_PERSISTED;
      } else {
        this.persistenceOutcome = PersistenceOutcome.MEMORY_ONLY;
      }

      this.persistenceBlocked = false;
      this.persistenceBlockedReason = null;
      this.preservedRawPayload = null;
      this.lastError = null;
      this.dataset = deepClone(seed);
      this.initializationStatus = RepositoryInitializationStatus.SEEDED_FRESH;

      this.activeTransactionPhase = 'NOTIFYING';
      this.notifySubscribers();

      return {
        ...this.getDiagnostics(),
        recovered: true,
      };
    } finally {
      this.activeTransactionPhase = 'NONE';
    }
  }

  public registerValidatorExtension(
    validator: DomainDatasetValidatorExtension
  ): void {
    if (this.activeTransactionPhase !== 'NONE') {
      throw new RepositoryTransactionError(
        'REENTRANT_TRANSACTION_NOT_ALLOWED',
        'Cannot register validator extensions during an active transaction.'
      );
    }
    this.validatorExtensions.push(validator);
  }

  public getDiagnostics(): RepositoryDiagnostics {
    return {
      storageKey: this.storageKey,
      supportedSchemaVersion: this.supportedSchemaVersion,
      initializationStatus: this.initializationStatus,
      persistenceOutcome: this.persistenceOutcome,
      persistenceBlocked: this.persistenceBlocked,
      persistenceBlockedReason: this.persistenceBlockedReason,
      lastError: this.lastError,
      preservedRawPayload: this.preservedRawPayload,
    };
  }

  public getLastSubscriberErrors(): string[] {
    return [...this.lastSubscriberErrors];
  }

  private notifySubscribers(): string[] {
    const errors: string[] = [];
    this.subscribers.forEach((listener) => {
      try {
        // Each subscriber receives an isolated deep clone (F01-T04)
        listener(deepClone(this.dataset));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Subscriber listener failed.';
        errors.push(message);
      }
    });
    this.lastSubscriberErrors = errors;
    return errors;
  }

  public subscribe(listener: RepositorySubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  public getSnapshot(): SharedDomainDataset {
    return deepClone(this.dataset);
  }

  public getWarehouses(): Warehouse[] {
    return deepClone(this.dataset.warehouses);
  }

  public getWarehouseById(warehouseId: string | null): Warehouse | null {
    if (!warehouseId) return null;
    const found = this.dataset.warehouses.find((w) => w.id === warehouseId);
    return found ? deepClone(found) : null;
  }

  public getLocationsByWarehouse(warehouseId: string): Location[] {
    return deepClone(
      this.dataset.locations.filter((loc) => loc.warehouseId === warehouseId)
    );
  }

  public getSkus(): SKU[] {
    return deepClone(this.dataset.skus);
  }

  public getEpcsByWarehouse(warehouseId: string): EPC[] {
    return deepClone(
      this.dataset.epcs.filter((epc) => epc.warehouseId === warehouseId)
    );
  }

  public getInventoryByWarehouse(warehouseId: string): InventoryRecord[] {
    return deepClone(
      this.dataset.inventoryRecords.filter(
        (record) => record.warehouseId === warehouseId
      )
    );
  }

  public getTransferDocumentsByWarehouse(
    warehouseId: string
  ): DocumentReference[] {
    return deepClone(
      this.dataset.transferDocuments.filter(
        (doc) => doc.warehouseId === warehouseId
      )
    );
  }

  public getReceivingDocumentsByWarehouse(
    warehouseId: string
  ): DocumentReference[] {
    return deepClone(
      this.dataset.receivingDocuments.filter(
        (doc) => doc.warehouseId === warehouseId
      )
    );
  }

  public getStocktakeDocumentsByWarehouse(
    warehouseId: string
  ): DocumentReference[] {
    return deepClone(
      this.dataset.stocktakeDocuments.filter(
        (doc) => doc.warehouseId === warehouseId
      )
    );
  }

  public getDisposalDocumentsByWarehouse(
    warehouseId: string
  ): DocumentReference[] {
    return deepClone(
      this.dataset.disposalDocuments.filter(
        (doc) => doc.warehouseId === warehouseId
      )
    );
  }

  public getPackingListsByWarehouse(warehouseId: string): DocumentReference[] {
    return deepClone(
      this.dataset.packingLists.filter((doc) => doc.warehouseId === warehouseId)
    );
  }

  public getEpcBatchesByWarehouse(warehouseId: string): DocumentReference[] {
    return deepClone(
      this.dataset.epcBatches.filter((doc) => doc.warehouseId === warehouseId)
    );
  }

  /**
   * Executes an atomic, non-reentrant in-memory prototype transaction and returns a
   * structured result containing commit status, rejection code, detached snapshot,
   * truthful persistence outcome, and any isolated subscriber errors.
   */
  public commitDomainUpdateWithResult(
    updater: (workingSnapshot: SharedDomainDataset) => SharedDomainDataset,
    options?: CommitTransactionOptions
  ): CommitTransactionResult {
    // F10: Non-reentrant transaction boundary guard
    if (this.activeTransactionPhase !== 'NONE') {
      return {
        committed: false,
        rejectionCode: 'REENTRANT_TRANSACTION_NOT_ALLOWED',
        snapshot: deepClone(this.dataset),
        persistenceOutcome: this.persistenceOutcome,
        updaterError: `Reentrant repository write is not allowed while transaction phase "${this.activeTransactionPhase}" is active.`,
        subscriberErrors: [],
      };
    }

    // F11: Protected Storage Write Policy — reject normal domain writes pending explicit recovery
    if (this.persistenceBlocked) {
      return {
        committed: false,
        rejectionCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
        snapshot: deepClone(this.dataset),
        persistenceOutcome: this.persistenceOutcome,
        updaterError:
          this.persistenceBlockedReason ??
          'Repository writes are blocked pending explicit recovery.',
        subscriberErrors: [],
      };
    }

    this.activeTransactionPhase = 'UPDATING';
    try {
      // 1 & 2. Detached working snapshot
      const preCommitSchemaVersion = this.dataset.schemaVersion;
      const workingSnapshot = deepClone(this.dataset);

      // 3. Execute updater against detached working snapshot
      let candidateRaw: SharedDomainDataset;
      try {
        candidateRaw = updater(workingSnapshot);
      } catch (err) {
        const updaterError =
          err instanceof Error
            ? err.message
            : 'Domain update transaction failed.';
        return {
          committed: false,
          rejectionCode: 'UPDATER_THREW',
          snapshot: deepClone(this.dataset),
          persistenceOutcome: this.persistenceOutcome,
          updaterError,
          subscriberErrors: [],
        };
      }

      // 4. Deep-clone returned candidate immediately so updater-retained references
      // cannot mutate internal state after commit (F01-T05)
      const isolatedCandidate = deepClone(candidateRaw);

      // 5a. F08 Schema Version Guard: schemaVersion is repository-owned metadata
      if (
        !isPlainRecord(isolatedCandidate) ||
        isolatedCandidate.schemaVersion !== preCommitSchemaVersion ||
        isolatedCandidate.schemaVersion !== this.supportedSchemaVersion
      ) {
        const schemaIssue: DomainValidationIssue = {
          code: 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED',
          path: '$.schemaVersion',
          message: `Business transactions cannot mutate schemaVersion (expected ${preCommitSchemaVersion}, received ${String(
            isPlainRecord(isolatedCandidate)
              ? isolatedCandidate.schemaVersion
              : undefined
          )}).`,
        };
        return {
          committed: false,
          rejectionCode: 'SCHEMA_VERSION_MUTATION_NOT_ALLOWED',
          snapshot: deepClone(this.dataset),
          persistenceOutcome: this.persistenceOutcome,
          validationIssues: [schemaIssue],
          subscriberErrors: [],
        };
      }

      // 5b. Structural & Read-Only Extension Dataset Validation (F03 & F09)
      this.activeTransactionPhase = 'VALIDATING';
      const validation = validateDomainDataset(
        isolatedCandidate,
        this.validatorExtensions
      );
      if (!validation.valid) {
        return {
          committed: false,
          rejectionCode: 'VALIDATION_FAILED',
          snapshot: deepClone(this.dataset),
          persistenceOutcome: this.persistenceOutcome,
          validationIssues: validation.issues,
          subscriberErrors: [],
        };
      }

      // 6. Apply persistence policy without fabricating durable save on failure
      this.activeTransactionPhase = 'PERSISTING';
      const persistenceResult = this.writeToStorage(isolatedCandidate);

      // Opt-in strict persistence policy (P7-F01): abort & preserve original in-memory state on storage failure
      if (
        options?.requireDurablePersistence &&
        persistenceResult.outcome === PersistenceOutcome.PERSISTENCE_FAILED
      ) {
        return {
          committed: false,
          rejectionCode: 'PERSISTENCE_FAILED',
          snapshot: deepClone(this.dataset),
          persistenceOutcome: PersistenceOutcome.PERSISTENCE_FAILED,
          persistenceError: persistenceResult.error,
          updaterError:
            persistenceResult.error ??
            'Không thể lưu bền vững dữ liệu vào bộ nhớ trình duyệt.',
          subscriberErrors: [],
        };
      }

      // 7. Commit isolated candidate in memory
      this.dataset = deepClone(isolatedCandidate);

      // 8. Notify subscribers safely (subscribers may read snapshots but cannot write reentrantly)
      this.activeTransactionPhase = 'NOTIFYING';
      const subscriberErrors = this.notifySubscribers();

      // 9. Return detached committed snapshot and truthful diagnostics
      return {
        committed: true,
        snapshot: deepClone(this.dataset),
        persistenceOutcome: persistenceResult.outcome,
        persistenceError: persistenceResult.error,
        subscriberErrors,
      };
    } finally {
      this.activeTransactionPhase = 'NONE';
    }
  }

  /**
   * Backwards-compatible atomic domain update method.
   * Throws truthful typed error on reentrancy, protected-storage block, schemaVersion mutation,
   * updater failure, or structural validation rejection, preserving original internal and persisted state.
   */
  public commitDomainUpdate(
    updater: (workingSnapshot: SharedDomainDataset) => SharedDomainDataset
  ): SharedDomainDataset {
    const result = this.commitDomainUpdateWithResult(updater);
    if (!result.committed) {
      if (
        result.rejectionCode === 'REENTRANT_TRANSACTION_NOT_ALLOWED' ||
        result.rejectionCode === 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
      ) {
        throw new RepositoryTransactionError(
          result.rejectionCode,
          result.updaterError ?? result.rejectionCode
        );
      }
      if (result.validationIssues && result.validationIssues.length > 0) {
        throw new DomainValidationError(result.validationIssues);
      }
      throw new Error(
        result.updaterError ?? 'Domain update transaction was rejected.'
      );
    }
    return result.snapshot;
  }
}

export const mockDomainRepository = new MockDomainRepository();
