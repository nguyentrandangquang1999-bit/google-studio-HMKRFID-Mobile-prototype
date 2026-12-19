/**
 * P10 — Adaptive Speed-Dial Floating Action Button for Creating Supplier Receiving Notes
 * Phase 08 Refinement #03 (REQ-03):
 * - Default EXPANDED on entering Danh sách Nhập hàng / Phiếu đóng gói so "Tạo phiếu nhập hàng" is immediately reachable.
 * - Scroll-aware auto-collapse to compact 56px circular (+) FAB during active vertical scrolling
 *   and auto-expands 500ms after scroll stops.
 * - ZERO darkened backdrop or blocking screen overlay.
 * - Auto-hides when modal dialogs or filter sheets are open (`hidden`) and collapses on keyboard/Escape.
 */

import { FilePlus2, Plus, X } from 'lucide-react';
import React, { useRef } from 'react';
import { useAdaptiveFloatingMenu } from '../../../components/shared/useAdaptiveFloatingMenu';

export interface P10CreateReceiptSpeedDialFabProps {
  onCreateReceivingNote: () => void;
  hidden?: boolean;
  sourceNodeId?: string;
}

export const P10CreateReceiptSpeedDialFab: React.FC<
  P10CreateReceiptSpeedDialFabProps
> = ({ onCreateReceivingNote, hidden = false, sourceNodeId }) => {
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const { open, toggleMenu, collapseMenu } = useAdaptiveFloatingMenu({
    hidden,
    menuContainerRef,
  });

  if (hidden) return null;

  const handleSelectCreate = () => {
    collapseMenu();
    onCreateReceivingNote();
  };

  return (
    <div
      ref={menuContainerRef}
      data-p10-create-fab="true"
      data-adaptive-fab="true"
      data-fab-state={open ? 'expanded' : 'collapsed'}
      data-source-node={sourceNodeId}
      className="fixed bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-40 flex flex-col items-end gap-[10px]"
    >
      {open && (
        <div
          role="menu"
          aria-label="Hành động tạo phiếu nhập hàng"
          className="pointer-events-none flex flex-col items-end gap-[8px]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleSelectCreate}
            className="pointer-events-auto flex items-center gap-[10px] pl-[16px] pr-[12px] py-[9px] rounded-full bg-white text-[#101828] border border-[#D1D5DC] shadow-[0_8px_20px_rgba(16,24,40,0.16)] hover:border-[#155DFC] hover:text-[#155DFC] active:scale-[0.98] transition-all cursor-pointer"
          >
            <span className="text-[14px] font-semibold whitespace-nowrap">
              Tạo phiếu nhập hàng
            </span>
            <span className="w-[28px] h-[28px] rounded-full bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center shrink-0">
              <FilePlus2 size={15} />
            </span>
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={toggleMenu}
        aria-label={open ? 'Đóng menu tạo phiếu' : 'Mở menu tạo phiếu nhập hàng'}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`pointer-events-auto w-[56px] h-[56px] rounded-full text-white flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
          open
            ? 'bg-[#101828] hover:bg-[#1E2939] shadow-[0_8px_20px_rgba(16,24,40,0.34)]'
            : 'bg-[#155DFC] hover:bg-[#1447E6] shadow-[0_8px_20px_rgba(21,93,252,0.36)]'
        }`}
      >
        {open ? (
          <X size={24} strokeWidth={2.4} />
        ) : (
          <Plus size={26} strokeWidth={2.4} />
        )}
      </button>
    </div>
  );
};
