import { getProductEpcLifecycleLabel } from '../../../domain/models/epcLifecycle';
import {
  RadarDeviceCapability,
  RadarEligibilityDecision,
  RadarEligibilityOutcome,
} from '../../../domain/models/epcRadar';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  resolveTargetEpcByCode,
  resolveTargetEpcById,
} from './radarTargetResolver';

export function formatUnknownEpcErrorMessage(epcCode: string): string {
  return `EPC [${epcCode}] không tồn tại trong hệ thống.`;
}

export function formatNotActiveAtWarehouseWarning(
  epcCode: string,
  lifecycleState?: string | null
): string {
  const label = lifecycleState
    ? ` (Trạng thái: ${getProductEpcLifecycleLabel(lifecycleState)})`
    : '';
  return `EPC [${epcCode}] hiện không 'Active' tại kho này${label}... Bạn vẫn muốn tìm tại kho hiện tại?`;
}

/**
 * Authoritative P4 Target Eligibility Policy (Sections XIII–XVI).
 * Preserves the three mandatory business distinctions:
 * 1. Device unsupported -> BLOCKED_DEVICE_UNSUPPORTED (entire feature disabled; no bypass).
 * 2. Unknown EPC -> BLOCKED_EPC_NOT_FOUND (blocking error; no Vẫn tìm).
 * 3. Known EPC not ACTIVE at activeWarehouseId -> REQUIRES_WARNING_CONFIRMATION (Vẫn tìm allowed).
 * 4. Known ACTIVE EPC at activeWarehouseId -> ALLOWED_STANDARD (locationId = null is allowed).
 */
export function evaluateRadarEligibility(
  dataset: SharedDomainDataset,
  params: {
    deviceCapability: RadarDeviceCapability;
    activeWarehouseId: string;
    targetEpcId: string | null;
    enteredCode: string;
    warningAccepted?: boolean;
    actor?: PermissionCheckInputActor;
  }
): RadarEligibilityDecision {
  const {
    deviceCapability,
    activeWarehouseId,
    targetEpcId,
    enteredCode,
    warningAccepted = false,
    actor,
  } = params;

  if (actor) {
    const perm = checkActorPermission(
      actor,
      AppCapability.SEARCH_EPC,
      activeWarehouseId
    );
    if (!perm.allowed) {
      return {
        outcome: RadarEligibilityOutcome.BLOCKED_DEVICE_UNSUPPORTED,
        allowedToStartDirectly: false,
        requiresWarning: false,
        errorMessage: perm.message,
      };
    }
  }

  // CASE C: Device capability unsupported (cannot be bypassed by Vẫn tìm)
  if (deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED) {
    return {
      outcome: RadarEligibilityOutcome.BLOCKED_DEVICE_UNSUPPORTED,
      allowedToStartDirectly: false,
      requiresWarning: false,
      errorMessage:
        'Thiết bị này không hỗ trợ tìm kiếm bằng Radar => Tính năng bị vô hiệu hóa',
    };
  }

  // Re-resolve live EPC from shared master dataset
  let resolved = resolveTargetEpcById(dataset, targetEpcId);
  if (!resolved && enteredCode.trim().length > 0) {
    const lookup = resolveTargetEpcByCode(dataset, enteredCode);
    if (lookup.status === 'EXACT_MATCH' && lookup.target) {
      resolved = lookup.target;
    } else if (lookup.status === 'NOT_FOUND') {
      // CASE B: Entered EPC does not exist
      return {
        outcome: RadarEligibilityOutcome.BLOCKED_EPC_NOT_FOUND,
        allowedToStartDirectly: false,
        requiresWarning: false,
        errorMessage: formatUnknownEpcErrorMessage(lookup.normalizedQuery),
      };
    }
  }

  // CASE A: No selected target EPC
  if (!resolved) {
    return {
      outcome: RadarEligibilityOutcome.BLOCKED_NO_TARGET,
      allowedToStartDirectly: false,
      requiresWarning: false,
      errorMessage: 'Chưa chọn EPC đích → Không cho kích hoạt radar',
    };
  }

  // CASE D: Known ACTIVE EPC belonging to active warehouse (locationId = null allowed)
  const isActiveAtCurrentWarehouse =
    resolved.lifecycleState === 'ACTIVE' &&
    resolved.warehouseId === activeWarehouseId;

  if (isActiveAtCurrentWarehouse) {
    return {
      outcome: RadarEligibilityOutcome.ALLOWED_STANDARD,
      allowedToStartDirectly: true,
      requiresWarning: false,
      target: resolved,
    };
  }

  // CASE F: User explicitly accepted warning for this search session
  if (warningAccepted) {
    return {
      outcome: RadarEligibilityOutcome.ALLOWED_WITH_WARNING,
      allowedToStartDirectly: true,
      requiresWarning: true,
      target: resolved,
      warningMessage: formatNotActiveAtWarehouseWarning(
        resolved.epcCode,
        resolved.lifecycleState
      ),
    };
  }

  // CASE E: Known EPC not ACTIVE at current warehouse
  return {
    outcome: RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION,
    allowedToStartDirectly: false,
    requiresWarning: true,
    target: resolved,
    warningMessage: formatNotActiveAtWarehouseWarning(
      resolved.epcCode,
      resolved.lifecycleState
    ),
  };
}
