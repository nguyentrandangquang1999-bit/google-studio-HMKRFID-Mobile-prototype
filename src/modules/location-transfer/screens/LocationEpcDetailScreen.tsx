import {
  AlertTriangle,
  CheckCircle2,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { P3_ROUTE_PATHS } from '../p3Routes';
import { formatLocationDisplayLabel } from '../services/locationHierarchyService';
import { groupP3RecordedEpcsBySku } from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * P3 Valid & Invalid EPC Detail Screen (Sections XXIX–XXXI — Nodes 2458:3571, 2458:3988, 2458:4041).
 * - VALID mode: Read-only EPC inspection with light-green Hợp lệ summary badge and EPC search.
 * - INVALID mode: Single & bulk invalid EPC removal (never touches master EPCs or valid EPCs).
 *   When count reaches 0, hides obsolete warning banner and shows "✓ Đã xử lý hết EPC không hợp lệ".
 */
export const LocationEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeOperation,
    epcDetailSelection,
    closeEpcDetail,
    removeInvalidEpcs,
  } = useLocationTransfer();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInvalidCodes, setSelectedInvalidCodes] = useState<string[]>(
    []
  );

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], []);
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs
    );
  }, [activeOperation]);

  const group = useMemo(() => {
    if (!epcDetailSelection) return null;
    return (
      grouping.allGroups.find((g) => g.skuKey === epcDetailSelection.skuKey) ??
      null
    );
  }, [grouping.allGroups, epcDetailSelection]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(P3_ROUTE_PATHS.RESULTS);
  };

  if (!activeOperation || !epcDetailSelection) {
    return (
      <MobileAppShell screenId="P3-EPC-DETAIL-EMPTY" sourceNodeId="2458:3571">
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={handleClose}
          backAriaLabel="Quay lại kết quả quét"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#6A7282]">
            Không có nhóm SKU đang chọn để xem chi tiết.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại Kết quả quét
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isInvalidMode = epcDetailSelection.mode === 'INVALID';
  const skuMeta = group?.skuId
    ? dataset.skus.find((s) => s.id === group.skuId)
    : null;
  const displaySkuCode = group?.skuCode ?? skuMeta?.code ?? epcDetailSelection.skuKey;
  const displaySkuName =
    group?.skuName ?? skuMeta?.name ?? 'Nhóm SKU đã được xử lý';

  // ---- VALID EPC DETAIL MODE (Node 2458:3571) ----
  if (!isInvalidMode) {
    const validList = group?.validEpcs ?? [];
    const norm = normalizeVietnameseSearchText(searchQuery);
    const filteredValid = norm
      ? validList.filter((e) =>
          normalizeVietnameseSearchText(e.epcCode).includes(norm)
        )
      : validList;

    return (
      <MobileAppShell
        screenId="P3-VALID-EPC-DETAIL"
        sourceNodeId="2458:3571"
      >
        <AppHeader
          title="Danh sách EPC hợp lệ"
          subtitle={displaySkuCode}
          variant="submenu"
          onBack={onBack}
          backAriaLabel="Quay lại kết quả quét"
          sourceReference="2458:3571"
        />

        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[96px]">
          {/* Summary Card — preserves source-specific light-green badge */}
          <section className="rounded-[14px] bg-white border border-[#B9F8CF] p-[16px] flex items-start justify-between gap-[10px]">
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-[#101828] break-words">
                {displaySkuCode}
              </p>
              <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                {displaySkuName}
              </p>
            </div>
            <span className="shrink-0 px-[10px] py-[4px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold">
              Hợp lệ
            </span>
          </section>

          <h2 className="text-[15px] font-semibold text-[#101828] tabular-nums">
            Danh sách EPC hợp lệ ({validList.length})
          </h2>

          {/* Search EPC */}
          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm EPC"
              aria-label="Tìm kiếm EPC hợp lệ"
              className="w-full h-[44px] pl-[38px] pr-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:border-[#155DFC]"
            />
          </div>

          {/* Read-only EPC Cards */}
          <div className="space-y-[8px]">
            {filteredValid.length === 0 ? (
              <p className="py-[24px] text-center text-[13px] text-[#6A7282]">
                Không tìm thấy EPC phù hợp.
              </p>
            ) : (
              filteredValid.map((epc) => (
                <div
                  key={epc.epcCode}
                  className="rounded-[14px] bg-white border border-[#B9F8CF] p-[16px]"
                >
                  <p className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                    {epc.epcCode}
                  </p>
                  <p className="mt-[4px] text-[12px] text-[#4A5565]">
                    Vị trí hiện tại:{' '}
                    {formatLocationDisplayLabel(dataset, epc.sourceLocationId)}
                  </p>
                </div>
              ))
            )}
          </div>
        </main>

        <footer className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 bg-white border-t border-[#E5E7EB] p-[16px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[48px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[15px] font-semibold cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </MobileAppShell>
    );
  }

  // ---- INVALID EPC DETAIL MODE (Nodes 2458:3988 & 2458:4041) ----
  const invalidList = group?.invalidEpcs ?? [];
  const remainingValidCount = group?.validCount ?? 0;
  const activeSelectedSet = new Set(
    selectedInvalidCodes.filter((code) =>
      invalidList.some((e) => e.epcCode === code)
    )
  );
  const allSelected =
    invalidList.length > 0 && activeSelectedSet.size === invalidList.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedInvalidCodes([]);
    } else {
      setSelectedInvalidCodes(invalidList.map((e) => e.epcCode));
    }
  };

  const toggleSelectOne = (epcCode: string) => {
    setSelectedInvalidCodes((prev) =>
      prev.includes(epcCode)
        ? prev.filter((c) => c !== epcCode)
        : [...prev, epcCode]
    );
  };

  const handleRemoveSingle = (epcCode: string) => {
    removeInvalidEpcs([epcCode]);
    setSelectedInvalidCodes((prev) => prev.filter((c) => c !== epcCode));
  };

  const handleRemoveSelected = () => {
    if (activeSelectedSet.size === 0) return;
    removeInvalidEpcs(Array.from(activeSelectedSet));
    setSelectedInvalidCodes([]);
  };

  const invalidSourceNode =
    invalidList.length === 0 ? '2458:4041' : '2458:3988';

  return (
    <MobileAppShell
      screenId="P3-INVALID-EPC-DETAIL"
      sourceNodeId={invalidSourceNode}
    >
      <AppHeader
        title="Danh sách EPC lỗi"
        subtitle={displaySkuCode}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại kết quả quét"
        sourceReference={invalidSourceNode}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[96px]">
        {/* Summary Card */}
        <section className="rounded-[14px] bg-white border border-[#E5E7EB] p-[16px] flex items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-[#101828] break-words">
              {displaySkuCode}
            </p>
            <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
              {displaySkuName}
            </p>
            {remainingValidCount > 0 && (
              <p className="mt-[6px] text-[12px] font-medium text-[#008236] tabular-nums">
                Đang giữ nguyên {remainingValidCount} EPC hợp lệ
              </p>
            )}
          </div>
          <span className="shrink-0 px-[10px] py-[4px] rounded-full bg-[#FEE2E2] text-[#E7000B] text-[12px] font-semibold tabular-nums">
            {invalidList.length} EPC lỗi
          </span>
        </section>

        {/* Warning Banner — Hidden once invalidList.length === 0 (Section XXXI) */}
        {invalidList.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]"
          >
            <AlertTriangle
              size={18}
              className="text-[#E7000B] shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <p className="text-[13px] font-medium leading-[19px] text-[#82181A]">
              Phải xử lý tất cả EPC lỗi trước khi hoàn thành phiếu chuyển vị trí
            </p>
          </div>
        )}

        {/* Section Header + Select-All & Bulk Delete */}
        <div className="flex items-center justify-between gap-[8px]">
          <label className="inline-flex items-center gap-[8px] cursor-pointer">
            {invalidList.length > 0 && (
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                aria-label="Chọn tất cả EPC lỗi"
                className="w-[18px] h-[18px] rounded border-[#D1D5DC] accent-[#E7000B] cursor-pointer"
              />
            )}
            <span className="text-[15px] font-semibold text-[#101828] tabular-nums">
              Danh sách EPC lỗi ({invalidList.length})
            </span>
          </label>

          {activeSelectedSet.size > 0 && (
            <button
              type="button"
              onClick={handleRemoveSelected}
              className="h-[34px] px-[12px] rounded-[8px] bg-[#E7000B] hover:bg-[#C10007] text-white text-[12px] font-semibold inline-flex items-center gap-[5px] cursor-pointer"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Xóa đã chọn ({activeSelectedSet.size})</span>
            </button>
          )}
        </div>

        {/* Invalid EPC List or Empty Resolved State (Node 2458:4041) */}
        {invalidList.length === 0 ? (
          <div
            data-source-node-id="2458:4041"
            className="rounded-[14px] bg-white border border-[#B9F8CF] px-[16px] py-[32px] flex flex-col items-center text-center"
          >
            <CheckCircle2
              size={34}
              className="text-[#00A63E]"
              aria-hidden="true"
            />
            <p className="mt-[10px] text-[15px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ
            </p>
          </div>
        ) : (
          <div className="space-y-[8px]">
            {invalidList.map((epc) => {
              const checked = activeSelectedSet.has(epc.epcCode);
              return (
                <div
                  key={epc.epcCode}
                  className="rounded-[14px] bg-white border border-[#FFC9C9] p-[14px] flex items-center gap-[12px]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelectOne(epc.epcCode)}
                    aria-label={`Chọn EPC lỗi ${epc.epcCode}`}
                    className="w-[18px] h-[18px] shrink-0 rounded border-[#D1D5DC] accent-[#E7000B] cursor-pointer"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                      {epc.epcCode}
                    </p>
                    <p className="mt-[3px] text-[13px] font-medium text-[#E7000B] break-words">
                      Lý do: {epc.validationReason ?? 'Không thể xác thực EPC'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveSingle(epc.epcCode)}
                    aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                    className="w-[40px] h-[40px] shrink-0 rounded-[10px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <footer className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 bg-white border-t border-[#E5E7EB] p-[16px]">
        <button
          type="button"
          onClick={handleClose}
          className="w-full h-[48px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[15px] font-semibold cursor-pointer"
        >
          Đóng
        </button>
      </footer>
    </MobileAppShell>
  );
};
