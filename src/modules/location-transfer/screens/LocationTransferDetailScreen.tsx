import { ArrowRight, MapPin, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcSequenceBadge,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { formatStocktakeDateTime } from '../../stocktake/services/stocktakeSelectors';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  getNormalizedLocationTransfersForWarehouse,
  groupMovedEpcsBySku,
} from '../services/locationTransferListSelectors';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * Phase 08 Refinement #13 (REQ-07):
 * Strictly Read-Only Completed Movement Detail Screen (/locations/transfer/detail).
 * - Displays document code, completed timestamp, actor, destination scope, truthful source summary,
 *   and SKU-grouped moved EPCs with per-EPC source location and copy button.
 * - ZERO edit, delete, add, cancel, or re-scan actions.
 */
export const LocationTransferDetailScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate }) => {
  const { dataset, selectedHistoryOperationId, closeMovementDetail } =
    useLocationTransfer();
  const [searchQuery, setSearchQuery] = useState('');
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const summary = useMemo(() => {
    if (!selectedHistoryOperationId) return null;
    const list = getNormalizedLocationTransfersForWarehouse(
      dataset,
      activeWarehouse.id
    );
    return (
      list.find((item) => item.operationId === selectedHistoryOperationId) ??
      null
    );
  }, [dataset, activeWarehouse.id, selectedHistoryOperationId]);

  const skuGroups = useMemo(
    () => (summary ? groupMovedEpcsBySku(summary) : []),
    [summary]
  );

  const filteredGroups = useMemo(() => {
    const norm = normalizeVietnameseSearchText(searchQuery);
    if (!norm) return skuGroups;
    return skuGroups
      .map((group) => {
        const skuMatched =
          normalizeVietnameseSearchText(group.skuCode).includes(norm) ||
          normalizeVietnameseSearchText(group.skuName).includes(norm);
        if (skuMatched) return group;
        const matchedEpcs = group.epcs.filter(
          (e) =>
            normalizeVietnameseSearchText(e.epcCode).includes(norm) ||
            normalizeVietnameseSearchText(e.sourceLocationPath).includes(norm)
        );
        if (matchedEpcs.length === 0) return null;
        return {
          ...group,
          epcs: matchedEpcs,
          count: matchedEpcs.length,
        };
      })
      .filter((g): g is NonNullable<typeof g> => Boolean(g));
  }, [skuGroups, searchQuery]);

  const handleReturnToList = () => {
    closeMovementDetail();
    onNavigate(P3_ROUTE_PATHS.LIST);
  };

  useEffect(() => {
    if (!summary) {
      onNavigate(P3_ROUTE_PATHS.LIST);
    }
  }, [summary, onNavigate]);

  if (!summary) {
    return (
      <MobileAppShell
        screenId="P3-LOCATION-TRANSFER-DETAIL-EMPTY"
        sourceNodeId="REFINEMENT_13_P3_DETAIL"
      >
        <AppHeader
          title="Chi tiết Chuyển vị trí"
          variant="submenu"
          onBack={handleReturnToList}
          backAriaLabel="Quay lại danh sách chuyển vị trí"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy thông tin phiếu chuyển vị trí
          </p>
          <button
            type="button"
            onClick={handleReturnToList}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách
          </button>
        </main>
      </MobileAppShell>
    );
  }

  return (
    <MobileAppShell
      screenId="P3-LOCATION-TRANSFER-DETAIL"
      sourceNodeId="REFINEMENT_13_P3_DETAIL"
    >
      <AppHeader
        title="Chi tiết Chuyển vị trí"
        subtitle={summary.documentCode}
        variant="submenu"
        onBack={handleReturnToList}
        backAriaLabel="Quay lại danh sách chuyển vị trí"
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[110px] space-y-[14px]">
        <EpcInlineFeedbackToast feedback={feedback} />

        {/* Status & Metadata Card */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] space-y-[12px]">
          <div className="flex items-center justify-between gap-[10px]">
            <span className="text-[17px] font-bold text-[#101828]">
              {summary.documentCode}
            </span>
            <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] text-[12px] font-semibold text-[#1447E6]">
              Đã hoàn thành
            </span>
          </div>

          <div className="pt-[10px] border-t border-[#F3F4F6] grid grid-cols-2 gap-[12px]">
            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">
                Thời gian thực hiện
              </p>
              <p className="mt-[2px] text-[13px] font-semibold text-[#101828] tabular-nums">
                {formatStocktakeDateTime(summary.completedAt)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">
                Người thực hiện
              </p>
              <p className="mt-[2px] text-[13px] font-semibold text-[#101828]">
                {summary.actorName}
              </p>
            </div>
          </div>

          <div className="pt-[10px] border-t border-[#F3F4F6] grid grid-cols-2 gap-[12px]">
            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">
                Tổng SKU đã chuyển
              </p>
              <p className="mt-[2px] text-[16px] font-bold text-[#101828] tabular-nums">
                {formatCountTwoDigits(summary.distinctSkuCount)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">
                Tổng EPC đã chuyển
              </p>
              <p className="mt-[2px] text-[16px] font-bold text-[#008236] tabular-nums">
                {formatCountTwoDigits(summary.movedCount)}
              </p>
            </div>
          </div>
        </section>

        {/* Destination & Source Scope Summary */}
        <section className="rounded-[14px] border border-[#DBEAFE] bg-[#EFF6FF]/75 p-[14px] space-y-[8px]">
          <div className="flex items-center gap-[6px] text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
            <MapPin size={14} className="text-[#155DFC] shrink-0" />
            <span>Vị trí đích · Cấp {summary.destinationScopeLabel}</span>
          </div>
          <p className="text-[14px] font-semibold text-[#101828] break-words">
            {summary.destinationLocationPath}
          </p>
          <div className="pt-[6px] border-t border-[#DBEAFE] flex items-start gap-[6px] text-[12px] text-[#364153]">
            <ArrowRight size={14} className="shrink-0 mt-[2px] text-[#6A7282]" />
            <span className="break-words">
              Vị trí nguồn: <strong>{summary.sourceLocationSummary}</strong>
            </span>
          </div>
        </section>

        {/* SKU-Grouped Moved EPC List (Read-Only) */}
        <section className="space-y-[10px]">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#101828]">
              Danh sách SKU &amp; EPC đã chuyển ({summary.movedCount} EPC)
            </h2>
          </div>

          <div className="relative">
            <Search
              size={16}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã SKU, mã EPC hoặc vị trí nguồn..."
              className="w-full h-[42px] pl-[36px] pr-[36px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[28px] h-[28px] rounded-[6px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {filteredGroups.length === 0 ? (
            <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[28px] text-center">
              <p className="text-[13px] text-[#6A7282]">
                Không tìm thấy SKU hoặc EPC phù hợp.
              </p>
            </div>
          ) : (
            <div className="space-y-[12px]">
              {filteredGroups.map((group) => (
                <div
                  key={group.skuId}
                  className="rounded-[14px] border border-[#E5E7EB] bg-white overflow-hidden"
                >
                  <div className="px-[14px] py-[12px] bg-[#F9FAFB] border-b border-[#E5E7EB] flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#101828] break-words">
                        {group.skuCode}
                      </p>
                      <p className="mt-[2px] text-[12px] text-[#6A7282] break-words">
                        {group.skuName}
                      </p>
                    </div>
                    <span className="shrink-0 text-[13px] font-bold text-[#008236] tabular-nums">
                      {group.count} EPC
                    </span>
                  </div>

                  <div className="divide-y divide-[#F3F4F6]">
                    {group.epcs.map((epc, idx) => (
                      <div
                        key={`${epc.epcId}-${epc.epcCode}`}
                        className="px-[14px] py-[10px] flex items-start justify-between gap-[8px]"
                      >
                        <div className="flex items-start gap-[8px] min-w-0 flex-1">
                          <EpcSequenceBadge
                            label={`#${String(idx + 1).padStart(2, '0')}`}
                            className="mt-[1px]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold font-mono text-[#101828] break-all">
                              {epc.epcCode}
                            </p>
                            <p className="mt-[2px] text-[12px] text-[#6A7282] break-words">
                              Từ: {epc.sourceLocationPath}
                            </p>
                          </div>
                        </div>
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Read-Only FAB: ONLY "Về danh sách" */}
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(handleReturnToList, {
            id: 'p3-detail-return-to-list',
          }),
        ]}
        ariaLabel="Điều hướng chi tiết chuyển vị trí"
      />
    </MobileAppShell>
  );
};
