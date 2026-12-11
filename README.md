# HMK RFID Mobile App — v2.0.0 (Phase 07 R2.0)

Ứng dụng di động quản lý vòng đời EPC RFID và kho hàng theo tài liệu đặc tả nghiệp vụ hợp nhất FRS và hệ thống thiết kế Figma.

## Phạm vi phân hệ (v2.0.0)

- **Foundation**: Chọn kho (`WH-A`, `WH-B`, `WH-KTT`), Menu chính 9 mục, Tìm kiếm không phân biệt dấu, Submenu, và **Demo Actor Switcher (RBAC & Phạm vi kho)**.
- **P1 (`M3-F1`)**: Chuyển hàng đi (Hybrid RFID & Non-RFID) — Auto-Fix `LOST` & sai kho, trừ/cộng `ACTIVE_RFID` / `ACTIVE_NON_RFID` -> `TEMP_BRANCH` / `TEMP_CENTRAL`.
- **P2 (`M3-F2`)**: Nhận hàng từ phiếu chuyển (Hybrid) — Auto-Fix, cập nhật `ACTIVE_RFID`, `ACTIVE_NON_RFID` hoặc `TEMP_CENTRAL` tại Kho Tổng.
- **P3 (`M2-F1`)**: Chuyển vị trí nội bộ — Auto-Fix `WRONG_LOCATION` / `WRONG_WH` / `LOST`, điều chuyển từ `RECEIVING-BAY-*` vào các ô kệ con.
- **P4 (`M2-F2`)**: Tìm kiếm EPC (Radar) — Read-only trên toàn bộ Product EPC và tag NCC chưa map (từ P10 Chi tiết EPC, không tự tạo EPC).
- **P5 (`M2-F3`)**: Kiểm kê RFID — Snapshot kệ, Auto-Fix `WRONG_LOCATION` & `FOUND_LOST` khi ghi nhận, tạo Audit/Discrepancy/Notification.
- **P7 (`M4-F3`)**: Tạo phiếu xuất hủy EPC — Hủy tác nghiệp (`CANCELLED_OPERATIONAL`), đồng bộ trạng thái tag lô NCC và trừ tồn kho chính xác.
- **P8 (`M4-F5`, `M4-F6`)**: Đối soát lô EPC & Hoàn thành lô (26 frame Figma) — Hủy tag `CREATED` chưa quét thành `CANCELLED_BY_BATCH`.
- **P9 (`M4-F7`)**: Mở lại lô hoàn thành (Gỡ lỗi) — Chỉ `SUPER_ADMIN`, bảo toàn liên kết EPC đã map xuống P10 (`firstReceivingDocumentId`) và chu kỳ `reconciliationRevision`.
- **P10 (`M1-F1`, `M1-F2`, `M1-F4`, `M1-F5`)**: Packing List & Nhập hàng (57 frame Figma V2, Notice `1626:14`) — Kiểm tra 1:1 PL gốc (`FINAL-F02`), liên kết lô/tag sống (`FINAL-F03`), Auto-Fix `LOST` khi `Ghi nhận`, `defaultReceivingLocationId`, `NEW_GOODS` vs `RETURN_RETAGGING`, bảo vệ dữ liệu chưa lưu (`FINAL-F05`), điều hướng sau hoàn thành về Chi tiết PL (`FINAL-F06`).
- **Tạm hủy / Ngoài phạm vi**: `P6` (`DISABLED_CANCELLED`), `NEW_EPC_HISTORY` & `NEW_EPC_JOB_MONITORING` (`OUT_OF_SCOPE`), `M4-F2` & `M4-F4` (Deferred).

## Đóng gói khắc phục Phase 07 R2.0 (`FINAL-F01` .. `FINAL-F06`)

- **`FINAL-F01`**: Toàn bộ thao tác ghi ở P1–P3, P5, P7–P10 và migration `v1.9.0 -> v2.0.0` chạy dưới `requireDurablePersistence: true`; lỗi lưu trữ rollback 100% bộ nhớ, chế độ `storage: null` vẫn hoạt động `MEMORY_ONLY` cho kiểm thử.
- **`FINAL-F02`**: Kiểm tra toàn vẹn 1:1 với Packing List gốc (chặn dòng mồ côi/trùng lặp/lệch SKU/đơn giá/Cha-Con/`DEACTIVATED`/tồn `TEMP_CENTRAL`).
- **`FINAL-F03`**: Khóa chữ ký hoàn thành và kiểm tra `sourceBatchTagId` + `reconciliationRevision` sống khi P10 hoàn thành hoặc sau P9 reopen.
- **`FINAL-F04`**: Truy vết chính xác 57 node P10 V2 (`1710:3429`), 26 node P8 (`429:3044`), node `1829:1167` cho editor Non-RFID, và `data-source-node="FRS_DERIVED_UI"` cho thành phần FRS mở rộng.
- **`FINAL-F05`**: Bảo vệ dữ liệu chưa lưu trên Scanner, Editor, EPC Detail, Nhập số lượng, chuyển P4 Radar và đổi kho mà không xóa nháp đã lưu hoặc hoàn tác Auto-Fix đã ghi nhận.
- **`FINAL-F06`**: Sửa thứ tự React Hook trong `SupplierReceivingEditorScreen`, điều hướng sau hoàn thành về Chi tiết PL cập nhật, bảo toàn `plDetailBackOrigin`, và xóa `scopedReceivingPlId` cũ khi vào từ submenu.

## Trạng thái mô phỏng & Kiểm thử

- **Notification**: Ghi nhận đầy đủ `NotificationIntent` dưới trạng thái `SIMULATED_NOTIFICATION` trong dữ liệu chia sẻ (chưa tích hợp Push/FCM backend).
- **Responsive Browser Verification (`320px / 392px / 440px`)**: `NOT_RUN` (cần mở trình duyệt tương tác ngoài terminal CLI).

## Lệnh kiểm thử & Build

```bash
npm run test:foundation
npm run test:p1
npm run test:p2
npm run test:p3
npm run test:p4
npm run test:p5
npm run test:p7
npm run test:p8
npm run test:p9
npm run test:p10
npm run test:phase07
npm run lint
npm run build
```
