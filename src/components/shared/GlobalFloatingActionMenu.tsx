/**
 * Phase 07 R2.4 + Phase 08 Refinement #03 (REQ-03) — Global Adaptive Floating Action Menu
 * Source Authority: HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0 + PHASE_08_REFINEMENT_03_REQ_03
 *
 * Consolidates bottom-page business action footers across HMK RFID Mobile App into ONE
 * consistent, scroll-aware Adaptive Floating Action Menu at bottom-right:
 * - Default EXPANDED on entering an applicable screen so authorized actions are immediately reachable.
 * - Scroll-aware auto-collapse: Collapses to compact 54px circular HMK Blue FAB on meaningful
 *   vertical scroll (both scroll up and scroll down) and auto-expands 500ms after scroll stops.
 * - ZERO darkened backdrop or blocking overlay — underlying screen remains bright and interactive.
 * - Uses Menu/Actions icon (MoreHorizontal) when collapsed and X when expanded — NEVER a Plus icon
 *   (Plus is reserved strictly for Create List FABs).
 * - Shows a compact selection count badge when bulk EPCs are selected while collapsed.
 * - Stays strictly below modals/dialogs (z-30 vs z-50), hides when `hidden` is true, and
 *   collapses cleanly when the mobile virtual keyboard opens or Escape is pressed.
 */

import React, { useRef } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import { useAdaptiveFloatingMenu } from './useAdaptiveFloatingMenu';

export type FloatingActionVariant =
  | 'primary'
  | 'secondary'
  | 'neutral'
  | 'success'
  | 'destructive'
  | 'danger'
  | 'dark'
  | 'warning';

export interface FloatingActionItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  variant?: FloatingActionVariant;
  tone?: FloatingActionVariant;
  disabled?: boolean;
  disabledReason?: string;
  badge?: string | number;
  loading?: boolean;
}

export type GlobalFloatingActionItem = FloatingActionItem;

export interface GlobalFloatingActionMenuProps {
  actions: readonly FloatingActionItem[];
  /** Optional bulk selection badge shown on the collapsed FAB (e.g. selected invalid EPC count). */
  selectionBadgeCount?: number;
  /** Hide FAB completely while a modal, Confirmation Dialog, or QR Scanner is open. */
  hidden?: boolean;
  /** Accessible button label (defaults to "Thao tác"). */
  ariaLabel?: string;
  /** Optional controlled open state change callback. */
  onOpenChange?: (open: boolean) => void;
  /** Optional traceability attribute. */
  sourceNodeId?: string;
}

export const GlobalFloatingActionMenu: React.FC<
  GlobalFloatingActionMenuProps
> = ({
  actions,
  selectionBadgeCount = 0,
  hidden = false,
  ariaLabel = 'Thao tác',
  onOpenChange,
  sourceNodeId,
}) => {
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const { open, toggleMenu } = useAdaptiveFloatingMenu({
    hidden: hidden || actions.length === 0,
    menuContainerRef,
    onOpenChange,
  });

  if (hidden || actions.length === 0) {
    return null;
  }

  const handleActionClick = (action: FloatingActionItem) => {
    if (action.disabled || action.loading) return;
    action.onClick();
  };

  const badgeDisplay =
    selectionBadgeCount > 99 ? '99+' : String(selectionBadgeCount);

  return (
    <div
      ref={menuContainerRef}
      data-ux-authority="HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0"
      data-adaptive-fab="true"
      data-fab-state={open ? 'expanded' : 'collapsed'}
      data-source-node-id={sourceNodeId}
      className="fixed bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-30 flex flex-col items-end gap-[8px]"
    >
      {/* Expanded upward action list (compact, non-blocking, zero darkened backdrop) */}
      {open && (
        <div
          role="menu"
          aria-label={ariaLabel}
          className="pointer-events-none w-full max-w-[300px] max-h-[46vh] overflow-y-auto flex flex-col items-end gap-[8px] py-[2px]"
        >
          {actions.map((action) => {
            const isDisabled = Boolean(action.disabled || action.loading);
            const rawVariant = action.variant ?? action.tone ?? 'secondary';
            const variant =
              rawVariant === 'danger'
                ? 'destructive'
                : rawVariant === 'neutral'
                  ? 'secondary'
                  : rawVariant;

            const buttonStyle = isDisabled
              ? 'bg-[#F3F4F6] text-[#9CA3AF] border border-[#E5E7EB] cursor-not-allowed shadow-[0_4px_12px_rgba(16,24,40,0.08)]'
              : variant === 'primary'
                ? 'bg-[#155DFC] hover:bg-[#1447E6] active:bg-[#004AAD] text-white border border-[#155DFC] cursor-pointer shadow-[0_6px_18px_rgba(21,93,252,0.28)]'
                : variant === 'success'
                  ? 'bg-[#00A63E] hover:bg-[#008236] active:bg-[#016630] text-white border border-[#00A63E] cursor-pointer shadow-[0_6px_18px_rgba(0,166,62,0.26)]'
                  : variant === 'destructive'
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white border border-[#DC2626] cursor-pointer shadow-[0_6px_18px_rgba(220,38,38,0.26)]'
                    : variant === 'dark'
                      ? 'bg-[#101828] hover:bg-[#1E2939] text-white border border-[#101828] cursor-pointer shadow-[0_6px_18px_rgba(16,24,40,0.28)]'
                      : variant === 'warning'
                        ? 'bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#B45309] border border-[#FCD34D] cursor-pointer shadow-[0_6px_16px_rgba(16,24,40,0.14)]'
                        : 'bg-white hover:bg-[#F9FAFB] active:bg-[#F3F4F6] text-[#101828] border border-[#D1D5DC] cursor-pointer shadow-[0_6px_18px_rgba(16,24,40,0.14)]';

            return (
              <div
                key={action.id}
                className="flex flex-col items-end max-w-full"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isDisabled}
                  aria-disabled={isDisabled}
                  onClick={() => handleActionClick(action)}
                  className={`pointer-events-auto min-h-[40px] max-w-full px-[14px] py-[8px] rounded-[14px] text-[13.5px] font-semibold flex items-center gap-[8px] text-left transition-all duration-150 ${buttonStyle}`}
                >
                  {action.icon && (
                    <span className="shrink-0 flex items-center justify-center">
                      {action.icon}
                    </span>
                  )}
                  <span className="leading-[18px] break-words">
                    {action.label}
                  </span>
                  {action.badge !== undefined && (
                    <span
                      className={`ml-[2px] px-[7px] py-[1.5px] rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
                        isDisabled
                          ? 'bg-[#E5E7EB] text-[#6B7280]'
                          : variant === 'secondary' || variant === 'warning'
                            ? 'bg-[#EFF6FF] text-[#155DFC]'
                            : 'bg-white/20 text-white'
                      }`}
                    >
                      {action.badge}
                    </span>
                  )}
                </button>
                {isDisabled && action.disabledReason && (
                  <span className="pointer-events-auto mt-[3px] px-[10px] py-[3px] rounded-[8px] bg-[#101828]/85 text-white text-[11px] leading-[15px] max-w-[270px] text-right shadow-sm">
                    {action.disabledReason}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Circular HMK Blue FAB Trigger (54px, MoreHorizontal -> X, NEVER Plus) */}
      <button
        type="button"
        onClick={toggleMenu}
        aria-label={open ? 'Đóng menu thao tác' : ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`pointer-events-auto relative w-[54px] h-[54px] rounded-full shadow-[0_6px_20px_rgba(21,93,252,0.32)] flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
          open
            ? 'bg-[#101828] text-white hover:bg-[#1E2939] shadow-[0_6px_18px_rgba(16,24,40,0.32)]'
            : 'bg-[#155DFC] text-white hover:bg-[#1447E6]'
        }`}
      >
        {open ? (
          <X className="w-[23px] h-[23px]" strokeWidth={2.2} />
        ) : (
          <MoreHorizontal className="w-[26px] h-[26px]" strokeWidth={2.2} />
        )}

        {!open && selectionBadgeCount > 0 && (
          <span
            aria-label={`Đã chọn ${selectionBadgeCount} EPC`}
            className="absolute -top-[4px] -right-[4px] min-w-[22px] h-[22px] px-[5px] rounded-full bg-[#DC2626] text-white text-[11px] font-bold tabular-nums flex items-center justify-center border-2 border-white shadow-sm"
          >
            {badgeDisplay}
          </span>
        )}
      </button>
    </div>
  );
};
