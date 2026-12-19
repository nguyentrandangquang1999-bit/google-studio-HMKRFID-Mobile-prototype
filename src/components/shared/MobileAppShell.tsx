import React from 'react';

export interface MobileAppShellProps {
  children: React.ReactNode;
  sourceNodeId?: string;
  screenId?: string;
}

/**
 * MobileAppShell — Section VI Specification.
 * - Mobile-first responsive shell supporting 320px to 480px widths without horizontal overflow.
 * - Centered mobile canvas on desktop preview (max-width: 440px) over neutral light-gray backdrop.
 * - Natural vertical scrolling; no fake iOS status bar, no bottom nav bar, no sidebar.
 */
export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  children,
  sourceNodeId,
  screenId,
}) => {
  return (
    <div className="min-h-[100dvh] w-full bg-[var(--color-desktop-canvas-backdrop)] flex justify-center overflow-x-hidden">
      <div
        data-screen-id={screenId}
        data-source-node-id={sourceNodeId}
        className="w-full max-w-[440px] min-h-[100dvh] bg-[var(--color-app-background)] sm:border-x sm:border-[var(--color-border-default)] flex flex-col overflow-x-hidden"
      >
        {children}
      </div>
    </div>
  );
};
