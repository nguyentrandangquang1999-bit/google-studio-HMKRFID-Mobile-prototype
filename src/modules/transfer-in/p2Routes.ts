import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P2_ROUTE_IDS = {
  LIST: 'ROUTE_TRANSFERS_INBOUND',
  DETAIL: 'ROUTE_P2_DETAIL',
  SCANNER: 'ROUTE_P2_SCANNER',
  EPC_DETAIL: 'ROUTE_P2_EPC_DETAIL',
} as const;

export const P2_ROUTE_PATHS = {
  LIST: '/transfers/inbound',
  DETAIL: '/transfers/inbound/detail',
  SCANNER: '/transfers/inbound/scanner',
  EPC_DETAIL: '/transfers/inbound/epc-detail',
} as const;

export const P2_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P2_ROUTE_IDS.DETAIL,
      path: P2_ROUTE_PATHS.DETAIL,
      title: 'Chi tiết Phiếu Nhận',
      moduleId: 'P2',
      parentPath: P2_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2682:2',
    },
    {
      routeId: P2_ROUTE_IDS.SCANNER,
      path: P2_ROUTE_PATHS.SCANNER,
      title: 'Quét EPC (Nhận hàng)',
      moduleId: 'P2',
      parentPath: P2_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:1322',
    },
    {
      routeId: P2_ROUTE_IDS.EPC_DETAIL,
      path: P2_ROUTE_PATHS.EPC_DETAIL,
      title: 'Chi tiết EPC nhận hàng',
      moduleId: 'P2',
      parentPath: P2_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2458:1754',
    },
  ];

/**
 * Idempotently registers all P2 extended child routes onto the provided RouteRegistryManager.
 */
export function registerP2Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P2_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
