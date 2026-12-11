import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P1_ROUTE_IDS = {
  LIST: 'ROUTE_TRANSFERS_OUTBOUND',
  CREATE_SETUP: 'ROUTE_P1_CREATE_SETUP',
  EDITOR: 'ROUTE_P1_EDITOR',
  SCANNER: 'ROUTE_P1_SCANNER',
  SKU_PICKER: 'ROUTE_P1_SKU_PICKER',
  READONLY_DETAIL: 'ROUTE_P1_READONLY_DETAIL',
  EPC_DETAIL: 'ROUTE_P1_EPC_DETAIL',
} as const;

export const P1_ROUTE_PATHS = {
  LIST: '/transfers/outbound',
  CREATE_SETUP: '/transfers/outbound/create',
  EDITOR: '/transfers/outbound/editor',
  SCANNER: '/transfers/outbound/scanner',
  SKU_PICKER: '/transfers/outbound/sku-picker',
  READONLY_DETAIL: '/transfers/outbound/detail',
  EPC_DETAIL: '/transfers/outbound/epc-detail',
} as const;

export const P1_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P1_ROUTE_IDS.CREATE_SETUP,
      path: P1_ROUTE_PATHS.CREATE_SETUP,
      title: 'Tạo Phiếu Chuyển',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '192:32',
    },
    {
      routeId: P1_ROUTE_IDS.EDITOR,
      path: P1_ROUTE_PATHS.EDITOR,
      title: 'Phiếu Chuyển',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '2468:3',
    },
    {
      routeId: P1_ROUTE_IDS.SCANNER,
      path: P1_ROUTE_PATHS.SCANNER,
      title: 'Quét EPC (Chuyển hàng)',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.EDITOR,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '371:4',
    },
    {
      routeId: P1_ROUTE_IDS.SKU_PICKER,
      path: P1_ROUTE_PATHS.SKU_PICKER,
      title: 'Thêm SKU',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.EDITOR,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '192:1594',
    },
    {
      routeId: P1_ROUTE_IDS.READONLY_DETAIL,
      path: P1_ROUTE_PATHS.READONLY_DETAIL,
      title: 'Chi tiết Phiếu Chuyển',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '192:461',
    },
    {
      routeId: P1_ROUTE_IDS.EPC_DETAIL,
      path: P1_ROUTE_PATHS.EPC_DETAIL,
      title: 'Chi tiết EPC',
      moduleId: 'P1',
      parentPath: P1_ROUTE_PATHS.EDITOR,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '192:2087',
    },
  ];

/**
 * Idempotently registers all P1 extended child routes onto the provided RouteRegistryManager.
 */
export function registerP1Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P1_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
