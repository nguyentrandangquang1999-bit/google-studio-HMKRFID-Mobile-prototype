# PHASE 08 — HUMAN-LED UI/UX REFINEMENT #10 CHECKPOINT
## P1 Chuyển hàng & P2 Nhận hàng — UI Harmonization, Post-Save Navigation & Global Completion Dialog Standard

- **Date:** 2026-12-16
- **Scope:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05 (Narrow Phase 08 refinement; P6 remains `DISABLED_CANCELLED`; zero `localStorage` reset; zero unrelated module redesign).

---

## 1. Requirement Coverage Summary

### REQ-01 — Unified Transfer / Receiving Document Card
- **Shared Component:** `/src/components/shared/WarehouseRouteDisplay.tsx` (`WarehouseRouteInline` + `WarehouseRouteSummaryBox`).
- **P1 Anchor Refined:** `/src/modules/transfer-out/components/TransferDocumentCard.tsx`
  - Uses `WarehouseRouteInline` (`Kho đi -> Kho đến`).
  - Improved visual separation between stacked `Người chuyển` and `Người nhận` (`space-y-[14px]`, `gap-[4px]` label-value pairing, subtle divider `pt-[12px] border-t border-[#F3F4F6]` above `Người nhận`).
  - Preserves long Vietnamese name wrapping (`break-words [overflow-wrap:anywhere]`) and `(đang cập nhật)` fallback.
- **P2 Card Harmonized:** `/src/modules/transfer-in/components/InboundTransferDocumentCard.tsx`
  - Adopts P1 Visual Anchor (`data-unified-transfer-card="P2"`): Header with code + HMK blue `RFID` / purple `Thường` badge + top-right canonical status badge (`resolveTransferStatusMeta`), inline `WarehouseRouteInline` route, stacked `Người chuyển` / `Người nhận` with identical spacing & wrapping, and unified `Hàng hoá` + blue monetary value footer.
  - Preserves truthful P2 domain quantities: actual received counts when `COMPLETED`, expected/dispatched handoff counts when `IN_TRANSIT`.

### REQ-02 — P2 Post-Save & Post-Completion Navigation Bug Fix
- **Actual Root Causes Found:**
  1. `ReceivingWorkflowContext.saveProgress()` (RFID) cleared `workingReceipt = null` and `selectedTransferId = null`, while `RfidReceivingEditorView.handleSaveProgress()` navigated away to `P2_ROUTE_PATHS.LIST` instead of opening persisted Receiving Draft Detail.
  2. `ReceivingWorkflowContext.completeRfid()` and `completeNonRfid()` set `pendingCompletionSuccess`, causing `ReceivingDetailScreen` to mount `ReceivingCompletionSuccessHost` with an empty `<main aria-hidden="true" />` behind a modal whose only CTA was `"Về danh sách"`.
  3. Both RFID and Non-RFID completion handlers used an artificial `setTimeout(..., 350)` race window before committing persistence.
- **Orchestration & State Fix:**
  - Created `/src/modules/transfer-in/services/receivingPostSaveOrchestrator.ts` mirroring P1 Refinement #07 (`SAVE_DRAFT_OPEN_DETAIL`, `SAVE_DRAFT_EXIT`, `COMPLETE_RECEIPT_OPEN_DETAIL`), cleanly separating `PERSISTENCE_FAILED`, `PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED`, and `PERSISTENCE_AND_NAVIGATION_SUCCEEDED`.
  - Updated `ReceivingWorkflowContext.tsx` so:
    - `saveProgress()` (RFID) & `saveNonRfidProgress()` (Non-RFID) preserve `selectedTransferId`, reconcile `workingReceipt` (`isDirty: false`, updated `baseUpdatedAt`), clear live guard refs synchronously, and keep source transfer status `IN_TRANSIT` while recording `receipt.progressStatus = SAVED`.
    - `completeRfid()` & `completeNonRfid()` preserve `selectedTransferId` bound to the persisted `COMPLETED` document, clear working session & live guard refs, and resolve immediately to `READ_ONLY_DETAIL` (`ReceivingReadOnlyDetailView`) with a compact green confirmation banner.
  - Upgraded `ReceivingDetailScreen.tsx`:
    - `ReceivingCompletionSuccessHost` renders `ReceivingReadOnlyDetailView` underneath (never blank) with `"Xem chi tiết phiếu"` primary CTA + `"Về danh sách"` secondary CTA if ever triggered directly (preserving `P2-F01` compatibility).
    - `FALLBACK` displays a post-persistence navigation recovery card when `lastPersistedNavigationTarget` is present, allowing direct reopen without re-running persistence or creating duplicate records.
  - Preserved Intent B (`ReturnToListGuardDialog` -> `Lưu tạm & Về danh sách`) using `'SAVE_DRAFT_EXIT'`.

### REQ-03 — Global Completion Dialog Design Standard
- **Standard:** Normal completion primary CTA uses HMK Primary Blue (`#155DFC`, hover `#1447E6`); Cancel/Secondary uses neutral white + `#D1D5DC` border; Transfer/Receiving dialogs show directional `WarehouseRouteSummaryBox` (`Kho đi -> Kho đến`); Destructive/irreversible confirmations (P7 disposal, P2 RFID shortage LOST confirmation) preserve semantic red (`#E7000B`); Retry/Save-draft dialogs remain out-of-scope of completion blue override.
- **Global Audit & Fixes Applied:**
  - **P1 (`TransferEditorScreen.tsx`):** Updated `"Hoàn thành phiếu chuyển?"` from `confirmTone="dark"` (black `#030213`) -> `confirmTone="primary"` (`#155DFC`) and replaced two-line `Kho đi:`/`Kho đến:` text with `<WarehouseRouteSummaryBox />`.
  - **P2 (`ReceivingDialogs.tsx`, `RfidReceivingEditorView.tsx`, `NonRfidReceivingEditorView.tsx`):** Added `<WarehouseRouteSummaryBox />` to `RfidReceiptConfirmDialog`, `NonRfidReceiptConfirmDialog`, and P2 RFID shortage confirmation dialog; kept `#155DFC` primary CTA for normal completion and semantic red for irreversible LOST shortage confirmation.
  - **P3 (`LocationDialogs.tsx`):** Verified already `#155DFC` Primary Blue; intra-warehouse (no inter-warehouse route).
  - **P4 (Radar):** Read-only search; no completion dialog (`NOT_APPLICABLE`).
  - **P5 (`StocktakeDetailScreen.tsx`):** Verified already `confirmTone="primary"` (`#155DFC`); single-warehouse.
  - **P6:** `DISABLED_CANCELLED` (`NOT_APPLICABLE`).
  - **P7 (`DisposalConfirmationDialog.tsx`):** Verified red `#E7000B` irreversible destructive disposal (preserved intentionally).
  - **P8/P9 (`EpcBatchDialogs.tsx`):** Already `#155DFC` primary CTA; harmonized Cancel button to neutral white + `#D1D5DC` border.
  - **P10 (`PackingReceivingDialogs.tsx`):** Verified already `#155DFC` primary CTA + neutral white/border Cancel.

### REQ-04 — P2 Document Detail Information Layout Alignment
- Updated `/src/modules/transfer-in/components/ReceivingDetailMetadata.tsx` to match P1 `TransferDocumentMetadata.tsx` Visual Anchor:
  - White rounded card (`rounded-[14px] border border-[#E5E7EB] p-[14px] space-y-[10px]`).
  - Row 1: `Trạng thái` (left) + Status Badge (right: `Hoàn thành` green / `Tạm` amber when `receiptProgressStatus === SAVED` on `IN_TRANSIT` / `Đang đi` blue / `Đã hủy` red).
  - Row 2: `Loại` (left) + Type Badge (right: `RFID` blue / `Thường` purple).
  - Subtle divider (`border-t border-[#F3F4F6]`) + 2-column grid (`Người tạo`, `Ngày tạo`, `Người nhận`, `Thời gian nhận`).
- Updated `CancelledReceivingAttemptReadOnlyView` in `ReceivingDetailScreen.tsx` to also display separate horizontal `Trạng thái` and `Loại` badge rows above the divider.

### REQ-05 — P2 Non-RFID Receiving Shortage Visual State (Purple)
- Added pure state resolver `resolveNonRfidQuantityVisualState(expectedQuantity, rawInput)` in `/src/modules/transfer-in/services/receivingValidation.ts` with strict precedence: `INVALID` (red) > `EXCESS` (amber/yellow) > `SHORTAGE` (purple, including valid `0`) > `MATCH` (neutral).
- Updated `/src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx`:
  - `SHORTAGE`: card border `#C4B5FD`, input `#F5F3FF` / border `#A855F7` / text `#7E22CE`, dedicated contextual block (`data-shortage-banner="true"`) with `#F5F3FF` bg, `#DDD6FE` border, `#7E22CE` icon & copy (`Nhận thiếu: ...`).
  - Non-blocking: `Hoàn thành Nhận` remains enabled for valid shortage inputs (including `0`).
- Updated `/src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx` to reflect purple border/value cue for completed Non-RFID shortage lines while preserving green Match and amber Excess.

---

## 2. Verification Notes
- Automated test suite: `/src/tests/phase08Refinement10.test.ts` (`npm run test:r10`) + full regression across all 25 suites (`test:foundation` through `test:r10`).
- Build & typecheck: `compile_applet` (`vite build`) + `lint_applet` (`tsc --noEmit`).
- Browser Verification: `NOT_RUN` (no browser preview executed in this CLI session).
