/**
 * Phase 08 Refinement #03 (REQ-03) — Adaptive Floating Action Menu Scroll Hook
 *
 * Implements the Human BA-approved global Adaptive Floating Action Menu interaction policy:
 * - Default state on screen entry: EXPANDED (`true`) so authorized actions are immediately reachable.
 * - Scroll-aware auto-collapse: Collapses to compact circular FAB on meaningful vertical scroll
 *   (both scroll up and scroll down) across BOTH `window` and nested scrollable containers
 *   (via capturing `scroll` listener on `document`), while strictly ignoring scrolls inside
 *   the floating menu itself or inside open dialogs/modals.
 * - Scroll-stop auto-expand: Automatically expands after `scrollIdleMs` (default 500ms) of scroll
 *   inactivity without flickering.
 * - No darkened backdrop or blocking overlay.
 * - Modal (`hidden`) and mobile virtual keyboard safeguards without triggering business actions.
 */

import { RefObject, useCallback, useEffect, useRef, useState } from 'react';

export const ADAPTIVE_FAB_SCROLL_IDLE_MS = 500;
const MEANINGFUL_SCROLL_DELTA_PX = 2;
const KEYBOARD_VIEWPORT_DELTA_PX = 140;

export interface UseAdaptiveFloatingMenuOptions {
  /** Hide & suspend scroll tracking while a modal, dialog, filter sheet, or scanner overlay is open. */
  hidden?: boolean;
  /** Reference to the floating menu container so internal menu scrolling never collapses the menu. */
  menuContainerRef: RefObject<HTMLElement | null>;
  /** Idle duration after last scroll event before auto-expanding (default: 500ms). */
  scrollIdleMs?: number;
  /** Optional callback notified whenever open state changes. */
  onOpenChange?: (open: boolean) => void;
}

export interface AdaptiveFloatingMenuState {
  open: boolean;
  isKeyboardOpen: boolean;
  toggleMenu: () => void;
  expandMenu: () => void;
  collapseMenu: () => void;
}

function readTargetScrollTop(target: EventTarget | null): number {
  if (typeof window === 'undefined') return 0;
  if (!target || target === window || target === document) {
    return (
      window.scrollY ||
      document.documentElement?.scrollTop ||
      document.body?.scrollTop ||
      0
    );
  }
  if (target instanceof HTMLElement) {
    return target.scrollTop;
  }
  return 0;
}

function isInsideDialogOrModal(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false;
  return Boolean(node.closest('[role="dialog"], [aria-modal="true"]'));
}

/**
 * Pure helper to determine whether a scroll delta qualifies as meaningful vertical scroll
 * (exported for deterministic unit testing).
 */
export function isMeaningfulVerticalScroll(
  previousScrollTop: number | undefined,
  currentScrollTop: number,
  thresholdPx: number = MEANINGFUL_SCROLL_DELTA_PX
): boolean {
  if (previousScrollTop === undefined) {
    return currentScrollTop >= thresholdPx;
  }
  return Math.abs(currentScrollTop - previousScrollTop) >= thresholdPx;
}

export function useAdaptiveFloatingMenu({
  hidden = false,
  menuContainerRef,
  scrollIdleMs = ADAPTIVE_FAB_SCROLL_IDLE_MS,
  onOpenChange,
}: UseAdaptiveFloatingMenuOptions): AdaptiveFloatingMenuState {
  // REQ-03: Default EXPANDED on entering an applicable screen
  const [open, setOpen] = useState<boolean>(!hidden);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);

  const openRef = useRef<boolean>(open);
  openRef.current = open;

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrollTopByTargetRef = useRef<WeakMap<object, number>>(
    new WeakMap()
  );
  const wasHiddenRef = useRef<boolean>(hidden);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const updateOpen = useCallback((next: boolean) => {
    if (openRef.current === next) return;
    openRef.current = next;
    setOpen(next);
    onOpenChangeRef.current?.(next);
  }, []);

  // Modal/dialog safeguard: suspend while hidden, restore expanded state when modal closes
  useEffect(() => {
    if (hidden) {
      clearIdleTimer();
      updateOpen(false);
    } else if (wasHiddenRef.current && !isKeyboardOpen) {
      clearIdleTimer();
      updateOpen(true);
    }
    wasHiddenRef.current = hidden;
  }, [hidden, isKeyboardOpen, clearIdleTimer, updateOpen]);

  // Mobile virtual keyboard safeguard via visualViewport (collapses cleanly while typing)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const handleViewportResize = () => {
      const keyboardLikelyOpen =
        window.innerHeight - vv.height > KEYBOARD_VIEWPORT_DELTA_PX;
      setIsKeyboardOpen((prev) => {
        if (prev === keyboardLikelyOpen) return prev;
        if (keyboardLikelyOpen) {
          clearIdleTimer();
          updateOpen(false);
        } else if (!hidden) {
          clearIdleTimer();
          updateOpen(true);
        }
        return keyboardLikelyOpen;
      });
    };
    vv.addEventListener('resize', handleViewportResize);
    return () => vv.removeEventListener('resize', handleViewportResize);
  }, [hidden, clearIdleTimer, updateOpen]);

  // Scroll-aware auto-collapse (up & down) + auto-expand after scroll stops (window + nested containers)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    if (hidden) return;

    const handleScrollEvent = (event: Event) => {
      if (hidden || isKeyboardOpen) return;
      const target = event.target ?? window;

      // Ignore scrolling inside the expanded floating menu itself
      if (
        target instanceof Node &&
        menuContainerRef.current &&
        menuContainerRef.current.contains(target)
      ) {
        return;
      }

      // Ignore scrolling inside open modal dialogs
      if (isInsideDialogOrModal(target)) {
        return;
      }

      const keyObj =
        target && typeof target === 'object' ? (target as object) : window;
      const currentTop = readTargetScrollTop(target);
      const prevTop = lastScrollTopByTargetRef.current.get(keyObj);
      lastScrollTopByTargetRef.current.set(keyObj, currentTop);

      if (!isMeaningfulVerticalScroll(prevTop, currentTop)) {
        return;
      }

      // Active meaningful vertical scroll -> collapse immediately and reset idle debounce timer
      if (openRef.current) {
        updateOpen(false);
      }

      clearIdleTimer();
      idleTimerRef.current = setTimeout(() => {
        idleTimerRef.current = null;
        if (!hidden && !isKeyboardOpen) {
          updateOpen(true);
        }
      }, scrollIdleMs);
    };

    window.addEventListener('scroll', handleScrollEvent, { passive: true });
    document.addEventListener('scroll', handleScrollEvent, {
      capture: true,
      passive: true,
    });

    return () => {
      window.removeEventListener('scroll', handleScrollEvent);
      document.removeEventListener('scroll', handleScrollEvent, {
        capture: true,
      });
      clearIdleTimer();
    };
  }, [hidden, isKeyboardOpen, menuContainerRef, scrollIdleMs, clearIdleTimer, updateOpen]);

  // Escape key collapses expanded menu cleanly
  useEffect(() => {
    if (!open || hidden) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearIdleTimer();
        updateOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, hidden, clearIdleTimer, updateOpen]);

  useEffect(() => {
    return () => clearIdleTimer();
  }, [clearIdleTimer]);

  const toggleMenu = useCallback(() => {
    clearIdleTimer();
    updateOpen(!openRef.current);
  }, [clearIdleTimer, updateOpen]);

  const expandMenu = useCallback(() => {
    clearIdleTimer();
    updateOpen(true);
  }, [clearIdleTimer, updateOpen]);

  const collapseMenu = useCallback(() => {
    clearIdleTimer();
    updateOpen(false);
  }, [clearIdleTimer, updateOpen]);

  return {
    open,
    isKeyboardOpen,
    toggleMenu,
    expandMenu,
    collapseMenu,
  };
}
