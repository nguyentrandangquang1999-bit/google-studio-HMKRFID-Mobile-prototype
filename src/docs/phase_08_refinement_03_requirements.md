# Phase 08 — Human-Led UI/UX Refinement #03 Requirements

**Scope**: Global Raw Scanning Simulation (REQ-01), P10 EPC Detail SKU Information Block Polish (REQ-02), Global Adaptive Floating Action Menu (REQ-03), P10 EPC Detail Manual Save Confirmation Checkbox Removal (REQ-04).

**Authority**: Human BA Approved Phase 08 Refinement #03 Specification.

---

## REQ-01 — Global Automatic Scanning Simulation
- Remove all visible end-user simulation scenario selectors (`Kịch bản mô phỏng`, `Chọn kịch bản`, predefined scenario dropdowns, and QR quick-scenario buttons) across all 8 applicable accumulated EPC scanning screens:
  1. P1 — `TransferScannerScreen.tsx`
  2. P2 — `ReceivingScannerScreen.tsx`
  3. P3 — `LocationRfidScannerScreen.tsx`
  4. P5 — `StocktakeRfidScannerScreen.tsx`
  5. P7 — `DisposalScannerScreen.tsx`
  6. P8/P9 RFID — `EpcBatchRfidScannerScreen.tsx`
  7. P8/P9 QR — `EpcBatchQrScannerScreen.tsx`
  8. P10 — `ReceivingRfidScannerScreen.tsx`
- Excluded: P4 Radar, P3/P5 QR Location scanners, QR-assisted Search, single-value QR inputs, Non-RFID quantity entry.
- Introduce automatic simulation diversity (`autoScanSimulationService.ts`) across independent scanning sessions using each module's live domain fixture scenarios while excluding artificial failure-injection QC presets from ordinary user scans.
- Never randomize authoritative business validation, never mutate EPC Master, never resurrect removed EPCs, never regenerate observations on retry/tab switch/recovery, and preserve deterministic fixtures for executable QC tests.
- Strictly preserve P8/P9 Real-time Receipt Confirmation, atomic current-cycle revocation, prior-state restoration, and idempotency.
- Preserve P10 blocking invalid guard + contextual blocker dialog (Notice 1626:14 compliant, zero Radar) and Phase 07 R2.7/R2.7.1 neutral full-height Raw Scanning UI.

## REQ-02 — P10 SKU Information Block Visual Polish
- Scope: SKU Information Block on `src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx` (`Danh sách EPC`).
- Visually distinguish the card from `#F9FAFB` using a refined light-blue container (`bg-[#EFF6FF]`, visible blue-tinted border `border-[#93C5FD]`, subtle shadow, rounded corners, balanced padding).
- Increase prominence of SKU Code (bold high-contrast primary text) and Product Name directly beneath.
- Keep compact 3-column layout (`Dự kiến`, `Đã nhận`, `Còn lại`) with tabular larger bold figures: `Dự kiến` neutral primary, `Đã nhận` green emphasis (`#008236`), `Còn lại` orange emphasis (`#EA580C`) when positive, preserving exact existing calculation semantics and cancelled/completed states.
- Preserve all EPC Detail tabs, search/QR search, sort/filter, selection, copy, Radar, unassign, and bulk removal controls.

## REQ-03 — Global Adaptive Floating Action Menu
- Scope: Shared `GlobalFloatingActionMenu.tsx` (used across 30+ screens in P1–P3, P5, P7–P10) AND all List-screen Speed-Dial Create FABs (`P10CreateReceiptSpeedDialFab.tsx`, `TransferOutboundListScreen.tsx`, `StocktakeListScreen.tsx`, `EpcDisposalListScreen.tsx`).
- Default state on screen entry: **EXPANDED** (showing currently authorized contextual actions without requiring an extra tap).
- Scroll-aware auto-collapse: Collapse to compact circular FAB during active vertical scroll (both scroll up and scroll down) across both `window` and nested scrollable containers (capturing scroll events at `document`, ignoring menu-internal scroll and modal scroll).
- Auto-expand after scroll stops: Automatically restore expanded state after 500ms scroll idle without flickering. Keep expanded on non-scrolling short screens; allow manual FAB toggle without executing business actions.
- Remove darkened backdrop / dimmed page overlay and invisible full-screen hit areas on Floating Action Menu expansion so underlying content remains readable, scrollable, and interactive. Preserve all legitimate modal/dialog confirmation backdrops.
- Auto-hide/suspend when modals/dialogs open and adapt safely when the mobile virtual keyboard is open. Preserve all existing action handlers, guards, disabled reasons, and direct scanner Start/Stop/Resume controls.

## REQ-04 — Remove Redundant P10 Manual Save Confirmation Checkbox
- Scope: `src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx` (P10 only).
- Remove visible `"Chế độ xác nhận lưu thủ công (Lưu kết quả / Hủy)"` checkbox and its wrapper spacing.
- Preserve explicit save workflow (`"Lưu & Tiếp tục"`) and internal `epcDetailStrictEditMode` context state for internal QC without auto-saving or bypassing confirmations.

## Preservation Contract
- Preserve all Phase 01–07 R2.7.1 and Phase 08 Refinements #01, #01.1, and #02.
- Zero `localStorage.clear()`, zero `<footer>` in `src/modules`, P6 remains `DISABLED_CANCELLED`.
