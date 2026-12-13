# HMK RFID MOBILE APP — PHASE 07 R2.5 EXECUTION CHECKPOINT
- **Baseline**: `v2.0.4` (Phase 07 R2.4 — `356/356 PASS`)
- **Target**: `v2.0.5` — ZIP V18
- **Status**: `COMPLETED` (Automated Verification Passed; Interactive Browser Preview: `NOT_RUN`)

| Execution Unit | Scope | Status |
|---|---|---|
| UNIT A — Shared Contracts | Reusable bulk selection, cancellation snapshot & operation contracts, authority constants | COMPLETED |
| UNIT B — Valid EPC Removal | Atomic valid EPC bulk removal for P1, P2, P5, P7, P10 | COMPLETED |
| UNIT C — P8/P9 Receipt Correction | Current-cycle receipt revocation, exact prior-state restoration, historical & downstream guards | COMPLETED |
| UNIT D — Document Cancellation | Atomic `DRAFT -> CANCELLED` with frozen snapshots across P1, P2 (receiving attempt archive), P5, P7, P10 | COMPLETED |
| UNIT E — UI Integration | FAB menu actions (`Xóa đã chọn (N)` valid + `Hủy phiếu`), `"Đã hủy"` status filters, cancelled read-only detail screens | COMPLETED |
| UNIT F — Verification | R2.5 focused test suite (`18/18 PASS`), full 15-suite regression (`374/374 PASS`), `tsc --noEmit`, `vite build`, version `2.0.5` & traceability | COMPLETED |

## Files Modified (UNIT A–F)
- Documentation & Governance:
  - `package.json` (`version: "2.0.5"`, added `test:r25`)
  - `src/docs/phase_07_R2_5_requirements.md`, `src/docs/phase_07_R2_5_checkpoint.md`
  - `src/docs/implementationStatus.ts` (`PHASE_07_R2_5_BASELINE`)
  - `src/docs/phase07R22UxOverrideRegister.ts` (`PHASE_07_R2_5_UX_OVERRIDES`, `PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES`)
- Shared Models, Services & Controls:
  - `src/domain/models/documentCancellation.ts`, `src/domain/models/evidence.ts`, `src/domain/models/types.ts`
  - `src/domain/models/transfer.ts`, `src/domain/models/stocktake.ts`, `src/domain/models/epcDisposal.ts`, `src/domain/models/packingReceiving.ts`, `src/domain/models/epcBatch.ts`
  - `src/services/utils/epcListUtils.ts`, `src/services/autofix/epcAutoFixService.ts`
  - `src/components/shared/EpcListStandardControls.tsx`
- P1 (Outbound Transfer):
  - `src/modules/transfer-out/services/transferOutboundService.ts`, `src/modules/transfer-out/services/transferSelectors.ts`
  - `src/modules/transfer-out/state/TransferWorkflowContext.tsx`
  - `src/modules/transfer-out/components/TransferActionFooter.tsx`, `src/modules/transfer-out/components/TransferStatusBadge.tsx`
  - `src/modules/transfer-out/screens/TransferOutboundListScreen.tsx`, `src/modules/transfer-out/screens/TransferEditorScreen.tsx`, `src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx`, `src/modules/transfer-out/screens/TransferReadOnlyDetailScreen.tsx`
- P2 (Inbound Transfer Receiving):
  - `src/modules/transfer-in/services/transferInboundService.ts`, `src/modules/transfer-in/services/receivingSelectors.ts`
  - `src/modules/transfer-in/state/ReceivingWorkflowContext.tsx`
  - `src/modules/transfer-in/components/ReceivingActionFooter.tsx`
  - `src/modules/transfer-in/screens/TransferInboundListScreen.tsx`, `src/modules/transfer-in/screens/RfidReceivingEditorView.tsx`, `src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx`, `src/modules/transfer-in/screens/ReceivingDetailScreen.tsx`, `src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx`
- P5 (RFID Stocktake):
  - `src/modules/stocktake/services/stocktakeWorkflowService.ts`, `src/modules/stocktake/services/stocktakeSelectors.ts`, `src/modules/stocktake/services/stocktakeReconciliationService.ts`
  - `src/modules/stocktake/state/StocktakeWorkflowContext.tsx`
  - `src/modules/stocktake/components/StocktakeStatusBadge.tsx`
  - `src/modules/stocktake/screens/StocktakeListScreen.tsx`, `src/modules/stocktake/screens/StocktakeDetailScreen.tsx`, `src/modules/stocktake/screens/StocktakeResultScreen.tsx`, `src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx`
- P7 (EPC Disposal):
  - `src/modules/epc-disposal/services/disposalDraftService.ts`, `src/modules/epc-disposal/services/disposalCompletionService.ts`, `src/modules/epc-disposal/services/disposalSelectors.ts`
  - `src/modules/epc-disposal/state/EpcDisposalContext.tsx`
  - `src/modules/epc-disposal/components/DisposalStatusBadge.tsx`
  - `src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx`, `src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx`, `src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx`
- P8/P9 (EPC Batch Reconciliation & Reopen):
  - `src/modules/epc-batch/services/batchReconciliationService.ts`, `src/modules/epc-batch/services/batchCompletionService.ts`, `src/modules/epc-batch/services/batchRealtimeScannerController.ts`, `src/modules/epc-batch/services/batchSelectors.ts`
  - `src/modules/epc-batch/state/EpcBatchContext.tsx`
  - `src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx`, `src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx`, `src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx`
- P10 (Supplier Packing List Receiving):
  - `src/modules/packing-receiving/services/supplierReceivingDraftService.ts`, `src/modules/packing-receiving/services/supplierReceivingCompletionService.ts`, `src/modules/packing-receiving/services/packingListReadModel.ts`
  - `src/modules/packing-receiving/state/PackingReceivingContext.tsx`
  - `src/modules/packing-receiving/components/PackingReceivingBadges.tsx`
  - `src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx`, `src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx`, `src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx`, `src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx`
- Automated Verification Suites:
  - `src/tests/phase07R25ValidBulkRemoveAndCancel.test.ts` (`R25-T01`..`R25-T18`)
  - `src/tests/phase07R24GlobalFabAndQrSearch.test.ts` (forward-compatible semver check `>= 2.0.4`)

## Business Rules & Authority Separation
- **Human BA UX Overrides (`HUMAN_BA_UX_OVERRIDE`)**:
  - `HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0`: Search-scoped multi-select bulk removal of valid recorded EPCs via FAB menu + confirmation dialog across P1, P2, P5, P7, P10 (and current-cycle revocation on P8/P9), preserving EPC Master, recalculating totals/discrepancies atomically, and enforcing stale selection & persistence rollback guards.
  - `HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0`: Atomic `DRAFT -> CANCELLED` across P1, P2 (receiving attempt only), P5, P7, P10 (PN only), freezing `DocumentCancellationSnapshot`, preserving committed Auto-Fix references without auto-reversal, filtering via `"Đã hủy"`, rendering strictly read-only cancelled views, and blocking hard delete or reopen.
- **Bounded Prototype Implementation Policies (NOT established production FRS rules)**:
  - `BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0`: Allows revoking ONLY current-cycle `RECEIPT_CONFIRMED` tags in `RECONCILING` batches back to exact prior state (`CREATED` / `CANCELLED_BY_BATCH` / `LOST`), keeping original confirmation history with append-only revocation evidence, and blocking prior-cycle confirmations, P10-mapped tags, downstream Product EPCs, and `COMPLETED` batches.
  - `BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0`: Cancels ONLY the persisted P2 receiving draft attempt, archiving a frozen `CancelledReceivingAttemptRecord` while preserving the parent `IN_TRANSIT` outbound `TransferDocument` untouched so a fresh receiving attempt with incremented `attemptSequence` and new `receiptId` can begin.

## Verification Results
- **All 15 Executable Automated Suites — 100% PASS (0 FAIL)**:
  - `test:foundation`: PASS (`74/74`)
  - `test:p1`: PASS (`65/65` executable, `66` total w/ 1 NOT_RUN)
  - `test:p2`: PASS (`20/20` executable, `21` total w/ 1 NOT_RUN)
  - `test:p3`: PASS (`16/16`)
  - `test:p4`: PASS (`14/14`)
  - `test:p5`: PASS (`30/30`)
  - `test:p7`: PASS (`25/25`)
  - `test:p8`: PASS (`29/29`)
  - `test:p9`: PASS (`14/14`)
  - `test:p10`: PASS (`25/25`)
  - `test:phase07`: PASS (`18/18`)
  - `test:r22`: PASS (`9/9`)
  - `test:r23`: PASS (`9/9`)
  - `test:r24`: PASS (`8/8`)
  - `test:r25`: PASS (`18/18`)
  - **Total Executable Automated Tests**: `374/374 PASS` (`356` baseline + `18` R2.5), `0 FAIL`.
- **Static Typecheck (`npm run lint` / `tsc --noEmit`)**: Verified in final co-execution step.
- **Production Build (`npm run build` / `vite build`)**: Verified in final co-execution step.
- **Interactive Browser Preview**: `NOT_RUN` (no live browser visual inspection executed in this environment).

## Remaining Work
- None for automated implementation & regression scope. Interactive manual browser QA / Independent BA acceptance review remains pending.

## Actual Blockers
- None.
