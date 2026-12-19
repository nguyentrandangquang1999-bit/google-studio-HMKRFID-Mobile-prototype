/**
 * Phase 06 — P10: Semantic Status & Type Badges (Figma V2 Visual Tokens).
 */

import React from 'react';
import {
  getPackingListStatusLabel,
  getSupplierReceivingStatusLabel,
  getSupplierReceivingTypeLabel,
  PackingListStatus,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';

export const PackingListStatusBadge: React.FC<{
  status: PackingListStatus | string;
}> = ({ status }) => {
  const label = getPackingListStatusLabel(status);
  const styleClass =
    status === PackingListStatus.WAITING_RECEIPT
      ? 'bg-[#FEF9C2] text-[#894B00] border-[#FFF085]'
      : status === PackingListStatus.RECEIVING
        ? 'bg-[#DBEAFE] text-[#1447E6] border-[#BEDBFF]'
        : 'bg-[#F3F4F6] text-[#4A5565] border-[#E5E7EB]';

  return (
    <span
      className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] border text-[11px] leading-[16px] font-medium whitespace-nowrap ${styleClass}`}
    >
      {label}
    </span>
  );
};

export const SupplierReceivingStatusBadge: React.FC<{
  status: SupplierReceivingStatus;
  labelOverride?: string;
}> = ({ status, labelOverride }) => {
  const label = labelOverride ?? getSupplierReceivingStatusLabel(status);
  const styleClass =
    status === SupplierReceivingStatus.COMPLETED
      ? 'bg-[#DCFCE7] text-[#008236] border-[#B9F8CF]'
      : status === SupplierReceivingStatus.CANCELLED
        ? 'bg-[#FEF2F2] text-[#C10007] border-[#FECACA]'
        : 'bg-[#FEF9C2] text-[#894B00] border-[#FFF085]';

  return (
    <span
      className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] border text-[11px] leading-[16px] font-medium whitespace-nowrap ${styleClass}`}
    >
      {label}
    </span>
  );
};

export const SupplierReceivingTypeBadge: React.FC<{
  type: SupplierReceivingType;
}> = ({ type }) => {
  const label = getSupplierReceivingTypeLabel(type);
  const styleClass =
    type === SupplierReceivingType.RFID
      ? 'bg-[#DBEAFE] text-[#1447E6] border-[#BEDBFF]'
      : 'bg-[#F3F4F6] text-[#4A5565] border-[#D1D5DC]';

  return (
    <span
      className={`inline-flex items-center px-[8px] py-[2px] rounded-[6px] border text-[11px] leading-[16px] font-medium whitespace-nowrap ${styleClass}`}
    >
      {label}
    </span>
  );
};
