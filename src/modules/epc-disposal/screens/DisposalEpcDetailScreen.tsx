import { AlertTriangle, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { EpcDisposalStatus } from '../../../domain/models/epcDisposal';
import { P7_ROUTE_PATHS } from '../p7Routes';
import {
  getDisposalLifecycleLabel,
  revalidateDraftDisposalDocument,
} from '../services/disposalEpcValidator';
import { groupDisposalLinesBySku } from '../services/disposalSelectors';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 EPC Detail List by SKU Screen — Source 2885:754 (DRAFT editable) & COMPLETED read-only.
 * - DRAFT: displays valid/drifted EPC rows with red Trash button to remove from draft only
 *   (never touches EPC Master or Inventory).
 * - COMPLETED: strictly read-only, hides Trash icon, shows frozen historical evidence.
 * - Sticky footer: "Đóng" (50px, white outlined).
 */
export const DisposalEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    activeDocument,
    selectedSkuId,
    removeEpcFromActiveDraft,
  } = useEpcDisposal();

  const [removeError, setRemoveError] = useState<string | null>(null);
  const isDraft = activeDocument?.status === EpcDisposalStatus.DRAFT;

  const handleRemoveEpc = (epcId: string) => {
    setRemoveError(null);
    const res = removeEpcFromActiveDraft(epcId);
    if (!res.success && res.errorMessage) {
      setRemoveError(res.errorMessage);
    }
  };

  const revalidation = useMemo(() => {
    if (!activeDocument || !isDraft) return undefined;
    return revalidateDraftDisposalDocument(dataset, activeDocument);
  }, [dataset, activeDocument, isDraft]);

  const skuGroup = useMemo(() => {
    if (!activeDocument || !selectedSkuId) return null;
    const groups = groupDisposalLinesBySku(activeDocument, revalidation);
    return groups.find((g) => g.skuId === selectedSkuId) ?? null;
  }, [activeDocument, selectedSkuId, revalidation]);

  const revalByEpcId = useMemo(
    () =>
      new Map((revalidation?.items ?? []).map((item) => [item.epcId, item])),
    [revalidation]
  );

  const evidenceByEpcId = useMemo(
    () =>
      new Map(
        (activeDocument?.finalDisposalEvidence ?? []).map((ev) => [
          ev.epcId,
          ev,
        ])
      ),
    [activeDocument]
  );

  const handleClose = () => {
    onNavigate(P7_ROUTE_PATHS.DETAIL);
  };

  if (!activeDocument) {
    return (
      <MobileAppShell screenId="P7-EPC-DETAIL-EMPTY" sourceNodeId="2885:754">
        <AppHeader
          title="Danh sách EPC"
          variant="submenu"
          onBack={() => onNavigate(P7_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#6A7282]">
            Không tìm thấy thông tin phiếu xuất hủy.
          </p>
        </main>
      </MobileAppShell>
    );
  }

  return (
    <MobileAppShell screenId="P7-EPC-DETAIL" sourceNodeId="2885:754">
      <AppHeader
        title="Danh sách EPC"
        subtitle={skuGroup?.skuCode}
        variant="submenu"
        onBack={handleClose}
        backAriaLabel="Quay lại chi tiết phiếu xuất hủy"
        sourceReference="2885:754"
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[96px] space-y-[14px]">
        {removeError && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[10px] text-[12px] text-[#C10007] flex items-start gap-[8px]"
          >
            <AlertTriangle size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span>{removeError}</span>
          </div>
        )}
        {!skuGroup ? (
          <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[14px] px-[16px] py-[32px] text-center">
            <p className="text-[15px] font-semibold text-[#101828]">
              Không còn EPC nào cho SKU này
            </p>
            <p className="mt-[6px] text-[13px] text-[#6A7282]">
              Tất cả EPC của SKU này đã được xóa khỏi phiếu tạm. Nhấn “Đóng” để
              quay lại chi tiết phiếu.
            </p>
          </div>
        ) : (
          <>
            {/* Summary Card (Source 2885:754: white card, #B9F8CF border, 14px radius) */}
            <section className="bg-white border border-[#B9F8CF] rounded-[14px] p-[16px]">
              <div className="flex items-center justify-between gap-[8px]">
                <h2 className="text-[16px] font-bold text-[#101828] break-all">
                  {skuGroup.skuCode}
                </h2>
                <span className="inline-flex items-center px-[8px] py-[2px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold shrink-0">
                  {isDraft ? 'Hợp lệ' : 'Đã xuất hủy'}
                </span>
              </div>
              <p className="mt-[6px] text-[13px] text-[#4A5565] leading-[18px]">
                {skuGroup.productName}
              </p>
              <p className="mt-[8px] text-[14px] font-semibold text-[#101828] tabular-nums">
                {skuGroup.epcCount} EPC
              </p>
            </section>

            {/* EPC Cards Section */}
            <section>
              <h3 className="text-[15px] font-semibold text-[#101828] mb-[10px] tabular-nums">
                {isDraft
                  ? `Danh sách EPC hợp lệ (${skuGroup.epcCount})`
                  : `Danh sách EPC đã xuất hủy (${skuGroup.epcCount})`}
              </h3>

              <div className="space-y-[10px]">
                {skuGroup.lines.map((line) => {
                  const reval = revalByEpcId.get(line.epcId);
                  const evidence = evidenceByEpcId.get(line.epcId);

                  const displayLifecycle = isDraft
                    ? reval?.currentLifecycle ?? line.observedLifecycle
                    : evidence?.previousLifecycle ?? line.observedLifecycle;
                  const displayWarehouse = isDraft
                    ? reval?.currentWarehouseName ?? line.observedWarehouseName
                    : evidence?.previousWarehouseName ??
                      line.observedWarehouseName;

                  const isInvalidNow = Boolean(isDraft && reval && !reval.isStillValid);
                  const hasMaterialDrift = Boolean(
                    isDraft && reval && reval.isStillValid && reval.hasMaterialChange
                  );

                  const lifecycleBadgeClass = isInvalidNow
                    ? 'bg-[#FFE2E2] text-[#C10007]'
                    : displayLifecycle === 'LOST'
                      ? 'bg-[#FEF9C2] text-[#A65F00]'
                      : 'bg-[#DCFCE7] text-[#008236]';

                  return (
                    <div
                      key={line.epcId}
                      className={`bg-white rounded-[10px] p-[14px] border ${
                        isInvalidNow
                          ? 'border-[#FFC9C9]'
                          : hasMaterialDrift
                            ? 'border-[#FDE68A]'
                            : 'border-[#B9F8CF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[10px]">
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-semibold text-[#101828] break-all">
                            {line.epcCode}
                          </p>

                          <div className="mt-[6px] flex items-center flex-wrap gap-[6px]">
                            <span
                              className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] text-[12px] font-semibold ${lifecycleBadgeClass}`}
                            >
                              {getDisposalLifecycleLabel(displayLifecycle)}
                            </span>
                            <span className="text-[12px] text-[#4A5565]">
                              {displayWarehouse}
                            </span>
                          </div>

                          {!isDraft && evidence && (
                            <p className="mt-[6px] text-[12px] text-[#6A7282]">
                              Trạng thái lúc ghi nhận:{' '}
                              <span className="font-medium text-[#364153]">
                                {getDisposalLifecycleLabel(
                                  evidence.previousLifecycle
                                )}
                              </span>
                              {' • '}
                              {evidence.inventoryDeduction > 0
                                ? `Đã trừ ${evidence.inventoryDeduction} tồn kho`
                                : 'Trừ 0 tồn kho khả dụng (Mất)'}
                            </p>
                          )}

                          {isInvalidNow && reval?.invalidReason && (
                            <p className="mt-[6px] text-[12px] font-medium text-[#C10007] flex items-start gap-[4px]">
                              <AlertTriangle
                                size={14}
                                className="shrink-0 mt-[1px]"
                                aria-hidden="true"
                              />
                              <span>
                                Không còn hợp lệ: {reval.invalidReason}
                              </span>
                            </p>
                          )}

                          {hasMaterialDrift && reval?.changeDescription && (
                            <p className="mt-[6px] text-[12px] text-[#A65F00]">
                              {reval.changeDescription}
                            </p>
                          )}
                        </div>

                        {/* Remove EPC from DRAFT ONLY — never shown on COMPLETED */}
                        {isDraft && (
                          <button
                            type="button"
                            onClick={() => handleRemoveEpc(line.epcId)}
                            aria-label={`Xóa EPC ${line.epcCode} khỏi phiếu tạm`}
                            className="w-[40px] h-[40px] rounded-[10px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FFE2E2] shrink-0 transition-colors cursor-pointer"
                          >
                            <Trash2 size={18} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>

      {/* Sticky Footer: Đóng (50px, white outlined) */}
      <footer className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px]">
        <button
          type="button"
          onClick={handleClose}
          className="w-full h-[50px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[15px] font-semibold text-[#101828] transition-colors cursor-pointer"
        >
          Đóng
        </button>
      </footer>
    </MobileAppShell>
  );
};
