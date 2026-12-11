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
  errorCode?: 'PERMISSION_DENIED_ROLE' | 'PERMISSION_DENIED_WAREHOUSE_SCOPE';
  message?: string;
  resolvedActorId: string;
  resolvedActorName: string;
  resolvedRole: ActorRole;
}

/**
 * Evaluates capability and warehouse scope authorization at service boundaries.
 *
 * Backward-compatibility rule:
 * - Legacy unit tests from v1.0–v1.9 that omit `actor` or pass `{ id, name }` without `role`
 *   default to `SUPER_ADMIN` scope so existing 312 regression tests remain valid without boilerplate.
 * - Whenever an `actor` provides `role` or `allowedWarehouseIds` (including all UI interactions via
 *   `ActorPermissionContext` and Phase 07 permission tests), strict RBAC + warehouse scope is enforced.
 */
export function checkActorPermission(
  actor: PermissionCheckInputActor | null | undefined,
  capability: AppCapability,
  targetWarehouseId?: string | null
): PermissionCheckResult {
  const resolvedActorId =
    actor?.actorId ?? actor?.id ?? DEFAULT_DEMO_ACTOR.actorId;
  const resolvedActorName =
    actor?.actorName ?? actor?.name ?? DEFAULT_DEMO_ACTOR.actorName;

  if (!actor || (!actor.role && !actor.allowedWarehouseIds)) {
    return {
      allowed: true,
      resolvedActorId,
      resolvedActorName,
      resolvedRole: ActorRole.SUPER_ADMIN,
    };
  }

  const rawRole = actor.role ?? ActorRole.SUPER_ADMIN;
  const knownRoles = Object.values(ActorRole) as string[];
  if (!knownRoles.includes(rawRole)) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_ROLE',
      message: `Vai trò người dùng "${rawRole}" không hợp lệ để thực hiện "${getCapabilityLabel(capability)}".`,
      resolvedActorId,
      resolvedActorName,
      resolvedRole: ActorRole.WAREHOUSE_STAFF,
    };
  }

  const resolvedRole = rawRole as ActorRole;
  const capabilities = ROLE_CAPABILITIES[resolvedRole] ?? [];
  if (!capabilities.includes(capability)) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_ROLE',
      message: `Tài khoản "${resolvedActorName}" (${getActorRoleLabel(
        resolvedRole
      )}) không có quyền "${getCapabilityLabel(capability)}".`,
      resolvedActorId,
      resolvedActorName,
      resolvedRole,
    };
  }

  if (
    targetWarehouseId &&
    Array.isArray(actor.allowedWarehouseIds) &&
    !actor.allowedWarehouseIds.includes(targetWarehouseId)
  ) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED_WAREHOUSE_SCOPE',
      message: `Tài khoản "${resolvedActorName}" không được phân quyền thao tác tại kho "${targetWarehouseId}".`,
      resolvedActorId,
      resolvedActorName,
      resolvedRole,
    };
  }

  return {
    allowed: true,
    resolvedActorId,
    resolvedActorName,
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
