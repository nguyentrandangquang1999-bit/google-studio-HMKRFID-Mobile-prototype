/**
 * Phase 05B — P8: M4-F5 Đối soát lô EPC & M4-F6 Hoàn thành lô EPC (Mobile)
 * Extended Route Registration under preserved Foundation ROUTE_EPC_BATCHES (/epc-batches)
 * (Section X).
 *
 * Strictly does NOT register any P9 reopening route (P9 remains PENDING_MODULE).
 */

import {
  defaultRouteRegistry,
  ExtendedModuleRouteDefinition,
  RouteRegistryManager,
} from '../../app/RouteRegistry';

export const P8_ROUTE_IDS = {
  LIST: 'ROUTE_EPC_BATCHES',
  DETAIL: 'ROUTE_P8_DETAIL',
  RFID_SCANNER: 'ROUTE_P8_RFID_SCANNER',
  QR_SCANNER: 'ROUTE_P8_QR_SCANNER',
} as const;

export const P8_ROUTE_PATHS = {
  LIST: '/epc-batches',
  DETAIL: '/epc-batches/detail',
  RFID_SCANNER: '/epc-batches/rfid-scanner',
  QR_SCANNER: '/epc-batches/qr-scanner',
} as const;

export const P8_EXTENDED_ROUTE_DEFINITIONS: readonly ExtendedModuleRouteDefinition[] =
  [
    {
      routeId: P8_ROUTE_IDS.DETAIL,
      path: P8_ROUTE_PATHS.DETAIL,
      title: 'Chi tiết Lô EPC',
      moduleId: 'P8',
      parentPath: P8_ROUTE_PATHS.LIST,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1251:120',
    },
    {
      routeId: P8_ROUTE_IDS.RFID_SCANNER,
      path: P8_ROUTE_PATHS.RFID_SCANNER,
      title: 'Đối soát lô EPC (RFID)',
      moduleId: 'P8',
      parentPath: P8_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1251:428',
    },
    {
      routeId: P8_ROUTE_IDS.QR_SCANNER,
      path: P8_ROUTE_PATHS.QR_SCANNER,
      title: 'Quét QR EPC',
      moduleId: 'P8',
      parentPath: P8_ROUTE_PATHS.DETAIL,
      warehouseRequired: true,
      screenKind: 'MODULE_CUSTOM',
      sourceNodeId: '1251:350',
    },
  ];

/**
 * Idempotently registers all 3 P8 extended child routes under preserved Foundation /epc-batches.
 */
export function registerP8Routes(
  registry: RouteRegistryManager = defaultRouteRegistry
): void {
  for (const def of P8_EXTENDED_ROUTE_DEFINITIONS) {
    if (!registry.getRouteDefinition(def.path)) {
      registry.registerExtendedModuleRoute(def);
    }
  }
}
