import { CheckCircle2, Radio } from 'lucide-react';
import React, { useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  DisposalReasonCode,
  isValidDisposalReasonSelection,
} from '../../../domain/models/epcDisposal';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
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
    hasUnsavedCustomReason,
    setHasUnsavedCustomReason,
    setScannerMode,
  } = useEpcDisposal();

  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);

  const sourceNodeId =
    createReasonDraft.reasonCode === DisposalReasonCode.OTHER
      ? '2892:15'
      : '2885:5';

  const canStartScan =
    isValidDisposalReasonSelection(
      createReasonDraft.reasonCode,
      createReasonDraft.savedCustomReason
    ) && !hasUnsavedCustomReason;

  const scanDisabledHint =
    createReasonDraft.reasonCode === DisposalReasonCode.OTHER
      ? 'Vui lòng nhập và nhấn "Lưu" lý do cụ thể trước khi bắt đầu quét EPC.'
      : 'Vui lòng chọn lý do xuất hủy trước khi bắt đầu quét EPC.';

  const handleOpenScanner = () => {
    if (!canStartScan) return;
    setScannerMode('CREATE_NEW');
    onNavigate(P7_ROUTE_PATHS.SCANNER);
  };

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isNewWorkingSession: true,
      hasWorkingEntries: hasUnsavedCustomReason,
    });
    if (decision.mode === 'DIRECT') {
      setHasUnsavedCustomReason(false);
      onNavigate(P7_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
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

        {/* Quét EPC Action Section (enabled ONLY after selecting a valid Lý do) */}
        <section>
          <h2 className="text-[16px] font-semibold leading-[22px] text-[#101828]">
            Quét EPC
          </h2>
          <button
            type="button"
            disabled={!canStartScan}
            onClick={handleOpenScanner}
            className={`mt-[12px] w-full h-[48px] rounded-[10px] text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors ${
              canStartScan
                ? 'bg-[#155DFC] hover:bg-[#1447E6] active:scale-[0.995] text-white cursor-pointer'
                : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
            }`}
          >
            <Radio size={18} aria-hidden="true" />
            <span>Quét chung (Quét EPC)</span>
          </button>
          <p className="mt-[6px] text-[12px] leading-[16px] text-[#6A7282] text-center">
            Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
          </p>
          {!canStartScan && (
            <p className="mt-[6px] text-[12px] leading-[17px] text-[#6A7282]">
              {scanDisabledHint}
            </p>
          )}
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
              {canStartScan
                ? 'Nhấn “Quét EPC” để bắt đầu bạn nha!'
                : 'Chọn lý do xuất hủy ở trên, sau đó nhấn “Quét EPC” để bắt đầu.'}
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
          createReturnToListFabAction(handleRequestReturnToList, {
            id: 'p7-create-return-to-list',
          }),
        ]}
        hidden={returnGuardMode !== null}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          setHasUnsavedCustomReason(false);
          onNavigate(P7_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
