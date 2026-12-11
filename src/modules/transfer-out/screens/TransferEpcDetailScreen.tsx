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
import { P1EpcValidationOutcome, RecordedEpc } from '../../../domain/models/transfer';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  flattenRfidLines,
  groupRecordedEpcsBySku,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Valid & Invalid EPC Detail Screen (192:2087, 192:277, 192:2053).
 * - VALID mode: read-only search & inspection of actual recorded valid EPCs (editor or read-only detail).
 * - INVALID mode: selective & single-item deletion of invalid EPCs; hides warning & displays resolved empty state at 0.
 */
export const TransferEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    workingDraft,
    readOnlyDocument,
    epcDetailContext,
    removeInvalidEpcs,
    closeEpcDetail,
  } = useTransferWorkflow();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  const returnPath =
    epcDetailContext?.origin === 'READONLY'
      ? P1_ROUTE_PATHS.READONLY_DETAIL
      : P1_ROUTE_PATHS.EDITOR;

  const sourceEpcs: RecordedEpc[] = useMemo(() => {
    if (!epcDetailContext) return [];
    if (epcDetailContext.origin === 'READONLY' && readOnlyDocument) {
      return flattenRfidLines(readOnlyDocument.rfidLines);
    }
    return workingDraft?.recordedEpcs ?? [];
  }, [epcDetailContext, workingDraft, readOnlyDocument]);

  const group = useMemo(() => {
    if (!epcDetailContext) return null;
    const summary = groupRecordedEpcsBySku(sourceEpcs);
    return (
      summary.allGroups.find((g) => g.skuKey === epcDetailContext.skuKey) ??
      null
    );
  }, [epcDetailContext, sourceEpcs]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(returnPath);
  };

  if (!epcDetailContext) {
    return (
      <MobileAppShell screenId="P1-EPC-DETAIL-FALLBACK">
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy thông tin chi tiết EPC
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isInvalidMode =
    epcDetailContext.mode === 'INVALID' && epcDetailContext.origin === 'EDITOR';
  const normalizedQuery = normalizeVietnameseSearchText(searchQuery);

  const validList = group?.validEpcs ?? [];
  const invalidList = group?.invalidEpcs ?? [];

  const displayedList = (isInvalidMode ? invalidList : validList).filter(
    (epc) => {
      if (!normalizedQuery) return true;
      return normalizeVietnameseSearchText(
        `${epc.epcCode} ${epc.validationReason}`
      ).includes(normalizedQuery);
    }
  );

  const validSelectedCodes = selectedCodes.filter((code) =>
    invalidList.some(
      (epc) => epc.epcCode.toUpperCase() === code.toUpperCase()
    )
  );

  const allVisibleSelected =
    displayedList.length > 0 &&
    displayedList.every((epc) => validSelectedCodes.includes(epc.epcCode));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(displayedList.map((e) => e.epcCode));
      setSelectedCodes((prev) => prev.filter((c) => !visibleSet.has(c)));
    } else {
      const merged = new Set([
        ...validSelectedCodes,
        ...displayedList.map((e) => e.epcCode),
      ]);
      setSelectedCodes(Array.from(merged));
    }
  };

  const toggleSingle = (epcCode: string) => {
    setSelectedCodes((prev) =>
      prev.includes(epcCode)
        ? prev.filter((c) => c !== epcCode)
        : [...prev, epcCode]
    );
  };

  const handleDeleteSelected = () => {
    if (validSelectedCodes.length === 0) return;
    removeInvalidEpcs(validSelectedCodes);
    setSelectedCodes([]);
  };

  const handleDeleteSingle = (epcCode: string) => {
    removeInvalidEpcs([epcCode]);
    setSelectedCodes((prev) => prev.filter((c) => c !== epcCode));
  };

  const renderValidBadge = (epc: RecordedEpc) => {
    if (
      epc.validationOutcome ===
      P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
    ) {
      return (
        <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#FFEDD4] text-[#9F2D00] text-[11px] font-semibold shrink-0">
          Auto-fix sai kho
        </span>
      );
    }
    if (
      epc.validationOutcome === P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
    ) {
      return (
        <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#193CB8] text-[11px] font-semibold shrink-0">
          Đã tìm thấy
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[11px] font-semibold shrink-0">
        Hợp lệ
      </span>
    );
  };

  const sourceNodeId = isInvalidMode
    ? invalidList.length === 0
      ? '192:2053'
      : '192:277'
    : '192:2087';

  return (
    <MobileAppShell
      screenId={
        isInvalidMode ? 'P1-INVALID-EPC-DETAIL' : 'P1-VALID-EPC-DETAIL'
      }
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={isInvalidMode ? 'Xử lý EPC không hợp lệ' : 'Chi tiết EPC'}
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Đóng chi tiết EPC"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 px-[16px] py-[14px] space-y-[14px]">
        {/* SKU Summary Card */}
        {isInvalidMode ? (
          <div className="bg-[#FEF2F2] border border-[#FFC9C9] rounded-[14px] p-[14px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-bold text-[#101828] break-words">
                  {group?.skuCode ?? 'SKU đã xử lý'}
                </p>
                {group?.skuName && (
                  <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center px-[10px] py-[4px] rounded-full bg-[#FEE2E2] text-[#C10007] text-[12px] font-semibold shrink-0 tabular-nums">
                {invalidList.length} EPC lỗi
              </span>
            </div>
            {group && group.validCount > 0 && (
              <p className="mt-[8px] text-[12px] text-[#008236] font-medium">
                SKU này có {group.validCount} EPC hợp lệ sẽ được giữ lại sau khi
                xóa EPC lỗi.
              </p>
            )}
          </div>
        ) : (
          <div className="bg-[#F0FDF4] border border-[#B9F8CF] rounded-[14px] p-[14px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-bold text-[#101828] break-words">
                  {group?.skuCode ?? ''}
                </p>
                {group?.skuName && (
                  <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center px-[10px] py-[4px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0 tabular-nums">
                {validList.length} EPC hợp lệ
              </span>
            </div>
          </div>
        )}

        {/* Warning Banner — Hidden immediately when invalidCount === 0 */}
        {isInvalidMode && invalidList.length > 0 && (
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-[12px] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#92400E]">
            <AlertTriangle size={18} className="shrink-0 mt-[1px]" />
            <span>
              Vui lòng xóa các EPC không hợp lệ để có thể hoàn thành phiếu
              chuyển hàng.
            </span>
          </div>
        )}

        {/* Search EPC Bar */}
        {((isInvalidMode && invalidList.length > 0) ||
          (!isInvalidMode && validList.length > 0)) && (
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
              className="w-full h-[42px] pl-[38px] pr-[34px] rounded-[10px] bg-white border border-[#D1D5DC] text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa tìm kiếm EPC"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {/* Invalid Bulk Selection Bar */}
        {isInvalidMode && invalidList.length > 0 && (
          <div className="flex items-center justify-between gap-[8px] bg-white border border-[#E5E7EB] rounded-[10px] px-[12px] py-[10px]">
            <label className="flex items-center gap-[8px] text-[13px] font-medium text-[#101828] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAll}
                className="w-[18px] h-[18px] accent-[#E7000B] rounded cursor-pointer"
              />
              <span>Chọn tất cả ({displayedList.length})</span>
            </label>

            {validSelectedCodes.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="px-[12px] h-[34px] rounded-[8px] bg-[#E7000B] hover:bg-[#C10007] text-white text-[12px] font-semibold flex items-center gap-[4px] cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Xóa đã chọn ({validSelectedCodes.length})</span>
              </button>
            )}
          </div>
        )}

        {/* EPC List Body */}
        {isInvalidMode && invalidList.length === 0 ? (
          <div
            data-source-node-id="192:2053"
            className="bg-white border border-[#B9F8CF] rounded-[14px] py-[32px] px-[20px] text-center space-y-[8px]"
          >
            <CheckCircle2 size={36} className="text-[#008236] mx-auto" />
            <p className="text-[16px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ
            </p>
            <p className="text-[13px] text-[#4A5565]">
              {group && group.validCount > 0
                ? `${group.validCount} EPC hợp lệ của ${group.skuCode} đã được chuyển sang tab Quét hợp lệ.`
                : 'Bạn có thể đóng màn hình này để quay lại phiếu chuyển hàng.'}
            </p>
          </div>
        ) : displayedList.length === 0 ? (
          <div className="py-[28px] text-center text-[13px] text-[#6A7282]">
            Không tìm thấy EPC khớp với "{searchQuery}".
          </div>
        ) : (
          <div className="space-y-[8px]">
            {displayedList.map((epc) =>
              isInvalidMode ? (
                <div
                  key={epc.epcCode}
                  className="bg-white border border-[#FFC9C9] rounded-[12px] p-[12px] flex items-start gap-[10px]"
                >
                  <input
                    type="checkbox"
                    checked={validSelectedCodes.includes(epc.epcCode)}
                    onChange={() => toggleSingle(epc.epcCode)}
                    aria-label={`Chọn ${epc.epcCode}`}
                    className="w-[18px] h-[18px] mt-[2px] accent-[#E7000B] rounded cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-[6px] flex-wrap">
                      <span className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                        {epc.epcCode}
                      </span>
                      <span className="inline-flex items-center px-[7px] py-[1px] rounded-full bg-[#FEE2E2] text-[#C10007] text-[11px] font-semibold">
                        Lỗi
                      </span>
                    </div>
                    <p className="mt-[4px] text-[12px] text-[#C10007]">
                      {epc.validationReason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSingle(epc.epcCode)}
                    aria-label={`Xóa EPC ${epc.epcCode}`}
                    className="w-[34px] h-[34px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ) : (
                <div
                  key={epc.epcCode}
                  className="bg-white border border-[#E5E7EB] rounded-[12px] p-[12px]"
                >
                  <div className="flex items-center justify-between gap-[8px]">
                    <span className="text-[14px] font-semibold font-mono text-[#101828] break-all">
                      {epc.epcCode}
                    </span>
                    {renderValidBadge(epc)}
                  </div>
                  {epc.validationReason && (
                    <p className="mt-[4px] text-[12px] text-[#9F2D00]">
                      {epc.validationReason}
                    </p>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </main>

      {/* Sticky Bottom Close Action */}
      <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[14px]">
        <button
          type="button"
          onClick={handleClose}
          className="w-full h-[46px] rounded-[12px] bg-[#101828] hover:bg-[#1E2939] text-white text-[15px] font-semibold cursor-pointer transition-colors"
        >
          Đóng
        </button>
      </div>
    </MobileAppShell>
  );
};
