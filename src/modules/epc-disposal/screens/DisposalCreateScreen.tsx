import { CheckCircle2, Radio } from 'lucide-react';
import React from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { DisposalReasonCode } from '../../../domain/models/epcDisposal';
import { DisposalReasonSelector } from '../components/DisposalReasonSelector';
import { P7_ROUTE_PATHS } from '../p7Routes';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 Create Disposal Setup Screen — Sources 2885:5 & 2892:15 (02/06 REMASTERED).
 * - Title: "Tạo Yêu cầu Xuất Hủy EPC"
 * - Reason selection is optional before scanning (user can tap "Quét EPC" immediately).
 * - Does NOT create a persisted draft document until user explicitly scans & taps "Ghi nhận".
 * - Sticky footer "Hoàn thành" remains disabled while 0 EPCs are recorded.
 */
export const DisposalCreateScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const {
    createReasonDraft,
    setCreateReasonCode,
    saveCreateCustomReason,
    setHasUnsavedCustomReason,
  } = useEpcDisposal();

  const sourceNodeId =
    createReasonDraft.reasonCode === DisposalReasonCode.OTHER
      ? '2892:15'
      : '2885:5';

  const handleOpenScanner = () => {
    onNavigate(P7_ROUTE_PATHS.SCANNER);
  };

  return (
    <MobileAppShell screenId="P7-DISPOSAL-CREATE" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Tạo Yêu cầu Xuất Hủy EPC"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách phiếu xuất hủy"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-white px-[16px] pt-[16px] pb-[96px]">
        {/* Reason Selection (Optional before scanning) */}
        <DisposalReasonSelector
          reasonCode={createReasonDraft.reasonCode}
          savedCustomReason={createReasonDraft.savedCustomReason}
          onSelectReasonCode={setCreateReasonCode}
          onSaveCustomReason={saveCreateCustomReason}
          onUnsavedCustomReasonChange={setHasUnsavedCustomReason}
          asCard={false}
          sourceNodeId={sourceNodeId}
        />

        <hr className="my-[18px] border-[#E5E7EB]" />

        {/* Quét EPC Action Section */}
        <section>
          <h2 className="text-[16px] font-semibold leading-[22px] text-[#101828]">
            Quét EPC
          </h2>
          <button
            type="button"
            onClick={handleOpenScanner}
            className="mt-[12px] w-full h-[48px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] active:scale-[0.995] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <Radio size={18} aria-hidden="true" />
            <span>Quét EPC</span>
          </button>
        </section>

        <hr className="my-[18px] border-[#E5E7EB]" />

        {/* Empty Scanned EPC List Section */}
        <section>
          <h2 className="text-[16px] font-semibold leading-[22px] text-[#101828]">
            Danh sách EPC đã quét
          </h2>

          <div className="mt-[16px] rounded-[12px] border border-dashed border-[#D1D5DC] bg-[#F9FAFB] px-[16px] py-[36px] text-center">
            <p className="text-[15px] font-semibold text-[#101828]">
              Chưa có EPC nào
            </p>
            <p className="mt-[6px] text-[13px] text-[#6A7282]">
              Nhấn “Quét EPC” để bắt đầu bạn nha!
            </p>
          </div>
        </section>
      </main>

      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'complete-disposal',
            label: 'Hoàn thành',
            tone: 'success',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: true,
            disabledReason:
              'Vui lòng nhấn "Quét EPC" và ghi nhận ít nhất 1 EPC hợp lệ trước khi hoàn thành.',
            onClick: () => undefined,
          },
        ]}
      />
    </MobileAppShell>
  );
};
