# Phase 08 — Refinement #12 Checkpoint
## P5 — Kiểm kê & Xử lý chênh lệch vị trí + Global REQ-05 EPC Status Badge Cleanup

### Date
2026-12-17

### Scope Covered
- **REQ-01 — Flexible 4-Level Location Hierarchy (`Kho -> Phòng -> Kệ -> Ô`)**
  - Single active Location Scope per stocktake document at ANY level (`WAREHOUSE`, `ROOM`, `SHELF`, `BIN`).
  - Strict cascading parent/child selector on `StocktakeCreateScreen` without forcing leaf `Ô` selection; clearing a child widens active scope back to parent.
  - Descendant aggregation with canonical EPC deduplication by `epc.id` (zero double-counting).
  - Flexible QR location scan supporting `Phòng`, `Kệ`, and `Ô` inside active warehouse (`validateQrCodeForStocktakeScope`).
  - Live pre-create Preview (`buildLiveLocationInventoryPreview`) vs frozen post-create Snapshot (`captureLocationExpectedSnapshot`).
  - Non-leaf scope safety guard in `stocktakeWorkflowService`: Auto-Fix only passes `targetLocationId` when `scopeLevel === 'BIN'`, never writing `WH_SCOPE:*`/`ROOM`/`SHELF` IDs to `EPC.locationId`.
- **REQ-02 — Remove Redundant Location Context**
  - Added `hideLocationContext` prop to `StocktakeResultTabsPanel`; enabled on `StocktakeCreateScreen` and single-scope `StocktakeDetailScreen` (both Draft & Cancelled), preserving multi-location selector fallback for legacy multi-location documents.
- **REQ-03 — Stocktake Document Card & Clean Location Presentation**
  - Redesigned `StocktakeDocumentCard` with Label-above-Value `Ngày tạo`/`Ngày hủy`, dedicated full-path `Vị trí kiểm kê` block wrapping cleanly, 3-column SKU summary (`SKU Đủ | SKU Thiếu | SKU Dư`, `(đang cập nhật)` before scan), and zero `Vị trí: 01/01` or fixed `(1)` counts across List, Create, Detail, and Summary screens.
- **REQ-04 — P5 Scan Result Coverage**
  - Added `buildP5AutomaticScanScenarios` in `stocktakeFixtureProvider.ts` wired into `StocktakeRfidScannerScreen.tsx` to reliably cover valid matched, partial shortage, completely unscanned SKUs, valid excess (same-WH, foreign-WH, found LOST), invalid EPCs (`SOLD`/`IN_TRANSIT`/`DISPOSED`/unknown), and duplicate reads across all 4 scope levels while strictly preserving Global Raw Scanning Policy.
- **REQ-05 — Global Redundant EPC Status Badge Removal (P1–P10)**
  - **P5 (`stocktakeSkuReadModel.ts` + `StocktakeEpcDetailScreen.tsx`):** `statusBadgeLabel` nullable; suppresses redundant `'Dự kiến (tạm tính)'`, non-drifted `'Chưa quét'`, plain `'Chưa tìm thấy'`, and bare `'Dư'`, while preserving differentiated drift/conflict/auto-fix badges (`'Đã thay đổi vị trí'`, `'Cần rà soát'`, `'Tạo PĐC ngầm'`, `'Khôi phục EPC Mất'`).
  - **P1 (`TransferEpcDetailScreen.tsx`):** Removed redundant `'Hợp lệ'` pill (VALID mode) and `'Lỗi'` pill (INVALID mode), preserving `'Auto-fix sai kho'`, `'Đã tìm thấy'`, and `'Lý do:'`.
  - **P2, P3, P7, P8, P9, P10:** Audited and verified clean with zero redundant per-EPC status pills.
- **REQ-06 — Unified Stocktake Quantity Summary Block**
  - Created shared `StocktakeQuantitySummaryCard` (`Snapshot dự kiến` | `Đã ghi nhận`) mounted directly above the SKU list on `StocktakeResultScreen`, `StocktakeDetailScreen` (Draft & Cancelled), and `StocktakeSummaryScreen`, removing duplicated inline expected/recorded lines.
- **REQ-07 — Exact EPC Set SKU Discrepancy Classification & 3 Canonical Summary Tabs**
  - Added `classifySkuByExactEpcSets`, `classifyStocktakeSkuGroup`, and `deriveBreakdownTabGroups` in `stocktakeReconciliationService.ts`.
  - Upgraded `StocktakeSummaryScreen` from 2 EPC-count tabs (`Đủ | Chênh lệch`) to 3 canonical SKU-count tabs (`Đủ (n) | Thiếu (m) | Dư (k)`).
  - Exact EPC Set rules enforced: `{A,B}` vs `{A,C}` => `Đủ=0, Thiếu=1, Dư=1, UniqueDiscrepantSku=1`; `∅` vs `∅` is never `Đủ`.

### Files Created / Modified
- `src/domain/models/stocktake.ts`
- `src/modules/stocktake/services/stocktakeSnapshotService.ts`
- `src/modules/stocktake/services/stocktakeDiscrepancyAnalyzer.ts`
- `src/modules/stocktake/services/stocktakeWorkflowService.ts`
- `src/modules/stocktake/services/stocktakeReconciliationService.ts`
- `src/modules/stocktake/services/stocktakeSkuReadModel.ts`
- `src/modules/stocktake/services/stocktakeFixtureProvider.ts`
- `src/modules/stocktake/state/StocktakeContext.tsx`
- `src/modules/stocktake/components/StocktakeQuantitySummaryCard.tsx` (NEW)
- `src/modules/stocktake/components/StocktakeDocumentCard.tsx`
- `src/modules/stocktake/components/StocktakeResultTabsPanel.tsx`
- `src/modules/stocktake/components/StocktakeFilterSheet.tsx`
- `src/modules/stocktake/screens/StocktakeCreateScreen.tsx`
- `src/modules/stocktake/screens/StocktakeQrScannerScreen.tsx`
- `src/modules/stocktake/screens/StocktakeDetailScreen.tsx`
- `src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx`
- `src/modules/stocktake/screens/StocktakeResultScreen.tsx`
- `src/modules/stocktake/screens/StocktakeSummaryScreen.tsx`
- `src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx`
- `src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx`
- `src/tests/phase08Refinement12.test.ts` (NEW)
- `package.json`
