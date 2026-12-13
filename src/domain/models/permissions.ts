/**
 * Prototype Role, Capability & Warehouse-Scope Permission Model — Phase 07 R2.0
 * Authority:
 * - WEB-M7-F1 / WEB-M7-F2 (Roles & Warehouse Scope)
 * - APP-M2-F3-AC-14 (Stocktake authorization)
 * - APP-M4-F3-AC-11 (EPC Disposal authorization — restricted from basic staff)
 * - APP-M4-F5-AC-11 (EPC Batch Reconciliation authorization)
 * - APP-M4-F6-AC-07 (EPC Batch Completion authorization)
 * - APP-M4-F7-AC-04 (EPC Batch Reopen — SUPER_ADMIN only)
 */

export enum ActorRole {
  WAREHOUSE_STAFF = 'WAREHOUSE_STAFF',
  WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER',
  BATCH_ADMIN = 'BATCH_ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export enum AppCapability {
  RECEIVE_PACKING_LIST = 'RECEIVE_PACKING_LIST',
  CREATE_TRANSFER = 'CREATE_TRANSFER',
  RECEIVE_TRANSFER = 'RECEIVE_TRANSFER',
  TRANSFER_LOCATION = 'TRANSFER_LOCATION',
  SEARCH_EPC = 'SEARCH_EPC',
  STOCKTAKE = 'STOCKTAKE',
  DISPOSE_EPC = 'DISPOSE_EPC',
  RECONCILE_EPC_BATCH = 'RECONCILE_EPC_BATCH',
  COMPLETE_EPC_BATCH = 'COMPLETE_EPC_BATCH',
  REOPEN_EPC_BATCH = 'REOPEN_EPC_BATCH',
}

export interface ActorProfile {
  actorId: string;
  actorName: string;
  role: ActorRole;
  allowedWarehouseIds: string[];
  description: string;
}

export const ROLE_CAPABILITIES: Readonly<Record<ActorRole, readonly AppCapability[]>> = {
  [ActorRole.WAREHOUSE_STAFF]: [
    AppCapability.RECEIVE_PACKING_LIST,
    AppCapability.CREATE_TRANSFER,
    AppCapability.RECEIVE_TRANSFER,
    AppCapability.TRANSFER_LOCATION,
    AppCapability.SEARCH_EPC,
    AppCapability.STOCKTAKE,
  ],
  [ActorRole.WAREHOUSE_MANAGER]: [
    AppCapability.RECEIVE_PACKING_LIST,
    AppCapability.CREATE_TRANSFER,
    AppCapability.RECEIVE_TRANSFER,
    AppCapability.TRANSFER_LOCATION,
    AppCapability.SEARCH_EPC,
    AppCapability.STOCKTAKE,
    AppCapability.DISPOSE_EPC,
  ],
  [ActorRole.BATCH_ADMIN]: [
    AppCapability.RECEIVE_PACKING_LIST,
    AppCapability.SEARCH_EPC,
    AppCapability.RECONCILE_EPC_BATCH,
    AppCapability.COMPLETE_EPC_BATCH,
  ],
  [ActorRole.SUPER_ADMIN]: [
    AppCapability.RECEIVE_PACKING_LIST,
    AppCapability.CREATE_TRANSFER,
    AppCapability.RECEIVE_TRANSFER,
    AppCapability.TRANSFER_LOCATION,
    AppCapability.SEARCH_EPC,
    AppCapability.STOCKTAKE,
    AppCapability.DISPOSE_EPC,
    AppCapability.RECONCILE_EPC_BATCH,
    AppCapability.COMPLETE_EPC_BATCH,
    AppCapability.REOPEN_EPC_BATCH,
  ],
};

export function getActorRoleLabel(role: ActorRole): string {
  switch (role) {
    case ActorRole.WAREHOUSE_STAFF:
      return 'Nhân viên kho';
    case ActorRole.WAREHOUSE_MANAGER:
      return 'Quản lý kho';
    case ActorRole.BATCH_ADMIN:
      return 'Quản trị lô EPC';
    case ActorRole.SUPER_ADMIN:
      return 'Super Admin';
  }
}

export function getCapabilityLabel(capability: AppCapability): string {
  switch (capability) {
    case AppCapability.RECEIVE_PACKING_LIST:
      return 'Nhập hàng từ Packing List';
    case AppCapability.CREATE_TRANSFER:
      return 'Tạo phiếu chuyển hàng';
    case AppCapability.RECEIVE_TRANSFER:
      return 'Nhận hàng chuyển kho';
    case AppCapability.TRANSFER_LOCATION:
      return 'Chuyển vị trí nội bộ';
    case AppCapability.SEARCH_EPC:
      return 'Tìm kiếm EPC (Radar)';
    case AppCapability.STOCKTAKE:
      return 'Kiểm kê kho';
    case AppCapability.DISPOSE_EPC:
      return 'Tạo phiếu xuất hủy EPC';
    case AppCapability.RECONCILE_EPC_BATCH:
      return 'Đối soát lô EPC';
    case AppCapability.COMPLETE_EPC_BATCH:
      return 'Hoàn thành lô EPC';
    case AppCapability.REOPEN_EPC_BATCH:
      return 'Mở lại lô EPC đã hoàn thành';
  }
}

export const DEMO_ACTOR_PROFILES: readonly ActorProfile[] = [
  {
    actorId: 'ACTOR-SUPER-ADMIN',
    actorName: 'Lê Hoàng Admin (Super Admin)',
    role: ActorRole.SUPER_ADMIN,
    allowedWarehouseIds: ['WH-A', 'WH-B', 'WH-KTT'],
    description: 'Toàn quyền tất cả phân hệ và tất cả kho (Mặc định Demo)',
  },
  {
    actorId: 'ACTOR-STAFF-WHA',
    actorName: 'Nguyễn Văn Kho A (NV Kho)',
    role: ActorRole.WAREHOUSE_STAFF,
    allowedWarehouseIds: ['WH-A'],
    description: 'Nhân viên tác nghiệp chỉ tại Kho A (Không có quyền Xuất hủy / Lô EPC)',
  },
  {
    actorId: 'ACTOR-STAFF-WHB',
    actorName: 'Trần Thị Kho B (NV Kho)',
    role: ActorRole.WAREHOUSE_STAFF,
    allowedWarehouseIds: ['WH-B'],
    description: 'Nhân viên tác nghiệp chỉ tại Kho B',
  },
  {
    actorId: 'ACTOR-MANAGER-AB',
    actorName: 'Phạm Quản Lý (QL Kho A & B)',
    role: ActorRole.WAREHOUSE_MANAGER,
    allowedWarehouseIds: ['WH-A', 'WH-B'],
    description: 'Quản lý Kho A & Kho B (Có quyền Xuất hủy P7, không có quyền Mở lại lô P9)',
  },
  {
    actorId: 'ACTOR-BATCH-ADMIN',
    actorName: 'Võ Quản Trị Lô (Batch Admin)',
    role: ActorRole.BATCH_ADMIN,
    allowedWarehouseIds: ['WH-A', 'WH-KTT'],
    description: 'Đối soát & Hoàn thành lô EPC tại Kho A / KTT (Không có quyền Mở lại lô P9)',
  },
];

export const DEFAULT_DEMO_ACTOR: ActorProfile = DEMO_ACTOR_PROFILES[0];

export interface PermissionCheckInputActor {
  actorId?: string;
  id?: string;
  actorName?: string;
  name?: string;
  role?: ActorRole | string;
  allowedWarehouseIds?: readonly string[];
}

export interface PermissionCheckResult {
  allowed: boolean;
  errorCode?:
    | 'PERMISSION_DENIED_UNKNOWN_ACTOR'
    | 'PERMISSION_DENIED_ROLE'
    | 'PERMISSION_DENIED_WAREHOUSE_SCOPE';
  message?: string;
  resolvedActorId: string;
  resolvedActorName: string;
  resolvedRole: ActorRole;
}

/**
 * Resolves an authoritative registered demo actor profile by actorId.
 * Returns null for unknown/unregistered actor IDs.
 */
export function resolveRegisteredDemoActor(
  actorId: string | null | undefined
): ActorProfile | null {
  const normalized = (actorId ?? '').trim();
  if (!normalized) return null;
  return (
    DEMO_ACTOR_PROFILES.find((profile) => profile.actorId === normalized) ??
    null
  );
}

/**
 * Evaluates capability and warehouse scope authorization at service boundaries (R21-F05).
 *
 * Strict authorization invariants:
 * 1. Missing, null, undefined, or empty-ID actors are ALWAYS rejected (`PERMISSION_DENIED_UNKNOWN_ACTOR`)
 *    — NEVER defaulted to `SUPER_ADMIN`.
 * 2. Unknown / unregistered actor IDs (not present in `DEMO_ACTOR_PROFILES`) are ALWAYS rejected
 *    (`PERMISSION_DENIED_UNKNOWN_ACTOR`).
 * 3. Known actor IDs resolve authoritative `role` and `allowedWarehouseIds` strictly from
 *    `DEMO_ACTOR_PROFILES` — even if `role` or `allowedWarehouseIds` is omitted by the caller.
 * 4. Privilege escalation attempts (passing a different/higher `role` or extra warehouse outside
 *    the registered profile's `allowedWarehouseIds`) are explicitly rejected.
 */
export function checkActorPermission(
  actor: PermissionCheckInputActor | null | undefined,
  capability: AppCapability,
  targetWarehouseId?: string | null
): PermissionCheckResult {
  const rawActorId = (actor?.actorId ?? actor?.id ?? '').trim();
  const rawActorName = (actor?.actorName ?? actor?.name ?? '').trim();

  if (!actor || !rawActorId) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_UNKNOWN_ACTOR',
      message: `Thiếu thông tin tài khoản hợp lệ để thực hiện "${getCapabilityLabel(capability)}".`,
      resolvedActorId: '',
      resolvedActorName: rawActorName || 'Unknown Actor',
      resolvedRole: ActorRole.WAREHOUSE_STAFF,
    };
  }

  const registered = resolveRegisteredDemoActor(rawActorId);
  if (!registered) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_UNKNOWN_ACTOR',
      message: `Tài khoản "${rawActorId}" không nằm trong danh sách phân quyền hợp lệ để thực hiện "${getCapabilityLabel(capability)}".`,
      resolvedActorId: rawActorId,
      resolvedActorName: rawActorName || rawActorId,
      resolvedRole: ActorRole.WAREHOUSE_STAFF,
    };
  }

  // Block role escalation or invalid role tampering against registered demo actor profile
  if (actor.role !== undefined && actor.role !== registered.role) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_ROLE',
      message: `Vai trò yêu cầu ("${String(actor.role)}") không khớp với vai trò đã cấp ("${getActorRoleLabel(registered.role)}") của tài khoản "${registered.actorName}".`,
      resolvedActorId: registered.actorId,
      resolvedActorName: registered.actorName,
      resolvedRole: registered.role,
    };
  }

  // Block warehouse scope escalation against registered demo actor profile
  let effectiveAllowedWarehouses: readonly string[] =
    registered.allowedWarehouseIds;
  if (actor.allowedWarehouseIds !== undefined) {
    if (!Array.isArray(actor.allowedWarehouseIds)) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED_WAREHOUSE_SCOPE',
        message: `Phạm vi kho không hợp lệ cho tài khoản "${registered.actorName}".`,
        resolvedActorId: registered.actorId,
        resolvedActorName: registered.actorName,
        resolvedRole: registered.role,
      };
    }
    const unauthorizedWh = actor.allowedWarehouseIds.find(
      (whId) => !registered.allowedWarehouseIds.includes(whId)
    );
    if (unauthorizedWh) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED_WAREHOUSE_SCOPE',
        message: `Tài khoản "${registered.actorName}" không được phép mở rộng phạm vi sang kho "${unauthorizedWh}".`,
        resolvedActorId: registered.actorId,
        resolvedActorName: registered.actorName,
        resolvedRole: registered.role,
      };
    }
    effectiveAllowedWarehouses = actor.allowedWarehouseIds;
  }

  const resolvedRole = registered.role;
  const capabilities = ROLE_CAPABILITIES[resolvedRole] ?? [];
  if (!capabilities.includes(capability)) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_ROLE',
      message: `Tài khoản "${registered.actorName}" (${getActorRoleLabel(
        resolvedRole
      )}) không có quyền "${getCapabilityLabel(capability)}".`,
      resolvedActorId: registered.actorId,
      resolvedActorName: registered.actorName,
      resolvedRole,
    };
  }

  if (
    targetWarehouseId &&
    !effectiveAllowedWarehouses.includes(targetWarehouseId)
  ) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_WAREHOUSE_SCOPE',
      message: `Tài khoản "${registered.actorName}" không được phân quyền thao tác tại kho "${targetWarehouseId}".`,
      resolvedActorId: registered.actorId,
      resolvedActorName: registered.actorName,
      resolvedRole,
    };
  }

  return {
    allowed: true,
    resolvedActorId: registered.actorId,
    resolvedActorName: registered.actorName,
    resolvedRole,
  };
}

export type DemoActorProfile = ActorProfile & {
  id?: string;
  displayName?: string;
};

export function ensureActorHasCapability(
  actor: (PermissionCheckInputActor & { displayName?: string }) | null | undefined,
  capability: AppCapability,
  targetWarehouseId?: string | null
): PermissionCheckResult {
  const normalizedActor: PermissionCheckInputActor | null | undefined = actor
    ? {
        ...actor,
        actorId: actor.actorId ?? actor.id,
        actorName: actor.actorName ?? actor.name ?? actor.displayName,
      }
    : actor;
  return checkActorPermission(normalizedActor, capability, targetWarehouseId);
}
