import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  ActorProfile,
  AppCapability,
  checkActorPermission,
  DEFAULT_DEMO_ACTOR,
  DEMO_ACTOR_PROFILES,
  PermissionCheckResult,
} from '../../domain/models/permissions';

export const ACTIVE_ACTOR_SESSION_KEY = 'hmk-rfid-prototype:v2:active-actor';

function readPersistedActorId(): string {
  if (typeof window === 'undefined') {
    return DEFAULT_DEMO_ACTOR.actorId;
  }
  try {
    const raw = window.sessionStorage?.getItem(ACTIVE_ACTOR_SESSION_KEY);
    if (raw && DEMO_ACTOR_PROFILES.some((a) => a.actorId === raw)) {
      return raw;
    }
  } catch {
    // Ignore restricted iframe sessionStorage errors
  }
  return DEFAULT_DEMO_ACTOR.actorId;
}

export interface ActorPermissionContextValue {
  activeActor: ActorProfile;
  demoActors: readonly ActorProfile[];
  setActiveActorById: (actorId: string) => void;
  hasCapability: (
    capability: AppCapability,
    targetWarehouseId?: string | null
  ) => boolean;
  checkPermission: (
    capability: AppCapability,
    targetWarehouseId?: string | null
  ) => PermissionCheckResult;
}

const ActorPermissionContext = createContext<ActorPermissionContextValue>({
  activeActor: DEFAULT_DEMO_ACTOR,
  demoActors: DEMO_ACTOR_PROFILES,
  setActiveActorById: () => undefined,
  hasCapability: () => true,
  checkPermission: (capability, targetWarehouseId) =>
    checkActorPermission(DEFAULT_DEMO_ACTOR, capability, targetWarehouseId),
});

export const ActorPermissionProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [activeActorId, setActiveActorId] = useState<string>(() =>
    readPersistedActorId()
  );

  const activeActor = useMemo<ActorProfile>(() => {
    return (
      DEMO_ACTOR_PROFILES.find((a) => a.actorId === activeActorId) ??
      DEFAULT_DEMO_ACTOR
    );
  }, [activeActorId]);

  const setActiveActorById = useCallback((actorId: string) => {
    const found = DEMO_ACTOR_PROFILES.find((a) => a.actorId === actorId);
    if (!found) return;
    setActiveActorId(found.actorId);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage?.setItem(ACTIVE_ACTOR_SESSION_KEY, found.actorId);
      } catch {
        // Ignore restricted storage errors
      }
    }
  }, []);

  const checkPermission = useCallback(
    (capability: AppCapability, targetWarehouseId?: string | null) =>
      checkActorPermission(activeActor, capability, targetWarehouseId),
    [activeActor]
  );

  const hasCapability = useCallback(
    (capability: AppCapability, targetWarehouseId?: string | null) =>
      checkActorPermission(activeActor, capability, targetWarehouseId).allowed,
    [activeActor]
  );

  const value = useMemo<ActorPermissionContextValue>(
    () => ({
      activeActor,
      demoActors: DEMO_ACTOR_PROFILES,
      setActiveActorById,
      hasCapability,
      checkPermission,
    }),
    [activeActor, setActiveActorById, hasCapability, checkPermission]
  );

  return (
    <ActorPermissionContext.Provider value={value}>
      {children}
    </ActorPermissionContext.Provider>
  );
};

export function useActorPermission(): ActorPermissionContextValue {
  return useContext(ActorPermissionContext);
}
