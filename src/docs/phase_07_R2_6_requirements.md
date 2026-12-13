# HMK RFID MOBILE APP
# PHASE 07 R2.6 — FINAL UX POLISH & CANCELLATION INTEGRITY

BASELINE: v2.0.5 — Latest ZIP V14
TARGET: v2.0.6
APPROACH: TARGETED BUSINESS REMEDIATION & UX ENHANCEMENT

==================================================
I. OBJECTIVE & AUTHORIZED SCOPE
==================================================

Bạn đang đóng vai trò:

- Senior Business Application Developer.
- Senior Mobile UI/UX Designer.
- RFID Inventory Domain Specialist.
- Functional QC Engineer.

Tiếp tục trực tiếp trên HMK RFID Mobile App hiện tại.

Independent BA đã review ZIP V14 và xác nhận:

Actual application version: v2.0.5.
Executable regression: 374/374 PASS.
Module implementation: 9/9.

Các implementation từ R2.0 đến R2.5 đã được
kiểm tra ở mức business logic và source inspection.

Tuy nhiên, Independent BA phát hiện bốn finding
cần xử lý trước khi Final Functional Acceptance.

Human BA đã phê duyệt toàn bộ:

R26-F01:
Cancellation Snapshot phải lưu dữ liệu mới nhất.

R26-F02:
Đóng băng toàn bộ dữ liệu chi tiết PN đã hủy.

R26-F03:
Hoàn thiện Historical P2 Cancelled Detail.

R26-F04:
Bổ sung Lưu tạm và Hủy phiếu cho P2 Non-RFID.

Đồng thời, Human BA chỉ phê duyệt hai cải tiến
UX/UI bổ sung:

GÓP Ý #5:
Global Sort & Filter EPC/SKU.

GÓP Ý #8:
Draft Recovery & Save Indicator.

Không triển khai các đề xuất chưa được phê duyệt:

Góp ý #4 — Sticky Summary Bar.
Góp ý #6 — Quét bổ sung theo SKU.
Góp ý #7 — Scan Feedback Standardization.

Không tự mở rộng thêm feature scope.

Đây là final targeted refinement trước khi
Independent BA thực hiện Final Closure Review
và Interactive Browser QC.

Không rebuild application.
Không redesign toàn bộ application.
Không reset localStorage.
Không thay đổi Inventory Architecture.

==================================================
II. DURABLE EXECUTION REQUIREMENTS
==================================================

Google AI Studio từng bị Stale Execution
trong Phase 07 R2.5.

Do đó, lần này bắt buộc sử dụng
Durable Execution Architecture.

Trước khi thực hiện implementation, tạo:

src/docs/phase_07_R2_6_requirements.md

src/docs/phase_07_R2_6_checkpoint.md

File requirements:

Lưu toàn bộ nội dung đặc tả của prompt này.

Không chỉ lưu summary.

File checkpoint:

Theo dõi từng Execution Unit với:

- Unit ID.
- Requirement IDs.
- Status: PENDING / IN_PROGRESS / COMPLETED.
- Files modified.
- Actual implementation progress.
- Business Rules implemented.
- Verification evidence.
- Remaining work.
- Actual blockers.
- Next execution step.

Update checkpoint sau mỗi meaningful step
và mỗi Execution Unit.

Khi bị interruption:

Reconcile checkpoint với actual source code.

Không mặc định một task đã hoàn thành chỉ vì
checkpoint ghi COMPLETED.

Không lặp lại các thay đổi đã được xác minh.

Resume từ first incomplete step.

Không dừng execution sau khi tạo hai file Markdown.

Không chỉ lập Implementation Plan.

Proceed immediately with actual implementation.

==================================================
III. BASELINE & PRESERVATION CONTRACT
==================================================

Preserve toàn bộ:

Foundation.
P1–P5.
P7–P10.

R2.0 — FRS Alignment.

R2.1 — Targeted Business Closure.

R2.2 — Global EPC List UX Standardization.

R2.3 — P5 Stocktake UX Enhancement.

R2.4 — Floating Action Menu & QR Search.

R2.5 — Bulk Valid EPC Removal
       & Draft Document Cancellation.

Mandatory preservation:

- Product Parent/Child model.
- Four Inventory Types.
- Canonical EPC Identity.
- Default Receiving Location.
- Strict Durable Persistence.
- Shared Auto-fix.
- P2 shortage handling.
- P5 Immutable Snapshot.
- P7 operational cancellation.
- P8 real-time receipt confirmation.
- P9 reopening permissions.
- P10 live mapping revalidation.
- RFID over-receipt.
- Return Re-tagging Allocation Integrity.
- Completed Document Immutability.
- Cancellation Snapshot.
- Existing actor permissions.

Preserve global UX standards:

- Floating Action Menu.
- Search Bar.
- QR-assisted Search.
- Copy EPC.
- Sequence Number.
- Checkbox.
- Chọn tất cả.
- Bulk Delete Invalid EPC.
- Bulk Remove Valid EPC.

Preserve canonical EPC Result Tabs:

Chưa quét.
Hợp lệ.
Không hợp lệ.

Preserve P5 detail tabs:

Dự kiến.
Thực tế.
Thiếu.
Dư.

Giữ trực tiếp các action:

Global Scan.
Quét Vị trí đích.
Live scanner controls.
Existing inline actions.

P6 remains DISABLED_CANCELLED.

EPC History and EPC Job Monitoring
remain OUT_OF_SCOPE.

Không làm mất các cải tiến đã hoàn thành
chỉ vì refactor shared components.

==================================================
IV. R26-F01 — CANCELLATION SNAPSHOT INTEGRITY
==================================================

Severity: HIGH.

Affected modules:

P1 — Chuyển hàng.
P2 — Nhận hàng từ Phiếu Chuyển.
P10 — Nhập hàng từ Packing List.

Audit equivalent cancellation paths
trong P5 và P7 để đảm bảo consistency.

----------------------------------------
A. CURRENT BUSINESS PROBLEM
----------------------------------------

Ví dụ:

Người dùng đã lưu Phiếu Chuyển Tạm
với 50 EPC hợp lệ.

Sau đó:

Mở lại phiếu.
Xóa 10 EPC.
Working document hiện còn 40 EPC.
Nhấn Hủy phiếu.

Actual behavior identified by source inspection:

Cancellation service sử dụng persisted document
đang chứa 50 EPC.

Cancellation Snapshot lưu 50 EPC,
không phải 40 EPC người dùng đang nhìn thấy.

Expected:

Cancellation Snapshot phải lưu đúng 40 EPC.

Không yêu cầu user phải nhấn Lưu tạm
thêm một lần trước khi Hủy phiếu.

----------------------------------------
B. REQUIRED CANCELLATION PAYLOAD
----------------------------------------

Tại thời điểm mở Cancellation Confirmation,
capture exact current recorded working data.

Bao gồm khi applicable:

- Document identity.
- Source document references.
- Document metadata.
- Selected warehouse.
- Accepted EPC results.
- Invalid EPC observations.
- Current SKU lines.
- Current Non-RFID quantities.
- Pending RFID mappings.
- Expected quantities.
- Discrepancy information.
- Current disposal reason.
- Committed Auto-fix references.
- Current receipt value.
- Current document revision.

Phải phân biệt:

Persisted Draft.

Current Recorded Working Data.

Unrecorded Raw Scanner Captures.

Current Recorded Working Data là authority
cho Cancellation Snapshot của editor hiện tại,
sau khi được revalidate.

Không đưa raw scanner captures chưa Ghi nhận
vào accepted EPC results.

----------------------------------------
C. ATOMIC CANCELLATION
----------------------------------------

Khi người dùng Xác nhận hủy:

1. Resolve authoritative persisted document.

2. Validate document vẫn ở trạng thái DRAFT.

3. Validate actor và warehouse permission.

4. Validate document identity và source references.

5. Validate current recorded working payload.

6. Detect concurrent document changes.

7. Freeze exact reviewed cancellation snapshot.

8. Transition DRAFT -> CANCELLED.

9. Persist toàn bộ trong một durable transaction.

Không thực hiện hai business transactions:

Save Draft trước.
Cancel Document sau.

Nếu cancellation thất bại,
không được để phát sinh một draft update
mà người dùng chưa chủ động yêu cầu lưu.

Cancellation Snapshot và CANCELLED transition
phải commit cùng nhau.

Nếu working data thay đổi sau confirmation:

Reject stale confirmation.
Require refreshed review.

Nếu document đã bị hoàn thành bởi
một thao tác khác:

Reject cancellation.

Không overwrite COMPLETED thành CANCELLED.

Nếu persistence thất bại:

Document vẫn Tạm.
Persisted Draft không thay đổi.
Working edits được giữ để retry.
Không báo Hủy thành công.

----------------------------------------
D. BUSINESS SAFEGUARDS
----------------------------------------

Hủy phiếu không được:

- Dispatch hàng.
- Receive hàng.
- Map EPC thành product inventory.
- Mark EPC LOST.
- Operationally cancel EPC.
- Consume Re-tagging allocation.
- Create accounting write-off.
- Reverse committed Auto-fix.

Preserve original persisted document identity.

Không tạo document mới chỉ để lưu
Cancellation Snapshot.

Không hard-delete document.

==================================================
V. R26-F02 — IMMUTABLE CANCELLED P10 DETAIL
==================================================

Severity: HIGH.

Affected module:

P10 — Nhập hàng từ Packing List.

----------------------------------------
A. CURRENT PROBLEM
----------------------------------------

Cancelled PN đã lưu pending EPC mappings
và entered quantities.

Tuy nhiên, một số historical SKU fields
vẫn được tính từ current Packing List.

Ví dụ:

At cancellation:

Dự kiến: 100.
Đã nhận: 30.
Còn lại: 70.
SL Phiên này: 10.

Sau đó, PN khác nhập thêm 40 sản phẩm.

Current Packing List:

Dự kiến: 100.
Đã nhận: 70.
Còn lại: 30.

Khi mở lại PN đã hủy:

Actual risk:

Historical detail hiển thị 100 / 70 / 30.

Expected:

Vẫn hiển thị 100 / 30 / 70,
đúng thời điểm hủy.

----------------------------------------
B. REQUIRED HISTORICAL SNAPSHOT
----------------------------------------

Mở rộng Cancellation Snapshot của P10
để lưu đủ dữ liệu phục vụ historical rendering.

Document-level:

- PN code.
- PL code.
- PL source type.
- Supplier identity and display name.
- Warehouse identity and display name.
- Receiving type.
- PL status at cancellation.
- PL cumulative expected quantity.
- PL cumulative received quantity.
- Document creation date.
- Cancellation time and actor.
- Session receipt value.

SKU-level:

- PL line identity.
- SKU identity and code.
- Product name.
- Tracking type.
- Expected quantity.
- Cumulative received quantity.
- Remaining quantity.
- Existing excess quantity, if applicable.
- Session quantity.
- Accepted EPC identities.
- Invalid EPC observations and reasons.
- Unit cost and receipt value where available.
- Return allocation reference where applicable.

Freeze historical display metadata.

Không chỉ lưu IDs rồi resolve toàn bộ tên
và quantity từ mutable current master data.

----------------------------------------
C. READ-ONLY DISPLAY
----------------------------------------

Cancelled PN Detail và nested SKU Detail
phải sử dụng Cancellation Snapshot.

Áp dụng cho cả:

RFID receipt.
Non-RFID receipt.
New-goods receipt.
Return Re-tagging receipt.

Không sử dụng current PL cumulative values
để thay thế historical values.

Không mô tả pending mappings là EPC
đã được nhập hàng thành công.

Ví dụ:

SL EPC ghi nhận trước khi hủy: 10.

Không hiển thị:

Đã nhập thành công: 10.

Nếu user dùng Tìm EPC:

Radar có thể phản ánh current EPC state,
nhưng phải phân biệt với historical PN evidence.

Search, QR Search và Copy vẫn hoạt động.

Không hiển thị mutation actions.

----------------------------------------
D. LEGACY CANCELLED DOCUMENTS
----------------------------------------

Các PN đã hủy trước R2.6 có thể
không chứa đủ snapshot fields mới.

Không tự tạo historical values
từ current Packing List.

Không rewrite dữ liệu phiếu cũ
để giả lập lịch sử đầy đủ.

Nếu historical field không tồn tại:

Hiển thị:

"Không có dữ liệu tại thời điểm hủy."

Hoặc equivalent truthful empty metadata.

Các field đã được lưu vẫn phải hiển thị.

Migration phải backward-compatible.

==================================================
VI. R26-F03 — COMPLETE P2 CANCELLED HISTORY
==================================================

Severity: MEDIUM.

Affected module:

P2 — Nhận hàng từ Phiếu Chuyển.

----------------------------------------
A. HISTORICAL EPC COVERAGE
----------------------------------------

Cancelled Receiving Attempt Detail
phải hiển thị đầy đủ:

- Original outbound transfer reference.
- Expected EPC identities.
- Accepted EPCs thuộc phiếu.
- Accepted EPCs ngoài phiếu.
- Invalid EPC observations.
- Unscanned expected EPCs.
- Recorded Non-RFID quantities, nếu có.
- Committed Auto-fix evidence.
- Cancellation metadata.

Không bỏ sót EPC hợp lệ ngoài phiếu
chỉ vì existing read-only component
chủ yếu được thiết kế cho expected EPCs.

Preserve distinct classifications:

Trong phiếu.

Ngoài phiếu.

Không hợp lệ.

Chưa quét.

Không merge các tập EPC theo cách
làm mất ý nghĩa nghiệp vụ.

Historical result counters phải khớp
với actual Cancellation Snapshot.

----------------------------------------
B. SOURCE TRANSFER STATUS
----------------------------------------

Current issue:

Cancelled Detail luôn hiển thị thông báo
rằng Phiếu Chuyển nguồn vẫn đang Đang đi.

Điều này có thể sai sau khi một
receiving attempt mới đã hoàn thành nhận.

Required:

Phân biệt rõ:

Trạng thái Phiếu Chuyển tại thời điểm hủy.

Trạng thái Phiếu Chuyển hiện tại.

Ví dụ:

Phiếu nhận đã hủy.

Phiếu chuyển nguồn: PC-0008.

Tại thời điểm hủy: Đang đi.

Trạng thái hiện tại: Hoàn thành.

Historical status phải lấy từ snapshot.

Current status lấy từ authoritative source
và phải được gắn nhãn rõ ràng.

Không rewrite historical snapshot
khi source transfer thay đổi.

Nếu source transfer không còn truy xuất được:

Hiển thị source data unavailable.

Không giả định nó vẫn IN_TRANSIT.

----------------------------------------
C. RECEIVING ATTEMPT INTEGRITY
----------------------------------------

Cancelled receiving attempt phải có
stable independent identity.

Historical cancelled attempt không được
lẫn với active receiving attempt mới.

Không cho reopen hoặc chỉnh sửa
cancelled receiving attempt.

Không hide original pending shipment
nếu shipment vẫn đủ điều kiện nhận.

Không tạo hai completed receipts
cho cùng một outbound transfer.

==================================================
VII. R26-F04 — P2 NON-RFID DRAFT & CANCELLATION
==================================================

Severity: APPROVED BUSINESS ENHANCEMENT.

Human BA đã phê duyệt bổ sung capability
này để đồng nhất trải nghiệm giữa RFID
và Non-RFID receiving.

----------------------------------------
A. TARGET FLOATING ACTION MENU
----------------------------------------

Màn Nhận hàng Thường từ Phiếu Chuyển
phải hỗ trợ:

Hoàn thành Nhận.
Lưu tạm.
Hủy phiếu.

Hủy phiếu chỉ xuất hiện khi tồn tại
persisted receiving attempt ở trạng thái Tạm.

Không hiển thị thêm stacked bottom buttons.

Tất cả applicable actions sử dụng
existing Floating Action Menu.

----------------------------------------
B. SAVE DRAFT
----------------------------------------

Cho phép người dùng nhập số lượng
của một hoặc nhiều SKU.

Nhấn Lưu tạm.

Persist actual receiving progress.

Draft phải lưu:

- Stable receiving attempt identity.
- Original outbound transfer reference.
- Destination warehouse.
- SKU line identity.
- Expected quantity.
- Actual entered quantity.
- Whether quantity has been explicitly entered.
- Current discrepancy information.
- Actor and timestamps.

Phải phân biệt:

Chưa nhập số lượng.

Đã nhập số lượng = 0.

Zero quantity chỉ được xử lý theo
existing explicit shortage semantics.

Không dùng zero làm fallback
cho unset quantity.

Lưu tạm không được:

- Credit destination stock.
- Mark shipment completed.
- Mark missing EPC LOST.
- Finalize shortage or excess posting.
- Deduct stock lần thứ hai.

Preserve normal transfer versus
RETURN_TRANSFER inventory classification.

----------------------------------------
C. REOPEN DRAFT
----------------------------------------

Khi mở lại pending transfer
đã có saved Non-RFID receiving attempt:

Restore exact receiving attempt.

Restore entered SKU quantities.

Restore unset versus explicit zero states.

Restore discrepancy preview.

Không tạo receiving attempt mới
chỉ vì người dùng quay lại màn hình.

Không reset entered quantity về expected quantity.

Revalidate current transfer eligibility.

Nếu outbound transfer đã được nhận
bởi một operation khác:

Không cho tiếp tục draft completion.

Hiển thị conflict và actual source status.

----------------------------------------
D. CANCEL DRAFT
----------------------------------------

Cho phép:

Receiving Attempt DRAFT -> CANCELLED.

Sử dụng R26-F01 cancellation contract.

Freeze latest recorded working data.

Source outbound transfer vẫn IN_TRANSIT
nếu chưa có successful final receipt.

Không tự động hoàn trả hàng về source warehouse.

Không credit destination stock.

Không tạo TEMP_CENTRAL inventory
nếu return transfer chưa được nhận hoàn thành.

Cho phép bắt đầu receiving attempt mới
từ cùng eligible source transfer.

Attempt mới có stable identity mới.

----------------------------------------
E. FINAL RECEIPT
----------------------------------------

Giữ nguyên FRS-aligned receipt rules:

Exact quantity.
Shortage quantity.
Excess quantity.
Explicit zero receipt where authorized.

Hoàn thành Nhận phải revalidate:

Source transfer.
Current receiving attempt.
Expected quantities.
Actual entered quantities.
Receiving type.
Warehouse scope.
Actor permission.
Reviewed discrepancy payload.

Credit đúng actual received quantity
vào đúng inventory bucket.

Không credit inventory khi chỉ Lưu tạm.

Không allow completed receipt từ
cancelled receiving attempt.

==================================================
VIII. GÓP Ý #5 — GLOBAL SORT & FILTER EPC/SKU
==================================================

Human BA yêu cầu cải thiện khả năng
tra cứu và xử lý danh sách lớn.

Applicable scope:

P1 — Chuyển hàng.
P2 — Nhận hàng.
P3 — Chuyển vị trí.
P5 — Kiểm kê.
P7 — Xuất hủy.
P8/P9 — Đối soát lô.
P10 — Packing List & Nhập hàng.

Áp dụng tại:

- Individual EPC lists.
- Valid EPC lists.
- Invalid EPC lists.
- Expected EPC lists.
- SKU grouped result lists.
- Discrepancy lists.
- Historical read-only EPC/SKU lists.

Chỉ áp dụng ở nơi đã có danh sách
nghiệp vụ tương ứng.

Không tạo danh sách mới cho P4 Radar
hoặc các màn không có EPC/SKU collection.

Không thay thế existing document filters.

==================================================
IX. SORT & FILTER — UX DESIGN
==================================================

Tái sử dụng existing HMK Design System.

Target EPC Search Toolbar:

----------------------------------------

[Tìm kiếm EPC...            ] [QR] [Filter]

----------------------------------------

Target SKU Search Toolbar:

----------------------------------------

[Tìm kiếm SKU...                  ] [Filter]

----------------------------------------

Nếu SKU list chưa có Search Bar:

Bổ sung compact SKU Search Bar
khi phù hợp với existing list layout.

SKU Search hỗ trợ:

SKU code.
Product name.
Case-insensitive.
Diacritic-insensitive Vietnamese search.

Không bổ sung QR icon vào SKU-only search
nếu không có established SKU QR capability.

Filter icon:

Nằm bên phải Search Bar hoặc QR icon.

Không đặt Filter trong Floating Action Menu.

Không thay thế QR Search.

Không tạo thêm một stacked toolbar
chiếm quá nhiều viewport.

Khi nhấn Filter:

Mở reusable Bottom Sheet hoặc
existing filter dialog pattern.

Suggested layout:

----------------------------------------

Sắp xếp & Bộ lọc

SẮP XẾP THEO

(o) Mặc định
( ) Quét gần nhất
( ) Mã EPC: A–Z
( ) Mã EPC: Z–A

LỌC THEO

[Applicable filter fields]

[Đặt lại]                  [Áp dụng]

----------------------------------------

Chỉ hiển thị các options phù hợp
với current data và business context.

Không hiển thị hàng loạt irrelevant filters.

Khi đang có active filters:

Filter icon có active indicator
hoặc số điều kiện filter đang áp dụng.

Có thể hiển thị compact removable chips.

Không render một chip row lớn
chiếm mất nhiều không gian dữ liệu.

==================================================
X. INDIVIDUAL EPC LIST SORTING
==================================================

Supported sorting options:

1. Mặc định.

   Preserve existing authoritative display order.

2. Quét gần nhất.

   Most recently recorded observation first.

3. Quét cũ nhất.

   Earliest recorded observation first.

4. Mã EPC: A–Z.

5. Mã EPC: Z–A.

Đối với historical lists:

Chỉ sử dụng recorded historical timestamps
nếu timestamp thực sự tồn tại.

Không dùng current time hoặc array index
để giả lập scan timestamp.

Đối với Expected EPC Lists:

Không hiển thị sorting theo thời gian quét
nếu EPC chưa có actual observation.

Default sorting phải giữ behavior hiện tại.

Không tự động thay đổi thứ tự mọi danh sách
khi người dùng mở application.

Sử dụng stable sorting với deterministic
tie-breaker dựa trên result identity.

Không mutate authoritative data order.

==================================================
XI. EPC LIST FILTERS
==================================================

Contextual filters có thể bao gồm:

A. Lý do không hợp lệ.

Chỉ áp dụng tại invalid EPC lists.

Ví dụ:

Đã bán.
Sai kho.
Đã xuất hủy.
Không tồn tại.
Trùng phiên.
Đang điều chuyển.
Đã được ghi nhận.

Danh sách options phải derive từ
actual available error classifications.

Không hardcode một danh sách lỗi giống nhau
cho tất cả modules.

B. Trạng thái EPC.

Chỉ khi current list có nhiều meaningful
lifecycle states cần phân biệt.

C. Nguồn EPC.

Khi applicable:

Trong phiếu.
Ngoài phiếu.
Đã Auto-fix.
Tìm thấy hàng mất.

D. Vị trí.

Khi current list chứa nhiều locations.

E. Trạng thái xử lý.

Khi current domain có authoritative
resolved/unresolved evidence.

F. Khả năng thao tác.

Khi applicable:

Có thể loại bỏ.
Đã khóa.

Đặc biệt hữu ích tại P8/P9,
nơi một số confirmed tags không thể thu hồi.

Không dùng Filter để thay đổi EPC classification.

Không hiển thị một EPC đang SOLD
thành ACTIVE vì filter lựa chọn.

Không dùng current EPC lifecycle để rewrite
historical filter metadata của completed
hoặc cancelled documents.

==================================================
XII. SKU GROUP SORT & FILTER
==================================================

Supported SKU sorting options:

- Mặc định.
- Mã SKU: A–Z.
- Mã SKU: Z–A.
- Tên sản phẩm: A–Z.
- Số EPC hợp lệ: nhiều đến ít.
- Số EPC không hợp lệ: nhiều đến ít.
- Số EPC chưa quét: nhiều đến ít.
- Chênh lệch lớn nhất.

Chỉ hiển thị options có meaningful data.

Ví dụ:

P1/P7 dynamic result groups:

Không có expected quantity chính thức.

Không hiển thị shortage sorting
dựa trên fabricated expected values.

P5 Stocktake:

Có thể sort theo Missing Count.
Excess Count.
Actual Count.
Expected Count.
Discrepancy magnitude.

Nếu một SKU đồng thời có Thiếu và Dư:

Discrepancy magnitude có thể dùng:

Missing Count + Excess Count.

Không dùng net quantity difference
để che khuất identity-level discrepancy.

SKU contextual filters:

- Có EPC chưa quét.
- Có EPC không hợp lệ.
- Đủ.
- Thiếu.
- Dư.
- Có Auto-fix evidence.
- Có current-state conflict.

Các discrepancy filters chỉ xuất hiện
trong module có corresponding business semantics.

P10 Non-RFID SKU lists có thể hỗ trợ
sorting theo quantity và discrepancy.

Không thêm EPC-specific actions
cho Non-RFID SKU cards.

==================================================
XIII. SEARCH, QR, SORT & FILTER COHERENCE
==================================================

Use one coherent presentation pipeline:

Authoritative Scoped List
-> Active Result Tab
-> Search / QR Search
-> Applied Filters
-> Sort
-> Visible Results.

Không duy trì nhiều independent list states
dễ tạo counter mismatch.

Manual Search:

Partial matching.

QR Search:

Exact canonical EPC matching.

QR Search không phải business scan.

Filters và Search kết hợp theo AND semantics.

Ví dụ:

Invalid List có 100 EPC.

Filter lý do "Đã bán" còn 30 EPC.

Search trả về 5 EPC trong tập này.

Expected:

Visible Results = 5 EPC.

Original tab count = 100.

Filtered caption:

Hiển thị 5/100 EPC.

Không giảm total tab count còn 5.

Không thay đổi:

Accepted quantities.
Invalid quantities.
Expected quantities.
Missing quantities.
Excess quantities.
Completion eligibility.

Completion guards phải kiểm tra
toàn bộ authoritative document results.

Không được Hoàn thành chỉ vì filter
đã ẩn toàn bộ EPC lỗi.

----------------------------------------
SEQUENCE NUMBER
----------------------------------------

Sequence Number phản ánh current sorted order
của full scoped tab list trước khi lọc.

Search và Filter không renumber
chỉ riêng visible subset.

Ví dụ:

Sorted list:

#01 EPC-A.
#02 EPC-B.
#03 EPC-C.

Filter chỉ giữ EPC-B.

Expected:

#02 EPC-B.

Khi thay đổi sorting:

Recalculate sequence theo sorted order mới.

Không dùng sequence number làm identity.

----------------------------------------
BULK SELECTION
----------------------------------------

Khi Search Query, QR Search,
active filters hoặc sort order thay đổi:

Clear current selection
để tránh thao tác nhầm.

Chọn tất cả chỉ áp dụng cho
visible eligible results.

Không chọn hidden EPCs.

Không chọn locked EPCs.

Bulk Remove và Bulk Delete tiếp tục
revalidate exact selected identities.

Không để stale selection bypass
existing transaction safeguards.

----------------------------------------
RESET
----------------------------------------

"Đặt lại" trong Sort & Filter Sheet:

Restore default sort.
Clear applied filter conditions.

Không tự xóa Search Query
nếu user không yêu cầu.

Search clear action vẫn hoạt động riêng.

Cancel hoặc đóng Filter Sheet:

Không apply các thay đổi chưa xác nhận.

==================================================
XIV. FILTER STATE & NAVIGATION
==================================================

Preserve active Search, Sort và Filter state
khi người dùng thực hiện:

SKU Detail -> Radar -> Back.

SKU Detail -> QR Search -> Back.

Result List -> EPC Detail -> Back.

Không làm mất context của parent list.

Filter state phải được scoped theo:

Module.
Document.
Location, if applicable.
SKU, if applicable.
Result Tab.

Không áp dụng filter của SKU-A
sang SKU-B một cách âm thầm.

Không mang filter từ phiếu này
sang phiếu khác.

Khi đổi warehouse:

Clear filter context không còn phù hợp.

Đối với một document mới:

Default sort/filter state.

Không tạo business persistence records
chỉ vì thay đổi sorting.

Có thể giữ presentation preferences
trong session state.

Không bắt buộc persist toàn bộ filter state
qua application reload.

==================================================
XV. GÓP Ý #8 — DRAFT RECOVERY & SAVE INDICATOR
==================================================

Human BA mong muốn giảm rủi ro mất dữ liệu
khi thao tác trên Mobile hoặc handheld RFID.

Current pain points:

- Người dùng không biết thay đổi đã được lưu chưa.
- Browser refresh có thể làm mất working data.
- Application bị đóng đột ngột.
- Scanner hoặc network bị gián đoạn.
- Người dùng phải thực hiện lại các thao tác
  quét hoặc nhập số lượng đã thực hiện.

Required:

1. Save Indicator.

2. Durable Working Draft Recovery.

3. Explicit Restore/Discard Flow.

4. Recovery Integrity Guards.

Đây không phải yêu cầu tự động hoàn thành
chứng từ hoặc tự động ghi nhận tồn kho.

Phải phân biệt rõ:

A. Authoritative Business Draft.

B. Unsaved Working Document.

C. Local Recovery Checkpoint.

D. Completed Business Transaction.

==================================================
XVI. SAVE INDICATOR — GLOBAL UX
==================================================

Áp dụng cho các màn chỉnh sửa
có meaningful working data.

Mandatory scope:

P1 Draft Transfer.
P2 RFID Receiving.
P2 Non-RFID Receiving.
P5 Stocktake.
P7 Disposal Draft.
P10 RFID Receiving.
P10 Non-RFID Receiving.

Đối với P3:

Có thể hỗ trợ recovery working location-transfer
session nếu existing state có đủ identity
và không tạo business document mới.

Đối với P8/P9:

Phân biệt durable tag confirmation
với unrecorded scanner/session data.

Không mô tả EPC đã xác nhận nhận
theo real-time contract là pending draft data.

P4 Radar không yêu cầu Draft Recovery.

----------------------------------------
A. SAVED BUSINESS DRAFT
----------------------------------------

Hiển thị:

✓ Đã lưu tạm lúc 14:30:25

Chỉ hiển thị sau khi successful
durable business draft save.

Timestamp lấy từ actual persisted save.

Không dùng thời điểm render UI.

----------------------------------------
B. UNSAVED CHANGES
----------------------------------------

Hiển thị:

Có thay đổi chưa được lưu

Khi current working payload khác với
authoritative persisted draft.

Không chỉ dựa trên việc user đã mở màn hình.

----------------------------------------
C. LOCAL RECOVERY SAVED
----------------------------------------

Hiển thị khi local recovery thành công:

Đã lưu khôi phục trên thiết bị

Nếu business draft vẫn có unsaved changes,
không được thay thế bằng:

Đã lưu tạm.

Có thể hiển thị compact:

Có thay đổi chưa lưu tạm
· Đã lưu khôi phục

----------------------------------------
D. SAVING
----------------------------------------

Đang lưu khôi phục...

Chỉ hiển thị trong actual persistence operation.

----------------------------------------
E. RECOVERY SAVE FAILED
----------------------------------------

Không thể lưu dữ liệu khôi phục

Hiển thị warning có thể hiểu được.

Không báo thành công giả.

Cho phép retry bằng existing recovery service
hoặc tiếp tục Lưu tạm nếu có thể.

----------------------------------------
F. VISUAL PLACEMENT
----------------------------------------

Save Indicator phải compact.

Suggested placement:

Ngay dưới document header hoặc
trong existing document metadata section.

Không tạo thêm sticky footer.

Không tạo Sticky Summary Bar.

Không tạo permanent banner lớn
chiếm mất diện tích danh sách EPC.

Không che Result Tabs, Search hoặc FAB.

==================================================
XVII. DURABLE WORKING RECOVERY ARCHITECTURE
==================================================

Implement shared local recovery mechanism.

Tái sử dụng existing storage infrastructure
nếu đáp ứng được yêu cầu.

Có thể sử dụng recovery namespace riêng
hoặc suitable persisted storage layer.

Không overwrite authoritative domain storage
chỉ để lưu temporary working data.

Recovery checkpoint suggested fields:

- recoveryId.
- schemaVersion.
- moduleId.
- documentId, nullable for unsaved working flow.
- workingSessionId.
- sourceDocumentId.
- baseDocumentRevision.
- baseDocumentFingerprint.
- warehouseId.
- actorId.
- receivingType, if applicable.
- selectedLocationId, if applicable.
- recordedWorkingPayload.
- pendingScannerPayload, if supported separately.
- referencedCommittedOperationIds.
- lastBusinessSavedAt.
- recoverySavedAt.
- recoveryStatus.

Adapt to actual existing implementation.

Required scope isolation:

Actor.
Warehouse.
Module.
Document.
Working session.

Không dùng chung một global recovery record
cho toàn bộ application.

Không để draft của phiếu A overwrite
draft của phiếu B.

Không restore dữ liệu của warehouse khác
vào active workflow hiện tại.

Không lưu credentials hoặc dữ liệu không cần thiết
trong recovery payload.

==================================================
XVIII. WHEN TO CREATE RECOVERY CHECKPOINT
==================================================

Tạo hoặc update checkpoint sau
meaningful working-state changes.

Ví dụ:

- Ghi nhận EPC scan results.
- Thêm hoặc loại bỏ accepted EPC.
- Xử lý invalid EPC.
- Bulk Delete.
- Bulk Remove.
- Nhập hoặc cập nhật SKU quantity.
- Thay đổi disposal reason.
- Thay đổi eligible selected location.
- Ghi nhận stocktake result.
- Cập nhật working mapping candidate.

Các high-frequency input changes
có thể debounce để tối ưu performance.

Các completed business actions hoặc
recorded scan changes phải tạo checkpoint
kịp thời sau khi state ổn định.

Không phụ thuộc duy nhất vào
beforeunload event.

Browser hoặc application có thể đóng
mà không chạy unload handler.

Có thể sử dụng visibility change,
page lifecycle events và route transitions
như additional best-effort flush mechanisms.

Không claim khả năng recovery tuyệt đối
trong mọi tình huống crash.

Recovery chỉ được bảo đảm đến
last successfully persisted checkpoint.

----------------------------------------
RAW SCANNER DATA
----------------------------------------

Nếu có hỗ trợ recovery raw scanner captures:

Lưu chúng với trạng thái UNRECORDED.

Khi restore:

Không tự động biến chúng thành
accepted business observations.

Yêu cầu revalidation và existing
Ghi nhận boundary.

Không tự động restart RFID scanning
hoặc camera sau khi restore.

Không tự động replay Auto-fix.

==================================================
XIX. DRAFT RECOVERY — USER SCREENFLOW
==================================================

Scenario:

Người dùng đang chỉnh sửa Phiếu Nhập Tạm.

Saved business draft:

20 accepted EPCs.

Current working state:

35 accepted EPCs.

Local recovery checkpoint:

35 accepted EPCs.

Application bị đóng trước khi nhấn Lưu tạm.

Khi mở lại cùng phiếu:

Detect compatible recovery checkpoint.

Hiển thị Recovery Dialog:

----------------------------------------

Khôi phục dữ liệu chưa lưu?

Bạn có dữ liệu thao tác chưa được lưu tạm
từ lần sử dụng trước.

Lần lưu khôi phục: 14:35:20.

Phiếu: PN-0008.

Dữ liệu khôi phục sẽ được kiểm tra lại
trước khi tiếp tục xử lý.

[Không khôi phục]

[Khôi phục]

----------------------------------------

Khôi phục:

Validate recovery compatibility.

Restore working data.

Giữ authoritative persisted business draft
ở trạng thái trước đó.

Không tự động commit stock.

Không tự động Hoàn thành.

Không tự động xác nhận lại Auto-fix.

Sau restore:

Hiển thị save indicator phù hợp:

Có thay đổi chưa được lưu.

Không khôi phục:

Hiển thị confirmation nếu thao tác
sẽ xóa recovery checkpoint.

Nếu xác nhận bỏ dữ liệu:

Discard đúng recovery checkpoint.

Giữ nguyên authoritative persisted draft.

Không xóa document.

Không ảnh hưởng recovery của phiếu khác.

Quay lại hoặc đóng Recovery Dialog:

Không tự động discard recovery data.

==================================================
XX. RECOVERY FOR NEW UNSAVED WORKFLOWS
==================================================

Nếu user đang tạo phiếu mới
nhưng chưa từng nhấn Lưu tạm:

Có thể lưu local recovery checkpoint
dựa trên workingSessionId.

Không tạo official document record
chỉ vì local recovery được lưu.

Ví dụ:

User chọn PL.

Chọn RFID.

Ghi nhận 30 EPC.

Application bị đóng.

Sau khi quay lại đúng warehouse/module:

Có thể hiển thị một compact recovery entry:

"Có dữ liệu thao tác chưa lưu."

Action:

Tiếp tục.

Hoặc:

Bỏ dữ liệu khôi phục.

Không tự động tạo persisted Draft.

Không tự động generate một document mới
mỗi khi application khởi động.

Khi khôi phục:

Reuse compatible workingSession identity.

Official document chỉ được persist
tại existing authorized business boundary.

Nếu module đã có official document
creation boundary sớm hơn, như P5:

Preserve existing lifecycle.

Không biến official Stocktake Snapshot
thành một local-only draft.

==================================================
XXI. RECOVERY REVALIDATION & STALE DATA
==================================================

Recovery data không phải authoritative
business source.

Trước khi restore hoặc tiếp tục commit:

Revalidate:

Current actor.
Current permission.
Warehouse scope.
Document identity.
Document status.
Base document revision.
Source document eligibility.
SKU identity.
EPC current state.
Source batch linkage.
Return allocation integrity.
Previously committed operation IDs.

----------------------------------------
CASE A — DOCUMENT CANCELLED
----------------------------------------

Recovery checkpoint thuộc phiếu đã hủy.

Expected:

Không restore editable state.

Mở Cancelled Read-only Detail.

Clear hoặc mark stale recovery entry
theo existing recovery retention policy.

Không chuyển CANCELLED -> DRAFT.

----------------------------------------
CASE B — DOCUMENT COMPLETED
----------------------------------------

Recovery checkpoint thuộc phiếu hoàn thành.

Expected:

Không restore editable state.

Không replay business transaction.

Mở historical read-only document.

----------------------------------------
CASE C — SOURCE PL CLOSED/CANCELLED
----------------------------------------

Không cho tiếp tục receipt completion.

Hiển thị source conflict.

Không tự động discard toàn bộ working evidence.

Cho phép người dùng xử lý recovery data
theo supported read-only/discard flow.

----------------------------------------
CASE D — SOURCE EPC CHANGED
----------------------------------------

EPC trước đó hợp lệ,
nhưng hiện tại đã được map, SOLD,
xuất hủy hoặc chuyển trạng thái khác.

Expected:

Revalidate live eligibility.

Preserve recovered working evidence.

Highlight actual conflict.

Không tự động chấp nhận stale result.

----------------------------------------
CASE E — DOCUMENT REVISION CONFLICT
----------------------------------------

Persisted Draft đã được cập nhật
sau khi recovery checkpoint được tạo.

Không overwrite newer persisted draft.

Không tự động merge conflicting EPC lists
hoặc cộng quantities.

Hiển thị recovery conflict.

Cho phép giữ current persisted draft.

Có thể cho xem recovered data read-only
trước khi user chủ động discard.

Không claim successful automatic merge
nếu chưa có authoritative merge contract.

----------------------------------------
CASE F — ACTOR OR WAREHOUSE MISMATCH
----------------------------------------

Không restore working payload
cho actor hoặc warehouse không phù hợp.

Không bypass permission.

Không tự động cấp quyền mới.

==================================================
XXII. MODULE-SPECIFIC RECOVERY SAFEGUARDS
==================================================

P1:

Restore outbound working EPCs
và Non-RFID quantities.

Không thực hiện dispatch lần nữa.

P2:

Restore exact receiving attempt,
không tạo completed receipt.

Giữ expected handoff unchanged.

P3:

Restore selected destination
và recorded working EPCs nếu supported.

Revalidate destination và current EPC state.

Không replay location movement.

P5:

Restore official stocktake reference
và compatible working observations.

Official Snapshot vẫn immutable.

Không tự tạo Snapshot mới khi restore.

Preserve confirmed location evidence.

Không tự động Mark LOST.

P7:

Restore pending disposal EPCs
và entered reason.

Không operationally cancel EPC.

P8/P9:

Durable RECEIPT_CONFIRMED tags
phải lấy từ authoritative repository.

Không ghi đè current batch receipt states
bằng recovery snapshot.

Không thu hồi hoặc xác nhận lại EPC
chỉ vì recovery.

Recovery chỉ phục vụ uncommitted UI state,
pending captures và compatible session evidence.

Revalidate current reconciliation cycle.

Không restore stale session vào newer cycle.

P10:

Restore pending EPC mappings
và entered SKU quantities.

Không tạo product EPC.

Không credit Active Inventory.

Không deduct TEMP_CENTRAL.

Không consume Re-tagging allocation.

COMMON:

Committed Auto-fix, receipt confirmation
và mọi durable business operations
không được replay khi restore.

==================================================
XXIII. RECOVERY CLEANUP POLICY
==================================================

Sau successful Lưu tạm:

Reconcile local recovery với persisted draft.

Clear obsolete recovery checkpoint
hoặc establish equivalent clean baseline.

Save Indicator:

Đã lưu tạm lúc {actualTimestamp}.

Sau successful completion:

Clear corresponding editable recovery.

Sau successful Hủy phiếu:

Clear corresponding editable recovery.

Cancellation Snapshot đã freeze
phải được giữ nguyên.

Sau explicit discard unsaved changes:

Clear đúng selected recovery checkpoint.

Không clear khi:

Persistence failure.
Completion failure.
Cancellation failure.
Temporary navigation.
QR Search.
Radar round-trip.

Không sử dụng blanket localStorage.clear().

Không xóa dữ liệu của module khác.

Nếu recovery schema không còn tương thích:

Không tự động parse rồi ghi đè domain.

Mark incompatible recovery.

Thông báo giới hạn phù hợp.

Cho phép discard an toàn.

==================================================
XXIV. CROSS-FEATURE CONSISTENCY
==================================================

Hai cải tiến Sort & Filter và Draft Recovery
phải hoạt động nhất quán với Cancellation.

Ví dụ:

User mở Phiếu Chuyển Tạm có 50 EPC.

Search/Filter để tìm 10 EPC.

Bulk Remove 10 EPC.

Working data còn 40 EPC.

Local recovery checkpoint ghi nhận 40 EPC.

User nhấn Hủy phiếu.

Expected:

Cancellation Snapshot = 40 EPC.

Document = CANCELLED.

Recovery checkpoint tương ứng được clear.

Historical EPC Detail:

Search.
QR Search.
Sort.
Filter.
Copy.
Sequence Number.

Không có Bulk Remove.

Không có Bulk Delete.

Không có editable actions.

Không thể restore cancelled document
về trạng thái 50 hoặc 40 EPC editable.

Sort và Filter chỉ thay đổi presentation.

Không đưa chỉ visible filtered results
vào Cancellation Snapshot.

Snapshot phải lưu toàn bộ authoritative
recorded working payload của phiếu.

==================================================
XXV. MOBILE RESPONSIVE REQUIREMENTS
==================================================

Verify actual rendered UI tại:

320px.
378px.
392px.
440px.

Requirements:

- Search Bar vẫn đủ rộng để đọc và nhập.
- QR icon và Filter icon không chồng nhau.
- Filter Sheet không vượt viewport.
- Sorting labels không bị clipping.
- Save Indicator không chiếm quá nhiều chỗ.
- Recovery Dialog có action rõ ràng.
- Floating Action Menu không che essential data.
- Không tạo thêm sticky footer.
- Không tạo Sticky Summary Bar.
- Không gây horizontal overflow.
- Không làm EPC code khó đọc hơn.
- Không làm mất existing Checkbox,
  Copy, Sequence Number hoặc Trash actions.

Đối với danh sách EPC lớn:

Kiểm tra ít nhất một scenario
có khoảng 1.000 EPC observations.

Sort và Filter phải giữ responsive interaction
trong khả năng môi trường thực tế.

Không hardcode giới hạn danh sách 10/20 EPC.

Không giảm số lượng EPC thực tế
để đạt performance test.

Không claim benchmark cụ thể
nếu chưa thực hiện đo lường.

==================================================
XXVI. SOURCE AUTHORITY & TRACEABILITY
==================================================

Record new Human BA authorities:

HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0.

HUMAN_BA_P2_NON_RFID_DRAFT_V1.0.

HUMAN_BA_GLOBAL_SORT_FILTER_V1.0.

HUMAN_BA_DRAFT_RECOVERY_V1.0.

Preserve original Figma source mappings.

Các UI elements mới:

Sort & Filter Sheet.
Filter indicator.
Save Indicator.
Recovery Dialog.
Recovery Entry.

Classify:

HUMAN_BA_UX_OVERRIDE.

Các bounded implementation decisions:

Default sort.
Discrepancy magnitude sorting.
Selection reset on sorting/filter changes.
Recovery checkpoint schema.
Revision conflict handling.
Recovery cleanup.
Legacy missing historical metadata.

Classify:

PROTOTYPE_INTEGRITY_POLICY
hoặc PROTOTYPE_NORMALIZATION.

Không tự tạo Figma Node IDs.

Không claim đã thực hiện Figma Deep Crawl
mới trong refinement này.

Không sửa FRS source documents.

==================================================
XXVII. REQUIRED ACCEPTANCE SCENARIOS
==================================================

GROUP A — CANCELLATION INTEGRITY

AC-01 — P1 Latest Working Snapshot
AC-02 — P2 Latest Working Snapshot
AC-03 — P10 Latest Working Snapshot
AC-04 — Atomic Cancellation Failure
AC-05 — Stale Cancellation
AC-06 — P10 Historical Quantities
AC-07 — Legacy Cancelled PN
AC-08 — P2 Unexpected EPC History
AC-09 — P2 Source Status Evolution

GROUP B — P2 NON-RFID DRAFT

AC-10 — Save Non-RFID Draft
AC-11 — Reopen Non-RFID Draft
AC-12 — Explicit Zero
AC-13 — Cancel Non-RFID Draft
AC-14 — New Attempt After Cancellation
AC-15 — Final Non-RFID Receipt

GROUP C — SORT & FILTER

AC-16 — EPC Sorting
AC-17 — Invalid Reason Filter
AC-18 — SKU Discrepancy Sort
AC-19 — Search + Filter
AC-20 — QR Search + Filter
AC-21 — Filtered Select All
AC-22 — Selection Scope Change
AC-23 — Hidden Invalid Results
AC-24 — Reset Filters
AC-25 — Historical Read-only Filter

GROUP D — DRAFT RECOVERY

AC-26 — Save Indicator
AC-27 — Recovery After Reload
AC-28 — Recovery Discard
AC-29 — Unsaved New Workflow Recovery
AC-30 — Recovery Isolation
AC-31 — Actor/Warehouse Isolation
AC-32 — Stale Recovery
AC-33 — Completed/Cancelled Recovery
AC-34 — Recovery Persistence Failure
AC-35 — Auto-fix Replay Protection
AC-36 — P8/P9 Cycle Integrity
AC-37 — Unrecorded Scanner Recovery
AC-38 — Recovery Cleanup

GROUP E — INTEGRATED QC

AC-39 — Cancellation With Active Filter
AC-40 — Removal + Recovery + Cancellation
AC-41 — Mobile Responsive QC
AC-42 — Large List
AC-43 — Full Regression

==================================================
XXVIII. EXECUTION UNITS
==================================================

UNIT A — BASELINE & REQUIREMENTS
UNIT B — CANCELLATION INTEGRITY (R26-F01, R26-F02, R26-F03)
UNIT C — P2 NON-RFID DRAFT (R26-F04)
UNIT D — SHARED SORT & FILTER (GÓP Ý #5)
UNIT E — SAVE INDICATOR & RECOVERY (GÓP Ý #8)
UNIT F — FINAL INTEGRATION & QC

==================================================
XXIX. FINAL IMPLEMENTATION REPORT
==================================================

Target: HMK RFID Mobile App v2.0.6.
Explicitly report Browser Preview as NOT_RUN if unavailable.
Do not fabricate test results or claim Independent Final Acceptance.

==================================================
XXX. FINAL DIRECTIVE
==================================================

Implement ONLY the six approved refinement groups:
R26-F01, R26-F02, R26-F03, R26-F04, GÓP Ý #5, GÓP Ý #8.
Do NOT implement Góp ý #4 (Sticky Summary Bar), #6 (Quét bổ sung theo SKU), or #7 (Scan Feedback Standardization).
Deliver HMK RFID Mobile App v2.0.6.
