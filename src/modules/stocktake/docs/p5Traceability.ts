/**
 * Phase 04 — P5: M2-F3 Kiểm kê RFID Source Traceability, 29/04 Authority Override,
 * Prototype Decision Register (32 decisions), and Known Unresolved Production Rules (20 rules).
 */

export type P5SourceDisposition =
  | 'IMPLEMENTED'
  | 'REUSED'
  | 'MERGED_VARIANT'
  | 'SUPERSEDED_BY_UPDATE'
  | 'INHERIT_UPDATED_UI'
  | 'NORMALIZED_SOURCE_COPY'
  | 'DEFERRED_UNRESOLVED';

export interface P5SourceNodeEntry {
  screenCode: string;
  nodeId: string;
  dimensions: string;
  figmaName: string;
  disposition: P5SourceDisposition;
  supersededBy?: string;
  mappedScreen: string;
  notes?: string;
}

export const P5_FIGMA_SOURCE_META = {
  fileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageNodeId: '429:3',
  pageTitle: '[v1] [P5] M2-F3 Kiểm kê (Quét & Hoàn tất phiếu kiểm) (RFID)',
  mainSectionNodeId: '2459:2',
  updatedSectionNodeId: '2461:2601',
  blackAnnotationNodeId: '2465:2605',
  totalTopLevelFrames: 35,
  remasteredFrames: 32,
  updated2904Frames: 3,
  hasUpdate2904Override: true,
  latestMasterNodes: {
    UNSCANNED: '2695:196',
    VALID: '2695:253',
    INVALID_MIXED: '2695:339',
  },
  cascadingBrownSummaryNodes: [
    '2459:731',
    '2459:777',
    '2459:1485',
    '2459:1853',
  ],
} as const;

export const P5_SOURCE_NODE_REGISTRY: readonly P5SourceNodeEntry[] = [
  {
    screenCode: 'P5-S01',
    nodeId: '2459:7',
    dimensions: '392 x 852',
    figmaName: 'Menu - Kiểm kê',
    disposition: 'REUSED',
    mappedScreen: 'HomeScreen (Foundation MENU_STOCKTAKE)',
  },
  {
    screenCode: 'P5-S02',
    nodeId: '2459:34',
    dimensions: '393 x 852',
    figmaName: 'Danh sách phiếu kiểm kê - Case rỗng',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeListScreen (empty state)',
  },
  {
    screenCode: 'P5-S03',
    nodeId: '2459:84',
    dimensions: '393 x 754',
    figmaName: 'Danh sách phiếu kiểm kê',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeListScreen (populated state)',
  },
  {
    screenCode: 'P5-S04',
    nodeId: '2459:160',
    dimensions: '392 x 852',
    figmaName: 'Khi nhấn Tạo phiếu kiểm hàng',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeCreateScreen (initial empty selection)',
  },
  {
    screenCode: 'P5-S05',
    nodeId: '2459:250',
    dimensions: '392 x 960',
    figmaName: 'Sau khi lưu kết quả quét vị trí',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeCreateScreen (selected locations populated)',
  },
  {
    screenCode: 'P5-S06',
    nodeId: '2459:341',
    dimensions: '392 x 1091',
    figmaName: 'Quét Vị Trí Kiểm kê',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeQrScannerScreen',
  },
  {
    screenCode: 'P5-S07',
    nodeId: '2459:392',
    dimensions: '419 x 50',
    figmaName: 'Alert success khi Scanning',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeQrScannerScreen (green location path toast)',
  },
  {
    screenCode: 'P5-S08',
    nodeId: '2459:398',
    dimensions: '319 x 50',
    figmaName: 'Alert lỗi khi Scanning',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeQrScannerScreen (red QR failure toast)',
  },
  {
    screenCode: 'P5-S09',
    nodeId: '2459:408',
    dimensions: '393 x 852',
    figmaName: 'Sau khi nhấn Tạo phiếu',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeDetailScreen (DRAFT initial)',
  },
  {
    screenCode: 'P5-S10',
    nodeId: '2459:449',
    dimensions: '392 x 882',
    figmaName: 'Sau khi nhấn Quét Chung',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeRfidScannerScreen (IDLE)',
  },
  {
    screenCode: 'P5-S11',
    nodeId: '2459:498',
    dimensions: '392 x 1013',
    figmaName: 'Sau khi nhấn Bắt đầu quét',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeRfidScannerScreen (SCANNING)',
  },
  {
    screenCode: 'P5-S12',
    nodeId: '2459:591',
    dimensions: '392 x 1013',
    figmaName: 'Khi Scan xong',
    disposition: 'NORMALIZED_SOURCE_COPY',
    mappedScreen: 'StocktakeRfidScannerScreen (PAUSED)',
    notes: 'Normalized paused status indicator so UI does not falsely show ongoing capture while paused.',
  },
  {
    screenCode: 'P5-S13',
    nodeId: '2459:686',
    dimensions: '384 x 212',
    figmaName: 'Popup loading Ghi nhận & Phân tích',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeRfidScannerScreen (analysis loading dialog)',
  },
  {
    screenCode: 'P5-S14',
    nodeId: '2459:1148',
    dimensions: '392 x 983',
    figmaName: 'Kết quả quét - Tab Hợp lệ',
    disposition: 'SUPERSEDED_BY_UPDATE',
    supersededBy: '2695:253',
    mappedScreen: 'StocktakeResultScreen (VALID tab — Master 2695:253)',
  },
  {
    screenCode: 'P5-S15',
    nodeId: '2459:1223',
    dimensions: '392 x 983',
    figmaName: 'Kết quả quét - Tab Chưa quét',
    disposition: 'SUPERSEDED_BY_UPDATE',
    supersededBy: '2695:196',
    mappedScreen: 'StocktakeResultScreen (UNSCANNED tab — Master 2695:196)',
  },
  {
    screenCode: 'P5-S16',
    nodeId: '2459:1271',
    dimensions: '392 x 983',
    figmaName: 'Kết quả quét - Tab Không hợp lệ',
    disposition: 'SUPERSEDED_BY_UPDATE',
    supersededBy: '2695:339',
    mappedScreen: 'StocktakeResultScreen (INVALID tab — Master 2695:339)',
  },
  {
    screenCode: 'P5-S17',
    nodeId: '2459:1321',
    dimensions: '392 x 852',
    figmaName: 'Xem chi tiết EPC hợp lệ (actual content: SKU chưa quét / EPC thiếu)',
    disposition: 'NORMALIZED_SOURCE_COPY',
    mappedScreen: 'StocktakeEpcDetailScreen (UNSCANNED_EXPECTED mode)',
    notes: 'Normalized title to Danh sách EPC chưa quét based on actual visible content rather than misleading frame name.',
  },
  {
    screenCode: 'P5-S18',
    nodeId: '2459:1409',
    dimensions: '392 x 852',
    figmaName: 'Xem chi tiết EPC lỗi',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeEpcDetailScreen (INVALID mode)',
  },
  {
    screenCode: 'P5-S19',
    nodeId: '2459:1451',
    dimensions: '392 x 852',
    figmaName: 'User xoá hết EPC lỗi',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeEpcDetailScreen (INVALID empty resolved state)',
  },
  {
    screenCode: 'P5-S20',
    nodeId: '2459:695',
    dimensions: '393 x 852',
    figmaName: 'Kiểm kê đủ các vị trí',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeDetailScreen (all locations confirmed, Hoàn thành Phiếu enabled)',
  },
  {
    screenCode: 'P5-S21',
    nodeId: '2459:731',
    dimensions: '393 x 852',
    figmaName: 'Sau khi Hoàn thành kiểm - Đủ (Đã remove button Confirm)',
    disposition: 'INHERIT_UPDATED_UI',
    supersededBy: '2695:253',
    mappedScreen: 'StocktakeSummaryScreen (MATCHED tab, read-only, Quay lại only)',
  },
  {
    screenCode: 'P5-S22',
    nodeId: '2459:777',
    dimensions: '393 x 852',
    figmaName: 'Sau khi Hoàn thành kiểm - Chênh lệch (Đã remove button Confirm)',
    disposition: 'INHERIT_UPDATED_UI',
    supersededBy: '2695:253',
    mappedScreen: 'StocktakeSummaryScreen (DISCREPANCY tab, read-only, Quay lại only)',
  },
  {
    screenCode: 'P5-S23',
    nodeId: '2459:854',
    dimensions: '392 x 852',
    figmaName: 'Chi tiết SKU trong tab Đủ',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeEpcDetailScreen (MATCHED mode with EPC search)',
  },
  {
    screenCode: 'P5-S24',
    nodeId: '2459:945',
    dimensions: '392 x 852',
    figmaName: 'Chi tiết SKU Thiếu - Thực tế',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeEpcDetailScreen (SHORTAGE mode, Thực tế tab)',
  },
  {
    screenCode: 'P5-S25',
    nodeId: '2459:1036',
    dimensions: '392 x 852',
    figmaName: 'Chi tiết SKU Thiếu - Thiếu',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeEpcDetailScreen (SHORTAGE mode, Thiếu tab + Snapshot banner)',
  },
  {
    screenCode: 'P5-S26',
    nodeId: '2459:1102',
    dimensions: '392 x 852',
    figmaName: 'Chi tiết SKU - Dư',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeEpcDetailScreen (EXCESS mode)',
  },
  {
    screenCode: 'P5-S27',
    nodeId: '2459:1485',
    dimensions: '393 x 852',
    figmaName: 'Khi nhấn lại vào PKK-001 (Đã remove button Confirm)',
    disposition: 'INHERIT_UPDATED_UI',
    supersededBy: '2695:253',
    mappedScreen: 'StocktakeSummaryScreen (reopened COMPLETED read-only summary)',
  },
  {
    screenCode: 'P5-S28',
    nodeId: '2459:1537',
    dimensions: '393 x 1432',
    figmaName: 'Arrowback - Quay về danh sách',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeListScreen (DRAFT progress reflected)',
  },
  {
    screenCode: 'P5-S29',
    nodeId: '2459:1643',
    dimensions: '393 x 1432',
    figmaName: 'Update list - PKK-001 Đã hoàn thành',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeListScreen (COMPLETED badge & SKU metrics)',
  },
  {
    screenCode: 'P5-S30',
    nodeId: '2459:1748',
    dimensions: '393 x 1432',
    figmaName: 'Khi nhấn Arrowback',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeListScreen (return from summary)',
  },
  {
    screenCode: 'P5-S31',
    nodeId: '2459:1853',
    dimensions: '393 x 852',
    figmaName: 'Khi nhấn lại vào PKK-001 (Đã remove button Confirm)',
    disposition: 'INHERIT_UPDATED_UI',
    supersededBy: '2695:253',
    mappedScreen: 'StocktakeSummaryScreen (reopened summary variant)',
  },
  {
    screenCode: 'P5-S32',
    nodeId: '2459:1900',
    dimensions: '393 x 852',
    figmaName: 'Khi nhấn lại vào PKK-001',
    disposition: 'MERGED_VARIANT',
    mappedScreen: 'StocktakeDetailScreen (DRAFT reopened with persisted location progress)',
  },
  {
    screenCode: 'P5-S33',
    nodeId: '2695:196',
    dimensions: '379 x 851',
    figmaName: 'Chưa quét (29/04 Master)',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeResultScreen (UNSCANNED tab master)',
  },
  {
    screenCode: 'P5-S34',
    nodeId: '2695:253',
    dimensions: '379 x 851',
    figmaName: 'Hợp lệ (29/04 Master)',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeResultScreen (VALID tab master)',
  },
  {
    screenCode: 'P5-S35',
    nodeId: '2695:339',
    dimensions: '379 x 851',
    figmaName: 'Không hợp lệ (29/04 Master)',
    disposition: 'IMPLEMENTED',
    mappedScreen: 'StocktakeResultScreen (INVALID/MIXED tab master)',
  },
];

export type P5DecisionClassification =
  | 'FIGMA_EXPLICIT'
  | 'FIGMA_INFERRED'
  | 'IMPLEMENTATION_PROPOSAL'
  | 'SOURCE_NORMALIZATION';

export interface P5PrototypeDecision {
  id: string;
  classification: P5DecisionClassification;
  decision: string;
}

export const P5_PROTOTYPE_DECISIONS: readonly P5PrototypeDecision[] = [
  { id: 'P5-DECISION-001', classification: 'FIGMA_EXPLICIT', decision: 'Reuse Foundation Kiểm kê menu item and /stocktakes route.' },
  { id: 'P5-DECISION-002', classification: 'FIGMA_INFERRED', decision: 'Scope all P5 stocktake documents and location selectors strictly by activeWarehouseId.' },
  { id: 'P5-DECISION-003', classification: 'FIGMA_EXPLICIT', decision: 'Support selecting multiple physical leaf BIN locations in one stocktake document.' },
  { id: 'P5-DECISION-004', classification: 'FIGMA_EXPLICIT', decision: 'QR location scanner records exactly 01 valid location per scan attempt before Lưu kết quả.' },
  { id: 'P5-DECISION-005', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Manual dropdown selection and QR scanning populate one canonical deduplicated selectedLocationIds list.' },
  { id: 'P5-DECISION-006', classification: 'FIGMA_EXPLICIT', decision: 'Capture Expected Inventory Snapshot immediately when user taps Tạo Phiếu.' },
  { id: 'P5-DECISION-007', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Store immutable expected EPC identities in the snapshot rather than aggregate counts alone.' },
  { id: 'P5-DECISION-008', classification: 'FIGMA_EXPLICIT', decision: 'Apply Human BA-confirmed 29/04 Master UI override (2695:196, 2695:253, 2695:339) directly to 3 red frames and cascading to 4 brown summary frames.' },
  { id: 'P5-DECISION-009', classification: 'FIGMA_EXPLICIT', decision: 'Use three Updated 29/04 scan result tabs: Chưa quét, Hợp lệ, Không hợp lệ.' },
  { id: 'P5-DECISION-010', classification: 'FIGMA_EXPLICIT', decision: 'Hợp lệ tab contains Đủ, Thiếu, Dư, and Dư & Thiếu valid analyzed SKU groups.' },
  { id: 'P5-DECISION-011', classification: 'FIGMA_EXPLICIT', decision: 'Completely unscanned expected SKUs with 0 observed EPCs appear separately in the Chưa quét tab.' },
  { id: 'P5-DECISION-012', classification: 'FIGMA_EXPLICIT', decision: 'Mixed SKU containing both valid and invalid EPCs appears in Không hợp lệ while preserving all accepted valid EPCs.' },
  { id: 'P5-DECISION-013', classification: 'FIGMA_EXPLICIT', decision: 'All invalid EPC observations must be removed before per-location Xác nhận is enabled.' },
  { id: 'P5-DECISION-014', classification: 'FIGMA_INFERRED', decision: 'Shortage, excess, and unscanned SKUs do not block per-location confirmation.' },
  { id: 'P5-DECISION-015', classification: 'FIGMA_EXPLICIT', decision: 'All selected locations must reach Đã quét (CONFIRMED) before Hoàn thành Phiếu is enabled.' },
  { id: 'P5-DECISION-016', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Reconcile expected vs actual strictly by EPC identity set intersection/difference, never net count subtraction.' },
  { id: 'P5-DECISION-017', classification: 'FIGMA_EXPLICIT', decision: 'ACTIVE EPC from another warehouse is accepted as a valid excess Auto-fix candidate (tạo PĐC ngầm preview).' },
  { id: 'P5-DECISION-018', classification: 'FIGMA_EXPLICIT', decision: 'SOLD EPC is classified invalid with reason Đã bán.' },
  { id: 'P5-DECISION-019', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Apply conservative policy STOCKTAKE_OBSERVATION_ONLY_WITH_CORRECTION_INTENTS — defer actual inventory/EPC mutations until business authority is clarified.' },
  { id: 'P5-DECISION-020', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Missing ACTIVE EPC still at original location generates POTENTIAL_MARK_LOST intent (pending authority), never automatic LOST mutation.' },
  { id: 'P5-DECISION-021', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Known LOST RFID EPC observed physically generates POTENTIAL_LOST_RECOVERY excess candidate without reactivating master state.' },
  { id: 'P5-DECISION-022', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Never silently refresh historical expected snapshots when P1/P2/P3 mutate live inventory later; surface stale snapshot context instead.' },
  { id: 'P5-DECISION-023', classification: 'SOURCE_NORMALIZATION', decision: 'Map list tab Đã xác nhận to COMPLETED (Đã hoàn thành) documents without inventing an unverified approval status.' },
  { id: 'P5-DECISION-024', classification: 'FIGMA_INFERRED', decision: 'Persist confirmed per-location results immediately inside DRAFT documents without requiring a separate Lưu tạm button.' },
  { id: 'P5-DECISION-025', classification: 'FIGMA_INFERRED', decision: 'Allow rescanning a CONFIRMED location while DRAFT as a replacement candidate; cancelled rescan preserves prior confirmed result.' },
  { id: 'P5-DECISION-026', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Support deliberate zero-capture stocktake after an intentional scan attempt via explicit confirmation modal.' },
  { id: 'P5-DECISION-027', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Detect cross-location duplicate physical observations of the same EPC and block completion until resolved by rescan.' },
  { id: 'P5-DECISION-028', classification: 'SOURCE_NORMALIZATION', decision: 'Compute live counters strictly from actual deduplicated EPCs and SKU groups instead of inconsistent Figma sample counts.' },
  { id: 'P5-DECISION-029', classification: 'FIGMA_INFERRED', decision: 'Summary Đủ/Chênh lệch tabs count unique EPC identities; stocktake list cards count distinct SKU groups.' },
  { id: 'P5-DECISION-030', classification: 'FIGMA_EXPLICIT', decision: 'Tổng hợp Chênh lệch screen remains read-only with Quay lại CTA only — never reintroduce removed Confirm or approval CTAs.' },
  { id: 'P5-DECISION-031', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Provide a minimal 4-field stocktake Filter Sheet (Ngày tạo từ/đến, Trạng thái, Vị trí cần kiểm) because no detailed P5 filter frame exists.' },
  { id: 'P5-DECISION-032', classification: 'IMPLEMENTATION_PROPOSAL', decision: 'Preserve all shared EPC, location, inventory, and P1–P4 records untouched across every P5 flow.' },
];

export const P5_UNRESOLVED_PRODUCTION_RULES: readonly string[] = [
  '1. Exact business meaning and lifecycle relationship between "Đã xác nhận" (list tab) and "Đã hoàn thành" (document badge).',
  '2. Exact execution timing of wrong-warehouse Auto-fix.',
  '3. Actual hidden transfer document (PĐC ngầm) lifecycle and numbering rules.',
  '4. Actual downstream approval workflow for stocktake discrepancy adjustments.',
  '5. Exact timing and authority for transitioning missing EPCs to LOST.',
  '6. Official eligibility criteria for recovering LOST EPCs during stocktake.',
  '7. Exact automated vs manual mechanism for same-warehouse wrong-location correction.',
  '8. Authoritative policy for ACTIVE unassigned EPCs (locationId = null) observed in a physical bin.',
  '9. Complete production EPC eligibility matrix across all future lifecycle states.',
  '10. Concurrency/snapshot reconciliation policy when P1/P2/P3 mutate inventory while a stocktake is in progress.',
  '11. Whether warehouse or bin inventory should be soft-locked during active stocktake.',
  '12. Official rescan policy (full replacement vs additive merge) for already-confirmed locations.',
  '13. Official UX/approval rules for zero-capture empty bin stocktake confirmation.',
  '14. Official resolution flow when the same EPC is physically detected in two checked locations.',
  '15. Final production aggregation rules for SKU vs EPC summary metrics across multi-location documents.',
  '16. Role-based permissions and approver hierarchy for stocktake completion and adjustment.',
  '17. Whether completed stocktake documents may ever be reopened by privileged roles.',
  '18. Official QR encoding format and handheld RFID/camera hardware SDK integration.',
  '19. Final P5 Filter Sheet field list and sorting options.',
  '20. Downstream integration contract with discrepancy resolution modules (P7+ / ERP).',
];

export interface P5HumanBaUxOverrideEntry {
  requirementId: string;
  authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0';
  classification: 'HUMAN_BA_UX_OVERRIDE';
  scope: string;
  summary: string;
}

/**
 * Phase 07 R2.3 (v2.0.3) Human BA UX Override Register.
 * Strictly tagged HUMAN_BA_UX_OVERRIDE — zero fabricated Figma Node IDs.
 * Preserves existing 35 Figma source nodes, 32 P5 prototype decisions, and 20 unresolved production rules untouched.
 */
export const P5_R23_STOCKTAKE_UX_OVERRIDE = {
  overrideId: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
  classification: 'HUMAN_BA_UX_OVERRIDE' as const,
  version: '2.0.3',
  reusedMasterVisualNodes: ['2695:196', '2695:253', '2695:339'] as const,
  requirements: [
    {
      requirementId: 'P5-UX-001',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeEpcDetailScreen',
      summary:
        'Add canonical "Dự kiến" tab always positioned to the left of "Thực tế" across Cases A–F (Đủ, Thiếu, Dư, Dư Expected=0, Chưa quét, Mixed Discrepancy).',
    },
    {
      requirementId: 'P5-UX-002',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeEpcDetailScreen',
      summary:
        'Source "Dự kiến" strictly from immutable Expected Inventory Snapshot (never live inventory for created/completed documents); preserve frozen historical evidence on Completed/Submitted views.',
    },
    {
      requirementId: 'P5-UX-003',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeEpcDetailScreen',
      summary:
        'Distinguish unscanned location (Dự kiến + Thực tế only, no Thiếu tab) from scanned/confirmed 0-EPC result (Dự kiến + Thực tế + Thiếu) while preserving R2.2 Search/Copy/Sequence controls and zero checkboxes on comparison tabs.',
    },
    {
      requirementId: 'P5-UX-004',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeCreateScreen',
      summary:
        'Hide 3-tab preview when no location is selected; show Chưa quét | Hợp lệ | Không hợp lệ immediately after selecting >= 1 leaf location via Dropdown or QR.',
    },
    {
      requirementId: 'P5-UX-005',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeCreateScreen',
      summary:
        'Drive Create Stocktake preview from pure read-only live eligible ACTIVE RFID inventory (excluding Non-RFID and Temp/Returned stock) without creating document/snapshot prematurely.',
    },
    {
      requirementId: 'P5-UX-006',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeCreateScreen',
      summary:
        'Display helper note "Dữ liệu dự kiến sẽ được chốt khi tạo phiếu." and capture Official Snapshot from live dataset when user taps "Tạo Phiếu".',
    },
    {
      requirementId: 'P5-UX-007',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeCreateScreen & StocktakeDetailScreen',
      summary:
        'Support multi-location switching with explicit "Vị trí đang xem" scope so EPC lists never mix across distinct bins.',
    },
    {
      requirementId: 'P5-UX-008',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeCreateScreen',
      summary:
        'Handle empty bin preview truthfully ("Không có EPC dự kiến tại vị trí này.") and hide 3-tab panel cleanly when all selected locations are removed.',
    },
    {
      requirementId: 'P5-UX-009',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeDetailScreen',
      summary:
        'Render 3-tab "Danh sách SKU kiểm kê" section (Chưa quét | Hợp lệ | Không hợp lệ) below "Vị trí cần kiểm" driven by immutable Snapshot or persisted/working scan results.',
    },
    {
      requirementId: 'P5-UX-010',
      authority: 'HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0',
      classification: 'HUMAN_BA_UX_OVERRIDE',
      scope: 'StocktakeDetailScreen & StocktakeEpcDetailScreen',
      summary:
        'Allow tapping any SKU card on Stocktake Detail (and Create Preview) to open unified SKU EPC Detail and return directly to the exact caller, location, and tab.',
    },
  ] as readonly P5HumanBaUxOverrideEntry[],
} as const;

