import {
  getModuleById,
  ModuleId,
  ModuleImplementationStatus,
} from '../../app/ModuleRegistry';
import { AppRoutePath } from '../../app/RouteRegistry';

export type MenuIconKey =
  | 'PACKAGE_CUBE'
  | 'DOCUMENT_FILE'
  | 'TRUCK'
  | 'CLIPBOARD_LIST'
  | 'ARROWS_HORIZONTAL'
  | 'RADAR_TARGET'
  | 'HISTORY_CLOCK'
  | 'DOCUMENT_X'
  | 'FILE_EDIT'
  | 'TRASH';

export interface MainMenuItemDefinition {
  id: string;
  order: number;
  title: string;
  description: string;
  iconKey: MenuIconKey;
  /** Primary authoritative module owning this menu destination */
  entryModuleId: ModuleId;
  moduleIds: ModuleId[];
  entryRoute: AppRoutePath;
  sourceNodeId: string;
  /** Derived status reflecting authoritative ModuleRegistry */
  readonly implementationStatus: ModuleImplementationStatus;
}

export type SubmenuIconTheme = 'ORANGE' | 'RED';

export interface SubmenuItemDefinition {
  id: string;
  title: string;
  description: string;
  iconKey: MenuIconKey;
  iconTheme: SubmenuIconTheme;
  moduleId: ModuleId;
  entryRoute: AppRoutePath | null;
  sourceNodeId: string;
  /** Derived status reflecting authoritative ModuleRegistry */
  readonly implementationStatus: ModuleImplementationStatus;
}

export function resolveMainMenuStatus(
  entryModuleId: ModuleId
): ModuleImplementationStatus {
  const mod = getModuleById(entryModuleId);
  if (
    entryModuleId === 'FOUNDATION_PACKING_RECEIVING' ||
    entryModuleId === 'FOUNDATION_DISCREPANCY'
  ) {
    return mod.implementationStatus === ModuleImplementationStatus.IMPLEMENTED
      ? ModuleImplementationStatus.AVAILABLE
      : mod.implementationStatus;
  }
  return mod.implementationStatus;
}

export function resolveSubmenuItemStatus(
  moduleId: ModuleId
): ModuleImplementationStatus {
  return getModuleById(moduleId).implementationStatus;
}

function createMainMenuItem(
  config: Omit<MainMenuItemDefinition, 'implementationStatus'>
): MainMenuItemDefinition {
  return {
    ...config,
    get implementationStatus(): ModuleImplementationStatus {
      return resolveMainMenuStatus(config.entryModuleId);
    },
  };
}

function createSubmenuItem(
  config: Omit<SubmenuItemDefinition, 'implementationStatus'>
): SubmenuItemDefinition {
  return {
    ...config,
    get implementationStatus(): ModuleImplementationStatus {
      return resolveSubmenuItemStatus(config.moduleId);
    },
  };
}

/**
 * Exact 9 Main Menu Items in prescribed Foundation Updated Design order (Section IX, Node 2904:411).
 * Implementation statuses are derived dynamically from the authoritative MODULE_REGISTRY.
 */
export const MAIN_MENU_ITEMS: MainMenuItemDefinition[] = [
  createMainMenuItem({
    id: 'MENU_EPC_BATCH',
    order: 1,
    title: 'Quản lý lô EPC',
    description: 'Đối soát',
    iconKey: 'PACKAGE_CUBE',
    entryModuleId: 'P8',
    moduleIds: ['P8', 'P9'],
    entryRoute: '/epc-batches',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_PACKING_LIST',
    order: 2,
    title: 'Packing list',
    description: 'Quản lý phiếu đóng gói',
    iconKey: 'DOCUMENT_FILE',
    entryModuleId: 'FOUNDATION_PACKING_RECEIVING',
    moduleIds: ['P10'],
    entryRoute: '/packing-receiving',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_TRANSFER_OUT',
    order: 3,
    title: 'Chuyển hàng',
    description: 'Quản lý phiếu chuyển hàng',
    iconKey: 'TRUCK',
    entryModuleId: 'P1',
    moduleIds: ['P1'],
    entryRoute: '/transfers/outbound',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_TRANSFER_IN',
    order: 4,
    title: 'Nhận hàng',
    description: 'Quản lý phiếu nhận hàng',
    iconKey: 'TRUCK',
    entryModuleId: 'P2',
    moduleIds: ['P2'],
    entryRoute: '/transfers/inbound',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_STOCKTAKE',
    order: 5,
    title: 'Kiểm kê',
    description: 'Quản lý phiếu kiểm kê',
    iconKey: 'CLIPBOARD_LIST',
    entryModuleId: 'P5',
    moduleIds: ['P5'],
    entryRoute: '/stocktakes',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_LOCATION_TRANSFER',
    order: 6,
    title: 'Chuyển Vị Trí',
    description: 'Xử lý chuyển vị trí',
    iconKey: 'ARROWS_HORIZONTAL',
    entryModuleId: 'P3',
    moduleIds: ['P3'],
    entryRoute: '/locations/transfer',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_EPC_RADAR',
    order: 7,
    title: 'Tìm kiếm EPC bằng Radar',
    description: 'Tìm kiếm EPC',
    iconKey: 'RADAR_TARGET',
    entryModuleId: 'P4',
    moduleIds: ['P4'],
    entryRoute: '/epc/radar',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_EPC_HISTORY',
    order: 8,
    title: 'Truy vết lịch sử EPC',
    description: 'Tra cứu hành trình EPC',
    iconKey: 'HISTORY_CLOCK',
    entryModuleId: 'NEW_EPC_HISTORY',
    moduleIds: ['NEW_EPC_HISTORY'],
    entryRoute: '/epc/history',
    sourceNodeId: '2904:411',
  }),
  createMainMenuItem({
    id: 'MENU_DISCREPANCY',
    order: 9,
    title: 'Xử lý Chênh lệch',
    description: 'Điều chỉnh & Xuất hủy',
    iconKey: 'DOCUMENT_X',
    entryModuleId: 'FOUNDATION_DISCREPANCY',
    moduleIds: ['P6', 'P7'],
    entryRoute: '/discrepancy',
    sourceNodeId: '2904:411',
  }),
];

/**
 * Packing List & Nhập hàng Submenu Registry (Section XI, Figma Node 1710:262).
 */
export const PACKING_RECEIVING_SUBMENU_ITEMS: SubmenuItemDefinition[] = [
  createSubmenuItem({
    id: 'SUBMENU_PACKING_LIST',
    title: 'Packing List',
    description: 'Quản lý phiếu đóng gói',
    iconKey: 'CLIPBOARD_LIST',
    iconTheme: 'ORANGE',
    moduleId: 'P10',
    entryRoute: '/packing-lists',
    sourceNodeId: '1710:262',
  }),
  createSubmenuItem({
    id: 'SUBMENU_RECEIVING_DOCUMENT',
    title: 'Nhập hàng',
    description: 'Quản lý phiếu nhập hàng',
    // Preserves source screenshot 1710:262 red trash/bin outline icon per Section XI fidelity rule
    iconKey: 'TRASH',
    iconTheme: 'RED',
    moduleId: 'P10',
    entryRoute: '/receiving-documents',
    sourceNodeId: '1710:262',
  }),
];

/**
 * Xử lý Chênh lệch Submenu Registry (Section XII, Figma Node 2885:84).
 */
export const DISCREPANCY_SUBMENU_ITEMS: SubmenuItemDefinition[] = [
  createSubmenuItem({
    id: 'SUBMENU_TRANSFER_ADJUSTMENT',
    title: 'Yêu cầu điều chỉnh',
    description: 'Tạo yêu cầu điều chỉnh tồn kho',
    iconKey: 'FILE_EDIT',
    iconTheme: 'ORANGE',
    moduleId: 'P6',
    entryRoute: null,
    sourceNodeId: '2885:84',
  }),
  createSubmenuItem({
    id: 'SUBMENU_EPC_DISPOSAL',
    title: 'Xuất hủy EPC',
    description: 'Tạo phiếu xuất hủy sản phẩm',
    iconKey: 'TRASH',
    iconTheme: 'RED',
    moduleId: 'P7',
    entryRoute: '/epc-disposals',
    sourceNodeId: '2885:84',
  }),
];
