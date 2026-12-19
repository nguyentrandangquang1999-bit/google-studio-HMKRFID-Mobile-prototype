import {
  getAllModules,
  MODULE_REGISTRY,
  ModuleId,
  ModuleImplementationStatus,
  ModuleRegistryEntry,
} from '../app/ModuleRegistry';
import {
  resolveRouteDefinition,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import {
  DISCREPANCY_SUBMENU_ITEMS,
  MAIN_MENU_ITEMS,
  PACKING_RECEIVING_SUBMENU_ITEMS,
} from '../modules/foundation/menuRegistry';
import { filterMainMenuItems } from '../modules/foundation/searchUtils';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
} from '../services/scanner/scannerContracts';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import { PROTOTYPE_DECISION_REGISTER } from './prototypeDecisions';
import {
  FOUNDATION_SOURCE_NODES,
  SCREEN_SOURCE_TRACEABILITY,
} from './sourceRegistry';

export interface InvariantCheckResult {
  id: string;
  category: 'PERMANENT_FOUNDATION' | 'PHASE_READINESS';
  passed: boolean;
  detail: string;
}

export interface PhaseBaselineDefinition {
  phaseId: string;
  description: string;
  expectedStatuses: Record<ModuleId, ModuleImplementationStatus>;
}

/**
 * Authoritative Current Baseline: PHASE_01_R1_1 (Foundation v1.0.1).
 * Only Foundation screens are IMPLEMENTED; P1–P5 & P7–P10 are PENDING_MODULE;
 * P6 is permanently DISABLED_CANCELLED; EPC History & Job Monitoring are OUT_OF_SCOPE.
 */
export const PHASE_01_R1_1_BASELINE: PhaseBaselineDefinition = {
  phaseId: 'PHASE_01_R1_1',
  description:
    'Phase 01 R1.1 Master App Foundation — Foundation Integrity & Runtime Verification Patch',
  expectedStatuses: {
    FOUNDATION_HOME: ModuleImplementationStatus.IMPLEMENTED,
    FOUNDATION_PACKING_RECEIVING: ModuleImplementationStatus.IMPLEMENTED,
    FOUNDATION_DISCREPANCY: ModuleImplementationStatus.IMPLEMENTED,
    P1: ModuleImplementationStatus.PENDING_MODULE,
    P2: ModuleImplementationStatus.PENDING_MODULE,
    P3: ModuleImplementationStatus.PENDING_MODULE,
    P4: ModuleImplementationStatus.PENDING_MODULE,
    P5: ModuleImplementationStatus.PENDING_MODULE,
    P6: ModuleImplementationStatus.DISABLED_CANCELLED,
    P7: ModuleImplementationStatus.PENDING_MODULE,
    P8: ModuleImplementationStatus.PENDING_MODULE,
    P9: ModuleImplementationStatus.PENDING_MODULE,
    P10: ModuleImplementationStatus.PENDING_MODULE,
    NEW_EPC_HISTORY: ModuleImplementationStatus.OUT_OF_SCOPE,
    NEW_EPC_JOB_MONITORING: ModuleImplementationStatus.OUT_OF_SCOPE,
  },
};

export const PHASE_01_R1_2_BASELINE: PhaseBaselineDefinition = {
  phaseId: 'PHASE_01_R1_2',
  description:
    'Phase 01 R1.2 Final Foundation Boundary Hardening — Foundation v1.0.2',
  expectedStatuses: {
    ...PHASE_01_R1_1_BASELINE.expectedStatuses,
  },
};

/**
 * Helper for future incremental phases (e.g., PHASE_02A declaring P1 IMPLEMENTED)
 * to build a phase-aware expected baseline without weakening permanent Foundation checks.
 */
export function createPhaseBaseline(
  phaseId: string,
  description: string,
  overrides: Partial<Record<ModuleId, ModuleImplementationStatus>>
): PhaseBaselineDefinition {
  return {
    phaseId,
    description,
    expectedStatuses: {
      ...PHASE_01_R1_1_BASELINE.expectedStatuses,
      ...overrides,
    },
  };
}

/**
 * Historical Baseline: PHASE_02A (HMK RFID Mobile App v1.1.1).
 * Foundation screens + P1 Outbound Transfer IMPLEMENTED.
 */
export const PHASE_02A_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_02A',
  'Phase 02A R1.1 — P1 M3-F1 Outbound Transfer (Hybrid) Hardened — v1.1.1',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_02B (HMK RFID Mobile App v1.2.0 / v1.2.1).
 * Foundation screens + P1 Outbound Transfer + P2 Inbound Transfer Receiving IMPLEMENTED.
 */
export const PHASE_02B_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_02B',
  'Phase 02B — P2 M3-F2 Inbound Transfer Receiving (Hybrid) — v1.2.1',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_03A (HMK RFID Mobile App v1.3.0).
 * Foundation screens + P1 + P2 + P3 Location Transfer IMPLEMENTED.
 */
export const PHASE_03A_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_03A',
  'Phase 03A — P3 M2-F1 Location Transfer (Locations) — v1.3.0',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_03B (HMK RFID Mobile App v1.4.0).
 * Foundation screens + P1 + P2 + P3 + P4 EPC Radar IMPLEMENTED.
 */
export const PHASE_03B_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_03B',
  'Phase 03B — P4 M2-F2 EPC Radar Search (Locations) — v1.4.0',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_04 (HMK RFID Mobile App v1.5.2).
 * Foundation screens + P1 + P2 + P3 + P4 + P5 Stocktake RFID IMPLEMENTED.
 */
export const PHASE_04_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_04',
  'Phase 04 R1.2 — P5 M2-F3 Kiểm kê RFID Final Micro-Patch — v1.5.2',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_05A (HMK RFID Mobile App v1.6.1).
 * Foundation screens + P1 + P2 + P3 + P4 + P5 + P7 EPC Disposal are IMPLEMENTED;
 * P8–P10 remain PENDING_MODULE; P6 remains permanently DISABLED_CANCELLED;
 * EPC History & Job Monitoring remain OUT_OF_SCOPE.
 */
export const PHASE_05A_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_05A',
  'Phase 05A R1.1 — P7 M4-F3 Tạo phiếu Xuất hủy EPC (Mobile) Hardened — v1.6.1',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
    P7: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_05B (HMK RFID Mobile App v1.7.1).
 * Foundation screens + P1 + P2 + P3 + P4 + P5 + P7 + P8 EPC Batch Reconciliation & Completion are IMPLEMENTED;
 * P9–P10 remain PENDING_MODULE; P6 remains permanently DISABLED_CANCELLED;
 * EPC History & Job Monitoring remain OUT_OF_SCOPE.
 */
export const PHASE_05B_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_05B',
  'Phase 05B R1.1 — P8 M4-F5 Đối soát lô EPC & M4-F6 Hoàn thành lô EPC (Mobile) Hardened — v1.7.1',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
    P7: ModuleImplementationStatus.IMPLEMENTED,
    P8: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Historical Baseline: PHASE_05C (HMK RFID Mobile App v1.8.0).
 * Foundation screens + P1 + P2 + P3 + P4 + P5 + P7 + P8 + P9 Completed Batch Reopen are IMPLEMENTED;
 * P10 remains PENDING_MODULE; P6 remains permanently DISABLED_CANCELLED;
 * EPC History & Job Monitoring remain OUT_OF_SCOPE.
 */
export const PHASE_05C_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_05C',
  'Phase 05C — P9 M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile) — v1.8.0',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
    P7: ModuleImplementationStatus.IMPLEMENTED,
    P8: ModuleImplementationStatus.IMPLEMENTED,
    P9: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Authoritative Active Baseline: PHASE_06 (HMK RFID Mobile App v1.9.0).
 * ALL in-scope modules implemented (Foundation + P1..P5 + P7..P10 = IMPLEMENTED);
 * P6 remains permanently DISABLED_CANCELLED;
 * NEW_EPC_HISTORY & NEW_EPC_JOB_MONITORING remain OUT_OF_SCOPE.
 */
export const PHASE_06_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_06',
  'Phase 06 — P10 M1-F1, M1-F2, M1-F4, M1-F5 Packing List & Nhập hàng (Final Functional Module) — v1.9.0',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
    P7: ModuleImplementationStatus.IMPLEMENTED,
    P8: ModuleImplementationStatus.IMPLEMENTED,
    P9: ModuleImplementationStatus.IMPLEMENTED,
    P10: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Authoritative Current Baseline: PHASE_07_R2_0 (HMK RFID Mobile App v2.0.0).
 * Foundation + P1..P5 + P7..P10 IMPLEMENTED under consolidated FRS alignment;
 * P6 remains permanently DISABLED_CANCELLED;
 * NEW_EPC_HISTORY & NEW_EPC_JOB_MONITORING remain OUT_OF_SCOPE.
 */
export const PHASE_07_BASELINE: PhaseBaselineDefinition = createPhaseBaseline(
  'PHASE_07_R2_0',
  'Phase 07 R2.0 — FRS Alignment & Consolidated Business Remediation — v2.0.0',
  {
    P1: ModuleImplementationStatus.IMPLEMENTED,
    P2: ModuleImplementationStatus.IMPLEMENTED,
    P3: ModuleImplementationStatus.IMPLEMENTED,
    P4: ModuleImplementationStatus.IMPLEMENTED,
    P5: ModuleImplementationStatus.IMPLEMENTED,
    P7: ModuleImplementationStatus.IMPLEMENTED,
    P8: ModuleImplementationStatus.IMPLEMENTED,
    P9: ModuleImplementationStatus.IMPLEMENTED,
    P10: ModuleImplementationStatus.IMPLEMENTED,
  }
);

/**
 * Authoritative Current Baseline: PHASE_07_R2_2 (HMK RFID Mobile App v2.0.2).
 * Builds directly on Phase 07 R2.1 (v2.0.1) with:
 * - Global EPC List UX/UI Standardization (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0)
 * - P3 Location Transfer Destination 3-Tab Enhancement (HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0)
 * Preserves 100% of FRS business rules, Notice 1626:14, and P6 DISABLED_CANCELLED status.
 */
export const PHASE_07_R2_2_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_2',
    'Phase 07 R2.2 — Global EPC List UX/UI Standardization & P3 3-Tab Enhancement — v2.0.2',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_3 (HMK RFID Mobile App v2.0.3).
 * Builds directly on Phase 07 R2.2 (v2.0.2) with targeted P5 Stocktake UX/UI enhancements:
 * - Góp ý #1: Canonical "Dự kiến" tab alongside "Thực tế" / "Thiếu" / "Dư" in SKU EPC Detail (Cases A–F).
 * - Góp ý #1.1: 3-Tab Result Section (Chưa quét | Hợp lệ | Không hợp lệ) on Create Stocktake (live read-only preview)
 *   and Stocktake Detail (immutable Snapshot / persisted results).
 * Authority: HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0 (HUMAN_BA_UX_OVERRIDE).
 * Preserves 100% of FRS rules, R2.0/R2.1/R2.2 safeguards, Notice 1626:14, and P6 DISABLED_CANCELLED status.
 */
export const PHASE_07_R2_3_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_3',
    'Phase 07 R2.3 — P5 Stocktake Expected EPC Visibility & 3-Tab Result Sections — v2.0.3',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_4 (HMK RFID Mobile App v2.0.4).
 * Builds directly on Phase 07 R2.3 (v2.0.3) with two global UX/UI enhancements:
 * - Góp ý #2.1: Global Floating Action Menu (HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0)
 *   consolidating bottom-page business action footers across all 9 implemented modules (P1–P5, P7–P10).
 * - Góp ý #2.2: QR-Assisted EPC Search (HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0)
 *   adding read-only exact-match QR EPC lookup (`EPC_LIST_SEARCH`) beside every individual EPC list search bar.
 * Preserves 100% of FRS rules, R2.0/R2.1/R2.2/R2.3 safeguards, Notice 1626:14, and P6 DISABLED_CANCELLED status.
 */
export const PHASE_07_R2_4_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_4',
    'Phase 07 R2.4 — Global Floating Action Menu & QR-Assisted EPC Search — v2.0.4',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_5 (HMK RFID Mobile App v2.0.5 — ZIP V18).
 * Builds directly on Phase 07 R2.4 (v2.0.4) with:
 * - Requirement A: Bulk Remove Valid EPC (HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0) across P1, P2, P5, P7, P8/P9, P10
 *   and Bounded Prototype Policy P8/P9 current-cycle receipt revocation (BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0).
 * - Requirement B: Draft Document Cancellation DRAFT -> CANCELLED (HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0)
 *   across P1, P2 (receiving attempt archive only via BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0),
 *   P5, P7, P10 (PN only), with permanently frozen cancellation snapshots, "Đã hủy" status filters, and strictly read-only detail screens.
 * Preserves 100% of FRS rules, R2.0–R2.4 safeguards, Notice 1626:14, and P6 DISABLED_CANCELLED status.
 */
export const PHASE_07_R2_5_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_5',
    'Phase 07 R2.5 — Bulk Remove Valid EPC & Draft Document Cancellation — v2.0.5 (ZIP V18)',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_6 (HMK RFID Mobile App v2.0.6).
 * Builds directly on Phase 07 R2.5 (v2.0.5) with strictly bounded scope:
 * - R26-F01: Atomic latest-working cancellation snapshots + STALE_CONFIRMATION guard (P1/P2/P5/P7/P10).
 * - R26-F02: Immutable cancelled P10 document & SKU historical snapshot + legacy fallback.
 * - R26-F03: Complete P2 cancelled attempt 4-bucket EPC history + dual historical/live source status.
 * - R26-F04: P2 Non-RFID Save Draft, Reopen Draft (unset vs explicit zero), and Cancel Draft.
 * - GÓP Ý #5: Global EPC & SKU Sort & Filter across P1, P2, P3, P5, P7, P8/P9, P10.
 * - GÓP Ý #8: Compact inline Save Indicator & Durable Local Draft Recovery with explicit Restore/Discard.
 * Explicitly excludes Góp ý #4 (Sticky Summary Bar), #6 (Quét bổ sung theo SKU), and #7 (Scan Feedback Standardization).
 * Preserves 100% of FRS rules, R2.0–R2.5 safeguards, Notice 1626:14, zero <footer>, and P6 DISABLED_CANCELLED.
 */
export const PHASE_07_R2_6_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_6',
    'Phase 07 R2.6 — Final UX Polish & Cancellation Integrity — v2.0.6',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_7 (HMK RFID Mobile App v2.0.7).
 * Builds directly on Phase 07 R2.6 (v2.0.6) with strictly bounded global scanning refinements:
 * - GÓP Ý #9.1: Unified Raw Scanning List (HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0) across all 8 applicable
 *   scanning screens (P1, P2, P3, P5, P7, P8/P9 RFID, P8/P9 QR, P10), modeled after P3 LocationRfidScannerScreen,
 *   while preserving canonical Result Tabs on all Stage B post-scan Result/Detail/Summary screens.
 * - GÓP Ý #9.2: Single & Bulk EPC Removal During Scanning (HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0)
 *   with mandatory confirmation dialogs, active-scan auto-pause, session-level removed EPC suppression +
 *   deliberate re-scan, P8/P9 atomic real-time revocation safeguards, and Draft Recovery suppression alignment.
 * Preserves 100% of FRS rules, R2.0–R2.6 safeguards, Notice 1626:14, zero <footer>, and P6 DISABLED_CANCELLED.
 * Runtime browser verification status: NOT_RUN.
 */
export const PHASE_07_R2_7_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_7',
    'Phase 07 R2.7 — Global Raw Scanning UI Standardization & Single/Bulk EPC Removal During Scanning — v2.0.7',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * Authoritative Current Baseline: PHASE_07_R2_7_1 (HMK RFID Mobile App v2.0.8).
 * Targeted UI/UX Micro-Patch on Phase 07 R2.7 (v2.0.7):
 * - FINDING 01: Full-Height Raw EPC List across all 8 applicable Scanning Screens (removes hardcoded
 *   max-h-[380px] nested scroll container, legacy sticky-footer pb-[106..152px] padding, and 72px bottom
 *   spacers; applies flex-1 flex-col min-h-0 + min-h-[100dvh] with internal FAB scroll clearance).
 * - FINDING 02: Pure Raw EPC Row Presentation during Scanning (only Checkbox, neutral Sequence Number,
 *   raw EPC Code, SKU Code or "SKU chưa xác định", Copy icon, and Trash/on-tap Lock icon; removes all
 *   validation badges, error reasons, lifecycle subtitles, colored sequence numbers, validation-specific
 *   scanner filters, and valid/invalid scanner captions while preserving 100% of underlying business
 *   validation, P8/P9 real-time confirmation & revocation, P10 blocking invalid guard + contextual blocker
 *   dialog compliant with Notice 1626:14, and Stage B Result Screens).
 * Preserves 100% of FRS rules, R2.0–R2.7 safeguards, Notice 1626:14, zero <footer>, and P6 DISABLED_CANCELLED.
 * Runtime browser verification status: NOT_RUN.
 */
export const PHASE_07_R2_7_1_BASELINE: PhaseBaselineDefinition =
  createPhaseBaseline(
    'PHASE_07_R2_7_1',
    'Phase 07 R2.7.1 — Global Scanning UI Micro-Patch (Full-Height Raw List & Pure Raw EPC Rows) — v2.0.8',
    {
      P1: ModuleImplementationStatus.IMPLEMENTED,
      P2: ModuleImplementationStatus.IMPLEMENTED,
      P3: ModuleImplementationStatus.IMPLEMENTED,
      P4: ModuleImplementationStatus.IMPLEMENTED,
      P5: ModuleImplementationStatus.IMPLEMENTED,
      P7: ModuleImplementationStatus.IMPLEMENTED,
      P8: ModuleImplementationStatus.IMPLEMENTED,
      P9: ModuleImplementationStatus.IMPLEMENTED,
      P10: ModuleImplementationStatus.IMPLEMENTED,
    }
  );

/**
 * A. Permanent Foundation Invariants (Finding F06).
 * Must remain true across Phase 01 and all future incremental phases (P1–P10).
 * Uses isolated in-memory test instances so actual user persisted data is never mutated.
 */
export function verifyPermanentFoundationInvariants(
  registry: Record<ModuleId, ModuleRegistryEntry> = MODULE_REGISTRY
): {
  allPassed: boolean;
  results: InvariantCheckResult[];
} {
  const results: InvariantCheckResult[] = [];
  const record = (id: string, passed: boolean, detail: string) => {
    results.push({ id, category: 'PERMANENT_FOUNDATION', passed, detail });
  };

  // 1. Main Menu Registry Order & Count (AC-007)
  const expectedMenuIds = [
    'MENU_EPC_BATCH',
    'MENU_PACKING_LIST',
    'MENU_TRANSFER_OUT',
    'MENU_TRANSFER_IN',
    'MENU_STOCKTAKE',
    'MENU_LOCATION_TRANSFER',
    'MENU_EPC_RADAR',
    'MENU_EPC_HISTORY',
    'MENU_DISCREPANCY',
  ];
  const actualMenuIds = MAIN_MENU_ITEMS.map((m) => m.id);
  record(
    'PERM_MAIN_MENU_ORDER',
    MAIN_MENU_ITEMS.length === 9 &&
      expectedMenuIds.every((id, idx) => actualMenuIds[idx] === id),
    `Main menu count=${MAIN_MENU_ITEMS.length}`
  );

  // 2. Menu Search (case-insensitive, diacritic-insensitive, empty state, clear)
  const kiemKeMatches = filterMainMenuItems(MAIN_MENU_ITEMS, 'kiem ke');
  const doiSoatMatches = filterMainMenuItems(MAIN_MENU_ITEMS, 'doi soat');
  const radarMatches = filterMainMenuItems(MAIN_MENU_ITEMS, '  RADAR  ');
  const chuyenMatches = filterMainMenuItems(MAIN_MENU_ITEMS, 'chuyen');
  const emptyMatches = filterMainMenuItems(MAIN_MENU_ITEMS, 'khong ton tai xyz');
  const clearedMatches = filterMainMenuItems(MAIN_MENU_ITEMS, '   ');

  record(
    'PERM_MENU_SEARCH_BEHAVIOR',
    kiemKeMatches.length === 1 &&
      kiemKeMatches[0].id === 'MENU_STOCKTAKE' &&
      doiSoatMatches.length === 1 &&
      doiSoatMatches[0].id === 'MENU_EPC_BATCH' &&
      radarMatches.length === 1 &&
      radarMatches[0].id === 'MENU_EPC_RADAR' &&
      chuyenMatches.some((m) => m.id === 'MENU_TRANSFER_OUT') &&
      chuyenMatches.some((m) => m.id === 'MENU_LOCATION_TRANSFER') &&
      emptyMatches.length === 0 &&
      clearedMatches.length === 9,
    'Vietnamese diacritic-insensitive search, empty state, and clear verified'
  );

  // 3. P2 vs P10 Receiving Route Separation
  const p10PackingItem = PACKING_RECEIVING_SUBMENU_ITEMS.find(
    (i) => i.id === 'SUBMENU_PACKING_LIST'
  );
  const p10ReceivingItem = PACKING_RECEIVING_SUBMENU_ITEMS.find(
    (i) => i.id === 'SUBMENU_RECEIVING_DOCUMENT'
  );
  const p2TransferInMenu = MAIN_MENU_ITEMS.find(
    (i) => i.id === 'MENU_TRANSFER_IN'
  );

  record(
    'PERM_P2_P10_ROUTE_SEPARATION',
    p10PackingItem?.entryRoute === '/packing-lists' &&
      p10ReceivingItem?.entryRoute === '/receiving-documents' &&
      p2TransferInMenu?.entryRoute === '/transfers/inbound' &&
      String(p10ReceivingItem.entryRoute) !==
        String(p2TransferInMenu.entryRoute) &&
      ROUTE_REGISTRY['/packing-lists'].parentPath === '/packing-receiving' &&
      ROUTE_REGISTRY['/receiving-documents'].parentPath ===
        '/packing-receiving' &&
      ROUTE_REGISTRY['/transfers/inbound'].parentPath === '/',
    'P10 (/packing-lists, /receiving-documents) and P2 (/transfers/inbound) strictly separated'
  );

  // 4. P6 CANCELLED Guard & P7 Discrepancy Route Integrity
  const p6Submenu = DISCREPANCY_SUBMENU_ITEMS.find(
    (i) => i.id === 'SUBMENU_TRANSFER_ADJUSTMENT'
  );
  const p7Submenu = DISCREPANCY_SUBMENU_ITEMS.find(
    (i) => i.id === 'SUBMENU_EPC_DISPOSAL'
  );
  const p6RegistryEntry = registry.P6;

  record(
    'PERM_P6_CANCELLED_GUARD',
    p6RegistryEntry.implementationStatus ===
      ModuleImplementationStatus.DISABLED_CANCELLED &&
      p6Submenu?.entryRoute === null &&
      p7Submenu?.entryRoute === '/epc-disposals' &&
      ROUTE_REGISTRY['/epc-disposals'].parentPath === '/discrepancy',
    'P6 permanently DISABLED_CANCELLED with null route; P7 mapped to /epc-disposals'
  );

  // 5. EPC History Current Scope Disposition
  record(
    'PERM_EPC_HISTORY_OUT_OF_SCOPE',
    registry.NEW_EPC_HISTORY.implementationStatus ===
      ModuleImplementationStatus.OUT_OF_SCOPE &&
      ROUTE_REGISTRY['/epc/history'].moduleId === 'NEW_EPC_HISTORY',
    'NEW_EPC_HISTORY remains OUT_OF_SCOPE'
  );

  // 6. Navigation Fallback Rule 14 & P1 Entry Identity Preservation
  const fallbackRoute = resolveRouteDefinition('/unknown/non-existent-route');
  const p1Route = ROUTE_REGISTRY['/transfers/outbound'];
  record(
    'PERM_NAV_FALLBACK_AND_P1_IDENTITY',
    fallbackRoute.path === '/' &&
      p1Route.routeId === 'ROUTE_TRANSFERS_OUTBOUND' &&
      p1Route.moduleId === 'P1' &&
      p1Route.parentPath === '/',
    'Unknown routes safely resolve to / and P1 route identity preserved'
  );

  // 7. Source Traceability & Decision Register Integrity
  record(
    'PERM_SOURCE_TRACEABILITY',
    FOUNDATION_SOURCE_NODES.length === 6 &&
      SCREEN_SOURCE_TRACEABILITY.length === 4 &&
      PROTOTYPE_DECISION_REGISTER.length === 13 &&
      Object.keys(registry).length === getAllModules().length,
    '6 Figma source nodes, 4 screen traceability mappings, and 13 decisions intact'
  );

  // 8. Isolated Repository Reference Isolation & Scanner Isolation Smoke Check
  const isolatedRepo = new MockDomainRepository({ storage: null });
  const warehouses = isolatedRepo.getWarehouses();
  const snapshotBefore = isolatedRepo.getSnapshot();
  snapshotBefore.warehouses[0].name = 'MUTATION_PROBE';
  const unaffectedName = isolatedRepo.getWarehouseById('WH-A')?.name;

  const scanner = new ScanSimulationService();
  const session = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  const started = scanner.start(session.sessionId);
  const evt = scanner.injectScanEvent({
    sessionId: session.sessionId,
    rawValue: 'EPC-3034257BF7194E4000000001',
    signalStrength: -48,
  });
  const paused = scanner.pause(session.sessionId);
  const resumed = scanner.resume(session.sessionId);
  const stopped = scanner.stop(session.sessionId);
  const snapshotAfter = isolatedRepo.getSnapshot();

  record(
    'PERM_REPO_AND_SCANNER_ISOLATION',
    warehouses.length === 3 &&
      warehouses[0].id === 'WH-A' &&
      warehouses[1].id === 'WH-B' &&
      warehouses[2].id === 'WH-KTT' &&
      unaffectedName === 'Kho A' &&
      started.state === ScanSessionState.SCANNING &&
      paused.state === ScanSessionState.PAUSED &&
      resumed.state === ScanSessionState.SCANNING &&
      stopped.state === ScanSessionState.STOPPED &&
      scanner.getSessionEvents(session.sessionId).length === 1 &&
      evt.warehouseId === 'WH-A' &&
      snapshotAfter.warehouses[0].name === 'Kho A' &&
      snapshotAfter.epcs.length === 0,
    'Isolated repository deep-clone protection and scanner isolation verified'
  );

  return {
    allPassed: results.every((r) => r.passed),
    results,
  };
}

/**
 * B. Phase-Specific Module Readiness Assertions (Finding F06).
 * Verifies the live (or test) module registry strictly matches the expected phase baseline,
 * catching unexpected premature implementations and accidental P6 reactivation.
 */
export function verifyPhaseModuleReadiness(
  baseline: PhaseBaselineDefinition = PHASE_01_R1_1_BASELINE,
  registry: Record<ModuleId, ModuleRegistryEntry> = MODULE_REGISTRY
): {
  allPassed: boolean;
  phaseId: string;
  mismatches: string[];
  results: InvariantCheckResult[];
} {
  const results: InvariantCheckResult[] = [];
  const mismatches: string[] = [];

  // Hard guard: P6 must never be reactivated in any baseline or registry
  const p6ExpectedSafe =
    baseline.expectedStatuses.P6 ===
    ModuleImplementationStatus.DISABLED_CANCELLED;
  const p6ActualSafe =
    registry.P6.implementationStatus ===
    ModuleImplementationStatus.DISABLED_CANCELLED;

  results.push({
    id: 'PHASE_P6_NO_REACTIVATION',
    category: 'PHASE_READINESS',
    passed: p6ExpectedSafe && p6ActualSafe,
    detail:
      p6ExpectedSafe && p6ActualSafe
        ? 'P6 remains DISABLED_CANCELLED in both baseline and registry'
        : `P6 reactivation detected (expected=${baseline.expectedStatuses.P6}, actual=${registry.P6.implementationStatus})`,
  });

  // Foundation screens must always remain IMPLEMENTED
  const foundationIds: ModuleId[] = [
    'FOUNDATION_HOME',
    'FOUNDATION_PACKING_RECEIVING',
    'FOUNDATION_DISCREPANCY',
  ];
  const foundationOk = foundationIds.every(
    (id) =>
      registry[id].implementationStatus ===
      ModuleImplementationStatus.IMPLEMENTED
  );
  results.push({
    id: 'PHASE_FOUNDATION_SCREENS_IMPLEMENTED',
    category: 'PHASE_READINESS',
    passed: foundationOk,
    detail: foundationOk
      ? 'All 3 Foundation screens remain IMPLEMENTED'
      : 'One or more Foundation screens are not marked IMPLEMENTED',
  });

  // Strict per-module status match against the active phase baseline
  (Object.keys(baseline.expectedStatuses) as ModuleId[]).forEach((moduleId) => {
    const expected = baseline.expectedStatuses[moduleId];
    const actual = registry[moduleId]?.implementationStatus;
    if (actual !== expected) {
      mismatches.push(`${moduleId}: expected=${expected}, actual=${actual}`);
    }
  });

  results.push({
    id: `PHASE_BASELINE_MATCH_${baseline.phaseId}`,
    category: 'PHASE_READINESS',
    passed: mismatches.length === 0,
    detail:
      mismatches.length === 0
        ? `All 15 modules match ${baseline.phaseId} baseline`
        : `Status mismatches: ${mismatches.join('; ')}`,
  });

  return {
    allPassed: results.every((r) => r.passed),
    phaseId: baseline.phaseId,
    mismatches,
    results,
  };
}

/**
 * Combined Foundation + Phase Baseline verifier.
 */
export function verifyFoundationInvariants(
  baseline: PhaseBaselineDefinition = PHASE_01_R1_1_BASELINE,
  registry: Record<ModuleId, ModuleRegistryEntry> = MODULE_REGISTRY
): {
  allPassed: boolean;
  phaseId: string;
  results: InvariantCheckResult[];
} {
  const permanent = verifyPermanentFoundationInvariants(registry);
  const phase = verifyPhaseModuleReadiness(baseline, registry);
  const results = [...permanent.results, ...phase.results];

  return {
    allPassed: permanent.allPassed && phase.allPassed,
    phaseId: baseline.phaseId,
    results,
  };
}
