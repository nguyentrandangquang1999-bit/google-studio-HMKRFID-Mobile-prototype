# Phase 08 — Human-Led UI/UX Refinement #09 Checkpoint
## Global Return-to-List Action ("Về danh sách") & Valid EPC Single/Bulk Removal

**Scope:** All 9 active modules (`P1, P2, P3, P4, P5, P7, P8, P9, P10`) — Module `P6` remains permanently deactivated.

---

## 1. REQ-01 — Global Return-to-List Action (`"Về danh sách"`)

### 1.1 Shared Architecture
- **Policy Service:** `src/services/navigation/returnToListPolicy.ts`
  - `resolveModuleReturnDestination(moduleId, options)`: Resolves canonical return destinations:
    - `P1` -> `/transfers/outbound` (`P1_ROUTE_PATHS.LIST`)
    - `P2` -> `/transfers/inbound` (`P2_ROUTE_PATHS.LIST`)
    - `P3` -> `/locations/transfer` (`P3_ROUTE_PATHS.SETUP`)
    - `P4` -> `/epc/radar` (`P4_ROUTE_PATHS.SETUP`)
    - `P5` -> `/stocktakes` (`P5_ROUTE_PATHS.LIST`)
    - `P7` -> `/epc-disposals` (`P7_ROUTE_PATHS.LIST`)
    - `P8 / P9` -> `/epc-batches` (`P8_ROUTE_PATHS.LIST`)
    - `P10` -> Origin-aware: `/receiving-documents` (`P10_ROUTE_PATHS.RECEIVING_DOCUMENTS`) or `/packing-lists` (`P10_ROUTE_PATHS.PACKING_LISTS`)
  - `evaluateReturnToListGuard(input)`: Implements Exit Guard Cases A–H:
    - **Case A (Dirty Draft):** `PROMPT_UNSAVED_CHANGES` with Intent B (`"Lưu tạm & Về danh sách"`, `"Ở lại"`, `"Bỏ thay đổi & Về danh sách"`). If save fails, stay on screen with inline error, preserve working edits, and allow retry.
    - **Case B (Clean Persisted Draft, `isDirty === false`):** `PROMPT_CLEAN_DRAFT` (`"Về danh sách?"` — *"Phiếu này đang ở trạng thái Tạm và chưa được hoàn thành. Bạn có thể tiếp tục thao tác sau từ danh sách."*). Never falsely claims unsaved changes.
    - **Case C (Unsaved Working Session without draft save):** `PROMPT_UNSAVED_CHANGES` (`"Rời đi & Về danh sách"` + `"Ở lại"`).
    - **Cases D / E / F (`IN_TRANSIT` / `COMPLETED` / `CANCELLED` / Read-Only):** `DIRECT_NAVIGATE` — zero unnecessary prompts, zero mutation actions.
    - **Case G (Active Scanner with unrecorded EPCs):** `PROMPT_SCANNER_EXIT` (`"Hủy quét?"`).
    - **Case H (P8/P9 Real-Time Confirmed Receipts):** `DIRECT_NAVIGATE` preserving real-time confirmed receipts (never auto-revokes on exit); prompts only when uncommitted scan buffer invalids/failures exist.
- **Shared UI Controls:** `src/components/shared/ReturnToListControls.tsx`
  - `createReturnToListFabAction`: Neutral secondary `List`-icon action positioned at the bottom navigation group of `GlobalFloatingActionMenu`.
  - `ReturnToListGuardDialog`: Unified modal handling Cases A, B, C, and G without triggering duplicate navigation guards in `App.tsx`.

### 1.2 Matrix A — Module & Screen Coverage (REQ-01)
| Module | Screen / View | Route / Component | Action Present | Canonical Destination | Guard Policy |
|---|---|---|---|---|---|
| P1 | Tạo Phiếu Chuyển (Setup) | `TransferCreateSetupScreen.tsx` | YES | `/transfers/outbound` | Direct / Case C |
| P1 | Chỉnh sửa Phiếu Chuyển (DRAFT) | `TransferEditorScreen.tsx` + `TransferActionFooter.tsx` | YES | `/transfers/outbound` | Case A (Intent B) / Case B / Case C |
| P1 | Chi tiết Phiếu Chuyển (IN_TRANSIT / COMPLETED / CANCELLED) | `TransferReadOnlyDetailScreen.tsx` | YES | `/transfers/outbound` | Cases D/E/F Direct (Zero mutations) |
| P1 | Chi tiết EPC (SKU Detail) | `TransferEpcDetailScreen.tsx` | YES | `/transfers/outbound` | Parent-aware (A/B/C or D/E/F) |
| P1 | Quét RFID Chuyển hàng | `TransferScannerScreen.tsx` | YES | `/transfers/outbound` | Case G / Parent Draft |
| P2 | Chi tiết Phiếu Nhận (IN_TRANSIT / DRAFT / COMPLETED / CANCELLED) | `ReceivingDetailScreen.tsx`, `RfidReceivingEditorView.tsx`, `NonRfidReceivingEditorView.tsx`, `ReceivingReadOnlyDetailView.tsx`, `ReceivingActionFooter.tsx` | YES | `/transfers/inbound` | Case A (Intent B) / Case B / Cases E/F |
| P2 | Chi tiết EPC Nhận hàng | `ReceivingEpcDetailScreen.tsx` | YES | `/transfers/inbound` | Parent-aware (A/B/C or E/F) |
| P2 | Quét RFID Nhận hàng | `ReceivingScannerScreen.tsx` | YES | `/transfers/inbound` | Case G / Parent Draft |
| P3 | Kết quả Chuyển vị trí | `LocationTransferResultScreen.tsx` | YES | `/locations/transfer` | Case C (uncompleted session) / Direct |
| P3 | Chi tiết EPC Chuyển vị trí | `LocationEpcDetailScreen.tsx` | YES | `/locations/transfer` | Case C / Direct |
| P3 | Quét RFID Chuyển vị trí | `LocationRfidScannerScreen.tsx` | YES | `/locations/transfer` | Case G / Case C |
| P4 | Radar Dò tìm EPC | `RadarSearchingScreen.tsx` | YES | `/epc/radar` | Direct (cleanly stops Radar & audio) |
| P5 | Tạo Phiếu Kiểm kê | `StocktakeCreateScreen.tsx` | YES | `/stocktakes` | Case C (unsaved form) / Direct |
| P5 | Chi tiết Phiếu Kiểm kê (DRAFT / CANCELLED) | `StocktakeDetailScreen.tsx` | YES | `/stocktakes` | Case B (DRAFT) / Case F (CANCELLED) |
| P5 | Kết quả Phân tích Kiểm kê | `StocktakeResultScreen.tsx` | YES | `/stocktakes` | Case C (unconfirmed analysis discard) |
| P5 | Chi tiết EPC Kiểm kê (Invalid & Comparison) | `StocktakeEpcDetailScreen.tsx` | YES | `/stocktakes` | Origin-aware (Case C / Case B / Case E/F) |
| P5 | Tóm tắt Kiểm kê (COMPLETED) | `StocktakeSummaryScreen.tsx` | YES | `/stocktakes` | Case E Direct (Zero mutations) |
| P5 | Quét RFID Kiểm kê | `StocktakeRfidScannerScreen.tsx` | YES | `/stocktakes` | Case G / Case B |
| P5 | Quét QR Kiểm kê | `StocktakeQrScannerScreen.tsx` | YES | `/stocktakes` | Case G / Case B |
| P7 | Tạo Phiếu Hủy EPC | `DisposalCreateScreen.tsx` | YES | `/epc-disposals` | Case C (custom reason) / Direct |
| P7 | Chi tiết Phiếu Hủy (DRAFT / COMPLETED / CANCELLED) | `DisposalDocumentDetailScreen.tsx` | YES | `/epc-disposals` | Case A/B (DRAFT) / Case E/F (Read-Only) |
| P7 | Chi tiết EPC Hủy | `DisposalEpcDetailScreen.tsx` | YES | `/epc-disposals` | Parent-aware (A/B or E/F) |
| P7 | Quét EPC Hủy | `DisposalScannerScreen.tsx` | YES | `/epc-disposals` | Case G / Parent Draft |
| P8/P9 | Chi tiết Lô EPC (Active / Reopened) | `EpcBatchDetailScreen.tsx` | YES | `/epc-batches` | Case H Direct (preserves confirmed receipts) |
| P8/P9 | Chi tiết Lô EPC (COMPLETED Read-Only) | `EpcBatchCompletedScreen.tsx` | YES | `/epc-batches` | Case E Direct (Zero mutations) |
| P8/P9 | Quét RFID Đối soát Lô | `EpcBatchRfidScannerScreen.tsx` | YES | `/epc-batches` | Case H / Case G (prompts only on uncommitted buffer invalids) |
| P8/P9 | Quét QR Đối soát Lô | `EpcBatchQrScannerScreen.tsx` | YES | `/epc-batches` | Case H / Case G (prompts only on uncommitted buffer invalids) |
| P10 | Chọn Packing List | `PackingListSelectionScreen.tsx` | YES | Origin-aware (`/receiving-documents` or `/packing-lists`) | Direct |
| P10 | Chi tiết Packing List | `PackingListDetailScreen.tsx` | YES | Origin-aware (`/packing-lists` or `/receiving-documents`) | Direct |
| P10 | Chi tiết / Chỉnh sửa Phiếu Nhập (DRAFT / COMPLETED / CANCELLED) | `SupplierReceivingEditorScreen.tsx` | YES | Origin-aware (`/receiving-documents` or `/packing-lists`) | Case A (Intent B) / Case B / Case C / Cases E/F |
| P10 | Chi tiết EPC Phiếu Nhập | `ReceivingEpcDetailScreen.tsx` | YES | Origin-aware | Parent-aware (A/B/C or E/F) |
| P10 | Nhập Số lượng Hàng thường | `ReceivingQuantityScreen.tsx` | YES | Origin-aware | Parent-aware + pending input check (A/B/C or E/F) |
| P10 | Quét RFID Nhập hàng | `ReceivingRfidScannerScreen.tsx` | YES | Origin-aware | Case G / Parent Draft |

---

## 2. REQ-02 — Global Valid EPC Single & Bulk Removal + Clean Remove & Rescan Semantics

### 2.1 Invariants Enforced Globally
1. **Both Single & Bulk Removal** available on every editable Valid EPC Result List across `P1, P2, P3, P5, P7, P8/P9, P10`:
   - Single-row `Trash2` / `Hủy gán` button per row (keyed strictly by canonical EPC ID, never positional array index).
   - Search-scoped `EpcSelectionCheckbox`, 3-state `EpcBulkSelectionBar`, FAB `Xóa đã chọn (n)` + confirmation dialog.
2. **Zero EPC Master Deletion:** Removing a valid EPC only detaches/revokes it from the active working document/session. Master EPC records, audit history, and historical documents remain intact.
3. **Clean Remove & Rescan Semantics:**
   - Removed valid EPCs no longer falsely trigger `"Trùng EPC"` on deliberate rescan.
   - Re-scanning revalidates against live domain state (e.g., rejects if mutated to ineligible/disposed/moved elsewhere in the meantime).
   - True duplicates (EPC still retained in the active working document/session) remain detected and blocked.
4. **Draft Recovery Sync:** Reactive recovery checkpoints immediately reflect removals so removed valid EPCs never resurrect on reopen/reload.
5. **Read-Only / Locked Row Immutability:** `IN_TRANSIT`, `COMPLETED`, `CANCELLED`, and P8/P9 previous-cycle/downstream-consumed locked rows render zero checkboxes, zero single delete buttons, and zero bulk delete controls.

### 2.2 Matrix B — Editable Valid EPC Result Lists Coverage (REQ-02)
| Module | Screen / Service | Single Removal | Bulk Removal | Clean Rescan | Read-Only / Lock Protection |
|---|---|---|---|---|---|
| P1 | `TransferEpcDetailScreen.tsx` / `transferDraftService.ts` | YES (`Trash2` + confirm) | YES (`Checkbox` + `Xóa đã chọn`) | YES | `IN_TRANSIT` / `COMPLETED` / `CANCELLED` immutable |
| P2 | `ReceivingEpcDetailScreen.tsx` / `receivingDraftService.ts` | YES (`Trash2` + confirm) | YES (`Checkbox` + `Xóa đã chọn`) | YES | `COMPLETED` / `CANCELLED` immutable |
| P3 | `LocationEpcDetailScreen.tsx` / `locationTransferValidation.ts` (`removeValidEpcsFromP3Operation`) | YES (`Trash2` + confirm) | YES (`Checkbox` + `Xóa đã chọn`) | YES | Completed read-only immutable |
| P4 | `RadarSearchingScreen.tsx` | N/A (Signal Radar, no EPC result list) | N/A | N/A | N/A |
| P5 | `StocktakeEpcDetailScreen.tsx` / `stocktakeReconciliationService.ts` (`removeValidEpcsFromWorkingAnalysis`, `removeValidEpcsFromStocktakeLocation`) | YES (`Trash2` + confirm on editable `SCANNED_VALID` / `EXTRA`) | YES (`Checkbox` + `Xóa đã chọn`) | YES | Expected snapshot immutable; `COMPLETED` / `CANCELLED` immutable |
| P7 | `DisposalEpcDetailScreen.tsx` / `disposalDraftService.ts` (`removeEpcFromDisposalDraft`, `removeEpcsFromDisposalDraft`) | YES (`Trash2` + confirm) | YES (`Checkbox` + `Xóa đã chọn`) | YES | `COMPLETED` / `CANCELLED` immutable |
| P8/P9 | `EpcBatchDetailScreen.tsx` + `EpcBatchTagCard.tsx` / `epcBatchService.ts` (`revokeBatchConfirmedTags`) | YES (`Trash2` + confirm on non-locked current-cycle `VALID_RECORDED`) | YES (`Checkbox` + `Xóa đã chọn`) | YES | Previous-cycle & downstream-consumed locked rows + `COMPLETED` immutable |
| P10 | `ReceivingEpcDetailScreen.tsx` / `supplierReceivingDraftService.ts` (`unassignAcceptedEpcFromWorkingReceipt`, `unassignAcceptedEpcsFromWorkingReceipt`) | YES (`Hủy gán`) | YES (`Checkbox` + `Xóa đã chọn`) | YES | `COMPLETED` / `CANCELLED` immutable |
