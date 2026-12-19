# Phase 08 — Human-Led UI/UX Refinement #13 Checkpoint
## P3 — Chuyển vị trí (Location Transfer): Flexible Location Scope, Bulk SKU Management, Scan Scope Consistency & Location Transfer List

### 1. Summary of Implemented Refinements (REQ-01 → REQ-07)
- **REQ-01 — Flexible 4-Level Location Hierarchy (`Kho -> Phòng -> Kệ -> Ô`):**
  - Extended P3 destination selection from 3 levels (`Phòng -> Kệ -> Ô`) to 4 cascading levels (`Kho -> Phòng -> Kệ -> Ô`) aligned with P5 Refinement #12 (`StocktakeCreateScreen.tsx`).
  - Removed the redundant hierarchy helper text (`"Chọn từ cấu trúc phân cấp: ..."`).
  - Enabled destination selection and execution at ANY level (`WAREHOUSE` -> `targetPhysicalLocationId = null`, `ROOM` -> `room.id`, `SHELF` -> `shelf.id`, `BIN` -> `bin.id`) using existing canonical `Location` entities with zero synthetic location rows and full `domainValidation.ts` compliance.
  - Upgraded `LocationQrScannerScreen.tsx` to `validateQrCodeForDestinationScope` so QR scanning supports `Kho`, `Phòng`, `Kệ`, and `Ô` and hydrates all 4 dropdowns cleanly.
- **REQ-02 — Destination-Scoped SKU List:**
  - Standardized section wording to `"Danh sách SKU cần chuyển"` across P3 Setup & Result screens.
  - Added canonical `buildP3LocationScopeSnapshot(dataset, activeWarehouseId, scopeId)` returning deduplicated (`epc.id`) operational RFID SKUs & EPCs inside the selected scope without mutating live domain state.
  - Scoped manual Search-to-add SKU strictly to SKUs in the selected location's snapshot while preserving relocation semantics (scanned EPCs from other source locations remain valid to transfer into the destination; EPCs already at the exact destination stay blocked).
- **REQ-03 — Bulk SKU Management inside `Chưa quét` Tab:**
  - Removed the standalone `"Quét cụ thể"` section, standalone `"Tìm và Thêm SKU"` dropdown, and illustrative disabled rows from `LocationTransferSetupScreen.tsx`.
  - Moved Search-to-add & Multi-Select SKU addition into `LocationSkuPickerModal.tsx` launched from `"+ Thêm SKU"` inside the `Chưa quét` tab (mirroring P1 Refinement #08 multi-select checkbox pattern with `Tất cả`/`Đã chọn` tabs, persistent search, scoped `Chọn tất cả`, duplicate prevention, and zero quantity steppers).
  - Added Single SKU Removal, Multi-Select Checkboxes, scoped `Chọn tất cả`, and FAB Bulk SKU Removal (`"Xóa SKU đã chọn ({n})"`) with confirmation when recorded EPCs exist.
  - Removed redundant status pill badges (`"Chưa quét"`, `"Hợp lệ"`, `"Lỗi"`) that merely repeated active tab context.
- **REQ-04 — Result Screen Simplification:**
  - Removed Local Scan (`"Quét"`) action from SKU cards on `LocationTransferResultScreen.tsx` (`allowLocalScan={false}`). Local Scan is launched exclusively from `Chưa quét` on Setup/Editor.
  - Preserved `"Quét bổ sung (Global Scan)"`, 3 tabs, EPC Detail drill-down, Single/Bulk EPC Removal, `"Hoàn thành & Chuyển"`, `"Hủy"`, and `"Về danh sách"`.
- **REQ-05 — Local Scan SKU Scope Consistency:**
  - Added `buildP3LocalScanScenarios` in `locationFixtureProvider.ts`, strictly filtering candidate EPCs to `e.skuId === selectedSkuId` (covering valid and invalid states of THAT SKU, never cross-SKU or unknown EPCs).
  - Wired `LocationRfidScannerScreen.tsx` to `buildP3LocalScanScenarios` in `LOCAL` mode while preserving `buildP3ScanScenarios` for `GLOBAL` mode and keeping `INVALID_SKU_MISMATCH` pipeline protection intact.
- **REQ-06 — Post-Completion Navigation Bug Remediation:**
  - Removed the blank `<main aria-hidden="true" />` early return behind `LocationTransferSuccessDialog` in `LocationTransferResultScreen.tsx`.
  - Updated `LocationTransferSuccessDialog` to Primary Blue CTA `"Về danh sách"` (`bg-[#155DFC]`), navigating cleanly to `P3_ROUTE_PATHS.LIST` (`/locations/transfer`) and resetting working state with zero blank screen and zero spurious navigation guard.
- **REQ-07 — Location Transfer List & Read-Only Movement Detail:**
  - Promoted `LocationTransferListScreen` to canonical P3 entry `/locations/transfer` (`ROUTE_LOCATIONS_TRANSFER`), with `/locations/transfer/create` (`ROUTE_P3_SETUP`) and `/locations/transfer/detail` (`ROUTE_P3_DETAIL`).
  - Updated `resolveModuleReturnDestination('P3')` to `P3_ROUTE_PATHS.LIST`.
  - Enriched `LocationTransferOperationRecord` atomically on completion with sequential `documentCode` (`CVT-xxx`), `destinationScopeLevel`, `actorId`, `actorName`, truthful `sourceLocationSummary` (single location path or `"Nhiều vị trí nguồn"`), and `movedEpcDetails`.
  - Built `LocationTransferListScreen`, `LocationTransferDocumentCard`, `LocationTransferFilterSheet`, and strictly read-only `LocationTransferDetailScreen` on `#F9FAFB` background with zero fake seeded history.

### 2. Superseded Legacy Test Assertions Updated Transparently
- `src/tests/p3LocationTransfer.test.ts` (`P3-T16`): Updated `/locations/transfer` entry assertion from `P3_ROUTE_IDS.SETUP` to `P3_ROUTE_IDS.LIST` and extended P3 route count from `4` to `6` (now includes `SETUP` and `DETAIL`).
- `src/tests/phase08Refinement09Global.test.ts`: Updated `resolveModuleReturnDestination('P3')` assertion from `P3_ROUTE_PATHS.SETUP` to `P3_ROUTE_PATHS.LIST` (still `/locations/transfer`).

### 3. Verification Status
- Automated regression suite: `npm run test:r13` + full 28-suite regression (`test:foundation` through `test:r13`).
- Typecheck & production build: `npm run lint` + `npm run build`.
- `BROWSER_VERIFICATION = NOT_RUN` (no headless browser runtime in this container environment).
