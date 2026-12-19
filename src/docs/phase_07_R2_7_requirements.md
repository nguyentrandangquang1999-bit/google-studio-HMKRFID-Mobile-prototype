# HMK RFID MOBILE APP — PHASE 07 R2.7 REQUIREMENTS
# GLOBAL RAW SCANNING UI STANDARDIZATION & SINGLE / BULK EPC REMOVAL DURING SCANNING

- **Baseline**: `v2.0.6` (Phase 07 R2.6 — 404/404 executable automated tests PASS, 16 suites)
- **Target**: `v2.0.7`
- **Approach**: Targeted Global UX/UI Refinement (NO rebuild, NO redesign, NO `localStorage.clear()`, NO Inventory Architecture change)
- **Source Authorities**:
  - `HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0` (`HUMAN_BA_UX_OVERRIDE`)
  - `HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0` (`HUMAN_BA_UX_OVERRIDE`)
  - Scanner pause during removal, removed EPC suppression, and deliberate re-scan (`PROTOTYPE_INTEGRITY_POLICY`)
  - Master Visual Reference: Existing **P3 — Chuyển vị trí Scanner Screen** (`LocationScannerScreen.tsx`)

---

## I. Core Mandates

### GÓP Ý #9.1 — Unified Raw Scanning List
- On **ALL** applicable Scanning Screens (`P1`, `P2`, `P3`, `P5`, `P7`, `P8/P9`, `P10`, including Global Scan, Local Scan by SKU, RFID Bulk Scan, QR EPC Capture with accumulated result list, Supplementary Scan, Resumed Scan Session):
  - Display **ONE unified Raw EPC List** containing all retained logical capture observations from the current scan session.
  - **DO NOT** split the Scanning Screen into Result Tabs (`Chưa quét`, `Hợp lệ`, `Không hợp lệ`) or separate status lists.
  - Reuse P3 Master UI Reference structure: Header, module-specific Business Context Card (never copy P3 destination location to other modules), Scanner Status Indicator (`Sẵn sàng quét` / `Đang quét` / `Đã tạm dừng`), Large Counter (`{N} EPC đã quét`), direct live Scanner Control Button (`Bắt đầu Quét` / `Dừng Quét` / `Tiếp tục Quét`), Simulation Scenario Selector, `Danh sách EPC (N)`, Search Bar + QR Search + Sort/Filter, Select All + Selected Count, EPC rows, and bottom-right `GlobalFloatingActionMenu`.
  - **STAGE B PRESERVATION**: After `Ghi nhận` / `Ghi nhận & Phân tích`, all Business Result Screens, Document Editors, SKU Details, Stocktake Results/Summaries, Receiving Details, Batch Reconciliation Details, and Completed Documents **MUST KEEP** their canonical Result Tabs (`Chưa quét` / `Hợp lệ` / `Không hợp lệ`, P5 `Dự kiến` / `Thực tế` / `Thiếu` / `Dư`, etc.) and all R2.2–R2.6 features.

### GÓP Ý #9.2 — Single & Bulk EPC Removal During Scanning
- Directly inside the Scanning Screen, users can:
  - Remove a single EPC via row Trash icon + confirmation dialog (`Xóa EPC khỏi phiên quét?` / `Bạn có muốn loại bỏ EPC {epcCode} khỏi kết quả quét hiện tại không? Việc này không xóa mã EPC khỏi hệ thống.`).
  - Select multiple EPCs via row Checkboxes, Select All (`Chọn tất cả (N)` with indeterminate state), view Selected Count (`Đã chọn: K EPC`), and Bulk Remove via `GlobalFloatingActionMenu` (`Xóa đã chọn (K)` — NO sticky bulk delete footer).
  - Bulk Confirmation Dialog (`Xác nhận xóa EPC` / `Bạn có chắc muốn loại bỏ {selectedCount} EPC đã chọn khỏi phiên quét hiện tại?`) freezes exact selected observation IDs on open and revalidates atomically before deletion.
  - Selecting All only selects currently visible, search/filter-matching, eligible/removable rows; locked rows are excluded and display locked reason.
  - New scanner reads while rows are selected **MUST NOT** auto-select newly arriving EPCs (`AC-09`).
  - Changing Search, QR Search, Filter, or Sort clears stale selection.

---

## II. Business Integrity & Safeguards

1. **Applicable vs Excluded Scope**:
   - **Applicable**: P1 (`TransferScannerScreen`), P2 (`ReceivingScannerScreen`), P3 (`LocationScannerScreen`), P5 (`StocktakeScannerScreen`), P7 (`DisposalScannerScreen`), P8/P9 (`EpcBatchRfidScannerScreen`, `EpcBatchQrScannerScreen`), P10 (`ReceivingRfidScannerScreen`).
   - **Excluded**: P4 Radar, Destination Location QR scan, QR-assisted EPC Search modal, Non-RFID quantity input, Completed/Cancelled read-only documents. `P6` remains `DISABLED_CANCELLED`. Notice `1626:14` (zero Radar on P10) remains strictly intact.
2. **Validation Timing Preservation**:
   - Removing Result Tabs is presentation-only; NEVER disable real-time EPC validation, lifecycle/warehouse/source/SKU validation, sound feedback, Auto-Fix eligibility, or blocking guards (including P10 invalid EPC guard).
   - Invalid EPCs remain visible in the Raw List with compact inline error reason/status badge.
3. **Active Scanner Pause & Resume Policy**:
   - Opening Single/Bulk Remove Confirmation while `SCANNING` safely pauses capture (`PAUSED`) without ending session or triggering `Ghi nhận`.
   - After confirm or cancel, scanner remains `PAUSED` so user can click `Tiếp tục Quét`.
   - Consistent states: `IDLE` (`Sẵn sàng quét` / `Bắt đầu Quét`), `SCANNING` (`Đang quét` / `Dừng Quét`), `PAUSED` (`Đã tạm dừng` / `Tiếp tục Quét`).
4. **Removed EPC Suppression & Deliberate Re-Scan**:
   - Maintain session-level suppressed EPC codes so repeated physical antenna reads of a just-removed EPC do NOT resurrect the row (`AC-10`).
   - Provide contextual deliberate re-scan action (`Cho phép quét lại EPC đã loại bỏ`) that revalidates against live business state without duplicating committed mutations (`AC-11`).
5. **P8/P9 Real-Time Receipt Confirmation Exception**:
   - Distinguish: (A) pending raw capture, (B) current-cycle `RECEIPT_CONFIRMED` (reuse exact R2.5 atomic receipt revocation restoring exact prior state `CREATED`/`CANCELLED_BY_BATCH`/`LOST`, preserving confirmation evidence, appending revocation evidence, recalculating batch confirmed count, using accurate revocation confirmation copy), (C) historical completed-cycle confirmation (locked), (D) mapped/downstream EPC (locked: `"EPC đã được sử dụng trong nghiệp vụ khác, không thể loại bỏ xác nhận nhận."`).
   - Atomic bulk removal rejects stale set with zero partial revocation and zero fake success on persistence failure (`AC-16`, `AC-17`, `AC-19`).
6. **Other Module Safeguards**:
   - Never delete EPC Master, never auto-mark `LOST`, never auto-dispose, never reverse committed Auto-Fix, never mutate P5 Immutable Expected Snapshot or bypass P5 empty-scan confirmation, never remove prior-session recorded results when deleting a current-session observation (`AC-14`, `AC-15`, `AC-22`).
7. **Counter, Ghi nhận & Recovery Consistency**:
   - Large counter `{N} EPC đã quét` and `Danh sách EPC (N)` always reflect current retained logical observations in the active scan session; Search/Filter shows `Hiển thị K/N EPC` without changing `N`.
   - P8/P9 distinguishes current-session scanned count vs cumulative batch confirmed count.
   - `Ghi nhận` processes ONLY retained observations (excluding removed ones), preserves prior-session results, and transitions to canonical Result Tabs (`AC-12`, `AC-13`).
   - Recovery checkpoint updates on removal, preserves `removedObservationIds` & `suppressedEpcCodes`, never resurrects removed EPCs on restore, never auto-starts scanner or auto-records, and reconciles with live repo/cycle (`AC-21`).

---

## III. Required Acceptance Scenarios (`AC-01` .. `AC-25`)
- `AC-01`: Global Raw List (single list, zero Result Tabs on all applicable scanners)
- `AC-02`: Mixed capture results (5 valid + 3 invalid = 8 retained in same list, validation preserved)
- `AC-03`: Single remove (10 -> 9, counter updates)
- `AC-04`: Bulk remove (20 -> select 5 -> 15, exact selection only)
- `AC-05`: Select All (50 removable -> Selected Count = 50)
- `AC-06`: Filtered Select All (100 total, 8 visible eligible -> selects only 8)
- `AC-07`: Cancel removal (zero deleted, selection preserved)
- `AC-08`: Remove during active scan (auto-pause -> remove -> stays PAUSED -> resume)
- `AC-09`: New captures while selected (10 selected + 3 new reads -> still 10 selected)
- `AC-10`: Removed EPC re-read suppression (antenna re-read does not resurrect)
- `AC-11`: Deliberate re-scan (revalidates live state, zero duplicate mutation)
- `AC-12`: Record retained observations (20 -> remove 5 -> Ghi nhận processes 15)
- `AC-13`: Result Tabs preservation on Result Screens after Ghi nhận
- `AC-14`: P5 Immutable Expected Snapshot preserved when removing from scanner
- `AC-15`: P5 Remove All does NOT auto-mark LOST or bypass empty-scan confirmation
- `AC-16`: P8 current-cycle receipt revocation restores exact prior receipt state + updates count
- `AC-17`: P8/P9 locked historical/mapped EPC denies removal
- `AC-18`: P10 unresolved invalid EPC still enforces Ghi nhận guard
- `AC-19`: Persistence failure during durable receipt revocation -> atomic rollback, no fake success
- `AC-20`: QR Search inside Raw List filters only, creates zero observations
- `AC-21`: Recovery restores retained 15 EPCs only, never resurrects 5 removed EPCs
- `AC-22`: Cross-session integrity (removing current-session observation never removes prior-session recorded result)
- `AC-23`: Mobile responsive structural guards (320px/378px/392px/440px, non-overlapping controls, FAB padding)
- `AC-24`: Large Raw List (~1,000 EPC observations: search, sort, filter, selection, single/bulk remove, counter consistency)
- `AC-25`: Full regression across all 17 test suites (zero regressions)
