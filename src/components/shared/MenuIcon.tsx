import {
  ArrowLeftRight,
  Box,
  ClipboardList,
  FileEdit,
  FileText,
  FileX,
  History,
  Radar,
  Trash2,
  Truck,
} from 'lucide-react';
import React from 'react';
import { MenuIconKey } from '../../modules/foundation/menuRegistry';

export interface MenuIconProps {
  iconKey: MenuIconKey;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Local outline icon mapping (DECISION-011).
 * Uses clean outline vectors matching the Figma source roles without relying on external URLs.
 */
export const MenuIcon: React.FC<MenuIconProps> = ({
  iconKey,
  size = 20,
  strokeWidth = 1.85,
  className = '',
}) => {
  switch (iconKey) {
    case 'PACKAGE_CUBE':
      return <Box size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'DOCUMENT_FILE':
      return <FileText size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'TRUCK':
      return <Truck size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'CLIPBOARD_LIST':
      return <ClipboardList size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'ARROWS_HORIZONTAL':
      return <ArrowLeftRight size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'RADAR_TARGET':
      return <Radar size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'HISTORY_CLOCK':
      return <History size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'DOCUMENT_X':
      return <FileX size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'FILE_EDIT':
      return <FileEdit size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case 'TRASH':
      return <Trash2 size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    default:
      return <Box size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
  }
};
