import {
  getModuleById,
  MODULE_REGISTRY,
  ModuleId,
  ModuleImplementationStatus,
  ModuleRegistryEntry,
} from './ModuleRegistry';

export type FoundationRoutePath =
  | '/'
  | '/packing-receiving'
  | '/packing-lists'
  | '/receiving-documents'
  | '/transfers/outbound'
  | '/transfers/inbound'
  | '/locations/transfer'
  | '/epc/radar'
  | '/stocktakes'
  | '/discrepancy'
  | '/epc-disposals'
  | '/epc-batches'
  | '/epc/history';

export type ExtendedRoutePath = `/${string}`;
export type AppRoutePath = FoundationRoutePath | ExtendedRoutePath;

export type ScreenKind =
  | 'HOME'
  | 'SUBMENU_PACKING_RECEIVING'
  | 'SUBMENU_DISCREPANCY'
  | 'MODULE_PLACEHOLDER'
  | 'MODULE_CUSTOM';

export interface RouteDefinition {
  routeId: string;
  path: AppRoutePath;
  title: string;
  moduleId: ModuleId;
  parentPath: AppRoutePath | null;
  warehouseRequired: boolean;
  screenKind: ScreenKind;
  sourceNodeId?: string;
  isExtended?: boolean;
}

export interface ExtendedModuleRouteDefinition {
  routeId: string;
  path: ExtendedRoutePath;
  title: string;
  moduleId: ModuleId;
  parentPath: AppRoutePath;
  warehouseRequired: boolean;
  screenKind?: 'MODULE_PLACEHOLDER' | 'MODULE_CUSTOM';
  sourceNodeId?: string;
}

export type RouteRegistrationErrorCode =
  | 'INVALID_ROUTE_DEFINITION'
  | 'FOUNDATION_ROUTE_OVERWRITE_NOT_ALLOWED'
  | 'DUPLICATE_ROUTE_PATH'
  | 'DUPLICATE_ROUTE_ID'
  | 'INVALID_PARENT_ROUTE'
  | 'CIRCULAR_PARENT_ROUTE'
  | 'MODULE_SCOPE_RESTRICTED'
  | 'WAREHOUSE_GUARD_BYPASS_NOT_ALLOWED';

export class RouteRegistrationError extends Error {
  public readonly code: RouteRegistrationErrorCode;

  constructor(code: RouteRegistrationErrorCode, message: string) {
    super(message);
    this.name = 'RouteRegistrationError';
    this.code = code;
  }
}

export const ROUTE_REGISTRY: Record<FoundationRoutePath, RouteDefinition> = {
  '/': {
    routeId: 'ROUTE_HOME',
    path: '/',
    title: 'RFID Mobile',
    moduleId: 'FOUNDATION_HOME',
    parentPath: null,
    warehouseRequired: false,
    screenKind: 'HOME',
    sourceNodeId: '2904:411',
  },
  '/packing-receiving': {
    routeId: 'ROUTE_PACKING_RECEIVING_SUBMENU',
    path: '/packing-receiving',
    title: 'Packing List & Nhập hàng',
    moduleId: 'FOUNDATION_PACKING_RECEIVING',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'SUBMENU_PACKING_RECEIVING',
    sourceNodeId: '1710:262',
  },
  '/packing-lists': {
    routeId: 'ROUTE_PACKING_LISTS',
    path: '/packing-lists',
    title: 'Packing List',
    moduleId: 'P10',
    parentPath: '/packing-receiving',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
    sourceNodeId: '1710:262',
  },
  '/receiving-documents': {
    routeId: 'ROUTE_RECEIVING_DOCUMENTS',
    path: '/receiving-documents',
    title: 'Nhập hàng',
    moduleId: 'P10',
    parentPath: '/packing-receiving',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
    sourceNodeId: '1710:262',
  },
  '/transfers/outbound': {
    routeId: 'ROUTE_TRANSFERS_OUTBOUND',
    path: '/transfers/outbound',
    title: 'Chuyển hàng',
    moduleId: 'P1',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/transfers/inbound': {
    routeId: 'ROUTE_TRANSFERS_INBOUND',
    path: '/transfers/inbound',
    title: 'Nhận hàng',
    moduleId: 'P2',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/locations/transfer': {
    routeId: 'ROUTE_LOCATIONS_TRANSFER',
    path: '/locations/transfer',
    title: 'Chuyển Vị Trí',
    moduleId: 'P3',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/epc/radar': {
    routeId: 'ROUTE_EPC_RADAR',
    path: '/epc/radar',
    title: 'Tìm kiếm EPC bằng Radar',
    moduleId: 'P4',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/stocktakes': {
    routeId: 'ROUTE_STOCKTAKES',
    path: '/stocktakes',
    title: 'Kiểm kê',
    moduleId: 'P5',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/discrepancy': {
    routeId: 'ROUTE_DISCREPANCY_SUBMENU',
    path: '/discrepancy',
    title: 'Xử lý Chênh lệch',
    moduleId: 'FOUNDATION_DISCREPANCY',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'SUBMENU_DISCREPANCY',
    sourceNodeId: '2885:84',
  },
  '/epc-disposals': {
    routeId: 'ROUTE_EPC_DISPOSALS',
    path: '/epc-disposals',
    title: 'Xuất hủy EPC',
    moduleId: 'P7',
    parentPath: '/discrepancy',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
    sourceNodeId: '2885:84',
  },
  '/epc-batches': {
    routeId: 'ROUTE_EPC_BATCHES',
    path: '/epc-batches',
    title: 'Quản lý lô EPC',
    moduleId: 'P8',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
  },
  '/epc/history': {
    routeId: 'ROUTE_EPC_HISTORY',
    path: '/epc/history',
    title: 'Truy vết lịch sử EPC',
    moduleId: 'NEW_EPC_HISTORY',
    parentPath: '/',
    warehouseRequired: true,
    screenKind: 'MODULE_PLACEHOLDER',
    sourceNodeId: '2904:411',
  },
};

export function normalizePathname(pathname: string): AppRoutePath {
  if (!pathname || pathname.trim() === '') return '/';
  const clean = pathname.trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
  if (clean === '') return '/';
  return (clean.startsWith('/') ? clean : `/${clean}`) as AppRoutePath;
}

/**
 * Authoritative Route Registry Manager (Finding F12).
 * Unifies the 13 immutable Foundation routes with dynamically registered future module routes,
 * enforcing duplicate checks, parent/cycle validation, module scope guards, and warehouseRequired guards.
 */
export class RouteRegistryManager {
  private readonly extendedRoutesByPath = new Map<string, RouteDefinition>();
  private readonly extendedRouteIds = new Set<string>();
  private readonly foundationRouteIds: ReadonlySet<string>;
  private readonly moduleRegistry: Record<ModuleId, ModuleRegistryEntry>;

  constructor(
    moduleRegistry: Record<ModuleId, ModuleRegistryEntry> = MODULE_REGISTRY
  ) {
    this.moduleRegistry = moduleRegistry;
    this.foundationRouteIds = new Set(
      Object.values(ROUTE_REGISTRY).map((route) => route.routeId)
    );
  }

  public getRouteDefinition(pathname: string): RouteDefinition | null {
    const normalized = normalizePathname(pathname);
    if (normalized in ROUTE_REGISTRY) {
      return { ...ROUTE_REGISTRY[normalized as FoundationRoutePath] };
    }
    const extended = this.extendedRoutesByPath.get(normalized);
    return extended ? { ...extended } : null;
  }

  public resolveRouteDefinition(pathname: string): RouteDefinition {
    const found = this.getRouteDefinition(pathname);
    if (found) {
      return found;
    }
    // Rule 14: Unknown routes safely fall back to Home
    return { ...ROUTE_REGISTRY['/'] };
  }

  public listExtendedModuleRoutes(): RouteDefinition[] {
    return Array.from(this.extendedRoutesByPath.values()).map((r) => ({ ...r }));
  }

  public registerExtendedModuleRoute(
    route: ExtendedModuleRouteDefinition
  ): RouteDefinition {
    if (!route || typeof route !== 'object') {
      throw new RouteRegistrationError(
        'INVALID_ROUTE_DEFINITION',
        'Extended route definition must be an object.'
      );
    }

    if (typeof route.routeId !== 'string' || route.routeId.trim().length === 0) {
      throw new RouteRegistrationError(
        'INVALID_ROUTE_DEFINITION',
        'routeId must be a non-empty string.'
      );
    }

    if (typeof route.title !== 'string' || route.title.trim().length === 0) {
      throw new RouteRegistrationError(
        'INVALID_ROUTE_DEFINITION',
        'title must be a non-empty string.'
      );
    }

    if (typeof route.path !== 'string' || !route.path.trim().startsWith('/')) {
      throw new RouteRegistrationError(
        'INVALID_ROUTE_DEFINITION',
        'path must be a non-empty string starting with "/".'
      );
    }

    const normalizedPath = normalizePathname(route.path);
    const normalizedRouteId = route.routeId.trim();

    if (normalizedPath in ROUTE_REGISTRY) {
      throw new RouteRegistrationError(
        'FOUNDATION_ROUTE_OVERWRITE_NOT_ALLOWED',
        `Cannot overwrite Foundation route "${normalizedPath}".`
      );
    }

    if (this.extendedRoutesByPath.has(normalizedPath)) {
      throw new RouteRegistrationError(
        'DUPLICATE_ROUTE_PATH',
        `Extended route path "${normalizedPath}" is already registered.`
      );
    }

    if (
      this.foundationRouteIds.has(normalizedRouteId) ||
      this.extendedRouteIds.has(normalizedRouteId)
    ) {
      throw new RouteRegistrationError(
        'DUPLICATE_ROUTE_ID',
        `Route ID "${normalizedRouteId}" is already registered.`
      );
    }

    const moduleEntry = this.moduleRegistry[route.moduleId];
    if (!moduleEntry) {
      throw new RouteRegistrationError(
        'MODULE_SCOPE_RESTRICTED',
        `Unknown moduleId "${String(route.moduleId)}".`
      );
    }

    // Prevent invalid extended routes from bypassing module scope restrictions
    if (
      moduleEntry.implementationStatus ===
        ModuleImplementationStatus.DISABLED_CANCELLED ||
      moduleEntry.implementationStatus ===
        ModuleImplementationStatus.OUT_OF_SCOPE
    ) {
      throw new RouteRegistrationError(
        'MODULE_SCOPE_RESTRICTED',
        `Cannot register extended route for ${moduleEntry.implementationStatus} module "${route.moduleId}".`
      );
    }

    if (
      typeof route.parentPath !== 'string' ||
      route.parentPath.trim().length === 0
    ) {
      throw new RouteRegistrationError(
        'INVALID_PARENT_ROUTE',
        'parentPath must reference an existing Foundation or extended route.'
      );
    }

    const normalizedParent = normalizePathname(route.parentPath);

    if (normalizedParent === normalizedPath) {
      throw new RouteRegistrationError(
        'CIRCULAR_PARENT_ROUTE',
        `Route "${normalizedPath}" cannot reference itself as parentPath.`
      );
    }

    const parentDef = this.getRouteDefinition(normalizedParent);
    if (!parentDef) {
      throw new RouteRegistrationError(
        'INVALID_PARENT_ROUTE',
        `Parent route "${normalizedParent}" does not exist.`
      );
    }

    // Walk ancestor chain to guarantee acyclic parent hierarchy
    const visited = new Set<string>([normalizedPath]);
    let cursor: RouteDefinition | null = parentDef;
    while (cursor) {
      if (visited.has(cursor.path)) {
        throw new RouteRegistrationError(
          'CIRCULAR_PARENT_ROUTE',
          `Circular parent chain detected involving "${normalizedPath}".`
        );
      }
      visited.add(cursor.path);
      cursor = cursor.parentPath
        ? this.getRouteDefinition(cursor.parentPath)
        : null;
    }

    // Enforce warehouseRequired guard inheritance from module & parent
    if (
      (moduleEntry.warehouseRequired || parentDef.warehouseRequired) &&
      !route.warehouseRequired
    ) {
      throw new RouteRegistrationError(
        'WAREHOUSE_GUARD_BYPASS_NOT_ALLOWED',
        `Extended route "${normalizedPath}" under module "${route.moduleId}" must enforce warehouseRequired: true.`
      );
    }

    const registered: RouteDefinition = {
      routeId: normalizedRouteId,
      path: normalizedPath,
      title: route.title.trim(),
      moduleId: route.moduleId,
      parentPath: normalizedParent,
      warehouseRequired: route.warehouseRequired,
      screenKind: route.screenKind ?? 'MODULE_PLACEHOLDER',
      sourceNodeId: route.sourceNodeId,
      isExtended: true,
    };

    this.extendedRoutesByPath.set(normalizedPath, registered);
    this.extendedRouteIds.add(normalizedRouteId);
    return { ...registered };
  }

  public unregisterExtendedModuleRoute(pathname: string): boolean {
    const normalized = normalizePathname(pathname);
    const existing = this.extendedRoutesByPath.get(normalized);
    if (!existing) {
      return false;
    }

    // Refuse to orphan active children if another extended route depends on this parent
    for (const candidate of this.extendedRoutesByPath.values()) {
      if (candidate.parentPath === normalized) {
        throw new RouteRegistrationError(
          'INVALID_PARENT_ROUTE',
          `Cannot unregister "${normalized}" while child route "${candidate.path}" references it.`
        );
      }
    }

    this.extendedRoutesByPath.delete(normalized);
    this.extendedRouteIds.delete(existing.routeId);
    return true;
  }

  public clearExtendedModuleRoutes(): void {
    this.extendedRoutesByPath.clear();
    this.extendedRouteIds.clear();
  }
}

export const defaultRouteRegistry = new RouteRegistryManager();

export function registerExtendedModuleRoute(
  route: ExtendedModuleRouteDefinition
): RouteDefinition {
  return defaultRouteRegistry.registerExtendedModuleRoute(route);
}

export function unregisterExtendedModuleRoute(pathname: string): boolean {
  return defaultRouteRegistry.unregisterExtendedModuleRoute(pathname);
}

export function getExtendedModuleRoute(
  pathname: string
): RouteDefinition | null {
  const def = defaultRouteRegistry.getRouteDefinition(pathname);
  return def && def.isExtended ? def : null;
}

export function listExtendedModuleRoutes(): RouteDefinition[] {
  return defaultRouteRegistry.listExtendedModuleRoutes();
}

export function getRouteDefinition(pathname: string): RouteDefinition | null {
  return defaultRouteRegistry.getRouteDefinition(pathname);
}

export function resolveRouteDefinition(pathname: string): RouteDefinition {
  return defaultRouteRegistry.resolveRouteDefinition(pathname);
}

export function getRouteImplementationStatus(
  route: RouteDefinition
): ModuleImplementationStatus {
  return getModuleById(route.moduleId).implementationStatus;
}
