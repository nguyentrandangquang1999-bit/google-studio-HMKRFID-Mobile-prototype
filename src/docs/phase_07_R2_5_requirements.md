# HMK RFID MOBILE APP — PHASE 07 R2.5 REQUIREMENTS
- **Baseline**: `v2.0.4` — Phase 07 R2.4 (Reported Baseline Regression: `356/356 PASS`)
- **Target**: `v2.0.5` — ZIP V18
- **Source Authorities**:
  - `HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0` (`HUMAN_BA_UX_OVERRIDE`)
  - `HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0` (`HUMAN_BA_UX_OVERRIDE`)
  - Bounded Prototype Implementation Policies:
    - P8/P9 current-cycle real-time receipt revocation (`BOUNDED_PROTOTYPE_POLICY`)
    - P2 receiving-attempt archival safeguard (`BOUNDED_PROTOTYPE_POLICY`)

---

## 1. Durable Execution Checkpoint
- Maintain `src/docs/phase_07_R2_5_requirements.md` and `src/docs/phase_07_R2_5_checkpoint.md`.
- Update checkpoint after each meaningful implementation unit (`UNIT A`..`UNIT F`).

## 2. Preservation Contract
- Preserve `v2.0.4` and all R2.0–R2.4 implementations:
  - FRS-aligned Business Rules, Four Inventory Types, Canonical EPC Identity, Strict Durable Persistence, Auto-fix, Re-tagging Allocation Integrity, P8 Real-time Receipt Confirmation, P9 Reopening Permissions, P5 Immutable Stocktake Snapshot, P5 Expected/Actual/Missing/Excess tabs, Global EPC Search, QR Search and Copy, Sequence Number, Invalid EPC Bulk Delete, Global Floating Action Menu, Direct Global Scan and Location Scan buttons.
- Do not rebuild application, do not reset `localStorage`, do not redesign unrelated screens.
- `P6` remains permanently `DISABLED_CANCELLED`; `OUT_OF_SCOPE` modules remain `OUT_OF_SCOPE`.

## 3. Requirement A — Bulk Remove Valid EPC
- Scope: Editable valid EPC lists in **P1** (Chuyển hàng), **P2** (Nhận hàng từ Phiếu Chuyển), **P5** (Kiểm kê), **P7** (Xuất hủy), **P8/P9** (Đối soát lô EPC), **P10** (Nhập hàng từ Packing List).
- Controls: Individual Checkbox, `Chọn tất cả`, Indeterminate state, Selected EPC Count, Search Bar, QR Search, Copy Icon, Sequence Number.
- Place `"Xóa đã chọn (N)"` inside existing `GlobalFloatingActionMenu` at bottom-right; keep existing inline actions.
- `Chọn tất cả` selects ONLY eligible visible results within current Search scope.
- Clear selection on Search Query, Tab, SKU, Location, or Document scope change.
- Use stable result identities (not row indexes).
- Require confirmation before removing EPCs; remove only selected eligible EPCs.
- Never delete EPC Master, source document membership, or historical evidence.
- Recalculate all affected counters, SKU grouping, quantity, discrepancy, receipt value, and completion eligibility.
- Completed, submitted, and cancelled documents remain strictly read-only.

## 4. Module-Specific Valid EPC Removal
- **P1**: Remove selected EPCs from outbound payload; only remaining EPCs become `IN_TRANSIT` on completion; no inventory deduction during removal; remove empty dynamically scanned SKU group when all its EPCs are removed; never fabricate expected quantities.
- **P2**: Keep original outbound Expected EPC List; remove selected EPCs from accepted receiving results (e.g., Expected 20, Accepted 20, Remove 5 -> Expected 20, Accepted 15, Chưa nhận 5); never Mark `LOST` immediately; preserve shortage confirmation and current-state conflict revalidation at final completion.
- **P5**: Preserve Immutable Expected Snapshot; identity-based comparison (removing expected EPC creates shortage; removing excess EPC reduces excess without false shortage); removing all actual EPCs preserves expected SKU and Snapshot; distinguish unscanned from confirmed zero; editing a previously confirmed location invalidates/refreshes its confirmation under existing business authority; preserve explicit empty-scan confirmation; never Mark `LOST` during removal.
- **P7**: Remove selected EPCs from disposal payload; only remaining EPCs are operationally cancelled at final completion; no lifecycle/accounting mutation during removal.
- **P10**: Remove pending accepted EPC mappings using existing `Hủy gán` semantics; recalculate `SL Phiên này`; do not modify PL cumulative received quantity; do not mutate inventory or consume/restore Re-tagging allocation before completion.
- **Common Rule**: Fewer accepted EPCs is not automatically an invalid SKU; preserve invalid observations & classification; preserve committed Auto-fix operations (never auto-reverse).

## 5. P8/P9 — Real-Time Receipt Correction
- Allow correction ONLY when:
  - Batch is `RECONCILING`.
  - Actor has appropriate permission.
  - Warehouse and canonical membership match.
  - EPC was confirmed in current cycle.
  - Exact previous receipt state is known (`CREATED`, `CANCELLED_BY_BATCH`, `LOST`).
  - EPC has NOT been mapped or consumed by downstream operations (e.g., P10).
- Restore exact prior receipt state (`CREATED -> RECEIPT_CONFIRMED -> CREATED`, `CANCELLED_BY_BATCH -> RECEIPT_CONFIRMED -> CANCELLED_BY_BATCH`, `LOST -> RECEIPT_CONFIRMED -> LOST`). Never blindly restore all to `CREATED`.
- Append revocation/correction evidence; preserve original confirmation history; recalculate actual Confirmed Count.
- Pending captures may be removed without durable receipt-state correction.
- Block removal of: confirmations from previous completed cycles, EPCs mapped via P10, EPCs consumed downstream, EPCs in completed batches. Display clear locked reasons.
- One atomic correction transaction for the entire selected EPC set; reject stale reviewed selections; zero partial removal.
- Recorded as bounded prototype policy (`BOUNDED_PROTOTYPE_POLICY`), not an established production FRS reversal rule.

## 6. Requirement B — Cancel Draft Document
- Scope: **P1** (Phiếu Chuyển hàng), **P2** (Phiếu Nhận chuyển), **P5** (Phiếu Kiểm kê), **P7** (Phiếu Xuất hủy EPC), **P10** (Phiếu Nhập hàng).
- Allowed transition: `DRAFT -> CANCELLED` (`Tạm -> Đã hủy`), persisted Draft documents only.
- Reject cancellation of `COMPLETED`, `IN_TRANSIT` outbound transfers, `SUBMITTED_FOR_APPROVAL`, `APPROVED`, or already `CANCELLED` documents.
- Do not implement document reopening.
- Action `"Hủy phiếu"` inside `GlobalFloatingActionMenu` with destructive red styling, requiring confirmation; no mandatory reason unless existing authority requires it.
- No Hard Delete; never remove document records.

## 7. Cancellation Snapshot
- Atomically freeze on cancellation:
  - Document metadata & source document references.
  - Expected quantities and EPC lists.
  - Accepted and invalid observations.
  - Entered Non-RFID quantities.
  - Discrepancy evidence.
  - Preserved committed Auto-fix references.
  - `cancelledAt`, `cancelledBy`, `cancellationOperationId`, `status = CANCELLED`.
- Snapshot represents current recorded working document at confirmation time (unrecorded raw scanner captures are not treated as accepted results).
- Never describe pending quantities as successfully transferred/received.
- Preserve snapshot permanently for read-only historical display (never reconstruct from mutable current inventory/SKU data).

## 8. Module-Specific Cancellation
- **P1**: Cancel Draft without dispatching stock; no `IN_TRANSIT` transition; no P2 handoff.
- **P2**: Cancel receiving attempt ONLY; NEVER cancel the original outbound transfer already `IN_TRANSIT`; archive cancelled receiving attempt (`BOUNDED_PROTOTYPE_POLICY`) with its frozen scanned EPC snapshot; allow a new receiving attempt with a new stable identity; never create two completed receipts for one outbound transfer; no destination credit; no automatic `LOST`.
- **P5**: Preserve official Snapshot and observations; no final missing-EPC transition; no approval handoff; no new inventory adjustment.
- **P7**: Cancel disposal document only; do not operationally cancel EPCs; no accounting write-off.
- **P10**: Cancel PN only (never source PL); do not increase PL received quantities, create product EPCs, credit Active Inventory, deduct `TEMP_CENTRAL`, or consume Re-tagging allocation; release only actual draft reservations if used.
- **Common Rule**: Committed Auto-fix operations remain valid and historically traceable; never auto-reverse committed transactions.

## 9. Cancelled Document UI
- Add `"Đã hủy"` to applicable document Status Tabs/Filters (`Tất cả` includes cancelled; `Tạm` excludes cancelled).
- P2 cancelled receiving attempts must not hide the original pending `IN_TRANSIT` outbound transfer.
- P10 cancelled PN remains accessible through `Xem DS Nhập` of source PL.
- Cancelled Detail displays: Original metadata, Status `Đã hủy`, `Ngày hủy`, `Người hủy`, frozen cancellation data, historical EPC/SKU details.
- Allow read-only: Search, QR Search, Copy, Sequence Number, Result tabs, SKU detail, Back navigation.
- Block: Global Scan, Local Scan, Map EPC, `Hủy gán`, Bulk Remove, Bulk Delete, Trash, `Lưu tạm`, `Hoàn thành`, `Gửi duyệt`, `Hủy phiếu` again.
- After successful cancellation: show success toast, update counters, navigate to same cancelled read-only detail.
- Direct routes and stale editor state must never bypass cancellation restrictions.

## 10. Transaction Integrity & Verification
- Strict durable persistence, actor/warehouse/status/payload validation, atomic commits, full rollback on persistence failure, stale confirmation rejection, stable operation IDs & idempotency.
- Execution Units: UNIT A (Shared Contracts) -> UNIT B (Valid EPC Removal P1/P2/P5/P7/P10) -> UNIT C (P8/P9 Receipt Correction) -> UNIT D (Document Cancellation P1/P2/P5/P7/P10) -> UNIT E (UI Integration) -> UNIT F (Verification & v2.0.5 ZIP V18).
