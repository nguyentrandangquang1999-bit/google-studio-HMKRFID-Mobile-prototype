import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P5_ROUTE_IDS = {
  LIST: 'ROUTE_STOCKTAKES',
  CREATE: 'ROUTE_P5_CREATE',
  QR_SCANNER: 'ROUTE_P5_QR_SCANNER',
  DETAIL: 'ROUTE_P5_DETAIL',
  SCANNER: 'ROUTE_P5_SCANNER',
  RESULTS: 'ROUTE_P5_RESULTS',
  EPC_DETAIL: 'ROUTE_P5_EPC_DETAIL',
  SUMMARY: 'ROUTE_P5_SUMMARY',
} as const;

export const P5_ROUTE_PATHS = {
  LIST: '/stocktakes',
  CREATE: '/stocktakes/create',
  QR_SCANNER: '/stocktakes/qr-scanner',
  DETAIL: '/stocktakes/detail',
  SCANNER: '/stocktakes/scanner',
  RESULTS: '/stocktakes/results',
  EPC_DETAIL: '/stocktakes/epc-detail',
  SUMMARY: '/stocktakes/summary',
} as const;

export const P5_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P5_ROUTE_IDS.CREATE,
      path: P5_ROUTE_PATHS.CREATE,
      title: 'Tạo phiếu kiểm',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:160',
    },
    {
      routeId: P5_ROUTE_IDS.QR_SCANNER,
      path: P5_ROUTE_PATHS.QR_SCANNER,
      title: 'Quét Vị Trí Kiểm kê',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.CREATE,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:341',
    },
    {
      routeId: P5_ROUTE_IDS.DETAIL,
      path: P5_ROUTE_PATHS.DETAIL,
      title: 'Chi tiết phiếu kiểm',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:408',
    },
    {
      routeId: P5_ROUTE_IDS.SCANNER,
      path: P5_ROUTE_PATHS.SCANNER,
      title: 'Kiểm kê',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:449',
    },
    {
      routeId: P5_ROUTE_IDS.RESULTS,
      path: P5_ROUTE_PATHS.RESULTS,
      title: 'Kết quả quét',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2695:253',
    },
    {
      routeId: P5_ROUTE_IDS.EPC_DETAIL,
      path: P5_ROUTE_PATHS.EPC_DETAIL,
      title: 'Danh sách EPC',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.RESULTS,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:854',
    },
    {
      routeId: P5_ROUTE_IDS.SUMMARY,
      path: P5_ROUTE_PATHS.SUMMARY,
      title: 'Tổng hợp Chênh lệch',
      moduleId: 'P5',
      parentPath: P5_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2459:731',
    },
  ];

/**
 * Idempotently registers all 7 P5 extended child routes under preserved Foundation ROUTE_STOCKTAKES (/stocktakes).
 */
export function registerP5Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P5_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
