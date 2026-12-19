import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P3_ROUTE_IDS = {
  LIST: 'ROUTE_LOCATIONS_TRANSFER',
  SETUP: 'ROUTE_P3_SETUP',
  DETAIL: 'ROUTE_P3_DETAIL',
  QR_SCANNER: 'ROUTE_P3_QR_SCANNER',
  EPC_SCANNER: 'ROUTE_P3_EPC_SCANNER',
  RESULTS: 'ROUTE_P3_RESULTS',
  EPC_DETAIL: 'ROUTE_P3_EPC_DETAIL',
} as const;

export const P3_ROUTE_PATHS = {
  LIST: '/locations/transfer',
  SETUP: '/locations/transfer/create',
  DETAIL: '/locations/transfer/detail',
  QR_SCANNER: '/locations/transfer/qr-scanner',
  EPC_SCANNER: '/locations/transfer/epc-scanner',
  RESULTS: '/locations/transfer/results',
  EPC_DETAIL: '/locations/transfer/epc-detail',
} as const;

export const P3_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P3_ROUTE_IDS.SETUP,
      path: P3_ROUTE_PATHS.SETUP,
      title: 'Tạo Phiếu Chuyển Vị Trí',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:3020',
    },
    {
      routeId: P3_ROUTE_IDS.DETAIL,
      path: P3_ROUTE_PATHS.DETAIL,
      title: 'Chi Tiết Chuyển Vị Trí',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: 'REFINEMENT_13_P3_DETAIL',
    },
    {
      routeId: P3_ROUTE_IDS.QR_SCANNER,
      path: P3_ROUTE_PATHS.QR_SCANNER,
      title: 'Quét Vị Trí Đích',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.SETUP,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:3165',
    },
    {
      routeId: P3_ROUTE_IDS.EPC_SCANNER,
      path: P3_ROUTE_PATHS.EPC_SCANNER,
      title: 'Quét EPC (Chuyển vị trí)',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.SETUP,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:3462',
    },
    {
      routeId: P3_ROUTE_IDS.RESULTS,
      path: P3_ROUTE_PATHS.RESULTS,
      title: 'Kết quả quét',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.SETUP,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2460:2235',
    },
    {
      routeId: P3_ROUTE_IDS.EPC_DETAIL,
      path: P3_ROUTE_PATHS.EPC_DETAIL,
      title: 'Chi tiết EPC chuyển vị trí',
      moduleId: 'P3',
      parentPath: P3_ROUTE_PATHS.RESULTS,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:3571',
    },
  ];

/**
 * Idempotently registers all P3 extended child routes onto the provided RouteRegistryManager.
 */
export function registerP3Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P3_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
