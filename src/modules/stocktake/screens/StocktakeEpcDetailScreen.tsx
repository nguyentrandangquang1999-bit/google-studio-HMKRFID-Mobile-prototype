import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  ExpectedSnapshotEpc,
  ObservedStocktakeEpc,
  StocktakeEpcValidationOutcome,
  StocktakeSkuAnalysisGroup,
} from '../../../domain/models/stocktake';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { revalidateLocationAnalysisAgainstCurrentDomain } from '../services/stocktakeDiscrepancyAnalyzer';
import { reconcileDocumentAcrossLocations } from '../services/stocktakeReconciliationService';
import { formatTwoDigits } from '../services/stocktakeSelectors';
import { useStocktake } from '../state/StocktakeContext';

function getExcessOutcomeReason(epc: ObservedStocktakeEpc): string {
  if (epc.currentStateInconsistent && epc.currentStateWarning) {
    return epc.currentStateWarning;
  }
  switch (epc.outcome) {
    case StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE:
      return 'Từ kho khác — Auto-fix dự kiến: tạo PĐC ngầm (chưa điều chỉnh tồn kho)';
    case StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION:
      return 'Sai vị trí trong cùng kho — dự kiến cập nhật vị trí (chưa điều chỉnh tồn kho)';
    case StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION:
      return 'Chưa gán vị trí trong kho — dự kiến gán vị trí (chưa điều chỉnh tồn kho)';
    case StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE:
      return 'Đang ở trạng thái Mất — dự kiến đề xuất khôi phục (chưa kích hoạt lại)';
    default:
      return epc.reason ?? 'EPC dư ngoài danh sách dự kiến của vị trí';
  }
}

export const StocktakeEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    activeDocument,
    workingAnalysis,
    epcDetailTarget,
    closeEpcDetail,
    removeWorkingInvalidEpcs,
    showToast,
  } = useStocktake();

  // Resolve current SKU group from either workingAnalysis (RESULTS) or document summary (SUMMARY)
  const resolvedGroup = useMemo<StocktakeSkuAnalysisGroup | null>(() => {
    if (!epcDetailTarget) return null;

    if (epcDetailTarget.origin === 'RESULTS') {
      if (!workingAnalysis) return null;
      const locationEntry = activeDocument?.selectedLocations.find(
        (l) => l.locationId === epcDetailTarget.locationId
      );
      const effectiveAnalysis =
        activeDocument && locationEntry
          ? revalidateLocationAnalysisAgainstCurrentDomain(
              dataset,
              activeDocument,
              locationEntry,
              workingAnalysis
            )
          : workingAnalysis;
      return (
        effectiveAnalysis.skuGroups.find(
          (g) => g.skuKey === epcDetailTarget.skuKey
        ) ?? null
      );
    }

    if (!activeDocument) return null;
    const summary =
      activeDocument.finalSummary ??
      reconcileDocumentAcrossLocations(dataset, activeDocument);
    const locBreakdown = summary.locationBreakdowns.find(
      (b) => b.locationId === epcDetailTarget.locationId
    );
    if (!locBreakdown) return null;

    return (
      locBreakdown.matchedGroups.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      locBreakdown.discrepancyGroups.find(
        (g) => g.skuKey === epcDetailTarget.skuKey
      ) ??
      null
    );
  }, [dataset, activeDocument, epcDetailTarget, workingAnalysis]);

  // Remember initial invalid mode + SKU header so clearing all invalid EPCs cleanly renders 2459:1451 resolved screen
  const initialModeRef = useRef<{
    openedAsInvalid: boolean;
    skuCode: string;
    productName: string;
  } | null>(null);

  if (!initialModeRef.current && resolvedGroup) {
    initialModeRef.current = {
      openedAsInvalid: resolvedGroup.discrepancyKind === 'INVALID',
      skuCode: resolvedGroup.skuCode,
      productName: resolvedGroup.productName,
    };
  }

  const isInvalidResolutionView = Boolean(
    epcDetailTarget?.origin === 'RESULTS' &&
      initialModeRef.current?.openedAsInvalid
  );

  const [selectedInvalidCodes, setSelectedInvalidCodes] = useState<string[]>(
    []
  );
  const [matchedSearchQuery, setMatchedSearchQuery] = useState('');
  const [shortageTab, setShortageTab] = useState<'ACTUAL' | 'MISSING'>(
    epcDetailTarget?.initialShortageTab ?? 'ACTUAL'
  );
  const [mixedTab, setMixedTab] = useState<'ACTUAL' | 'MISSING' | 'EXCESS'>(
    'ACTUAL'
  );

  const handleClose = () => {
    const returnPath =
      epcDetailTarget?.origin === 'SUMMARY'
        ? P5_ROUTE_PATHS.SUMMARY
        : P5_ROUTE_PATHS.RESULTS;
    closeEpcDetail();
    onNavigate(returnPath);
  };

  if (!epcDetailTarget || (!resolvedGroup && !isInvalidResolutionView)) {
    return (
      <MobileAppShell screenId="P5_EPC_DETAIL" sourceNodeId="2459:854">
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
          <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] h-[56px] flex items-center gap-[12px]">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Quay lại"
              className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="text-[18px] font-semibold text-[#171717]">
              Danh sách EPC
            </h1>
          </header>
          <div className="flex-1 flex flex-col items-center justify-center px-[24px] text-center">
            <p className="text-[15px] font-medium text-[#525252]">
              Không tìm thấy dữ liệu EPC cho SKU đã chọn.
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-[16px] h-[44px] px-[20px] rounded-[12px] bg-[#171717] text-white text-[14px] font-medium cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 1: INVALID EPC RESOLUTION (2459:1409 & 2459:1451)
  // =========================================================================
  if (isInvalidResolutionView) {
    const invalidEpcs = resolvedGroup?.invalidObservedEpcs ?? [];
    const invalidCount = invalidEpcs.length;
    const validCount = resolvedGroup?.validObservedEpcs.length ?? 0;
    const expectedCount = resolvedGroup?.expectedEpcs.length ?? 0;
    const skuCode =
      resolvedGroup?.skuCode ?? initialModeRef.current?.skuCode ?? 'SKU';
    const productName =
      resolvedGroup?.productName ?? initialModeRef.current?.productName ?? '';

    const activeSelected = selectedInvalidCodes.filter((code) =>
      invalidEpcs.some((e) => e.epcCode === code)
    );
    const allSelected =
      invalidCount > 0 && activeSelected.length === invalidCount;

    const toggleOne = (code: string) => {
      setSelectedInvalidCodes((prev) =>
        prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
      );
    };

    const toggleAll = () => {
      if (allSelected) {
        setSelectedInvalidCodes([]);
      } else {
        setSelectedInvalidCodes(invalidEpcs.map((e) => e.epcCode));
      }
    };

    const handleDeleteSingle = (code: string) => {
      removeWorkingInvalidEpcs([code]);
      setSelectedInvalidCodes((prev) => prev.filter((c) => c !== code));
      showToast(`Đã xóa EPC không hợp lệ ${code} khỏi kết quả quét.`);
    };

    const handleDeleteSelected = () => {
      if (activeSelected.length === 0) return;
      const count = activeSelected.length;
      removeWorkingInvalidEpcs(activeSelected);
      setSelectedInvalidCodes([]);
      showToast(`Đã xóa ${count} EPC không hợp lệ khỏi kết quả quét.`);
    };

    return (
      <MobileAppShell
        screenId="P5_EPC_DETAIL_INVALID"
        sourceNodeId={invalidCount === 0 ? '2459:1451' : '2459:1409'}
      >
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
        {/* Header */}
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại kết quả quét"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              Danh sách EPC lỗi
            </h1>
            <p className="text-[12px] text-[#737373] truncate">{skuCode}</p>
          </div>
        </header>

        <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
          {/* Summary Card */}
          <div className="rounded-[16px] border border-[#FFC9C9] bg-white p-[16px]">
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {skuCode}
                </p>
                {productName && (
                  <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                    {productName}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] text-[12px] font-semibold tabular-nums ${
                  invalidCount > 0
                    ? 'bg-[#E7000B] text-white'
                    : 'bg-[#DCFCE7] text-[#008236]'
                }`}
              >
                {invalidCount} EPC lỗi
              </span>
            </div>

            {(expectedCount > 0 || validCount > 0) && (
              <div className="mt-[10px] pt-[10px] border-t border-[#F5F5F5] flex items-center gap-[16px] text-[13px] text-[#525252]">
                <span>
                  Dự kiến:{' '}
                  <strong className="text-[#171717] tabular-nums">
                    {expectedCount}
                  </strong>
                </span>
                <span>
                  Hợp lệ được giữ lại:{' '}
                  <strong className="text-[#008236] tabular-nums">
                    {validCount}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Conditional Blocking Warning Banner (hidden when 0 invalid remain) */}
          {invalidCount > 0 && (
            <div className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px]">
              <AlertTriangle
                size={18}
                className="text-[#C10007] shrink-0 mt-[1px]"
                aria-hidden="true"
              />
              <p className="text-[13px] leading-[18px] text-[#C10007] font-medium">
                Phải xử lý tất cả EPC lỗi trước khi xác nhận kết quả quét
              </p>
            </div>
          )}

          {/* Section Title + Select All / Bulk Delete */}
          <div className="flex items-center justify-between gap-[8px]">
            <h2 className="text-[15px] font-semibold text-[#171717] tabular-nums">
              Danh sách EPC lỗi ({invalidCount})
            </h2>

            {invalidCount > 0 && (
              <div className="flex items-center gap-[10px]">
                <label className="inline-flex items-center gap-[6px] text-[13px] font-medium text-[#525252] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    className="w-[16px] h-[16px] rounded accent-[#E7000B] cursor-pointer"
                  />
                  Chọn tất cả
                </label>
              </div>
            )}
          </div>

          {activeSelected.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="w-full h-[42px] rounded-[12px] bg-[#E7000B] text-white text-[14px] font-medium flex items-center justify-center gap-[8px] hover:bg-[#C10007] cursor-pointer"
            >
              <Trash2 size={16} />
              Xóa {activeSelected.length} EPC đã chọn
            </button>
          )}

          {/* Invalid List or Resolved Empty State (2459:1451) */}
          {invalidCount === 0 ? (
            <div className="rounded-[16px] border border-[#B9F8CF] bg-white px-[20px] py-[36px] flex flex-col items-center text-center">
              <div className="w-[52px] h-[52px] rounded-full bg-[#DCFCE7] text-[#00A63E] flex items-center justify-center">
                <CheckCircle2 size={28} />
              </div>
              <p className="mt-[12px] text-[15px] font-semibold text-[#008236]">
                Đã xử lý hết EPC không hợp lệ
              </p>
              <p className="mt-[4px] text-[13px] text-[#525252] max-w-[280px]">
                Các EPC lỗi đã được gỡ khỏi kết quả quét hiện tại. Dữ liệu EPC
                gốc và các EPC hợp lệ vẫn được bảo toàn.
              </p>
            </div>
          ) : (
            <div className="space-y-[10px]">
              {invalidEpcs.map((epc) => {
                const checked = activeSelected.includes(epc.epcCode);
                return (
                  <div
                    key={epc.epcCode}
                    className="rounded-[14px] border border-[#FFC9C9] bg-white px-[14px] py-[12px] flex items-start gap-[10px]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(epc.epcCode)}
                      aria-label={`Chọn EPC ${epc.epcCode}`}
                      className="mt-[3px] w-[17px] h-[17px] rounded accent-[#E7000B] shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[13px] font-semibold text-[#171717] break-all">
                        {epc.epcCode}
                      </p>
                      <p className="mt-[4px] text-[12px] leading-[17px] text-[#C10007]">
                        Lý do: {epc.reason ?? 'EPC không hợp lệ'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSingle(epc.epcCode)}
                      aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                      className="w-[34px] h-[34px] rounded-[10px] text-[#E7000B] hover:bg-[#FEF2F2] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </div>
      </MobileAppShell>
    );
  }

  // Non-invalid group guaranteed present below
  const group = resolvedGroup!;
  const expectedCount = group.expectedEpcs.length;
  const actualCount = group.validObservedEpcs.length;
  const missingSet = new Set(group.missingEpcIds);
  const excessSet = new Set(group.excessEpcIds);

  const missingEpcs: ExpectedSnapshotEpc[] = group.expectedEpcs.filter((e) =>
    missingSet.has(e.epcId)
  );
  const excessEpcs: ObservedStocktakeEpc[] = group.validObservedEpcs.filter(
    (e) => Boolean(e.epcId && excessSet.has(e.epcId))
  );

  // =========================================================================
  // MODE 2: UNSCANNED SKU EPC DETAIL (2459:1321)
  // =========================================================================
  if (group.discrepancyKind === 'UNSCANNED') {
    return (
      <MobileAppShell screenId="P5_EPC_DETAIL_UNSCANNED" sourceNodeId="2459:1321">
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              Danh sách EPC chưa quét
            </h1>
            <p className="text-[12px] text-[#737373] truncate">
              {group.skuCode}
            </p>
          </div>
        </header>

        <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
          <div className="rounded-[16px] border border-[#E5E5E5] bg-white p-[16px]">
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {group.skuCode}
                </p>
                <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                  {group.productName}
                </p>
              </div>
              <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#F5F5F5] text-[#525252] text-[12px] font-semibold">
                Chưa quét
              </span>
            </div>

            <div className="mt-[12px] pt-[10px] border-t border-[#F5F5F5] grid grid-cols-3 gap-[8px] text-center">
              <div className="rounded-[10px] bg-[#FAFAFA] py-[8px]">
                <p className="text-[11px] text-[#737373]">Dự kiến</p>
                <p className="text-[15px] font-bold text-[#171717] tabular-nums">
                  {expectedCount}
                </p>
              </div>
              <div className="rounded-[10px] bg-[#FAFAFA] py-[8px]">
                <p className="text-[11px] text-[#737373]">Thực tế</p>
                <p className="text-[15px] font-bold text-[#525252] tabular-nums">
                  0
                </p>
              </div>
              <div className="rounded-[10px] bg-[#FFFBEB] py-[8px]">
                <p className="text-[11px] text-[#BB4D00]">Thiếu</p>
                <p className="text-[15px] font-bold text-[#BB4D00] tabular-nums">
                  {missingEpcs.length}
                </p>
              </div>
            </div>
          </div>

          <h2 className="text-[15px] font-semibold text-[#171717] tabular-nums">
            Danh sách EPC thiếu ({missingEpcs.length})
          </h2>

          <div className="space-y-[8px]">
            {missingEpcs.map((epc, idx) => (
              <div
                key={epc.epcId}
                className="rounded-[12px] border border-[#E5E5E5] bg-white px-[14px] py-[12px] flex items-center gap-[10px]"
              >
                <span className="w-[26px] h-[26px] rounded-[8px] bg-[#F5F5F5] text-[#525252] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                  {formatTwoDigits(idx + 1)}
                </span>
                <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                  {epc.epcCode}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[10px] flex items-start gap-[8px] text-[12px] leading-[18px] text-[#1C398E]">
            <Info size={15} className="shrink-0 mt-[2px] text-[#1447E6]" />
            <span>
              Dữ liệu Snapshot tồn kho dự kiến trong các vị trí đã chọn.
            </span>
          </div>
        </div>

        <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 3: MATCHED SKU EPC DETAIL (2459:854)
  // =========================================================================
  if (group.discrepancyKind === 'MATCHED') {
    const normalizedSearch = matchedSearchQuery.trim().toLowerCase();
    const filteredMatched = group.validObservedEpcs.filter((e) =>
      normalizedSearch
        ? e.epcCode.toLowerCase().includes(normalizedSearch)
        : true
    );

    return (
      <MobileAppShell screenId="P5_EPC_DETAIL_MATCHED" sourceNodeId="2459:854">
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              Danh sách EPC
            </h1>
            <p className="text-[12px] text-[#737373] truncate">
              {group.skuCode}
            </p>
          </div>
        </header>

        <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
          {/* Green Summary Card */}
          <div className="rounded-[16px] border border-[#B9F8CF] bg-white p-[16px]">
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {group.skuCode}
                </p>
                <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                  {group.productName}
                </p>
              </div>
              <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold">
                Đủ
              </span>
            </div>
            <p className="mt-[10px] pt-[10px] border-t border-[#F5F5F5] text-[13px] text-[#525252] tabular-nums">
              Dự kiến:{' '}
              <strong className="text-[#171717]">{expectedCount}</strong> • Thực
              tế: <strong className="text-[#008236]">{actualCount}</strong>
            </p>
          </div>

          <h2 className="text-[15px] font-semibold text-[#171717] tabular-nums">
            Danh sách EPC đủ ({group.validObservedEpcs.length})
          </h2>

          {/* Search Input */}
          <div className="relative">
            <Search
              size={16}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#737373] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={matchedSearchQuery}
              onChange={(e) => setMatchedSearchQuery(e.target.value)}
              placeholder="Tìm kiếm EPC"
              className="w-full h-[42px] pl-[36px] pr-[12px] rounded-[12px] border border-[#D4D4D4] bg-white text-[14px] text-[#171717] placeholder:text-[#A3A3A3] focus:outline-none focus:border-[#171717]"
            />
          </div>

          {/* Matched Rows */}
          {filteredMatched.length === 0 ? (
            <div className="rounded-[14px] border border-dashed border-[#D4D4D4] bg-white py-[28px] px-[16px] text-center text-[13px] text-[#737373]">
              Không tìm thấy EPC phù hợp với từ khóa.
            </div>
          ) : (
            <div className="space-y-[8px]">
              {filteredMatched.map((epc, idx) => (
                <div
                  key={epc.epcCode}
                  className={`rounded-[12px] border bg-white px-[14px] py-[12px] space-y-[6px] ${
                    epc.currentStateInconsistent
                      ? 'border-[#FEE685]'
                      : 'border-[#B9F8CF]'
                  }`}
                >
                  <div className="flex items-center gap-[10px]">
                    <span className="w-[26px] h-[26px] rounded-[8px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                      {formatTwoDigits(idx + 1)}
                    </span>
                    <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                      {epc.epcCode}
                    </p>
                  </div>
                  {epc.currentStateInconsistent && epc.currentStateWarning && (
                    <p className="pl-[36px] text-[12px] leading-[17px] text-[#BB4D00]">
                      {epc.currentStateWarning}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 4: SHORTAGE SKU EPC DETAIL (2459:945 & 2459:1036)
  // =========================================================================
  if (group.discrepancyKind === 'SHORTAGE') {
    return (
      <MobileAppShell
        screenId="P5_EPC_DETAIL_SHORTAGE"
        sourceNodeId={shortageTab === 'MISSING' ? '2459:1036' : '2459:945'}
      >
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              Danh sách EPC
            </h1>
            <p className="text-[12px] text-[#737373] truncate">
              {group.skuCode}
            </p>
          </div>
        </header>

        <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
          {/* Amber Summary Card */}
          <div className="rounded-[16px] border border-[#FEE685] bg-[#FFFBEB] p-[16px]">
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {group.skuCode}
                </p>
                <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                  {group.productName}
                </p>
              </div>
              <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-white border border-[#FEE685] text-[#BB4D00] text-[12px] font-semibold tabular-nums">
                Thiếu: {missingEpcs.length} EPC
              </span>
            </div>

            <p className="mt-[10px] pt-[10px] border-t border-[#FEE685]/70 text-[13px] text-[#525252] tabular-nums">
              Dự kiến:{' '}
              <strong className="text-[#171717]">{expectedCount}</strong> • Thực
              tế: <strong className="text-[#008236]">{actualCount}</strong>
            </p>

            {group.pendingMarkLostCount > 0 && (
              <div className="mt-[10px] rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[8px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#1C398E]">
                <Info
                  size={14}
                  className="shrink-0 mt-[2px] text-[#1447E6]"
                  aria-hidden="true"
                />
                <span>
                  {group.pendingMarkLostCount} EPC &ldquo;Active&rdquo; &amp; ở
                  vị trí cũ sẽ &ldquo;Mất&rdquo; khi gửi duyệt
                </span>
              </div>
            )}

            {group.staleStateMissingCount > 0 && (
              <div className="mt-[8px] rounded-[10px] border border-[#FEE685] bg-white px-[12px] py-[8px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#BB4D00]">
                <AlertTriangle
                  size={14}
                  className="shrink-0 mt-[2px] text-[#BB4D00]"
                  aria-hidden="true"
                />
                <span>
                  {group.staleStateMissingCount} EPC thiếu đã thay đổi trạng
                  thái/vị trí sau Snapshot — không đề xuất đánh dấu Mất.
                </span>
              </div>
            )}
          </div>

          <h2 className="text-[15px] font-semibold text-[#171717]">
            Danh sách EPCs (Thực tế/Thiếu)
          </h2>

          {/* 2 Tabs: Thực tế / Thiếu */}
          <div className="grid grid-cols-2 gap-[8px] rounded-[12px] bg-[#E5E5E5]/70 p-[4px]">
            <button
              type="button"
              onClick={() => setShortageTab('ACTUAL')}
              className={`h-[38px] rounded-[10px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                shortageTab === 'ACTUAL'
                  ? 'bg-white text-[#171717] shadow-xs'
                  : 'text-[#525252]'
              }`}
            >
              Thực tế ({actualCount})
            </button>
            <button
              type="button"
              onClick={() => setShortageTab('MISSING')}
              className={`h-[38px] rounded-[10px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                shortageTab === 'MISSING'
                  ? 'bg-white text-[#BB4D00] shadow-xs'
                  : 'text-[#525252]'
              }`}
            >
              Thiếu ({missingEpcs.length})
            </button>
          </div>

          {shortageTab === 'ACTUAL' ? (
            group.validObservedEpcs.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-[#D4D4D4] bg-white py-[28px] px-[16px] text-center text-[13px] text-[#737373]">
                Chưa quét được EPC thực tế nào cho SKU này.
              </div>
            ) : (
              <div className="space-y-[8px]">
                {group.validObservedEpcs.map((epc, idx) => (
                  <div
                    key={epc.epcCode}
                    className={`rounded-[12px] border bg-white px-[14px] py-[12px] space-y-[6px] ${
                      epc.currentStateInconsistent
                        ? 'border-[#FEE685]'
                        : 'border-[#E5E5E5]'
                    }`}
                  >
                    <div className="flex items-center gap-[10px]">
                      <span className="w-[26px] h-[26px] rounded-[8px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                        {formatTwoDigits(idx + 1)}
                      </span>
                      <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                        {epc.epcCode}
                      </p>
                    </div>
                    {epc.currentStateInconsistent && epc.currentStateWarning && (
                      <p className="pl-[36px] text-[12px] leading-[17px] text-[#BB4D00]">
                        {epc.currentStateWarning}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              <div className="space-y-[8px]">
                {missingEpcs.map((epc, idx) => (
                  <div
                    key={epc.epcId}
                    className="rounded-[12px] border border-[#FEE685] bg-white px-[14px] py-[12px] flex items-center gap-[10px]"
                  >
                    <span className="w-[26px] h-[26px] rounded-[8px] bg-[#FFFBEB] text-[#BB4D00] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                      {formatTwoDigits(idx + 1)}
                    </span>
                    <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                      {epc.epcCode}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[10px] flex items-start gap-[8px] text-[12px] leading-[18px] text-[#1C398E]">
                <Info size={15} className="shrink-0 mt-[2px] text-[#1447E6]" />
                <span>
                  Dữ liệu Snapshot tồn kho dự kiến trong các vị trí đã chọn
                </span>
              </div>
            </>
          )}
        </div>

        <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 5: EXCESS SKU EPC DETAIL (2459:1102)
  // =========================================================================
  if (group.discrepancyKind === 'EXCESS') {
    const matchedEpcs = group.validObservedEpcs.filter(
      (e) => !(e.epcId && excessSet.has(e.epcId))
    );

    return (
      <MobileAppShell screenId="P5_EPC_DETAIL_EXCESS" sourceNodeId="2459:1102">
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
        <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Quay lại"
            className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
              Danh sách EPC
            </h1>
            <p className="text-[12px] text-[#737373] truncate">
              {group.skuCode}
            </p>
          </div>
        </header>

        <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
          {/* Orange Summary Card */}
          <div className="rounded-[16px] border border-[#FFD6A8] bg-[#FFF7ED] p-[16px]">
            <div className="flex items-start justify-between gap-[10px]">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#171717] truncate">
                  {group.skuCode}
                </p>
                <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                  {group.productName}
                </p>
              </div>
              <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-white border border-[#FFD6A8] text-[#CA3500] text-[12px] font-semibold tabular-nums">
                Dư: {excessEpcs.length} EPC
              </span>
            </div>

            <p className="mt-[10px] pt-[10px] border-t border-[#FFD6A8]/70 text-[13px] text-[#525252] tabular-nums">
              Dự kiến:{' '}
              <strong className="text-[#171717]">{expectedCount}</strong> • Thực
              tế: <strong className="text-[#008236]">{actualCount}</strong>
            </p>
          </div>

          <h2 className="text-[15px] font-semibold text-[#171717] tabular-nums">
            Danh sách EPC dư ({excessEpcs.length})
          </h2>

          <div className="space-y-[8px]">
            {excessEpcs.map((epc, idx) => (
              <div
                key={epc.epcCode}
                className="rounded-[12px] border border-[#FFD6A8] bg-white px-[14px] py-[12px] space-y-[4px]"
              >
                <div className="flex items-center gap-[10px]">
                  <span className="w-[26px] h-[26px] rounded-[8px] bg-[#FFF7ED] text-[#CA3500] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {formatTwoDigits(idx + 1)}
                  </span>
                  <p className="font-mono text-[13px] font-semibold text-[#171717] break-all">
                    {epc.epcCode}
                  </p>
                </div>
                <p className="pl-[36px] text-[12px] leading-[17px] text-[#1C398E]">
                  {getExcessOutcomeReason(epc)}
                </p>
              </div>
            ))}
          </div>

          {matchedEpcs.length > 0 && (
            <div className="pt-[6px] space-y-[8px]">
              <h3 className="text-[14px] font-semibold text-[#525252] tabular-nums">
                EPC khớp dự kiến ({matchedEpcs.length})
              </h3>
              {matchedEpcs.map((epc, idx) => (
                <div
                  key={epc.epcCode}
                  className={`rounded-[12px] border bg-white px-[14px] py-[10px] space-y-[6px] ${
                    epc.currentStateInconsistent
                      ? 'border-[#FEE685]'
                      : 'border-[#E5E5E5]'
                  }`}
                >
                  <div className="flex items-center gap-[10px]">
                    <span className="w-[24px] h-[24px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                      {formatTwoDigits(idx + 1)}
                    </span>
                    <p className="font-mono text-[13px] text-[#171717] break-all">
                      {epc.epcCode}
                    </p>
                  </div>
                  {epc.currentStateInconsistent && epc.currentStateWarning && (
                    <p className="pl-[34px] text-[12px] leading-[17px] text-[#BB4D00]">
                      {epc.currentStateWarning}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
          >
            Đóng
          </button>
        </footer>
      </div>
      </MobileAppShell>
    );
  }

  // =========================================================================
  // MODE 6: MIXED_DISCREPANCY (both missing and excess by EPC identity — never net to zero!)
  // =========================================================================
  return (
    <MobileAppShell screenId="P5_EPC_DETAIL_MIXED" sourceNodeId="2459:1102">
      <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
      <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] py-[10px] flex items-center gap-[12px]">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Quay lại"
          className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0">
          <h1 className="text-[17px] font-semibold leading-[22px] text-[#171717] truncate">
            Danh sách EPC
          </h1>
          <p className="text-[12px] text-[#737373] truncate">{group.skuCode}</p>
        </div>
      </header>

      <div className="flex-1 px-[16px] py-[16px] space-y-[14px]">
        <div className="rounded-[16px] border border-[#FFD6A8] bg-[#FFF7ED] p-[16px]">
          <div className="flex items-start justify-between gap-[10px]">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[#171717] truncate">
                {group.skuCode}
              </p>
              <p className="text-[12px] text-[#525252] truncate mt-[2px]">
                {group.productName}
              </p>
            </div>
            <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-white border border-[#FFD6A8] text-[#CA3500] text-[12px] font-semibold">
              Dư &amp; Thiếu
            </span>
          </div>

          <div className="mt-[10px] pt-[10px] border-t border-[#FFD6A8]/70 grid grid-cols-4 gap-[6px] text-center text-[12px]">
            <div>
              <p className="text-[#737373]">Dự kiến</p>
              <p className="font-bold text-[#171717] tabular-nums">
                {expectedCount}
              </p>
            </div>
            <div>
              <p className="text-[#737373]">Thực tế</p>
              <p className="font-bold text-[#008236] tabular-nums">
                {actualCount}
              </p>
            </div>
            <div>
              <p className="text-[#BB4D00]">Thiếu</p>
              <p className="font-bold text-[#BB4D00] tabular-nums">
                {missingEpcs.length}
              </p>
            </div>
            <div>
              <p className="text-[#CA3500]">Dư</p>
              <p className="font-bold text-[#CA3500] tabular-nums">
                {excessEpcs.length}
              </p>
            </div>
          </div>
        </div>

        {/* 3 Tabs: Thực tế / Thiếu / Dư */}
        <div className="grid grid-cols-3 gap-[6px] rounded-[12px] bg-[#E5E5E5]/70 p-[4px]">
          <button
            type="button"
            onClick={() => setMixedTab('ACTUAL')}
            className={`h-[36px] rounded-[10px] text-[12px] font-semibold transition-colors cursor-pointer tabular-nums ${
              mixedTab === 'ACTUAL'
                ? 'bg-white text-[#171717] shadow-xs'
                : 'text-[#525252]'
            }`}
          >
            Thực tế ({actualCount})
          </button>
          <button
            type="button"
            onClick={() => setMixedTab('MISSING')}
            className={`h-[36px] rounded-[10px] text-[12px] font-semibold transition-colors cursor-pointer tabular-nums ${
              mixedTab === 'MISSING'
                ? 'bg-white text-[#BB4D00] shadow-xs'
                : 'text-[#525252]'
            }`}
          >
            Thiếu ({missingEpcs.length})
          </button>
          <button
            type="button"
            onClick={() => setMixedTab('EXCESS')}
            className={`h-[36px] rounded-[10px] text-[12px] font-semibold transition-colors cursor-pointer tabular-nums ${
              mixedTab === 'EXCESS'
                ? 'bg-white text-[#CA3500] shadow-xs'
                : 'text-[#525252]'
            }`}
          >
            Dư ({excessEpcs.length})
          </button>
        </div>

        {mixedTab === 'ACTUAL' && (
          <div className="space-y-[8px]">
            {group.validObservedEpcs.map((epc, idx) => (
              <div
                key={epc.epcCode}
                className={`rounded-[12px] border bg-white px-[14px] py-[12px] space-y-[6px] ${
                  epc.currentStateInconsistent
                    ? 'border-[#FEE685]'
                    : 'border-[#E5E5E5]'
                }`}
              >
                <div className="flex items-center gap-[10px]">
                  <span className="w-[26px] h-[26px] rounded-[8px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {formatTwoDigits(idx + 1)}
                  </span>
                  <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                    {epc.epcCode}
                  </p>
                </div>
                {epc.currentStateInconsistent && epc.currentStateWarning && (
                  <p className="pl-[36px] text-[12px] leading-[17px] text-[#BB4D00]">
                    {epc.currentStateWarning}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {mixedTab === 'MISSING' && (
          <>
            <div className="space-y-[8px]">
              {missingEpcs.map((epc, idx) => (
                <div
                  key={epc.epcId}
                  className="rounded-[12px] border border-[#FEE685] bg-white px-[14px] py-[12px] flex items-center gap-[10px]"
                >
                  <span className="w-[26px] h-[26px] rounded-[8px] bg-[#FFFBEB] text-[#BB4D00] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {formatTwoDigits(idx + 1)}
                  </span>
                  <p className="font-mono text-[13px] font-medium text-[#171717] break-all">
                    {epc.epcCode}
                  </p>
                </div>
              ))}
            </div>
            <div className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[10px] flex items-start gap-[8px] text-[12px] leading-[18px] text-[#1C398E]">
              <Info size={15} className="shrink-0 mt-[2px] text-[#1447E6]" />
              <span>
                Dữ liệu Snapshot tồn kho dự kiến trong các vị trí đã chọn
              </span>
            </div>
          </>
        )}

        {mixedTab === 'EXCESS' && (
          <div className="space-y-[8px]">
            {excessEpcs.map((epc, idx) => (
              <div
                key={epc.epcCode}
                className="rounded-[12px] border border-[#FFD6A8] bg-white px-[14px] py-[12px] space-y-[4px]"
              >
                <div className="flex items-center gap-[10px]">
                  <span className="w-[26px] h-[26px] rounded-[8px] bg-[#FFF7ED] text-[#CA3500] text-[12px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {formatTwoDigits(idx + 1)}
                  </span>
                  <p className="font-mono text-[13px] font-semibold text-[#171717] break-all">
                    {epc.epcCode}
                  </p>
                </div>
                <p className="pl-[36px] text-[12px] leading-[17px] text-[#1C398E]">
                  {getExcessOutcomeReason(epc)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <footer className="sticky bottom-0 z-10 bg-white border-t border-[#E5E5E5] px-[16px] py-[12px]">
        <button
          type="button"
          onClick={handleClose}
          className="w-full h-[46px] rounded-[12px] border border-[#D4D4D4] bg-white text-[#171717] text-[15px] font-medium hover:bg-[#F5F5F5] cursor-pointer"
        >
          Đóng
        </button>
      </footer>
    </div>
    </MobileAppShell>
  );
};
