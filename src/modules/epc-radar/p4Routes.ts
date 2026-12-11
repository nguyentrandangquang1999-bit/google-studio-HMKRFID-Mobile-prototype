import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P4_ROUTE_IDS = {
  SETUP: 'ROUTE_EPC_RADAR',
  QR_SCANNER: 'ROUTE_P4_QR_SCANNER',
  SEARCHING: 'ROUTE_P4_SEARCHING',
} as const;

export const P4_ROUTE_PATHS = {
  SETUP: '/epc/radar',
  QR_SCANNER: '/epc/radar/qr-scanner',
  SEARCHING: '/epc/radar/searching',
} as const;

export const P4_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P4_ROUTE_IDS.QR_SCANNER,
      path: P4_ROUTE_PATHS.QR_SCANNER,
      title: 'Quét EPC Đích',
      moduleId: 'P4',
      parentPath: P4_ROUTE_PATHS.SETUP,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '477:9',
    },
    {
      routeId: P4_ROUTE_IDS.SEARCHING,
      path: P4_ROUTE_PATHS.SEARCHING,
      title: 'Tìm kiếm EPC',
      moduleId: 'P4',
      parentPath: P4_ROUTE_PATHS.SETUP,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '438:302',
    },
  ];

/**
 * Idempotently registers P4 extended child routes onto the provided RouteRegistryManager.
 * Preserves Foundation entry route ROUTE_EPC_RADAR (/epc/radar).
 */
export function registerP4Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P4_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
