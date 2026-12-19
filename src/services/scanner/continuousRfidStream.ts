/**
 * Cross-Module Continuous Pure Raw RFID Stream Generator
 *
 * Guarantees across ALL RFID Scanner Screens (P1, P2, P3, P5, P7, P8/P9, P10):
 * 1. Emits prioritized live scenario/domain seed EPCs first (valid + realistic invalid cases),
 *    then optional fallback live dataset/batch EPCs (skipping already-captured & suppressed codes).
 * 2. Once finite seed & dataset pools are exhausted, continues generating unique realistic
 *    raw RFID EPC codes indefinitely on every tick while the scanner is in `SCANNING` state.
 * 3. NEVER runs dry and NEVER triggers auto-pause — scanning ONLY stops when the user
 *    explicitly taps "Dừng Quét" (or pauses for removal / cancels / records / unmounts).
 * 4. Strictly ephemeral: ZERO mutation to SharedDomainDataset or localStorage.
 */

import { SharedDomainDataset } from '../../domain/models/types';

export interface ContinuousRfidScanStreamOptions {
  /** Prioritized scenario codes emitted first (valid + domain-specific invalid mix) */
  seedCodes: readonly string[];
  /** Additional live dataset / supplier batch EPC codes emitted after seedCodes */
  fallbackDatasetCodes?: readonly string[];
  /** All known EPC codes in dataset so synthetic codes never collide with master/batch records */
  knownCodes?: readonly string[];
  /** Module tag included in synthetic raw EPC codes (e.g. "P10", "P1", "P2", "P3", "P5", "P8") */
  modulePrefix?: string;
  /** Optional deterministic session tag */
  sessionTag?: string;
}

export function collectAllKnownDatasetEpcCodes(
  dataset: SharedDomainDataset
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (raw: string | undefined | null) => {
    if (!raw) return;
    const trimmed = raw.trim();
    const norm = trimmed.toUpperCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    result.push(trimmed);
  };

  for (const epc of dataset.epcs ?? []) {
    pushUnique(epc.epcCode);
  }

  for (const rawBatch of dataset.epcBatches ?? []) {
    const memberships = (
      rawBatch as {
        expectedEpcMemberships?: Array<{ canonicalEpcCode?: string }>;
      }
    ).expectedEpcMemberships;
    if (Array.isArray(memberships)) {
      for (const m of memberships) {
        pushUnique(m.canonicalEpcCode);
      }
    }
  }

  return result;
}

export function interleaveEpcPools(
  primary: readonly string[],
  secondary: readonly string[],
  primaryPerCycle = 2
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (code: string | undefined | null) => {
    if (!code) return;
    const trimmed = code.trim();
    const norm = trimmed.toUpperCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    result.push(trimmed);
  };

  const step = Math.max(1, primaryPerCycle);
  let pIdx = 0;
  let sIdx = 0;
  while (pIdx < primary.length || sIdx < secondary.length) {
    for (let k = 0; k < step && pIdx < primary.length; k += 1) {
      pushUnique(primary[pIdx]);
      pIdx += 1;
    }
    if (sIdx < secondary.length) {
      pushUnique(secondary[sIdx]);
      sIdx += 1;
    }
  }
  return result;
}

export class ContinuousRfidScanStream {
  private readonly orderedPool: string[];
  private readonly knownCodeSet: Set<string>;
  private readonly modulePrefix: string;
  private readonly sessionTag: string;
  private poolCursor = 0;
  private syntheticCounter = 1;

  constructor(options: ContinuousRfidScanStreamOptions) {
    const combined: string[] = [];
    const seenPool = new Set<string>();
    const addPoolItem = (code: string) => {
      const trimmed = code.trim();
      const norm = trimmed.toUpperCase();
      if (!norm || seenPool.has(norm)) return;
      seenPool.add(norm);
      combined.push(trimmed);
    };

    for (const c of options.seedCodes) {
      addPoolItem(c);
    }
    for (const c of options.fallbackDatasetCodes ?? []) {
      addPoolItem(c);
    }

    this.orderedPool = combined;
    this.knownCodeSet = new Set<string>(seenPool);
    for (const c of options.knownCodes ?? []) {
      const norm = c.trim().toUpperCase();
      if (norm) this.knownCodeSet.add(norm);
    }

    const cleanPrefix = (options.modulePrefix ?? 'RFID')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    this.modulePrefix = cleanPrefix || 'RFID';
    this.sessionTag =
      options.sessionTag ?? String(Math.floor(100 + Math.random() * 900));
  }

  /**
   * Always returns a non-empty unique EPC code not present in `excludedNormalizedCodes`.
   * Never returns null and never exhausts.
   */
  public nextCode(excludedNormalizedCodes: ReadonlySet<string>): string {
    while (this.poolCursor < this.orderedPool.length) {
      const candidate = this.orderedPool[this.poolCursor];
      this.poolCursor += 1;
      const norm = candidate.toUpperCase();
      if (norm && !excludedNormalizedCodes.has(norm)) {
        return candidate;
      }
    }

    for (;;) {
      const seq = String(this.syntheticCounter).padStart(4, '0');
      this.syntheticCounter += 1;
      const candidate = `EPC-RAW-${this.modulePrefix}-${this.sessionTag}-${seq}`;
      const norm = candidate.toUpperCase();
      if (
        !this.knownCodeSet.has(norm) &&
        !excludedNormalizedCodes.has(norm)
      ) {
        return candidate;
      }
    }
  }
}
