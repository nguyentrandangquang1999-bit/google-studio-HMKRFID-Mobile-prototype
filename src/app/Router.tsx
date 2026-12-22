import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SubmenuScreen } from '../components/navigation/SubmenuScreen';
import { ModulePlaceholderScreen } from '../components/shared/ModulePlaceholderScreen';
import { Warehouse } from '../domain/models/types';
import { HomeScreen } from '../modules/foundation/HomeScreen';
import {
  DISCREPANCY_SUBMENU_ITEMS,
  PACKING_RECEIVING_SUBMENU_ITEMS,
} from '../modules/foundation/menuRegistry';
import { useWarehouseContext } from '../state/warehouse/WarehouseContext';
import {
  AppRoutePath,
  defaultRouteRegistry,
  getRouteImplementationStatus,
  normalizePathname,
  RouteDefinition,
  RouteRegistryManager,
} from './RouteRegistry';

/**
 * Extension contract allowing future phases (e.g., Phase 02A P1 Transfer Out)
 * to plug actual module entry and nested screens into registered routeIds
 * without modifying HomeScreen, AppShell, WarehouseContext, or Foundation routes.
 */
export interface ModuleRouteRendererProps {
  route: RouteDefinition;
  activeWarehouse: Warehouse;
  onNavigate: (target: AppRoutePath) => void;
  onBack: () => void;
}

export type ModuleRouteRenderer = React.FC<ModuleRouteRendererProps>;

export type AppNavigationGuard = (
  fromPath: AppRoutePath,
  toPath: AppRoutePath,
  source: 'IN_APP' | 'POPSTATE',
  proceed: () => void
) => boolean;

export interface AppRouterProps {
  /** Optional map of routeId -> implemented module component for incremental phases */
  moduleRenderers?: Partial<Record<string, ModuleRouteRenderer>>;
  /** Optional route registry instance (defaults to authoritative defaultRouteRegistry) */
  routeRegistry?: RouteRegistryManager;
  /**
   * Optional navigation guard (P1-F09). Return true to allow navigation immediately;
   * return false to pause/intercept and invoke `proceed()` later if user confirms.
   */
  navigationGuard?: AppNavigationGuard;
}

interface RouterHistoryState {
  hmkRfidPath: AppRoutePath;
  hmkStackDepth: number;
  hmkParentPath: AppRoutePath | null;
}

function isRouterHistoryState(value: unknown): value is RouterHistoryState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'hmkRfidPath' in value &&
    'hmkStackDepth' in value
  );
}

/**
 * Pure deterministic route resolution helper shared by AppRouter and automated tests (F12).
 * Enforces unknown-route fallback to Home and warehouseRequired guard consistently across
 * both Foundation routes and registered extended module routes.
 */
export function resolveActiveRouteForWarehouse(
  pathname: string,
  activeWarehouseId: string | null,
  registry: RouteRegistryManager = defaultRouteRegistry
): RouteDefinition {
  const resolved = registry.resolveRouteDefinition(pathname);
  if (resolved.warehouseRequired && !activeWarehouseId) {
    return registry.resolveRouteDefinition('/');
  }
  return resolved;
}

/**
 * AppRouter — Section XV Navigation Contract, RT-09 History Integrity, & F12 Extended Routes.
 * Consumes a single authoritative RouteRegistryManager for initial load, popstate,
 * navigation, warehouse guards, parent Back behavior, and moduleRenderers dispatch.
 */
export const AppRouter: React.FC<AppRouterProps> = ({
  moduleRenderers,
  routeRegistry = defaultRouteRegistry,
  navigationGuard,
}) => {
  const { activeWarehouseId, activeWarehouse } = useWarehouseContext();

  const [currentPath, setCurrentPath] = useState<AppRoutePath>(() => {
    if (typeof window === 'undefined') return '/';
    return routeRegistry.resolveRouteDefinition(window.location.pathname).path;
  });

  // Track in-session navigation stack to prevent pushState loops on in-app Back (RT-09)
  const navStackRef = useRef<AppRoutePath[]>([currentPath]);
  const stackIndexRef = useRef<number>(0);
  const currentPathRef = useRef<AppRoutePath>(currentPath);
  const bypassGuardRef = useRef<boolean>(false);

  useEffect(() => {
    currentPathRef.current = currentPath;
  }, [currentPath]);

  // Initialize history state and enforce initial fallback / warehouse guards
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const rawNormalized = normalizePathname(window.location.pathname);
    const resolved = routeRegistry.resolveRouteDefinition(rawNormalized);

    if (rawNormalized !== resolved.path) {
      const homeState: RouterHistoryState = {
        hmkRfidPath: '/',
        hmkStackDepth: 0,
        hmkParentPath: null,
      };
      window.history.replaceState(homeState, '', '/');
      navStackRef.current = ['/'];
      stackIndexRef.current = 0;
      if (currentPath !== '/') {
        setCurrentPath('/');
      }
      return;
    }

    // Rule 2 & 3: Warehouse-dependent route (Foundation or Extended) requires activeWarehouseId
    if (resolved.warehouseRequired && !activeWarehouseId) {
      const homeState: RouterHistoryState = {
        hmkRfidPath: '/',
        hmkStackDepth: 0,
        hmkParentPath: null,
      };
      if (window.location.pathname !== '/') {
        window.history.replaceState(homeState, '', '/');
      }
      navStackRef.current = ['/'];
      stackIndexRef.current = 0;
      if (currentPath !== '/') {
        setCurrentPath('/');
      }
      return;
    }

    // Tag initial entry if not yet tagged
    if (!isRouterHistoryState(window.history.state)) {
      const initialState: RouterHistoryState = {
        hmkRfidPath: resolved.path,
        hmkStackDepth: 0,
        hmkParentPath: resolved.parentPath,
      };
      window.history.replaceState(initialState, '', resolved.path);
    }
  }, [activeWarehouseId, currentPath, routeRegistry]);

  const applyNavigationImmediate = useCallback(
    (targetRoute: RouteDefinition) => {
      if (typeof window !== 'undefined') {
        const nextIndex = stackIndexRef.current + 1;
        const truncatedStack = navStackRef.current.slice(0, nextIndex);
        truncatedStack.push(targetRoute.path);
        navStackRef.current = truncatedStack;
        stackIndexRef.current = nextIndex;

        const nextState: RouterHistoryState = {
          hmkRfidPath: targetRoute.path,
          hmkStackDepth: nextIndex,
          hmkParentPath: targetRoute.parentPath,
        };
        window.history.pushState(nextState, '', targetRoute.path);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      currentPathRef.current = targetRoute.path;
      setCurrentPath(targetRoute.path);
    },
    []
  );

  // Rule 12: Predictable Browser Back / Forward handling across Foundation & Extended routes
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      const resolved = routeRegistry.resolveRouteDefinition(
        window.location.pathname
      );
      if (resolved.warehouseRequired && !activeWarehouseId) {
        const homeState: RouterHistoryState = {
          hmkRfidPath: '/',
          hmkStackDepth: 0,
          hmkParentPath: null,
        };
        window.history.replaceState(homeState, '', '/');
        navStackRef.current = ['/'];
        stackIndexRef.current = 0;
        currentPathRef.current = '/';
        setCurrentPath('/');
        return;
      }

      const fromPath = currentPathRef.current;
      if (
        !bypassGuardRef.current &&
        navigationGuard &&
        fromPath !== resolved.path
      ) {
        const currentDef = routeRegistry.resolveRouteDefinition(fromPath);
        const allowed = navigationGuard(
          fromPath,
          resolved.path,
          'POPSTATE',
          () => {
            bypassGuardRef.current = true;
            applyNavigationImmediate(resolved);
            bypassGuardRef.current = false;
          }
        );

        if (!allowed) {
          // Restore guarded URL cleanly without firing another popstate event
          const restoreState: RouterHistoryState = {
            hmkRfidPath: currentDef.path,
            hmkStackDepth: stackIndexRef.current,
            hmkParentPath: currentDef.parentPath,
          };
          window.history.pushState(restoreState, '', currentDef.path);
          return;
        }
      }

      if (isRouterHistoryState(event.state)) {
        stackIndexRef.current = Math.max(0, event.state.hmkStackDepth);
      } else {
        const idx = navStackRef.current.lastIndexOf(resolved.path);
        stackIndexRef.current = idx >= 0 ? idx : 0;
      }

      currentPathRef.current = resolved.path;
      setCurrentPath(resolved.path);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [
    activeWarehouseId,
    routeRegistry,
    navigationGuard,
    applyNavigationImmediate,
  ]);

  const navigateTo = useCallback(
    (targetPath: AppRoutePath) => {
      const targetRoute = routeRegistry.resolveRouteDefinition(targetPath);

      // Block navigation into warehouse-dependent screens when warehouse is unselected
      if (targetRoute.warehouseRequired && !activeWarehouseId) {
        return;
      }

      if (targetRoute.path === currentPath) {
        return;
      }

      if (!bypassGuardRef.current && navigationGuard) {
        const allowed = navigationGuard(
          currentPath,
          targetRoute.path,
          'IN_APP',
          () => {
            bypassGuardRef.current = true;
            applyNavigationImmediate(targetRoute);
            bypassGuardRef.current = false;
          }
        );
        if (!allowed) {
          return;
        }
      }

      applyNavigationImmediate(targetRoute);
    },
    [
      activeWarehouseId,
      currentPath,
      routeRegistry,
      navigationGuard,
      applyNavigationImmediate,
    ]
  );

  const activeRoute = resolveActiveRouteForWarehouse(
    currentPath,
    activeWarehouseId,
    routeRegistry
  );

  /**
   * Deterministic In-App Back (RT-09 & F12):
   * Uses the authoritative parentPath from Foundation or registered extended route.
   * Pops browser history when the previous entry matches parentDestination.
   */
  const executeBackImmediate = useCallback(
    (parentRoute: RouteDefinition) => {
      if (typeof window !== 'undefined') {
        const currentIdx = stackIndexRef.current;
        const previousPath =
          currentIdx > 0 ? navStackRef.current[currentIdx - 1] : null;

        if (previousPath === parentRoute.path && currentIdx > 0) {
          const prevIdx = currentIdx - 1;
          navStackRef.current = navStackRef.current.slice(0, currentIdx);
          stackIndexRef.current = prevIdx;
          const prevState: RouterHistoryState = {
            hmkRfidPath: parentRoute.path,
            hmkStackDepth: prevIdx,
            hmkParentPath: parentRoute.parentPath,
          };
          window.history.replaceState(prevState, '', parentRoute.path);
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        } else {
          // Direct/non-linear entry: replace current history entry with parent so browser Back won't loop to child
          const nextState: RouterHistoryState = {
            hmkRfidPath: parentRoute.path,
            hmkStackDepth: currentIdx,
            hmkParentPath: parentRoute.parentPath,
          };
          navStackRef.current[currentIdx] = parentRoute.path;
          window.history.replaceState(nextState, '', parentRoute.path);
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        }
      }

      currentPathRef.current = parentRoute.path;
      setCurrentPath(parentRoute.path);
    },
    []
  );

  const handleBack = useCallback(() => {
    const parentDestination: AppRoutePath = activeRoute.parentPath ?? '/';
    const parentRoute = routeRegistry.resolveRouteDefinition(parentDestination);

    if (
      !bypassGuardRef.current &&
      navigationGuard &&
      currentPath !== parentRoute.path
    ) {
      const allowed = navigationGuard(
        currentPath,
        parentRoute.path,
        'IN_APP',
        () => {
          executeBackImmediate(parentRoute);
        }
      );
      if (!allowed) {
        return;
      }
    }

    executeBackImmediate(parentRoute);
  }, [
    activeRoute.parentPath,
    currentPath,
    routeRegistry,
    navigationGuard,
    executeBackImmediate,
  ]);

  // Allow future incremental phases to render implemented entry & extended routes by routeId
  const CustomModuleScreen = moduleRenderers?.[activeRoute.routeId];
  if (CustomModuleScreen && activeWarehouse) {
    return (
      <CustomModuleScreen
        route={activeRoute}
        activeWarehouse={activeWarehouse}
        onNavigate={navigateTo}
        onBack={handleBack}
      />
    );
  }

  switch (activeRoute.screenKind) {
    case 'HOME':
      return <HomeScreen onNavigate={navigateTo} />;

    case 'SUBMENU_PACKING_RECEIVING':
      return (
        <SubmenuScreen
          screenId="FOUNDATION-PACKING-RECEIVING"
          title={activeRoute.title}
          items={PACKING_RECEIVING_SUBMENU_ITEMS}
          sourceNodeId="1710:262"
          onBack={handleBack}
          onNavigate={navigateTo}
        />
      );

    case 'SUBMENU_DISCREPANCY':
      return (
        <SubmenuScreen
          screenId="FOUNDATION-DISCREPANCY"
          title={activeRoute.title}
          items={DISCREPANCY_SUBMENU_ITEMS}
          sourceNodeId="2885:84"
          onBack={handleBack}
          onNavigate={navigateTo}
        />
      );

    case 'MODULE_PLACEHOLDER':
    case 'MODULE_CUSTOM':
      return (
        <ModulePlaceholderScreen
          moduleId={activeRoute.moduleId}
          title={activeRoute.title}
          routeId={activeRoute.routeId}
          implementationStatus={getRouteImplementationStatus(activeRoute)}
          activeWarehouse={activeWarehouse}
          onBack={handleBack}
        />
      );

    default:
      return <HomeScreen onNavigate={navigateTo} />;
  }
};
