/**
 * Phase 06 — P10: M1-F1, M1-F2, M1-F4, M1-F5 (Packing List & Nhập hàng)
 * Extended Route Registration under preserved Foundation entry routes:
 * - /packing-lists (ROUTE_PACKING_LISTS)
 * - /receiving-documents (ROUTE_RECEIVING_DOCUMENTS)
 * (Strictly separated from P2 /transfers-in and /transfers-in/* routes.)
 */

import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P10_ROUTE_IDS = {
  PACKING_LISTS: 'ROUTE_PACKING_LISTS',
  RECEIVING_DOCUMENTS: 'ROUTE_RECEIVING_DOCUMENTS',
  PACKING_LIST_DETAIL: 'ROUTE_P10_PL_DETAIL',
  SELECT_PACKING_LIST: 'ROUTE_P10_SELECT_PL',
  RECEIPT_DETAIL: 'ROUTE_P10_RECEIPT_DETAIL',
  RFID_SCANNER: 'ROUTE_P10_RFID_SCANNER',
  EPC_DETAIL: 'ROUTE_P10_EPC_DETAIL',
  QUANTITY_INPUT: 'ROUTE_P10_QUANTITY_INPUT',
} as const;

export const P10_ROUTE_PATHS = {
  PACKING_LISTS: '/packing-lists',
  RECEIVING_DOCUMENTS: '/receiving-documents',
  PACKING_LIST_DETAIL: '/packing-lists/detail',
  SELECT_PACKING_LIST: '/receiving-documents/select-packing-list',
  RECEIPT_DETAIL: '/receiving-documents/detail',
  RFID_SCANNER: '/receiving-documents/scanner',
  EPC_DETAIL: '/receiving-documents/epc-detail',
  QUANTITY_INPUT: '/receiving-documents/quantity',
  NON_RFID_QUANTITY: '/receiving-documents/quantity',
} as const;

export const P10_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P10_ROUTE_IDS.PACKING_LIST_DETAIL,
      path: P10_ROUTE_PATHS.PACKING_LIST_DETAIL,
      title: 'Chi tiết Phiếu đóng gói',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.PACKING_LISTS,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1710:1904',
    },
    {
      routeId: P10_ROUTE_IDS.SELECT_PACKING_LIST,
      path: P10_ROUTE_PATHS.SELECT_PACKING_LIST,
      title: 'Chọn PL Tạo phiếu',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1710:480',
    },
    {
      routeId: P10_ROUTE_IDS.RECEIPT_DETAIL,
      path: P10_ROUTE_PATHS.RECEIPT_DETAIL,
      title: 'Chi tiết Phiếu Nhập',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1829:2',
    },
    {
      routeId: P10_ROUTE_IDS.RFID_SCANNER,
      path: P10_ROUTE_PATHS.RFID_SCANNER,
      title: 'Quét EPC (Nhận hàng)',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1710:907',
    },
    {
      routeId: P10_ROUTE_IDS.EPC_DETAIL,
      path: P10_ROUTE_PATHS.EPC_DETAIL,
      title: 'Danh sách EPC',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1710:1029',
    },
    {
      routeId: P10_ROUTE_IDS.QUANTITY_INPUT,
      path: P10_ROUTE_PATHS.QUANTITY_INPUT,
      title: 'Nhập số lượng',
      moduleId: 'P10',
      parentPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1710:2491',
    },
  ];

/**
 * Idempotently registers all 6 P10 extended child routes under preserved Foundation
 * /packing-lists and /receiving-documents routes.
 */
export function registerP10Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P10_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
