import { SKU, TrackingMode } from './types';

/**
 * Parent Product & Child SKU Master Data Contract — Phase 07 R2.0
 * Authority: WEB-M3-F1, WEB-M1-F1/F2/F4, RFID High level v1.5
 *
 * Rules:
 * - Each Parent Product may have at most 2 Child SKUs.
 * - If a Parent Product has 2 Child SKUs, 1 must be RFID (rfidRequired = true)
 *   and 1 must be Non-RFID (rfidRequired = false).
 * - Never pair two RFID children or two Non-RFID children under the same Parent Product.
 * - DISCONTINUED SKUs remain operational for existing stock transfers, returns,
 *   stocktake, and disposal.
 * - DEACTIVATED SKUs are hidden/blocked for new document selection while
 *   remaining readable on historical documents.
 */

export type ParentProductStatus = 'ACTIVE' | 'INACTIVE';

export type SkuLifecycleStatus = 'ACTIVE' | 'DISCONTINUED' | 'DEACTIVATED';

export interface ParentProduct {
  parentProductId: string;
  parentProductCode: string;
  name: string;
  productCategory: string;
  brand?: string;
  status: ParentProductStatus;
}

export interface ParentChildCatalogValidationIssue {
  code:
    | 'DUPLICATE_PARENT_PRODUCT_ID'
    | 'DUPLICATE_PARENT_PRODUCT_CODE'
    | 'DUPLICATE_SKU_ID'
    | 'DUPLICATE_SKU_CODE'
    | 'UNKNOWN_PARENT_PRODUCT_REFERENCE'
    | 'RFID_REQUIRED_TRACKING_MODE_MISMATCH'
    | 'PARENT_MAX_TWO_CHILDREN_EXCEEDED'
    | 'PARENT_DUPLICATE_TRACKING_MODE_CHILDREN';
  path: string;
  message: string;
}

export function resolveSkuStatus(
  sku: Pick<SKU, 'skuStatus'> | null | undefined
): SkuLifecycleStatus {
  if (!sku || !sku.skuStatus) {
    return 'ACTIVE';
  }
  return sku.skuStatus;
}

export function resolveSkuRfidRequired(
  sku: Pick<SKU, 'trackingMode' | 'rfidRequired'>
): boolean {
  if (typeof sku.rfidRequired === 'boolean') {
    return sku.rfidRequired;
  }
  return sku.trackingMode === TrackingMode.RFID;
}

/**
 * Returns true when an SKU is allowed in operational warehouse transactions
 * on existing stock (ACTIVE or DISCONTINUED). DEACTIVATED is blocked.
 */
export function isSkuOperationalForTransactions(
  sku: Pick<SKU, 'skuStatus'> | null | undefined
): boolean {
  if (!sku) return false;
  const status = resolveSkuStatus(sku);
  return status === 'ACTIVE' || status === 'DISCONTINUED';
}

/**
 * Returns true when an SKU can be newly selected on new documents (PL / P1 picker).
 * Per WEB-M3-F1: DEACTIVATED SKUs are hidden from new selection; DISCONTINUED SKUs
 * remain selectable for operational movement of remaining stock (P1), while upstream
 * new purchase ordering blocks DISCONTINUED on Web.
 */
export function isSkuSelectableForNewDocument(
  sku: Pick<SKU, 'skuStatus'> | null | undefined
): boolean {
  if (!sku) return false;
  return resolveSkuStatus(sku) !== 'DEACTIVATED';
}

export function getSkuLifecycleStatusLabel(status: SkuLifecycleStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang kinh doanh';
    case 'DISCONTINUED':
      return 'Ngừng nhập mới';
    case 'DEACTIVATED':
      return 'Ngừng hoạt động';
  }
}

export function resolveParentProductForSku(
  sku: Pick<SKU, 'parentProductId'> | null | undefined,
  parentProducts: readonly ParentProduct[] | undefined
): ParentProduct | null {
  if (!sku?.parentProductId || !parentProducts || parentProducts.length === 0) {
    return null;
  }
  return (
    parentProducts.find((p) => p.parentProductId === sku.parentProductId) ?? null
  );
}

export function formatParentChildSkuDisplay(
  sku: Pick<SKU, 'code' | 'name' | 'trackingMode' | 'parentProductId' | 'skuStatus'>,
  parentProducts?: readonly ParentProduct[]
): {
  parentName: string;
  parentProductCode: string | null;
  childSkuCode: string;
  childSkuName: string;
  trackingBadge: 'RFID' | 'Non-RFID';
  skuStatus: SkuLifecycleStatus;
  statusBadgeLabel: string | null;
} {
  const parent = resolveParentProductForSku(sku, parentProducts);
  const skuStatus = resolveSkuStatus(sku);
  return {
    parentName: parent ? parent.name : sku.name,
    parentProductCode: parent ? parent.parentProductCode : null,
    childSkuCode: sku.code,
    childSkuName: sku.name,
    trackingBadge: sku.trackingMode === TrackingMode.RFID ? 'RFID' : 'Non-RFID',
    skuStatus,
    statusBadgeLabel:
      skuStatus === 'ACTIVE' ? null : getSkuLifecycleStatusLabel(skuStatus),
  };
}

export function validateParentChildSkuCatalog(
  parentProducts: readonly ParentProduct[] = [],
  skus: readonly SKU[] = []
): {
  valid: boolean;
  issues: ParentChildCatalogValidationIssue[];
} {
  const issues: ParentChildCatalogValidationIssue[] = [];
  const parentById = new Map<string, ParentProduct>();
  const parentByCode = new Set<string>();

  parentProducts.forEach((parent, idx) => {
    const basePath = `$.parentProducts[${idx}]`;
    if (parentById.has(parent.parentProductId)) {
      issues.push({
        code: 'DUPLICATE_PARENT_PRODUCT_ID',
        path: `${basePath}.parentProductId`,
        message: `Trùng mã định danh sản phẩm cha "${parent.parentProductId}".`,
      });
    } else {
      parentById.set(parent.parentProductId, parent);
    }

    const normalizedCode = parent.parentProductCode.trim().toUpperCase();
    if (parentByCode.has(normalizedCode)) {
      issues.push({
        code: 'DUPLICATE_PARENT_PRODUCT_CODE',
        path: `${basePath}.parentProductCode`,
        message: `Trùng mã sản phẩm cha "${parent.parentProductCode}".`,
      });
    } else {
      parentByCode.add(normalizedCode);
    }
  });

  const skuById = new Set<string>();
  const skuByCode = new Set<string>();
  const childrenByParentId = new Map<string, SKU[]>();

  skus.forEach((sku, idx) => {
    const basePath = `$.skus[${idx}]`;
    if (skuById.has(sku.id)) {
      issues.push({
        code: 'DUPLICATE_SKU_ID',
        path: `${basePath}.id`,
        message: `Trùng ID SKU con "${sku.id}".`,
      });
    } else {
      skuById.add(sku.id);
    }

    const normalizedCode = sku.code.trim().toUpperCase();
    if (skuByCode.has(normalizedCode)) {
      issues.push({
        code: 'DUPLICATE_SKU_CODE',
        path: `${basePath}.code`,
        message: `Trùng mã SKU con "${sku.code}".`,
      });
    } else {
      skuByCode.add(normalizedCode);
    }

    if (
      typeof sku.rfidRequired === 'boolean' &&
      sku.rfidRequired !== (sku.trackingMode === TrackingMode.RFID)
    ) {
      issues.push({
        code: 'RFID_REQUIRED_TRACKING_MODE_MISMATCH',
        path: `${basePath}.rfidRequired`,
        message: `SKU "${sku.code}" có rfidRequired=${String(
          sku.rfidRequired
        )} không khớp với trackingMode=${sku.trackingMode}.`,
      });
    }

    if (sku.parentProductId) {
      if (!parentById.has(sku.parentProductId)) {
        issues.push({
          code: 'UNKNOWN_PARENT_PRODUCT_REFERENCE',
          path: `${basePath}.parentProductId`,
          message: `SKU "${sku.code}" tham chiếu sản phẩm cha không tồn tại "${sku.parentProductId}".`,
        });
      } else {
        const list = childrenByParentId.get(sku.parentProductId) ?? [];
        list.push(sku);
        childrenByParentId.set(sku.parentProductId, list);
      }
    }
  });

  for (const [parentId, children] of childrenByParentId.entries()) {
    if (children.length > 2) {
      issues.push({
        code: 'PARENT_MAX_TWO_CHILDREN_EXCEEDED',
        path: `$.parentProducts[${parentId}]`,
        message: `Sản phẩm cha "${parentId}" chỉ được phép có tối đa 2 SKU con (hiện có ${children.length}).`,
      });
      continue;
    }

    if (children.length === 2) {
      const rfidCount = children.filter(
        (c) => c.trackingMode === TrackingMode.RFID
      ).length;
      const nonRfidCount = children.filter(
        (c) => c.trackingMode === TrackingMode.NON_RFID
      ).length;
      if (rfidCount !== 1 || nonRfidCount !== 1) {
        issues.push({
          code: 'PARENT_DUPLICATE_TRACKING_MODE_CHILDREN',
          path: `$.parentProducts[${parentId}]`,
          message: `Sản phẩm cha "${parentId}" có 2 SKU con nhưng không tuân thủ quy tắc 1 RFID + 1 Non-RFID.`,
        });
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
