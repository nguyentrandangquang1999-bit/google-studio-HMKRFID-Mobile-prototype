/**
 * Phase 07 R2.4 — Global Floating Action Menu (FAB Speed Dial)
 * Source Authority: HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0 (HUMAN_BA_UX_OVERRIDE)
 *
 * Consolidates bottom-page business action footers across HMK RFID Mobile App into ONE
 * consistent, circular HMK Blue Floating Action Button at bottom-right:
 * - Default COLLAPSED (never auto-expands)
 * - Uses Menu/Actions icon (MoreHorizontal) — NEVER a Plus icon (Plus is reserved for Create List FABs)
 * - Expands upward with clear Vietnamese text labels, icons, semantic states, and disabled reasons
 * - Shows a compact selection count badge when bulk EPCs are selected while collapsed
 * - Auto-dismisses on outside backdrop tap, Close button, Escape key, or executing an enabled action
 * - Stays strictly below modals/dialogs (z-30 vs z-50) and supports `hidden` when a modal/scanner is open
 * - Shows a one-time discoverability tooltip ("Nhấn để xem các thao tác.") without repeating
 */

import React, { useEffect, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';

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

const TOOLTIP_STORAGE_KEY = 'hmk_rfid_global_fab_tooltip_seen_v1';

function readTooltipAlreadySeen(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    return window.sessionStorage.getItem(TOOLTIP_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

function markTooltipSeen(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(TOOLTIP_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage errors for non-critical UI tooltip state
  }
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
  const [open, setOpen] = useState(false);
  const [showTooltip, setShowTooltip] = useState<boolean>(
    () => !readTooltipAlreadySeen()
  );

  // Auto-collapse when hidden (e.g. a modal, Confirmation Dialog, or QR Scanner opens)
  useEffect(() => {
    if (hidden && open) {
      setOpen(false);
      onOpenChange?.(false);
    }
  }, [hidden, open, onOpenChange]);

  // Dismiss on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        onOpenChange?.(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  if (hidden || actions.length === 0) {
    return null;
  }

  const toggleMenu = () => {
    if (showTooltip) {
      setShowTooltip(false);
      markTooltipSeen();
    }
    setOpen((prev) => {
      const next = !prev;
      onOpenChange?.(next);
      return next;
    });
  };

  const closeMenu = () => {
    setOpen(false);
    onOpenChange?.(false);
  };

  const handleActionClick = (action: FloatingActionItem) => {
    if (action.disabled || action.loading) return;
    closeMenu();
    action.onClick();
  };

  const badgeDisplay =
    selectionBadgeCount > 99 ? '99+' : String(selectionBadgeCount);

  return (
    <>
      {/* Backdrop scrim for outside-tap dismissal (z-30, below z-50 modals) */}
      {open && (
        <div
          onClick={closeMenu}
          aria-hidden="true"
          data-testid="global-fab-backdrop"
          className="fixed inset-0 z-30 bg-black/35 backdrop-blur-[1px]"
        />
      )}

      {/* Floating Action Menu anchored bottom-right inside mobile 440px viewport */}
      <div
        data-ux-authority="HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0"
        data-source-node-id={sourceNodeId}
        className="fixed bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-30 flex flex-col items-end gap-[10px]"
      >
        {/* Expanded upward action list */}
        {open && (
          <div
            role="menu"
            aria-label={ariaLabel}
            className="pointer-events-auto w-full max-w-[320px] max-h-[60vh] overflow-y-auto flex flex-col items-end gap-[10px] py-[4px]"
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
                ? 'bg-[#F3F4F6] text-[#9CA3AF] border border-[#E5E7EB] cursor-not-allowed'
                : variant === 'primary'
                  ? 'bg-[#155DFC] hover:bg-[#1447E6] active:bg-[#004AAD] text-white border border-[#155DFC] cursor-pointer shadow-md'
                  : variant === 'success'
                    ? 'bg-[#00A63E] hover:bg-[#008236] active:bg-[#016630] text-white border border-[#00A63E] cursor-pointer shadow-md'
                    : variant === 'destructive'
                      ? 'bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white border border-[#DC2626] cursor-pointer shadow-md'
                      : variant === 'dark'
                        ? 'bg-[#101828] hover:bg-[#1E2939] text-white border border-[#101828] cursor-pointer shadow-md'
                        : variant === 'warning'
                          ? 'bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#B45309] border border-[#FCD34D] cursor-pointer shadow-md'
                          : 'bg-white hover:bg-[#F9FAFB] active:bg-[#F3F4F6] text-[#101828] border border-[#E5E7EB] cursor-pointer shadow-md';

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
                    className={`min-h-[44px] max-w-full px-[16px] py-[10px] rounded-[14px] text-[14px] font-semibold flex items-center gap-[10px] text-left transition-colors ${buttonStyle}`}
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
                        className={`ml-[2px] px-[7px] py-[2px] rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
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
                    <span className="mt-[3px] px-[10px] py-[3px] rounded-[8px] bg-[#101828]/85 text-white text-[11px] leading-[15px] max-w-[280px] text-right shadow-sm">
                      {action.disabledReason}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* One-time discoverability tooltip (never repeats once dismissed/opened) */}
        {!open && showTooltip && (
          <button
            type="button"
            onClick={() => {
              setShowTooltip(false);
              markTooltipSeen();
            }}
            className="pointer-events-auto px-[12px] py-[6px] rounded-[10px] bg-[#101828] text-white text-[12px] font-medium shadow-md flex items-center gap-[6px] cursor-pointer"
          >
            <span>Nhấn để xem các thao tác.</span>
            <X className="w-[12px] h-[12px] opacity-75 shrink-0" />
          </button>
        )}

        {/* Circular HMK Blue FAB Trigger (54px, MoreHorizontal -> X, NEVER Plus) */}
        <button
          type="button"
          onClick={toggleMenu}
          aria-label={open ? 'Đóng menu thao tác' : ariaLabel}
          aria-expanded={open}
          aria-haspopup="menu"
          className={`pointer-events-auto relative w-[54px] h-[54px] rounded-full shadow-[0_6px_20px_rgba(21,93,252,0.32)] flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
            open
              ? 'bg-[#101828] text-white hover:bg-[#1E2939]'
              : 'bg-[#155DFC] text-white hover:bg-[#1447E6]'
          }`}
        >
          {open ? (
            <X className="w-[24px] h-[24px]" strokeWidth={2.2} />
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
    </>
  );
};
