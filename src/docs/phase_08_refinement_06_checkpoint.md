# Phase 08 P1 Outbound Transfer Refinements (#06, #07, #08) Checkpoint

## Scope Completed
- **Refinement #06**:
  - REQ-01: Full-height EPC list container in `TransferEditorScreen.tsx` (`flex-1 flex flex-col min-h-0`, safe bottom FAB clearance inside list container).
  - REQ-02: High-density P1 RFID scanning simulation (`ensureP1BulkDemoFixturesSeeded`, `buildP1RealisticScanScenarios`, 15–30 EPCs/session across 6 diverse scenarios, micro-batch streaming, immediate stop on pause/unmount).
  - REQ-03: Pure raw EPC scanning list (`hideSkuMetadataLine`), direct `Ghi nhận` -> Business Result Screen (legacy pre-record popup removed, supports 100% all-invalid recording, double-submit lock, failure retention + retry), and synchronous ref-backed `getLiveGuardState()` eliminating unexpected `"Hủy quét?"` popups after recording.
  - REQ-04: Responsive 3-row stacked `NGƯỜI CHUYỂN` / `NGƯỜI NHẬN` blocks in `TransferDocumentCard.tsx`.
- **Refinement #07**:
  - BUG-01: Canonical `resolveTransferStatusMeta()` in `transferSelectors.ts` shared across cards/metadata/recovery; outbound completion sets `TransferStatus.IN_TRANSIT` (`Đang đi`) for RFID & Non-RFID; only P2 receiving transitions to `TransferStatus.COMPLETED` (`Hoàn thành`); historical completed docs (`PC-RET-0001`, `PC-RET-0002`) preserved.
  - BUG-02 & BUG-03: Shared `transferPostSaveOrchestrator.ts` cleanly separates `PERSISTENCE_FAILED`, `PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED` (preserving exact persisted ID without re-mutation), and `PERSISTENCE_AND_NAVIGATION_SUCCEEDED`. Explicit `Lưu tạm` keeps persisted Draft Detail open (`Trạng thái: Tạm`, `isDirty: false`); Back-dialog `"Lưu tạm"` exits to list; `Hoàn thành` -> `Xác nhận` opens `TransferReadOnlyDetailScreen` (`Trạng thái: Đang đi`) directly with zero stale guard popups or empty working-session screens.
- **Refinement #08**:
  - REQ-01..REQ-05: Pure `nonRfidBulkSelectionService.ts`, reusable `BulkSkuSelectionCard.tsx`, refactored `SkuPickerScreen.tsx`, and atomic `batchAddNonRfidLines` in `TransferWorkflowContext.tsx` delivering Multi-select Checkboxes, Inline Quantity Editing, `Tất cả (n)` / `Đã chọn (m)` tabs, Scoped Select All (4 visual states), live revalidation, additive existing-SKU merge, and single all-or-nothing batch confirmation.
