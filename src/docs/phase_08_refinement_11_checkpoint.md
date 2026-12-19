# PHASE 08 — HUMAN-LED UI/UX REFINEMENT #11 CHECKPOINT

**Scope:** P8/P9 (Đối soát Lô EPC & Mở lại Lô Hoàn thành) + Global Search & Filter Standard (REQ-03) + Global Raw Scanning Confirmation Standard (REQ-06)
**Date:** 2026-12-16
**Status:** IMPLEMENTED & VERIFIED (Code + Automated 26-Suite Regression + Build/Lint; `BROWSER_VERIFICATION = NOT_RUN`)

---

## 1. Summary of Implemented Units

### UNIT A — REQ-01: Unified Batch Card Layout (`EpcBatchListCard.tsx`)
- Separated `NCC:` onto its own full-width line (`break-words [overflow-wrap:anywhere]`, no `truncate`) using actual `supplierName || supplierCode`.
- Separated `Ngày tạo:` onto its own independent line using `formatBatchDisplayDate(batch.createdAt)`.
- Unified quantitative summary across ALL batch statuses (`SENT_TO_SUPPLIER`, `RECONCILING`, `COMPLETED`) into two consistent lines:
  - Row 1: `Đã xác nhận: {confirmedCount} EPC`
  - Row 2: `Dự kiến: {expectedCount} EPC`
- Removed legacy combined `Đã xác nhận/Dự kiến: X / Y` format. Status badge remains top-right.

### UNIT B — REQ-02: Confirmed Quantity Presentation in P8/P9 Scanners
- Files: `EpcBatchRfidScannerScreen.tsx`, `EpcBatchQrScannerScreen.tsx`.
- Snapshotted pre-session persisted `baselineConfirmedCount` on scanner entry / batch revision change (`calculateBatchPersistedCounters(activeBatch).confirmedCount`).
- `EpcBatchProgressPanel` displays frozen `baselineConfirmedCount / expectedCount` during the raw scanning session (never resets prior sessions to 0, and never live-increments during current-session captures).
- Removed live confirmation leak copy (`Đã xác nhận trực tiếp: X` in RFID status card; `(xác nhận: X)` in QR status header). Scanner header shows only neutral raw captured count (`{n} EPC đã quét trong phiên này`).
- Updated total `Đã xác nhận` is presented on `EpcBatchDetailScreen` after the user completes `Ghi nhận`.
- **Transparent Architectural Exception Preserved:** P8/P9 underlying real-time durable confirmation contract (`BatchRealtimeScannerController`) and atomic receipt revocation (`revokeConfirmedTags`) remain 100% intact. If a user exits via `"Đóng (giữ nguyên EPC đã xác nhận)"` without pressing `Ghi nhận`, already-confirmed tags remain durably preserved per P8 real-time durability rules.

### UNIT C — REQ-03: Global Search & Filter Standard
- Visual Anchor: `M1-F4 Danh sách Nhập hàng` (`SupplierReceivingListScreen.tsx`).
- Shared components created:
  - `src/components/shared/GlobalListFilterBar.tsx`
  - `src/components/shared/GlobalFilterBottomSheet.tsx`
- Module Filter Sheets & Selector Extensions:
  - `src/modules/epc-batch/components/EpcBatchFilterSheet.tsx` + extended `batchSelectors.ts` (Nhà cung cấp, Ngày tạo lô, Ngày nhận lô + unknown-receivedDate toggle, Tiến độ đối soát, Sắp xếp).
  - `src/modules/epc-disposal/components/DisposalFilterSheet.tsx` + extended `disposalSelectors.ts` (Lý do xuất hủy, Ngày tạo, Sắp xếp).
- Adopted `GlobalListFilterBar` across ALL 8 applicable list screens:
  - P1 `TransferOutboundListScreen.tsx`
  - P2 `TransferInboundListScreen.tsx`
  - P5 `StocktakeListScreen.tsx`
  - P7 `EpcDisposalListScreen.tsx`
  - P8/P9 `EpcBatchListScreen.tsx`
  - P10 `SupplierReceivingListScreen.tsx`, `PackingListScreen.tsx`, `PackingListSelectionScreen.tsx` (eligible-only, no fabricated status tags).
- P3 and P4 confirmed `NOT_APPLICABLE` (no document list screens).

### UNIT D — REQ-04: Remove Redundant EPC Status Badges (`EpcBatchTagCard.tsx`)
- Removed redundant `Chưa quét`, `Hợp lệ`, and `Lỗi` pill badges across all 6 variants (`UNSCANNED`, `VALID_SCANNING`, `VALID_RECORDED`, `INVALID_SCANNING`, `INVALID_RECORDED`, `COMPLETED_VALID`).
- Preserved all meaningful lifecycle labels (`Đã tạo`, `formatReceiptTransitionLabel(...)`), invalid reasons (`Lý do: ...`), amber `lockedReason` notices with `<Lock />`, sequence badges (`#01`), `<EpcCopyButton>`, checkboxes, and single/bulk delete controls.

### UNIT E — REQ-05: Increased Batch Scanning Simulation Density
- Added `buildP8HighDensityScanPlan(dataset, batch)` in `batchFixtureProvider.ts` (keeping `buildP8ScanScenarios` intact for existing suites).
- Produces ~18–24 unique RFID observations per session: all remaining ACTUAL eligible tags of the target batch (never fabricating valid batch membership or altering `expectedCount`), supplemented with realistic non-eligible / other-batch / unknown stray reads (`EPC-STRAY-9001..`).
- `EpcBatchRfidScannerScreen.tsx` streams bursts progressively (up to 3 EPCs every 220ms) with clean pause/resume/cancel/unmount timer cleanup and suppressed-EPC protection.

### UNIT F — REQ-06: Global Raw Scanning Confirmation Standard
- `EpcBatchRecordDialog` (`EpcBatchDialogs.tsx`): Removed `• Hợp lệ` / `• Lỗi` breakdown box, displays neutral `"Bạn đã quét {totalCount} EPC."`, upgraded `"Ghi nhận"` button from `#030213` to HMK Primary Blue `#155DFC`.
- P8/P9 raw scanners (`EpcBatchRfidScannerScreen.tsx`, `EpcBatchQrScannerScreen.tsx`): Neutralized `unifiedObservations` (`statusTone: 'neutral'`, omitted `statusBadge`/`subtitle`/`errorReason`), enabled `hideSkuMetadataLine`.
- P7 (`ValidOnlyRecordingDialog.tsx`, `DisposalScannerScreen.tsx`): Removed `"Sẽ ghi nhận X EPC hợp lệ và bỏ qua Y EPC lỗi."` leak, upgraded confirm CTA from `#030213` to HMK Primary Blue `#155DFC`, neutralized raw scan rows (`statusTone: 'neutral'`) and FAB count (`Ghi nhận ({totalCapturedCount} EPC)`).
- P5 (`StocktakeRfidScannerScreen.tsx`): Upgraded zero-capture confirmation CTA from `confirmTone="dark"` to `confirmTone="primary"` (HMK Primary Blue).
- P1 (`TransferScannerScreen.tsx`), P2 (`ReceivingScannerScreen.tsx`), P3 (`LocationRfidScannerScreen.tsx`), P10 (`ReceivingRfidScannerScreen.tsx`): Verified conformant (preserved P1 Refinement #06 direct `Ghi nhận` -> Result Review and P10 AC-18 blocker guard).

---

## 2. Verification & Non-Regression Notes
- Dedicated suite: `npm run test:r11` (`src/tests/phase08Refinement11.test.ts`).
- Full regression across all 26 test suites + `npm run build` + `npm run lint`.
- P6 remains inactive (`NOT_IN_SCOPE`). `localStorage` persistence preserved non-destructively.
