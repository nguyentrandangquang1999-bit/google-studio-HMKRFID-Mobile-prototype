/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Extended Route Registration under preserved Foundation ROUTE_EPC_DISPOSALS (/epc-disposals)
 * (Section XI)
 */

import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P7_ROUTE_IDS = {
  LIST: 'ROUTE_EPC_DISPOSALS',
  CREATE: 'ROUTE_P7_CREATE',
  SCANNER: 'ROUTE_P7_SCANNER',
  DETAIL: 'ROUTE_P7_DETAIL',
  EPC_DETAIL: 'ROUTE_P7_EPC_DETAIL',
} as const;

export const P7_ROUTE_PATHS = {
  LIST: '/epc-disposals',
  CREATE: '/epc-disposals/create',
  SCANNER: '/epc-disposals/scanner',
  DETAIL: '/epc-disposals/detail',
  EPC_DETAIL: '/epc-disposals/epc-detail',
} as const;

export const P7_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P7_ROUTE_IDS.CREATE,
      path: P7_ROUTE_PATHS.CREATE,
      title: 'Tạo Yêu cầu Xuất Hủy EPC',
      moduleId: 'P7',
      parentPath: P7_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2885:5',
    },
    {
      routeId: P7_ROUTE_IDS.SCANNER,
      path: P7_ROUTE_PATHS.SCANNER,
      title: 'Quét EPC (Xuất hủy)',
      moduleId: 'P7',
      parentPath: P7_ROUTE_PATHS.CREATE,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2885:124',
    },
    {
      routeId: P7_ROUTE_IDS.DETAIL,
      path: P7_ROUTE_PATHS.DETAIL,
      title: 'Chi tiết phiếu xuất hủy',
      moduleId: 'P7',
      parentPath: P7_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2885:478',
    },
    {
      routeId: P7_ROUTE_IDS.EPC_DETAIL,
      path: P7_ROUTE_PATHS.EPC_DETAIL,
      title: 'Danh sách EPC',
      moduleId: 'P7',
      parentPath: P7_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2885:754',
    },
  ];

/**
 * Idempotently registers all 4 P7 extended child routes under preserved Foundation /epc-disposals.
 */
export function registerP7Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P7_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
