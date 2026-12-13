# PHASE 07 R2.6 — DURABLE EXECUTION CHECKPOINT

- **Baseline**: `v2.0.5` (374/374 executable tests PASS)
- **Target**: `v2.0.6` — Final UX Polish & Cancellation Integrity
- **Status**: `COMPLETED` (All 6 Execution Units verified; `404/404` automated tests PASS, `tsc --noEmit` 0 errors, `vite build` PASS)
- **Browser Verification**: `BROWSER_VERIFICATION = NOT_RUN` (headless CLI environment; no interactive browser preview executed)
- **Acceptance Status**: Implementation & automated verification complete; **Independent BA Final Functional Acceptance NOT claimed** until external review.

---

## Execution Units

### UNIT A — Durable Checkpoint & Requirement Registration
- **Status**: `COMPLETED`
- **Files Created**:
  - `src/docs/phase_07_R2_6_requirements.md`
  - `src/docs/phase_07_R2_6_checkpoint.md`
- **Business Rules**: Preserved complete R2.6 authorized scope (`R26-F01`–`R26-F04`, `GÓP Ý #5`, `GÓP Ý #8`) and explicitly locked excluded items (`Góp ý #4`, `Góp ý #6`, `Góp ý #7`).

### UNIT B — Cancellation Integrity (`R26-F01`, `R26-F02`, `R26-F03`)
- **Status**: `COMPLETED`
- **Files Modified**:
  - `src/domain/models/documentCancellation.ts`
  - `src/domain/models/packingReceiving.ts`
  - `src/domain/models/transfer.ts`
  - `src/modules/transfer-out/services/transferOutboundService.ts`
  - `src/modules/transfer-out/state/TransferWorkflowContext.tsx`
  - `src/modules/transfer-out/screens/TransferDetailScreen.tsx`
  - `src/modules/transfer-in/services/transferInboundService.ts`
  - `src/modules/transfer-in/state/ReceivingWorkflowContext.tsx`
  - `src/modules/transfer-in/screens/RfidReceivingEditorView.tsx`
  - `src/modules/transfer-in/screens/ReceivingDetailScreen.tsx`
  - `src/modules/packing-receiving/services/supplierReceivingDraftService.ts`
  - `src/modules/packing-receiving/state/PackingReceivingContext.tsx`
  - `src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx`
  - `src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx`
  - `src/modules/epc-disposal/services/disposalDraftService.ts`
  - `src/modules/epc-disposal/state/EpcDisposalContext.tsx`
  - `src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx`
  - `src/modules/stocktake/services/stocktakeWorkflowService.ts`
  - `src/modules/stocktake/state/StocktakeWorkflowContext.tsx`
- **Business Rules Implemented**:
  - `R26-F01`: Atomic `DRAFT -> CANCELLED` freezes the exact latest recorded working payload with deterministic `reviewedPayloadSignature` & `expectedBaseUpdatedAt` `STALE_CONFIRMATION` guard and full rollback on `PERSISTENCE_FAILED`.
  - `R26-F02`: Frozen `SupplierReceivingCancellationSnapshotData` captures full document-level and SKU-level historical quantities (`expectedQuantity`, `cumulativeReceivedAtCancellation`, `remainingAtCancellation`, `sessionQuantity`, pending EPCs); cancelled P10 views read strictly from snapshot; legacy pre-R2.6 fallback renders `"Không có dữ liệu tại thời điểm hủy."`.
  - `R26-F03`: Cancelled P2 attempt detail displays all 4 EPC buckets (`Trong phiếu`, `Ngoài phiếu`, `Không hợp lệ`, `Chưa quét`), Non-RFID quantities, committed Auto-Fix evidence, and dual source status (`Phiếu nguồn tại thời điểm hủy` vs `Trạng thái hiện tại của phiếu nguồn`).

### UNIT C — P2 Non-RFID Draft & Cancellation (`R26-F04`)
- **Status**: `COMPLETED`
- **Files Modified**:
  - `src/domain/models/transfer.ts`
  - `src/modules/transfer-in/services/transferInboundService.ts`
  - `src/modules/transfer-in/state/ReceivingWorkflowContext.tsx`
  - `src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx`
  - `src/modules/transfer-in/screens/ReceivingDetailScreen.tsx`
- **Business Rules Implemented**:
  - `saveNonRfidReceiptProgress` persists Non-RFID draft progress with zero inventory credit, keeping outbound transfer `IN_TRANSIT` and stable `receiptId`.
  - Strictly distinguishes unset (`explicitlyEntered: false`, `actualQuantityValue: null`, UI `""`) from explicit zero (`explicitlyEntered: true`, `actualQuantityValue: 0`, UI `"0"`).
  - Supports canceling Non-RFID draft via `GlobalFloatingActionMenu` (`Hủy phiếu`) with latest working input freezing, zero stock credit, and fresh `attemptSequence` on subsequent attempt.

### UNIT D — Global Sort & Filter EPC/SKU (`GÓP Ý #5`, `AC-16`..`AC-25`)
- **Status**: `COMPLETED`
- **Files Created**:
  - `src/services/utils/epcSortFilterUtils.ts`
  - `src/services/utils/skuSortFilterUtils.ts`
  - `src/hooks/useScopedEpcPresentation.ts`
  - `src/components/shared/EpcSortFilterControls.tsx`
  - `src/components/shared/EpcSortFilterSheet.tsx`
  - `src/components/shared/SkuSortFilterControls.tsx`
  - `src/components/shared/SkuSortFilterSheet.tsx`
- **Files Modified**:
  - P1: `TransferEpcDetailScreen.tsx`, `TransferDetailScreen.tsx`
  - P2: `ReceivingEpcDetailScreen.tsx`, `RfidReceivingEditorView.tsx`, `ReceivingDetailScreen.tsx`
  - P3: `LocationEpcDetailScreen.tsx`, `LocationResultsScreen.tsx`
  - P5: `StocktakeEpcDetailScreen.tsx`, `StocktakeResultScreen.tsx`
  - P7: `DisposalEpcDetailScreen.tsx`, `DisposalDocumentDetailScreen.tsx`
  - P8/P9: `EpcBatchDetailScreen.tsx`, `EpcBatchCompletedScreen.tsx`
  - P10: `ReceivingEpcDetailScreen.tsx`, `SupplierReceivingEditorScreen.tsx`
- **Business Rules Implemented**:
  - Unified pipeline: `Base Authoritative List -> Sort -> Assign Sequence -> Filter -> Search (AND)` preserving `totalCount` and pre-filter sorted sequence numbers.
  - Contextual Invalid Reason filter derived dynamically from actual items; time sort hidden when timestamps are absent.
  - Identity-level SKU discrepancy magnitude (`missing + excess`, never masking 1 missing + 1 excess as 0).
  - Filtered Select All selects only visible eligible rows; authoritative completion guards inspect full dataset (hidden invalid rows still strictly block completion); Reset Filters preserves Search Query.

### UNIT E — Compact Save Indicator & Local Draft Recovery (`GÓP Ý #8`, `AC-26`..`AC-38`)
- **Status**: `COMPLETED`
- **Files Created**:
  - `src/services/recovery/draftRecoveryService.ts`
  - `src/components/shared/CompactSaveIndicator.tsx`
  - `src/components/shared/DraftRecoveryDialog.tsx`
  - `src/components/shared/UnsavedWorkflowRecoveryBanner.tsx`
- **Files Modified**:
  - Contexts: `TransferWorkflowContext.tsx` (P1), `ReceivingWorkflowContext.tsx` (P2), `LocationTransferContext.tsx` (P3), `StocktakeWorkflowContext.tsx` (P5), `EpcDisposalContext.tsx` (P7), `PackingReceivingContext.tsx` (P10).
  - Screens: `TransferDetailScreen.tsx`, `TransferOutboundListScreen.tsx`, `RfidReceivingEditorView.tsx`, `NonRfidReceivingEditorView.tsx`, `LocationResultsScreen.tsx`, `StocktakeDetailScreen.tsx`, `StocktakeResultScreen.tsx`, `DisposalDocumentDetailScreen.tsx`, `EpcBatchDetailScreen.tsx`, `SupplierReceivingEditorScreen.tsx`, `SupplierReceivingListScreen.tsx`.
- **Business Rules Implemented**:
  - Dedicated `hmk_rfid_draft_recovery_v1::` localStorage namespace isolated by `(actorId, warehouseId, moduleId, documentId | workingSessionId)`; never calls `localStorage.clear()`.
  - Compact inline `CompactSaveIndicator` (no sticky footer, no Sticky Summary Bar).
  - Explicit Restore/Discard dialog with second-step discard confirmation; unsaved new-workflow discovery banner (`AC-29`); revision/terminal-status/source-eligibility/cycle/Auto-Fix replay safeguards; deterministic storage quota failure reporting (`RECOVERY_FAILED`).

### UNIT F — Version Bump, Traceability, Verification & Regression
- **Status**: `COMPLETED`
- **Files Created / Modified**:
  - `package.json` (`version: "2.0.6"`, added `test:r26`)
  - `src/services/utils/epcListUtils.ts` (`HUMAN_BA_UX_AUTHORITY` R2.6 entries)
  - `src/docs/implementationStatus.ts` (`PHASE_07_R2_6_BASELINE`)
  - `src/docs/phase07R22UxOverrideRegister.ts` (`PHASE_07_R2_6_UX_OVERRIDES`, `PHASE_07_R2_6_PROTOTYPE_POLICIES`)
  - `src/tests/phase07R25ValidBulkRemoveAndCancel.test.ts` (forward-compatible `>= 2.0.5` version check)
  - `src/tests/phase07R26PolishAndCancellationIntegrity.test.ts` (30 executable tests covering `AC-01`..`AC-43`)

---

## Verification Results

### Automated Test Suites (16/16 PASS — 404/404 Executable Tests PASS, 0 FAIL)
| Suite | Script | Result |
|---|---|---|
| Foundation | `npm run test:foundation` | 74/74 PASS |
| P1 Outbound Transfer | `npm run test:p1` | 65/65 PASS (1 NOT_RUN) |
| P2 Inbound Receiving | `npm run test:p2` | 20/20 PASS (1 NOT_RUN) |
| P3 Location Transfer | `npm run test:p3` | 16/16 PASS |
| P4 EPC Lookup | `npm run test:p4` | 14/14 PASS |
| P5 Stocktake | `npm run test:p5` | 30/30 PASS |
| P7 EPC Disposal | `npm run test:p7` | 25/25 PASS (2 NOT_RUN) |
| P8 EPC Batch | `npm run test:p8` | 29/29 PASS |
| P9 Batch Reopen | `npm run test:p9` | 14/14 PASS |
| P10 Supplier Receiving | `npm run test:p10` | 25/25 PASS (1 NOT_RUN) |
| Phase 07 R2.0/R2.1 | `npm run test:phase07` | 18/18 PASS (1 NOT_RUN) |
| Phase 07 R2.2 | `npm run test:r22` | 9/9 PASS |
| Phase 07 R2.3 | `npm run test:r23` | 9/9 PASS |
| Phase 07 R2.4 | `npm run test:r24` | 8/8 PASS |
| Phase 07 R2.5 | `npm run test:r25` | 18/18 PASS |
| Phase 07 R2.6 | `npm run test:r26` | 30/30 PASS |
| **TOTAL** | **16 Suites** | **404/404 PASS (0 FAIL)** |

### Build & Static Analysis
- `npx tsc --noEmit` (`npm run lint`): **PASS (0 errors)**
- `npm run build` (`vite build`): **PASS**
- `BROWSER_VERIFICATION`: **NOT_RUN**

### Preservation & Exclusion Verification
- `P6` remains `DISABLED_CANCELLED`.
- `NEW_EPC_HISTORY` & `NEW_EPC_JOB_MONITORING` remain `OUT_OF_SCOPE`.
- Notice `1626:14` (zero Radar on P10 `ReceivingRfidScannerScreen.tsx`): **PASS**.
- Zero `<footer>` elements in `src/modules`: **PASS**.
- Excluded scope (`Góp ý #4` Sticky Summary Bar, `Góp ý #6` Quét bổ sung theo SKU, `Góp ý #7` Scan Feedback Standardization): **ABSENT / NOT IMPLEMENTED**.
