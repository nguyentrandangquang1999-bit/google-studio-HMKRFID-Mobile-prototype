import React from 'react';

export interface EmptyStateProps {
  message: string;
  description?: string;
  sourceReference?: string;
}

/**
 * EmptyState — Section 10.6 & XIX.
 * Clean, lightweight neutral empty state without decorative clutter.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  message,
  description,
  sourceReference,
}) => {
  return (
    <div
      role="status"
      data-source-node-id={sourceReference}
      className="w-full rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-surface)] px-[16px] py-[28px] text-center"
    >
      <p className="text-[14px] font-medium leading-[20px] text-[var(--color-text-secondary)]">
        {message}
      </p>
      {description && (
        <p className="mt-[4px] text-[12px] leading-[16px] text-[var(--color-text-muted)]">
          {description}
        </p>
      )}
    </div>
  );
};
