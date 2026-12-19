# Phase 07 R2.7.1 — Global Scanning UI Micro-Patch Execution Checkpoint

- **Baseline Version**: `v2.0.7` (Phase 07 R2.7)
- **Target Version**: `v2.0.8` (Phase 07 R2.7.1)
- **Overall Status**: `COMPLETED`
- **Runtime Browser Verification**: `NOT_RUN` (executable tests + TypeScript typecheck + Vite production build verified; live mobile/handheld browser visual inspection not executed in headless environment)

---

## Execution Units

| Unit | Description | Status |
| :--- | :--- | :--- |
| Unit A | Audit all 8 scanner screens + shared components & create durable requirements/checkpoint | `COMPLETED` |
| Unit B | Remediate Finding 01 — Full-Height Raw EPC List across `MobileAppShell`, `RawScanningEpcListSection`, and all 8 Scanner Screens | `COMPLETED` |
| Unit C | Remediate Finding 02 — Pure Raw EPC Row Presentation (`RawScanningEpcListSection`), remove valid/invalid captions on P1/P7/P10, and add P10 Contextual Blocker Resolution Dialog (Notice `1626:14` compliant) | `COMPLETED` |
| Unit D | Bump version to `2.0.8`, register R2.7.1 authority constant, baseline & override register, update R2.7 semver guard, and author `test:r271` covering `AC-01`..`AC-14` | `COMPLETED` |
| Unit E | Execute full 18-suite regression, `tsc --noEmit`, and `vite build` | `COMPLETED` |

---

## Root Causes Identified & Resolved

### Finding 01 — Wasted Vertical Screen Space
1. `src/components/shared/RawScanningEpcListSection.tsx` hardcoded `max-h-[380px] overflow-y-auto` on the rows container, truncating the EPC list card well above the bottom frame and introducing a nested vertical scrollbar.
2. Six scanner screens retained massive legacy sticky-footer bottom padding (`pb-[106px]` .. `pb-[152px]`) and four screens retained `<div className="h-[72px]" />` bottom spacers, creating up to 220px of empty space below the list card.
3. Scanner `<main>` wrappers and `RawScanningEpcListSection` lacked `flex-1 flex flex-col min-h-0`, and `MobileAppShell` used `min-h-screen` instead of `min-h-[100dvh]`.
- **Fix**: Upgraded `MobileAppShell` to `min-h-[100dvh]`; removed `max-h-[380px]`, nested `overflow-y-auto`, legacy `pb-[106..152px]`, and `h-[72px]` spacers; applied `flex-1 flex flex-col min-h-0` across `RawScanningEpcListSection` and all 8 applicable scanner screens; added bottom FAB & safe-area scroll clearance (`pb-[calc(76px+env(safe-area-inset-bottom,0px))]`) cleanly inside the EPC rows container.

### Finding 02 — Validation Data Shown Inside Active Scanning EPC Rows
1. `RawScanningEpcListSection.tsx` previously rendered `statusBadge`, `subtitle`, `errorReason`, permanent inline `lockedReason`, `AlertCircle`, and validation-colored `seqTone` inside each row.
2. `RawScanningEpcListSection.tsx` passed `getInvalidReason` and `getActionability` into `epcDescriptor` (exposing validation-specific filter groups on Scanning Screens) and attached `statusBadge` to `qrCandidates`.
3. `TransferScannerScreen`, `DisposalScannerScreen`, and `ReceivingRfidScannerScreen` displayed `valid/invalid` breakdown captions inside `RawScannerStatusCard`.
- **Fix**: Enforced pure neutral raw EPC rows (`Checkbox`, `EpcSequenceBadge tone="neutral"`, raw `epcCode`, `skuCode` or `"SKU chưa xác định"`, `EpcCopyButton`, and destructive Trash icon or on-tap muted Lock icon); removed validation filters from scanner Sort & Filter; removed valid/invalid summary captions from P1/P7/P10 scanner status cards; added P10 Contextual Blocker Resolution Dialog (`"Còn N EPC cần xử lý trước khi Ghi nhận."` + `"Xem EPC cần xử lý"`, manual per-item `"Xóa khỏi phiên"`, strictly Notice `1626:14` compliant with ZERO Radar).

---

## Files Modified / Created

- Created:
  - `src/docs/phase_07_R2_7_1_requirements.md`
  - `src/docs/phase_07_R2_7_1_checkpoint.md`
  - `src/tests/phase07R271GlobalScanningUiMicroPatch.test.ts`
- Modified:
  - `package.json` (`version: "2.0.8"`, added `test:r271`)
  - `src/components/shared/MobileAppShell.tsx`
  - `src/components/shared/RawScanningEpcListSection.tsx`
  - `src/modules/transfer-out/screens/TransferScannerScreen.tsx`
  - `src/modules/transfer-in/screens/ReceivingScannerScreen.tsx`
  - `src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx`
  - `src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx`
  - `src/modules/epc-disposal/screens/DisposalScannerScreen.tsx`
  - `src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx`
  - `src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx`
  - `src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx`
  - `src/services/utils/epcListUtils.ts`
  - `src/docs/implementationStatus.ts`
  - `src/docs/phase07R22UxOverrideRegister.ts`
  - `src/tests/phase07R27GlobalRawScanningAndRemoval.test.ts`

---

## Verification Results

- **Automated Executable Suites (18/18 suites PASS — 427/427 PASS, 0 FAIL)**:
  - `test:foundation` (74/74 PASS)
  - `test:p1` (65/65 PASS)
  - `test:p2` (20/20 PASS)
  - `test:p3` (16/16 PASS)
  - `test:p4` (14/14 PASS)
  - `test:p5` (30/30 PASS)
  - `test:p7` (25/25 PASS)
  - `test:p8` (29/29 PASS)
  - `test:p9` (14/14 PASS)
  - `test:p10` (25/25 PASS)
  - `test:phase07` (18/18 PASS)
  - `test:r22` (9/9 PASS)
  - `test:r23` (9/9 PASS)
  - `test:r24` (8/8 PASS)
  - `test:r25` (18/18 PASS)
  - `test:r26` (30/30 PASS)
  - `test:r27` (14/14 PASS)
  - `test:r271` (9/9 PASS — covers `AC-01`..`AC-14`)
- **Browser Verification**: `NOT_RUN`
- **Blockers**: None
