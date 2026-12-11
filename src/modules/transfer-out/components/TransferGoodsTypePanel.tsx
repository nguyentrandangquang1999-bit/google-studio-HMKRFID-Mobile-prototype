import React from 'react';
import { TransferGoodsType } from '../../../domain/models/transfer';

export interface TransferGoodsTypePanelProps {
  goodsType: TransferGoodsType;
  /** 'updated' follows 29/04 RFID card hierarchy (2468:3 / 2468:118); 'compact' follows Non-RFID cards */
  variant?: 'updated' | 'compact';
}

export const TransferGoodsTypePanel: React.FC<TransferGoodsTypePanelProps> = ({
  goodsType,
  variant = 'updated',
}) => {
  const valueLabel =
    goodsType === TransferGoodsType.RFID ? 'RFID' : 'Thường';

  if (variant === 'compact') {
    return (
      <div className="w-full rounded-[10px] bg-[#EFF6FF] border border-[#BEDBFF] px-[14px] py-[12px]">
        <p className="text-[12px] font-medium leading-[16px] text-[#155DFC]">
          Loại hàng hóa:
        </p>
        <p className="mt-[2px] text-[16px] font-semibold leading-[24px] text-[#1C398E]">
          {valueLabel}
        </p>
      </div>
    );
  }

  return (
    <div
      data-source-node-id="2468:3"
      className="w-full rounded-[16px] bg-[#EFF6FF] border border-[#BEDBFF] px-[16px] py-[14px]"
    >
      <p className="text-[13px] font-medium leading-[18px] text-[#155DFC]">
        Loại hàng hóa:
      </p>
      <p className="mt-[4px] text-[24px] font-bold leading-[30px] tracking-[-0.4px] text-[#1C398E]">
        {valueLabel}
      </p>
    </div>
  );
};
