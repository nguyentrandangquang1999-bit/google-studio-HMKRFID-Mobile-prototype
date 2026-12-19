# PHASE 07 R2.7.1 — GLOBAL SCANNING UI MICRO-PATCH REQUIREMENTS

- **Baseline**: `v2.0.7` (Phase 07 R2.7 — 418/418 executable tests PASS)
- **Target**: `v2.0.8`
- **Scope**: All 8 applicable EPC Scanning Screens (`P1`, `P2`, `P3`, `P5`, `P7`, `P8/P9 RFID`, `P8/P9 QR`, `P10`)
- **Excluded / Preserved Scope**: P4 Radar, QR Location Scanner, QR-assisted Search modal, Business Result Screens after `Ghi nhận`, Completed/Cancelled Document Detail, P6 (`DISABLED_CANCELLED`), Notice `1626:14`, zero `<footer>`.

## Finding 01 — Full-Height Raw EPC List (Maximize Vertical Screen Space)
- **Actual Root Causes Found in Audit**:
  1. Hardcoded `max-h-[380px] overflow-y-auto` on the EPC rows container in `src/components/shared/RawScanningEpcListSection.tsx` created a premature list boundary and nested scrollbar.
  2. Excessive legacy sticky-footer bottom padding (`pb-[106px]` .. `pb-[152px]`) across 6 scanner screens (`P3`, `P5`, `P7`, `P8 RFID`, `P8 QR`, `P10`) plus dummy `<div className="h-[72px]" />` spacers below `<RawScanningEpcListSection />` in 4 scanner screens (`P1`, `P2`, `P3`, `P5`).
  3. Missing vertical flex growth (`flex-1 flex flex-col min-h-0`) on scanner `<main>` containers and `RawScanningEpcListSection`, plus `min-h-screen` instead of `min-h-[100dvh]` on `MobileAppShell`.
- **Target Contract**:
  - Single coherent page-level vertical scroll (no nested scrollbars, no hardcoded `max-h`).
  - `RawScanningEpcListSection` grows (`flex-1 flex flex-col min-h-0`) to fill available viewport height down to the bottom boundary with minimal standard HMK safe-area spacing.
  - Bottom FAB clearance (`pb-[calc(76px+env(safe-area-inset-bottom,0px))]`) lives cleanly inside the rows list container so the card extends edge-to-edge while the last EPC row's Checkbox, EPC Code, Copy, and Trash remain fully accessible above the FAB.
  - Short/empty lists keep natural compact row heights without stretching rows or fabricating data.

## Finding 02 — Pure Raw EPC Row Presentation
- **Target Raw EPC Row**: ONLY 6 elements:
  1. Checkbox (disabled when locked/non-removable)
  2. Neutral Sequence Number (`#01..#N`, ALWAYS `tone="neutral"`, never red/green)
  3. Raw EPC Code
  4. SKU Code (or `"SKU chưa xác định"`)
  5. Copy Icon
  6. Trash Icon (destructive red action semantics) — or muted neutral Lock button for non-removable P8/P9 tags showing contextual lock explanation ONLY on tap.
- **Strictly Removed from Scanning EPC Rows**:
  - Status badges (`Hợp lệ`, `Không hợp lệ`, `Đã xác nhận`, `Cần xử lý (Mất)`, etc.)
  - Inline error reason texts & warning/success icons
  - Prior lifecycle transition subtitles (`Khôi phục từ trạng thái trước: CREATED`, etc.)
  - Permanent inline lock-reason text
  - Validation-dependent row/badge colors
  - Validation-specific filter groups (`Lý do không hợp lệ`, `Khả năng thao tác`) inside the Scanning Screen's Sort & Filter sheet, and validation labels in QR search candidates.
- **Business Validation Preservation**:
  - Zero weakening or removal of underlying validation, P8/P9 real-time durable receipt confirmation, current-cycle revocation, P10 blocking invalid EPC guard (with contextual blocker dialog `"Còn N EPC cần xử lý trước khi Ghi nhận."` + `"Xem EPC cần xử lý"`), P5 immutable snapshot, Auto-fix, or Stage B post-recording Result Screens.

## Acceptance Criteria (`AC-01` .. `AC-14`)
- `AC-01` Full-height list (30+ EPCs, no wasted space below container)
- `AC-02` Scroll to bottom (last EPC fully visible, FAB clearance)
- `AC-03` Short list (3 EPCs, compact natural row height)
- `AC-04` Large list (1,000 EPCs, coherent scroll + Search/Sort/Filter/Selection)
- `AC-05` Pure raw presentation (mixed valid/invalid -> neutral rows, zero badges/reasons/lifecycle text)
- `AC-06` Neutral sequence numbers (`tone="neutral"` for all rows)
- `AC-07` Business validation preserved in domain services/state
- `AC-08` Post-recording Result Screens preserve Result Tabs & validation info
- `AC-09` P8/P9 real-time confirmation & revocation integrity preserved with pure raw rows
- `AC-10` Single & bulk removal + locked EPC safeguards preserved
- `AC-11` Active scan controls (`Sẵn sàng quét` / `Đang quét` / `Đã tạm dừng`, Start/Stop/Resume) preserved
- `AC-12` Responsive layout contract across 320px / 378px / 392px / 440px (no overflow, no hardcoded height)
- `AC-13` Cross-module coverage across all 8 scanner screens (`P1`, `P2`, `P3`, `P5`, `P7`, `P8/P9 RFID`, `P8/P9 QR`, `P10`)
- `AC-14` Full regression across all 18 test suites (0 FAIL)
