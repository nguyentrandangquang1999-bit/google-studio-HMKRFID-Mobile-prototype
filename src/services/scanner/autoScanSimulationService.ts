/**
 * Phase 08 Refinement #03 (REQ-01) — Global Automatic Scan Simulation Diversity Service
 *
 * Provides realistic, non-repeating simulation diversity across independent scanning sessions
 * WITHOUT exposing manual scenario selectors to end users and WITHOUT ever randomizing
 * authoritative business validation or mutating canonical EPC Master records.
 *
 * Key Guarantees:
 * - Filters out unavailable scenarios and artificial QC failure-injection presets.
 * - Tracks recently selected scenario IDs per module scope so consecutive independent
 *   sessions naturally exercise diverse realistic outcomes (valid, mixed, duplicates,
 *   wrong warehouse/location, SOLD/LOST, unknown, etc.) without forcing errors every time.
 * - Supports deterministic `randomFn` / `seed` overrides for reproducible executable QC tests.
 * - Selected scenario is frozen per scanning session by the caller (stable across pause/resume,
 *   retries, tab switching, search/sort/filter, and draft recovery).
 */

export interface AutoSimScenarioCandidate {
  id: string;
  available?: boolean;
  injectAnalysisFailure?: boolean;
}

export interface AutoScenarioSelectionOptions<T extends AutoSimScenarioCandidate> {
  /** Module / scanner scope key used to diversify consecutive independent sessions. */
  moduleKey: string;
  /** Optional predicate to verify the scenario has at least one meaningful simulated observation. */
  hasObservations?: (scenario: T) => boolean;
  /** Optional exclusion list (e.g. artificial failure-injection or out-of-mode scenarios). */
  excludeIds?: readonly string[];
  /** Optional deterministic RNG returning [0, 1) for reproducible automated tests. */
  randomFn?: () => number;
  /** Skip updating module history (useful for pure read-only previews/tests). */
  skipHistory?: boolean;
}

const RECENT_HISTORY_BY_MODULE = new Map<string, string[]>();

/** Reset in-memory session diversity history (intended for automated QC tests only). */
export function resetAutoScanSimulationHistory(moduleKey?: string): void {
  if (moduleKey) {
    RECENT_HISTORY_BY_MODULE.delete(moduleKey);
    return;
  }
  RECENT_HISTORY_BY_MODULE.clear();
}

/** Deterministic PRNG helper (Mulberry32) for reproducible executable tests. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Selects one eligible realistic simulation scenario for a new independent scanning session.
 * Prefers scenarios not recently exercised in the same module scope so consecutive sessions
 * showcase realistic diversity while keeping all business validation 100% authoritative.
 */
export function selectAutomaticScanScenario<T extends AutoSimScenarioCandidate>(
  candidates: readonly T[],
  options: AutoScenarioSelectionOptions<T>
): T | null {
  const excluded = new Set(options.excludeIds ?? []);

  const eligible = candidates.filter((scenario) => {
    if (scenario.available === false) return false;
    if (scenario.injectAnalysisFailure === true) return false;
    if (excluded.has(scenario.id)) return false;
    if (options.hasObservations && !options.hasObservations(scenario)) {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    return null;
  }

  if (eligible.length === 1) {
    if (!options.skipHistory) {
      RECENT_HISTORY_BY_MODULE.set(options.moduleKey, [eligible[0].id]);
    }
    return eligible[0];
  }

  const history = RECENT_HISTORY_BY_MODULE.get(options.moduleKey) ?? [];
  const lastSelectedId = history[history.length - 1];

  // First prefer scenarios not yet seen in the current diversity cycle
  let pool = eligible.filter((s) => !history.includes(s.id));

  // If the full diversity cycle has been exhausted, start a fresh cycle avoiding immediate back-to-back repeat
  if (pool.length === 0) {
    pool = eligible.filter((s) => s.id !== lastSelectedId);
    if (pool.length === 0) {
      pool = [...eligible];
    }
  }

  const rng = options.randomFn ?? Math.random;
  const raw = rng();
  const normalized = Number.isFinite(raw)
    ? Math.min(0.9999999, Math.max(0, raw))
    : 0;
  const chosen = pool[Math.floor(normalized * pool.length)] ?? pool[0];

  if (!options.skipHistory) {
    const nextHistory =
      history.length >= eligible.length ? [chosen.id] : [...history, chosen.id];
    RECENT_HISTORY_BY_MODULE.set(options.moduleKey, nextHistory);
  }

  return chosen;
}
