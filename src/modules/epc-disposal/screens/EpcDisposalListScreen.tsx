import { CheckCircle2, FileX2, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { EpcDisposalDocument } from '../../../domain/models/epcDisposal';
import { AppCapability } from '../../../domain/models/permissions';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { DisposalDocumentCard } from '../components/DisposalDocumentCard';
import { P7_ROUTE_PATHS } from '../p7Routes';
import {
  DisposalListStatusTab,
  filterDisposalDocumentsWithCounts,
} from '../services/disposalSelectors';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 Disposal Document List Screen — Source 2885:390 (02/06 REMASTERED).
 * - Title: "Danh sách Phiếu Xuất huỷ"
 * - Search bar: "Tìm theo mã phiếu..." (46px, 10px radius; NO filter button, NO status tabs)
 * - Strictly scoped to activeWarehouseId
 * - Empty states + Speed-dial FAB ("Tạo phiếu xuất huỷ") that opens Create Setup without creating a draft.
 */
export const EpcDisposalListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    disposalDocuments,
    listSearchQuery,
    setListSearchQuery,
    listStatusTab,
    setListStatusTab,
    resetCreateSetup,
    openDisposalDocument,
    toastMessage,
    clearToast,
  } = useEpcDisposal();

  const { checkPermission } = useActorPermission();
  const disposalPerm = checkPermission(
    AppCapability.DISPOSE_EPC,
    activeWarehouse.id
  );
  const [fabOpen, setFabOpen] = useState(false);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => clearToast(), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  const warehouseDocsCount = useMemo(
    () =>
      disposalDocuments.filter((doc) => doc.warehouseId === activeWarehouse.id)
        .length,
    [disposalDocuments, activeWarehouse.id]
  );

  const filteredResult = useMemo(
    () =>
      filterDisposalDocumentsWithCounts(disposalDocuments, {
        activeWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
      }),
    [disposalDocuments, activeWarehouse.id, listSearchQuery, listStatusTab]
  );
  const filteredDocs = filteredResult.items;

  const statusTabs: Array<{
    key: DisposalListStatusTab;
    label: string;
    count: number;
  }> = [
    { key: 'ALL', label: 'Tất cả', count: filteredResult.allCount },
    { key: 'DRAFT', label: 'Tạm', count: filteredResult.draftCount },
    {
      key: 'COMPLETED',
      label: 'Hoàn thành',
      count: filteredResult.completedCount,
    },
    { key: 'CANCELLED', label: 'Đã hủy', count: filteredResult.cancelledCount },
  ];

  const handleOpenCreate = () => {
    setFabOpen(false);
    if (!disposalPerm.allowed) return;
    resetCreateSetup();
    onNavigate(P7_ROUTE_PATHS.CREATE);
  };

  const handleSelectDocument = (doc: EpcDisposalDocument) => {
    const opened = openDisposalDocument(doc.id);
    if (!opened) return;
    onNavigate(P7_ROUTE_PATHS.DETAIL);
  };

  const hasSearchQuery = listSearchQuery.trim().length > 0;

  return (
    <MobileAppShell screenId="P7-DISPOSAL-LIST" sourceNodeId="2885:390">
      <AppHeader
        title="Danh sách Phiếu Xuất huỷ"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại Xử lý Chênh lệch"
        sourceReference="2885:390"
      />

      {/* Search bar + R2.5 Status Tabs (Tất cả / Tạm / Hoàn thành / Đã hủy) */}
      <div className="bg-white border-b border-[#E5E7EB]">
        <div className="px-[16px] pt-[12px] pb-[10px]">
          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={listSearchQuery}
              onChange={(e) => setListSearchQuery(e.target.value)}
              placeholder="Tìm theo mã phiếu..."
              aria-label="Tìm theo mã phiếu"
              className="w-full h-[46px] pl-[42px] pr-[38px] rounded-[10px] bg-white border border-[#D1D5DC] text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30 focus:border-[#155DFC]"
            />
            {hasSearchQuery && (
              <button
                type="button"
                onClick={() => setListSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[30px] h-[30px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Lọc trạng thái phiếu xuất hủy"
          className="flex items-center overflow-x-auto px-[8px] gap-[4px]"
        >
          {statusTabs.map((tab) => {
            const isActive = listStatusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setListStatusTab(tab.key)}
                className={`relative shrink-0 flex-1 py-[9px] px-[8px] text-[13px] font-medium flex items-center justify-center gap-[4px] whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#155DFC] font-semibold'
                    : 'text-[#6A7282] hover:text-[#101828]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums">({tab.count})</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-[6px] right-[6px] h-[2px] bg-[#155DFC] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 px-[16px] pt-[14px] pb-[104px] bg-[#F9FAFB]">
        {!disposalPerm.allowed && disposalPerm.message && (
          <div
            role="alert"
            className="mb-[12px] px-[12px] py-[10px] rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[#C10007] text-[12px] flex items-start gap-[8px]"
          >
            <Lock size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span>{disposalPerm.message}</span>
          </div>
        )}

        {toastMessage && (
          <div
            role="status"
            className="mb-[12px] px-[14px] py-[10px] rounded-[10px] bg-[#F0FDF4] border border-[#B9F8CF] text-[#008236] text-[13px] font-medium flex items-center justify-between gap-[8px]"
          >
            <span className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{toastMessage}</span>
            </span>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Đóng thông báo"
              className="text-[#008236] hover:opacity-75 shrink-0 cursor-pointer"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {warehouseDocsCount === 0 ? (
          <div className="mt-[48px] px-[16px] py-[32px] flex flex-col items-center text-center">
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#99A1AF]">
              <FileX2 size={30} aria-hidden="true" />
            </div>
            <h2 className="mt-[16px] text-[16px] font-semibold text-[#101828]">
              Danh sách phiếu xuất hủy rỗng
            </h2>
            <p className="mt-[6px] text-[14px] text-[#6A7282]">
              Hãy tạo phiếu xuất hủy bạn nhé!
            </p>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="mt-[40px] px-[16px] py-[28px] flex flex-col items-center text-center">
            <div className="w-[56px] h-[56px] rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#99A1AF]">
              <Search size={24} aria-hidden="true" />
            </div>
            <h2 className="mt-[14px] text-[15px] font-semibold text-[#101828]">
              Không tìm thấy phiếu xuất hủy phù hợp
            </h2>
            <p className="mt-[4px] text-[13px] text-[#6A7282]">
              {hasSearchQuery
                ? `Không có phiếu nào khớp với “${listSearchQuery.trim()}” tại ${activeWarehouse.name}.`
                : `Chưa có phiếu xuất hủy nào thuộc tab này tại ${activeWarehouse.name}.`}
            </p>
            {(hasSearchQuery || listStatusTab !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  setListStatusTab('ALL');
                }}
                className="mt-[14px] h-[40px] px-[16px] rounded-[10px] bg-white border border-[#D1D5DC] text-[13px] font-semibold text-[#364153] hover:bg-[#F3F4F6] cursor-pointer"
              >
                Đặt lại tìm kiếm &amp; bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-[12px]">
            {filteredDocs.map((doc) => (
              <DisposalDocumentCard
                key={doc.id}
                document={doc}
                onSelect={handleSelectDocument}
              />
            ))}
          </div>
        )}
      </main>

      {/* Speed-dial FAB overlay */}
      {fabOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/25"
          onClick={() => setFabOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Speed-dial FAB */}
      {disposalPerm.allowed && (
        <div className="fixed bottom-[24px] right-[16px] sm:right-[max(16px,calc(50%-210px))] z-40 flex flex-col items-end gap-[12px]">
          {fabOpen && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="flex items-center gap-[10px] bg-white border border-[#E5E7EB] shadow-lg rounded-[12px] pl-[16px] pr-[14px] h-[48px] text-[14px] font-semibold text-[#101828] hover:bg-[#F9FAFB] active:scale-[0.98] transition-transform cursor-pointer"
            >
              <span>Tạo phiếu xuất huỷ</span>
              <span className="w-[32px] h-[32px] rounded-full bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center">
                <Trash2 size={16} aria-hidden="true" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFabOpen((prev) => !prev)}
            aria-label={fabOpen ? 'Đóng menu tạo mới' : 'Mở menu tạo phiếu xuất hủy'}
            aria-expanded={fabOpen}
            className={`w-[56px] h-[56px] rounded-full shadow-lg flex items-center justify-center text-white transition-all cursor-pointer ${
              fabOpen
                ? 'bg-[#101828] rotate-45'
                : 'bg-[#155DFC] hover:bg-[#1447E6]'
            }`}
          >
            <Plus size={26} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      )}
    </MobileAppShell>
  );
};
