import React from 'react';

/**
 * Shared Component Prop Contracts (Section XIX, Items 12–24).
 * Defines minimal extensible contracts ready for future module prompts (P1–P10)
 * without pre-designing rigid visual variants that could conflict with module-specific Figma specs.
 */

export interface BaseInteractiveComponentProps {
  disabled?: boolean;
  loading?: boolean;
  accessibleLabel?: string;
  sourceReference?: string;
  className?: string;
}

export interface ActionButtonContractProps extends BaseInteractiveComponentProps {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  variant?: string;
}

export interface IconButtonContractProps extends BaseInteractiveComponentProps {
  icon: React.ReactNode;
  accessibleLabel: string;
  onClick?: () => void;
  variant?: string;
}

export interface StatusBadgeContractProps {
  label: string;
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
  sourceReference?: string;
}

export interface ConfirmDialogContractProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  sourceReference?: string;
}

export interface LoadingDialogContractProps {
  open: boolean;
  message?: string;
  sourceReference?: string;
}

export interface InlineErrorContractProps {
  message?: string | null;
  sourceReference?: string;
}

export interface AlertBannerContractProps {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  message: string;
  sourceReference?: string;
}

export interface BottomSheetContractProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
  sourceReference?: string;
}

export interface StickyActionFooterContractProps {
  children: React.ReactNode;
  sourceReference?: string;
}

export interface SegmentedTabItemContract<TKey extends string = string> {
  key: TKey;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface SegmentedTabsContractProps<TKey extends string = string> {
  tabs: SegmentedTabItemContract<TKey>[];
  activeKey: TKey;
  onChange: (key: TKey) => void;
  sourceReference?: string;
}

export interface DocumentCardContractProps {
  documentCode: string;
  title?: string;
  statusLabel?: string;
  metadataLines?: string[];
  disabled?: boolean;
  onClick?: () => void;
  sourceReference?: string;
}

export type ScanResultTabContractProps<TKey extends string = string> =
  SegmentedTabsContractProps<TKey>;
