import {
  AlertTriangle,
  CheckCircle2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { TransferStatus } from '../../../domain/models/transfer';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { P2_ROUTE_PATHS } from '../p2Routes';
import { computeReceivingSkuGroups } from '../services/receivingSelectors';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

/**
 * P2 Valid & Invalid EPC Detail Screen (Sections XXIV & XXV — Nodes 2458:1754, 2458:1690, 2458:1798).
 * - VALID mode: read-only inspection with EPC search, no deletion.
 * - INVALID mode: single & bulk checkbox deletion removing invalid scan records from working receipt
 *   without mutating master EPCs, SKUs, expected handoff, or inventory.
 */
export const ReceivingEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    selectedTransfer,
    workingReceipt,
    epcDetailSelection,
    closeEpcDetail,
    removeInvalidEpcs,
  } = useReceivingWorkflow();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(P2_ROUTE_PATHS.DETAIL);
  };

  const validSourceEpcs = useMemo(() => {
    if (!selectedTransfer) return [];
    if (selectedTransfer.status === TransferStatus.COMPLETED) {
      return selectedTransfer.receipt?.recordedValidEpcs ?? [];
    }
    return workingReceipt?.recordedValidEpcs ?? [];
  }, [selectedTransfer, workingReceipt?.recordedValidEpcs]);

  const invalidSourceEpcs = useMemo(() => {
    if (!selectedTransfer || selectedTransfer.status === TransferStatus.COMPLETED) {
      return [];
    }
    return workingReceipt?.recordedInvalidEpcs ?? [];
  }, [selectedTransfer, workingReceipt?.recordedInvalidEpcs]);

  const grouped = useMemo(() => {
    if (!selectedTransfer?.handoff) return null;
    return computeReceivingSkuGroups(
      selectedTransfer.handoff.dispatchedEpcs,
      validSourceEpcs,
      invalidSourceEpcs
    );
  }, [selectedTransfer?.handoff, validSourceEpcs, invalidSourceEpcs]);

  const targetGroup = useMemo(() => {
    if (!grouped || !epcDetailSelection) return null;
    return (
      grouped.allGroups.find((g) => g.skuKey === epcDetailSelection.skuKey) ??
      null
    );
  }, [grouped, epcDetailSelection]);

  if (!selectedTransfer || !epcDetailSelection) {
    return (
      <MobileAppShell
        screenId="P2-EPC-DETAIL-FALLBACK"
        sourceNodeId="2458:1754"
      >
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={handleClose}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#4A5565]">
            Không có thông tin nhóm SKU cần xem.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] font-semibold text-[#101828] cursor-pointer"
          >
            Đóng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isInvalidMode = epcDetailSelection.mode === 'INVALID';
  const skuCode = targetGroup?.skuCode ?? epcDetailSelection.skuKey;
  const skuName = targetGroup?.skuName ?? '';

  // VALID EPC DETAIL (Node 2458:1754)
  if (!isInvalidMode) {
    const validList = targetGroup?.validReceivedEpcs ?? [];
    const normalizedSearch = normalizeVietnameseSearchText(searchQuery);
    const filteredValid = normalizedSearch
      ? validList.filter((epc) =>
          normalizeVietnameseSearchText(epc.epcCode).includes(normalizedSearch)
        )
      : validList;

    return (
      <MobileAppShell
        screenId="P2-VALID-EPC-DETAIL"
        sourceNodeId="2458:1754"
      >
        <AppHeader
          title="Danh sách EPC hợp lệ"
          subtitle={skuCode}
          variant="submenu"
          onBack={handleClose}
          backAriaLabel="Quay lại chi tiết phiếu nhận"
          sourceReference="2458:1754"
        />

        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px]">
          {/* Summary Card */}
          <div className="bg-white border border-[#B9F8CF] rounded-[14px] p-[16px] flex items-start justify-between gap-[10px]">
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-[#101828] break-words">
                {skuCode}
              </p>
              {skuName && (
                <p className="mt-[2px] text-[13px] text-[#6A7282] break-words">
                  {skuName}
                </p>
              )}
            </div>
            <span className="inline-flex items-center px-[10px] py-[3px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0">
              Hợp lệ
            </span>
          </div>

          {/* Section Title & Search */}
          <div className="space-y-[10px]">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Danh sách EPC hợp lệ ({validList.length})
            </h2>

            <div className="relative">
              <Search
                size={18}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm EPC"
                aria-label="Tìm kiếm EPC"
                className="w-full h-[42px] pl-[38px] pr-[34px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm EPC"
                  className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Read-only Valid EPC Rows */}
          <div className="space-y-[8px]">
            {filteredValid.length === 0 ? (
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-[24px] text-center text-[13px] text-[#6A7282]">
                Không tìm thấy EPC phù hợp.
              </div>
            ) : (
              filteredValid.map((epc) => (
                <div
                  key={epc.epcCode}
                  data-valid-epc-item={epc.epcCode}
                  className="bg-white border border-[#B9F8CF] rounded-[12px] p-[16px]"
                >
                  <p className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                    {epc.epcCode}
                  </p>
                </div>
              ))
            )}
          </div>
        </main>

        {/* Sticky Footer: Đóng */}
        <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] pt-[12px] pb-[max(16px,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[48px] rounded-[12px] border border-[#D1D5DC] bg-white text-[15px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </MobileAppShell>
    );
  }

  // INVALID EPC DETAIL & REMOVAL (Nodes 2458:1690 & 2458:1798)
  const invalidList = targetGroup?.invalidRecordedEpcs ?? [];
  const allSelected =
    invalidList.length > 0 &&
    invalidList.every((epc) => selectedCodes.includes(epc.epcCode));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedCodes([]);
    } else {
      setSelectedCodes(invalidList.map((e) => e.epcCode));
    }
  };

  const toggleOne = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleDeleteSingle = (code: string) => {
    removeInvalidEpcs([code]);
    setSelectedCodes((prev) => prev.filter((c) => c !== code));
  };

  const handleDeleteSelected = () => {
    if (selectedCodes.length === 0) return;
    removeInvalidEpcs(selectedCodes);
    setSelectedCodes([]);
  };

  const invalidSourceNodeId =
    invalidList.length === 0 ? '2458:1798' : '2458:1690';

  return (
    <MobileAppShell
      screenId="P2-INVALID-EPC-DETAIL"
      sourceNodeId={invalidSourceNodeId}
    >
      <AppHeader
        title="Danh sách EPC lỗi"
        subtitle={skuCode}
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Quay lại chi tiết phiếu nhận"
        sourceReference={invalidSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px]">
        {/* Summary Card */}
        <div className="bg-white border border-[#FFC9C9] rounded-[14px] p-[16px] flex items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-[#101828] break-words">
              {skuCode}
            </p>
            {skuName && (
              <p className="mt-[2px] text-[13px] text-[#6A7282] break-words">
                {skuName}
              </p>
            )}
          </div>
          <span className="inline-flex items-center px-[10px] py-[3px] rounded-full bg-[#FFE2E2] text-[#C10007] text-[12px] font-semibold tabular-nums shrink-0">
            {invalidList.length} EPC lỗi
          </span>
        </div>

        {/* Warning Banner (hidden once all invalid EPCs are cleared) */}
        {invalidList.length > 0 && (
          <div className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]">
            <AlertTriangle
              size={18}
              className="text-[#E7000B] shrink-0 mt-[1px]"
            />
            <p className="text-[13px] font-medium leading-[18px] text-[#C10007]">
              Phải xử lý tất cả EPC lỗi trước khi hoàn thành phiếu nhận
            </p>
          </div>
        )}

        {/* Section Header + Select All + Bulk Delete */}
        {invalidList.length > 0 ? (
          <>
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="text-[14px] font-semibold text-[#101828]">
                Danh sách EPC lỗi ({invalidList.length})
              </h2>
              <label className="inline-flex items-center gap-[6px] text-[13px] font-medium text-[#364153] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                  className="w-[18px] h-[18px] accent-[#155DFC]"
                />
                <span>Chọn tất cả</span>
              </label>
            </div>

            {selectedCodes.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="w-full h-[42px] rounded-[10px] bg-[#E7000B] text-white text-[14px] font-semibold flex items-center justify-center gap-[6px] hover:bg-[#C10007] cursor-pointer"
              >
                <Trash2 size={16} />
                <span>Xóa {selectedCodes.length} EPC đã chọn</span>
              </button>
            )}

            <div className="space-y-[10px]">
              {invalidList.map((epc) => {
                const isChecked = selectedCodes.includes(epc.epcCode);
                return (
                  <div
                    key={epc.epcCode}
                    data-invalid-epc-item={epc.epcCode}
                    className="bg-white border border-[#FFC9C9] rounded-[12px] p-[14px] flex items-center gap-[12px]"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOne(epc.epcCode)}
                      aria-label={`Chọn EPC lỗi ${epc.epcCode}`}
                      className="w-[18px] h-[18px] accent-[#155DFC] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                        {epc.epcCode}
                      </p>
                      <p className="mt-[3px] text-[12px] text-[#C10007]">
                        Lý do: {epc.validationReason}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSingle(epc.epcCode)}
                      aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                      className="w-[40px] h-[40px] rounded-[10px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] shrink-0 cursor-pointer"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          /* Cleared Empty State (Node 2458:1798) */
          <div className="bg-white border border-[#B9F8CF] rounded-[14px] py-[36px] px-[20px] flex flex-col items-center text-center">
            <CheckCircle2 size={36} className="text-[#00A63E]" />
            <p className="mt-[12px] text-[15px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ
            </p>
          </div>
        )}
      </main>

      {/* Sticky Footer: Đóng */}
      <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] pt-[12px] pb-[max(16px,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={handleClose}
          className="w-full h-[48px] rounded-[12px] border border-[#D1D5DC] bg-white text-[15px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
        >
          Đóng
        </button>
      </div>
    </MobileAppShell>
  );
};
