import {
  DocumentReference,
  EPC,
  InventoryRecord,
  Location,
  SharedDomainDataset,
  SKU,
  TrackingMode,
  Warehouse,
} from '../../domain/models/types';
import { deepClone, deepFreeze } from '../utils/cloneData';

export interface DomainValidationIssue {
  code: string;
  path: string;
  message: string;
}

export interface DomainValidationResult {
  valid: boolean;
  issues: DomainValidationIssue[];
}

export type DomainDatasetValidatorExtension = (
  candidate: Readonly<SharedDomainDataset>
) => DomainValidationIssue[];

export class DomainValidationError extends Error {
  public readonly issues: DomainValidationIssue[];

  constructor(issues: DomainValidationIssue[], message?: string) {
    const summary =
      message ??
      `Domain dataset structural validation failed (${issues.length} issue${
        issues.length === 1 ? '' : 's'
      }): ${issues.map((i) => `${i.path} [${i.code}]`).join(', ')}`;
    super(summary);
    this.name = 'DomainValidationError';
    this.issues = issues.map((issue) => ({ ...issue }));
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

const VALID_TRACKING_MODES = new Set<string>([
  TrackingMode.RFID,
  TrackingMode.NON_RFID,
]);

const CORE_DOCUMENT_COLLECTIONS = [
  'transferDocuments',
  'receivingDocuments',
  'stocktakeDocuments',
  'disposalDocuments',
  'packingLists',
  'epcBatches',
] as const;

/**
 * Foundation-level structural dataset validation (Finding F03).
 * Enforces structural and referential integrity without freezing future module
 * business state machines (EPC lifecycle, transfer/receiving/stocktake/batch/disposal statuses).
 */
export function validateDomainDataset(
  candidate: unknown,
  extensionValidators: DomainDatasetValidatorExtension[] = []
): DomainValidationResult {
  const issues: DomainValidationIssue[] = [];

  if (!isPlainRecord(candidate)) {
    return {
      valid: false,
      issues: [
        {
          code: 'INVALID_DATASET_ROOT',
          path: '$',
          message: 'Dataset root must be a plain object.',
        },
      ],
    };
  }

  // Root metadata fields
  if (
    typeof candidate.schemaVersion !== 'number' ||
    !Number.isInteger(candidate.schemaVersion) ||
    candidate.schemaVersion < 1
  ) {
    issues.push({
      code: 'INVALID_SCHEMA_VERSION',
      path: '$.schemaVersion',
      message: 'schemaVersion must be a positive integer.',
    });
  }

  if (!isNonEmptyString(candidate.seededAt)) {
    issues.push({
      code: 'INVALID_SEEDED_AT',
      path: '$.seededAt',
      message: 'seededAt must be a non-empty string.',
    });
  }

  const requiredCollections = [
    'warehouses',
    'locations',
    'skus',
    'epcs',
    'inventoryRecords',
    ...CORE_DOCUMENT_COLLECTIONS,
  ] as const;

  let allCollectionsAreArrays = true;
  for (const key of requiredCollections) {
    if (!Array.isArray(candidate[key])) {
      allCollectionsAreArrays = false;
      issues.push({
        code: 'INVALID_COLLECTION_TYPE',
        path: `$.${key}`,
        message: `Collection "${key}" must be an array.`,
      });
    }
  }

  if (!allCollectionsAreArrays) {
    return { valid: false, issues };
  }

  // 1. Validate Warehouses
  const warehouseIds = new Set<string>();
  const warehouses = candidate.warehouses as unknown[];
  warehouses.forEach((raw, idx) => {
    const basePath = `$.warehouses[${idx}]`;
    if (!isPlainRecord(raw)) {
      issues.push({
        code: 'INVALID_ENTITY_TYPE',
        path: basePath,
        message: 'Warehouse entry must be an object.',
      });
      return;
    }

    if (!isNonEmptyString(raw.id)) {
      issues.push({
        code: 'INVALID_ENTITY_ID',
        path: `${basePath}.id`,
        message: 'Warehouse id must be a non-empty string.',
      });
    } else if (warehouseIds.has(raw.id)) {
      issues.push({
        code: 'DUPLICATE_ENTITY_ID',
        path: `${basePath}.id`,
        message: `Duplicate warehouse id "${raw.id}".`,
      });
    } else {
      warehouseIds.add(raw.id);
    }

    if (!isNonEmptyString(raw.code)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.code`,
        message: 'Warehouse code must be a non-empty string.',
      });
    }

    if (!isNonEmptyString(raw.name)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.name`,
        message: 'Warehouse name must be a non-empty string.',
      });
    }
  });

  // 2. Validate Locations
  const locationMap = new Map<string, Location>();
  const locations = candidate.locations as unknown[];
  locations.forEach((raw, idx) => {
    const basePath = `$.locations[${idx}]`;
    if (!isPlainRecord(raw)) {
      issues.push({
        code: 'INVALID_ENTITY_TYPE',
        path: basePath,
        message: 'Location entry must be an object.',
      });
      return;
    }

    let validId = false;
    if (!isNonEmptyString(raw.id)) {
      issues.push({
        code: 'INVALID_ENTITY_ID',
        path: `${basePath}.id`,
        message: 'Location id must be a non-empty string.',
      });
    } else if (locationMap.has(raw.id)) {
      issues.push({
        code: 'DUPLICATE_ENTITY_ID',
        path: `${basePath}.id`,
        message: `Duplicate location id "${raw.id}".`,
      });
    } else {
      validId = true;
    }

    if (!isNonEmptyString(raw.warehouseId)) {
      issues.push({
        code: 'INVALID_WAREHOUSE_REFERENCE',
        path: `${basePath}.warehouseId`,
        message: 'Location warehouseId must be a non-empty string.',
      });
    } else if (!warehouseIds.has(raw.warehouseId)) {
      issues.push({
        code: 'UNKNOWN_WAREHOUSE_REFERENCE',
        path: `${basePath}.warehouseId`,
        message: `Location references unknown warehouse "${raw.warehouseId}".`,
      });
    }

    if (!isNonEmptyString(raw.code)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.code`,
        message: 'Location code must be a non-empty string.',
      });
    }

    if (!isNonEmptyString(raw.name)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.name`,
        message: 'Location name must be a non-empty string.',
      });
    }

    if (validId && isNonEmptyString(raw.warehouseId)) {
      locationMap.set(raw.id as string, raw as unknown as Location);
    }
  });

  // 2b. Cross-validate optional Warehouse.defaultReceivingLocationId (Phase 07 R2.0 — APP-M1-F4-AC-01)
  warehouses.forEach((raw, idx) => {
    if (!isPlainRecord(raw) || !isNonEmptyString(raw.id)) return;
    const basePath = `$.warehouses[${idx}]`;
    const defLocId = raw.defaultReceivingLocationId;
    if (defLocId !== undefined && defLocId !== null) {
      if (!isNonEmptyString(defLocId)) {
        issues.push({
          code: 'INVALID_DEFAULT_RECEIVING_LOCATION',
          path: `${basePath}.defaultReceivingLocationId`,
          message:
            'Warehouse defaultReceivingLocationId must be a non-empty string or null.',
        });
      } else {
        const refLoc = locationMap.get(defLocId);
        if (!refLoc) {
          issues.push({
            code: 'UNKNOWN_DEFAULT_RECEIVING_LOCATION',
            path: `${basePath}.defaultReceivingLocationId`,
            message: `Warehouse "${raw.id}" references unknown defaultReceivingLocationId "${defLocId}".`,
          });
        } else if (refLoc.warehouseId !== raw.id) {
          issues.push({
            code: 'DEFAULT_RECEIVING_LOCATION_WAREHOUSE_MISMATCH',
            path: `${basePath}.defaultReceivingLocationId`,
            message: `Default receiving location "${defLocId}" belongs to warehouse "${refLoc.warehouseId}", not "${raw.id}".`,
          });
        } else if (refLoc.active === false) {
          issues.push({
            code: 'INACTIVE_DEFAULT_RECEIVING_LOCATION',
            path: `${basePath}.defaultReceivingLocationId`,
            message: `Default receiving location "${defLocId}" for warehouse "${raw.id}" must be active.`,
          });
        }
      }
    }
  });

  // 2c. Validate optional ParentProducts collection (Phase 07 R2.0 — WEB-M3-F1)
  const parentProductIds = new Set<string>();
  const parentProductCodes = new Set<string>();
  if (candidate.parentProducts !== undefined) {
    if (!Array.isArray(candidate.parentProducts)) {
      issues.push({
        code: 'INVALID_COLLECTION_TYPE',
        path: '$.parentProducts',
        message: 'Collection "parentProducts" must be an array when provided.',
      });
    } else {
      candidate.parentProducts.forEach((raw, idx) => {
        const basePath = `$.parentProducts[${idx}]`;
        if (!isPlainRecord(raw)) {
          issues.push({
            code: 'INVALID_ENTITY_TYPE',
            path: basePath,
            message: 'ParentProduct entry must be an object.',
          });
          return;
        }
        if (!isNonEmptyString(raw.parentProductId)) {
          issues.push({
            code: 'INVALID_ENTITY_ID',
            path: `${basePath}.parentProductId`,
            message: 'ParentProduct parentProductId must be a non-empty string.',
          });
        } else if (parentProductIds.has(raw.parentProductId)) {
          issues.push({
            code: 'DUPLICATE_ENTITY_ID',
            path: `${basePath}.parentProductId`,
            message: `Duplicate parentProductId "${raw.parentProductId}".`,
          });
        } else {
          parentProductIds.add(raw.parentProductId);
        }

        if (!isNonEmptyString(raw.parentProductCode)) {
          issues.push({
            code: 'INVALID_FIELD_TYPE',
            path: `${basePath}.parentProductCode`,
            message: 'ParentProduct parentProductCode must be a non-empty string.',
          });
        } else {
          const codeKey = raw.parentProductCode.trim().toUpperCase();
          if (parentProductCodes.has(codeKey)) {
            issues.push({
              code: 'DUPLICATE_PARENT_PRODUCT_CODE',
              path: `${basePath}.parentProductCode`,
              message: `Duplicate parentProductCode "${raw.parentProductCode}".`,
            });
          } else {
            parentProductCodes.add(codeKey);
          }
        }

        if (!isNonEmptyString(raw.name)) {
          issues.push({
            code: 'INVALID_FIELD_TYPE',
            path: `${basePath}.name`,
            message: 'ParentProduct name must be a non-empty string.',
          });
        }

        if (!isNonEmptyString(raw.productCategory)) {
          issues.push({
            code: 'INVALID_FIELD_TYPE',
            path: `${basePath}.productCategory`,
            message: 'ParentProduct productCategory must be a non-empty string.',
          });
        }

        if (raw.status !== 'ACTIVE' && raw.status !== 'INACTIVE') {
          issues.push({
            code: 'INVALID_PARENT_PRODUCT_STATUS',
            path: `${basePath}.status`,
            message: 'ParentProduct status must be ACTIVE or INACTIVE.',
          });
        }
      });
    }
  }

  // 3. Validate SKUs
  const skuIds = new Set<string>();
  const childrenByParentId = new Map<string, string[]>();
  const skus = candidate.skus as unknown[];
  skus.forEach((raw, idx) => {
    const basePath = `$.skus[${idx}]`;
    if (!isPlainRecord(raw)) {
      issues.push({
        code: 'INVALID_ENTITY_TYPE',
        path: basePath,
        message: 'SKU entry must be an object.',
      });
      return;
    }

    if (!isNonEmptyString(raw.id)) {
      issues.push({
        code: 'INVALID_ENTITY_ID',
        path: `${basePath}.id`,
        message: 'SKU id must be a non-empty string.',
      });
    } else if (skuIds.has(raw.id)) {
      issues.push({
        code: 'DUPLICATE_ENTITY_ID',
        path: `${basePath}.id`,
        message: `Duplicate SKU id "${raw.id}".`,
      });
    } else {
      skuIds.add(raw.id);
    }

    if (!isNonEmptyString(raw.code)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.code`,
        message: 'SKU code must be a non-empty string.',
      });
    }

    if (!isNonEmptyString(raw.name)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.name`,
        message: 'SKU name must be a non-empty string.',
      });
    }

    if (
      typeof raw.trackingMode !== 'string' ||
      !VALID_TRACKING_MODES.has(raw.trackingMode)
    ) {
      issues.push({
        code: 'INVALID_TRACKING_MODE',
        path: `${basePath}.trackingMode`,
        message: 'SKU trackingMode must be RFID or NON_RFID.',
      });
    }

    if (
      raw.skuStatus !== undefined &&
      raw.skuStatus !== 'ACTIVE' &&
      raw.skuStatus !== 'DISCONTINUED' &&
      raw.skuStatus !== 'DEACTIVATED'
    ) {
      issues.push({
        code: 'INVALID_SKU_STATUS',
        path: `${basePath}.skuStatus`,
        message: 'SKU skuStatus must be ACTIVE, DISCONTINUED, or DEACTIVATED.',
      });
    }

    if (
      raw.rfidRequired !== undefined &&
      (typeof raw.rfidRequired !== 'boolean' ||
        (typeof raw.trackingMode === 'string' &&
          VALID_TRACKING_MODES.has(raw.trackingMode) &&
          raw.rfidRequired !== (raw.trackingMode === TrackingMode.RFID)))
    ) {
      issues.push({
        code: 'RFID_REQUIRED_TRACKING_MODE_MISMATCH',
        path: `${basePath}.rfidRequired`,
        message: 'SKU rfidRequired must match trackingMode.',
      });
    }

    if (raw.parentProductId !== undefined && raw.parentProductId !== null) {
      if (!isNonEmptyString(raw.parentProductId)) {
        issues.push({
          code: 'INVALID_PARENT_PRODUCT_REFERENCE',
          path: `${basePath}.parentProductId`,
          message: 'SKU parentProductId must be a non-empty string or null.',
        });
      } else if (
        Array.isArray(candidate.parentProducts) &&
        !parentProductIds.has(raw.parentProductId)
      ) {
        issues.push({
          code: 'UNKNOWN_PARENT_PRODUCT_REFERENCE',
          path: `${basePath}.parentProductId`,
          message: `SKU references unknown parentProductId "${raw.parentProductId}".`,
        });
      } else if (typeof raw.trackingMode === 'string') {
        const list = childrenByParentId.get(raw.parentProductId) ?? [];
        list.push(raw.trackingMode);
        childrenByParentId.set(raw.parentProductId, list);
      }
    }
  });

  // Enforce Parent Product max 2 children (1 RFID + 1 Non-RFID when 2 exist)
  for (const [parentId, childModes] of childrenByParentId.entries()) {
    if (childModes.length > 2) {
      issues.push({
        code: 'PARENT_MAX_TWO_CHILDREN_EXCEEDED',
        path: `$.parentProducts[${parentId}]`,
        message: `ParentProduct "${parentId}" cannot have more than 2 child SKUs.`,
      });
    } else if (childModes.length === 2) {
      const rfidCount = childModes.filter((m) => m === TrackingMode.RFID).length;
      const nonRfidCount = childModes.filter(
        (m) => m === TrackingMode.NON_RFID
      ).length;
      if (rfidCount !== 1 || nonRfidCount !== 1) {
        issues.push({
          code: 'PARENT_DUPLICATE_TRACKING_MODE_CHILDREN',
          path: `$.parentProducts[${parentId}]`,
          message: `ParentProduct "${parentId}" with 2 child SKUs must have 1 RFID and 1 NON_RFID child.`,
        });
      }
    }
  }

  // 4. Validate EPCs
  // Preserves extensibility: warehouseId and locationId may be null for future
  // legitimate in-transit/unassigned EPC states, and lifecycleState is open-ended.
  const epcIds = new Set<string>();
  const epcs = candidate.epcs as unknown[];
  epcs.forEach((raw, idx) => {
    const basePath = `$.epcs[${idx}]`;
    if (!isPlainRecord(raw)) {
      issues.push({
        code: 'INVALID_ENTITY_TYPE',
        path: basePath,
        message: 'EPC entry must be an object.',
      });
      return;
    }

    if (!isNonEmptyString(raw.id)) {
      issues.push({
        code: 'INVALID_ENTITY_ID',
        path: `${basePath}.id`,
        message: 'EPC id must be a non-empty string.',
      });
    } else if (epcIds.has(raw.id)) {
      issues.push({
        code: 'DUPLICATE_ENTITY_ID',
        path: `${basePath}.id`,
        message: `Duplicate EPC id "${raw.id}".`,
      });
    } else {
      epcIds.add(raw.id);
    }

    if (!isNonEmptyString(raw.epcCode)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.epcCode`,
        message: 'EPC epcCode must be a non-empty string.',
      });
    }

    if (!isNonEmptyString(raw.skuId)) {
      issues.push({
        code: 'INVALID_SKU_REFERENCE',
        path: `${basePath}.skuId`,
        message: 'EPC skuId must be a non-empty string.',
      });
    } else if (!skuIds.has(raw.skuId)) {
      issues.push({
        code: 'UNKNOWN_SKU_REFERENCE',
        path: `${basePath}.skuId`,
        message: `EPC references unknown SKU "${raw.skuId}".`,
      });
    }

    const epcWarehouseId = raw.warehouseId;
    if (epcWarehouseId !== null) {
      if (!isNonEmptyString(epcWarehouseId)) {
        issues.push({
          code: 'INVALID_WAREHOUSE_REFERENCE',
          path: `${basePath}.warehouseId`,
          message: 'EPC warehouseId must be a non-empty string or null.',
        });
      } else if (!warehouseIds.has(epcWarehouseId)) {
        issues.push({
          code: 'UNKNOWN_WAREHOUSE_REFERENCE',
          path: `${basePath}.warehouseId`,
          message: `EPC references unknown warehouse "${epcWarehouseId}".`,
        });
      }
    }

    const epcLocationId = raw.locationId;
    if (epcLocationId !== null && epcLocationId !== undefined) {
      if (!isNonEmptyString(epcLocationId)) {
        issues.push({
          code: 'INVALID_LOCATION_REFERENCE',
          path: `${basePath}.locationId`,
          message: 'EPC locationId must be a non-empty string or null.',
        });
      } else {
        const referencedLocation = locationMap.get(epcLocationId);
        if (!referencedLocation) {
          issues.push({
            code: 'UNKNOWN_LOCATION_REFERENCE',
            path: `${basePath}.locationId`,
            message: `EPC references unknown location "${epcLocationId}".`,
          });
        } else if (
          isNonEmptyString(epcWarehouseId) &&
          referencedLocation.warehouseId !== epcWarehouseId
        ) {
          issues.push({
            code: 'LOCATION_WAREHOUSE_MISMATCH',
            path: `${basePath}.locationId`,
            message: `Location "${epcLocationId}" belongs to warehouse "${referencedLocation.warehouseId}", not "${epcWarehouseId}".`,
          });
        }
      }
    }

    if (!isNonEmptyString(raw.lifecycleState)) {
      issues.push({
        code: 'INVALID_FIELD_TYPE',
        path: `${basePath}.lifecycleState`,
        message: 'EPC lifecycleState must be a non-empty string.',
      });
    }
  });

  // 5. Validate InventoryRecords
  const VALID_INVENTORY_TYPES = new Set<string>([
    'ACTIVE_RFID',
    'ACTIVE_NON_RFID',
    'TEMP_BRANCH',
    'TEMP_CENTRAL',
  ]);
  const inventoryRecords = candidate.inventoryRecords as unknown[];
  inventoryRecords.forEach((raw, idx) => {
    const basePath = `$.inventoryRecords[${idx}]`;
    if (!isPlainRecord(raw)) {
      issues.push({
        code: 'INVALID_ENTITY_TYPE',
        path: basePath,
        message: 'InventoryRecord entry must be an object.',
      });
      return;
    }

    if (!isNonEmptyString(raw.warehouseId)) {
      issues.push({
        code: 'INVALID_WAREHOUSE_REFERENCE',
        path: `${basePath}.warehouseId`,
        message: 'InventoryRecord warehouseId must be a non-empty string.',
      });
    } else if (!warehouseIds.has(raw.warehouseId)) {
      issues.push({
        code: 'UNKNOWN_WAREHOUSE_REFERENCE',
        path: `${basePath}.warehouseId`,
        message: `InventoryRecord references unknown warehouse "${raw.warehouseId}".`,
      });
    }

    if (!isNonEmptyString(raw.skuId)) {
      issues.push({
        code: 'INVALID_SKU_REFERENCE',
        path: `${basePath}.skuId`,
        message: 'InventoryRecord skuId must be a non-empty string.',
      });
    } else if (!skuIds.has(raw.skuId)) {
      issues.push({
        code: 'UNKNOWN_SKU_REFERENCE',
        path: `${basePath}.skuId`,
        message: `InventoryRecord references unknown SKU "${raw.skuId}".`,
      });
    }

    if (raw.locationId !== undefined && raw.locationId !== null) {
      if (!isNonEmptyString(raw.locationId)) {
        issues.push({
          code: 'INVALID_LOCATION_REFERENCE',
          path: `${basePath}.locationId`,
          message: 'InventoryRecord locationId must be a non-empty string when provided.',
        });
      } else {
        const referencedLocation = locationMap.get(raw.locationId);
        if (!referencedLocation) {
          issues.push({
            code: 'UNKNOWN_LOCATION_REFERENCE',
            path: `${basePath}.locationId`,
            message: `InventoryRecord references unknown location "${raw.locationId}".`,
          });
        } else if (
          isNonEmptyString(raw.warehouseId) &&
          referencedLocation.warehouseId !== raw.warehouseId
        ) {
          issues.push({
            code: 'LOCATION_WAREHOUSE_MISMATCH',
            path: `${basePath}.locationId`,
            message: `Location "${raw.locationId}" belongs to warehouse "${referencedLocation.warehouseId}", not "${raw.warehouseId}".`,
          });
        }
      }
    }

    if (
      typeof raw.quantity !== 'number' ||
      !Number.isFinite(raw.quantity) ||
      raw.quantity < 0
    ) {
      issues.push({
        code: 'INVALID_QUANTITY',
        path: `${basePath}.quantity`,
        message: 'InventoryRecord quantity must be a finite, non-negative number.',
      });
    }

    if (raw.inventoryType !== undefined && raw.inventoryType !== null) {
      if (
        typeof raw.inventoryType !== 'string' ||
        !VALID_INVENTORY_TYPES.has(raw.inventoryType)
      ) {
        issues.push({
          code: 'INVALID_INVENTORY_TYPE',
          path: `${basePath}.inventoryType`,
          message:
            'InventoryRecord inventoryType must be ACTIVE_RFID, ACTIVE_NON_RFID, TEMP_BRANCH, or TEMP_CENTRAL.',
        });
      }
    }
  });

  // 6. Validate Document Collections (structure & referential integrity only; status stays module-extensible)
  for (const collectionName of CORE_DOCUMENT_COLLECTIONS) {
    const docIds = new Set<string>();
    const docs = candidate[collectionName] as unknown[];
    docs.forEach((raw, idx) => {
      const basePath = `$.${collectionName}[${idx}]`;
      if (!isPlainRecord(raw)) {
        issues.push({
          code: 'INVALID_ENTITY_TYPE',
          path: basePath,
          message: `${collectionName} entry must be an object.`,
        });
        return;
      }

      if (!isNonEmptyString(raw.id)) {
        issues.push({
          code: 'INVALID_ENTITY_ID',
          path: `${basePath}.id`,
          message: 'Document id must be a non-empty string.',
        });
      } else if (docIds.has(raw.id)) {
        issues.push({
          code: 'DUPLICATE_ENTITY_ID',
          path: `${basePath}.id`,
          message: `Duplicate document id "${raw.id}" in ${collectionName}.`,
        });
      } else {
        docIds.add(raw.id);
      }

      if (!isNonEmptyString(raw.documentCode)) {
        issues.push({
          code: 'INVALID_FIELD_TYPE',
          path: `${basePath}.documentCode`,
          message: 'Document documentCode must be a non-empty string.',
        });
      }

      if (!isNonEmptyString(raw.documentType)) {
        issues.push({
          code: 'INVALID_FIELD_TYPE',
          path: `${basePath}.documentType`,
          message: 'Document documentType must be a non-empty string.',
        });
      }

      if (!isNonEmptyString(raw.status)) {
        issues.push({
          code: 'INVALID_FIELD_TYPE',
          path: `${basePath}.status`,
          message: 'Document status must be a non-empty string.',
        });
      }

      if (!isNonEmptyString(raw.warehouseId)) {
        issues.push({
          code: 'INVALID_WAREHOUSE_REFERENCE',
          path: `${basePath}.warehouseId`,
          message: 'Document warehouseId must be a non-empty string.',
        });
      } else if (!warehouseIds.has(raw.warehouseId)) {
        issues.push({
          code: 'UNKNOWN_WAREHOUSE_REFERENCE',
          path: `${basePath}.warehouseId`,
          message: `Document references unknown warehouse "${raw.warehouseId}".`,
        });
      }

      if (!isNonEmptyString(raw.createdAt)) {
        issues.push({
          code: 'INVALID_FIELD_TYPE',
          path: `${basePath}.createdAt`,
          message: 'Document createdAt must be a non-empty string.',
        });
      }

      if (!isNonEmptyString(raw.updatedAt)) {
        issues.push({
          code: 'INVALID_FIELD_TYPE',
          path: `${basePath}.updatedAt`,
          message: 'Document updatedAt must be a non-empty string.',
        });
      }
    });
  }

  // 7. Run optional registered structural validator extensions (F09 read-only observer isolation)
  if (issues.length === 0 && extensionValidators.length > 0) {
    const typedCandidate = candidate as unknown as SharedDomainDataset;
    extensionValidators.forEach((validator, idx) => {
      const readOnlySnapshot = deepFreeze(deepClone(typedCandidate));
      try {
        const extraIssues = validator(readOnlySnapshot);
        if (Array.isArray(extraIssues) && extraIssues.length > 0) {
          for (const issue of extraIssues) {
            if (
              isPlainRecord(issue) &&
              isNonEmptyString(issue.code) &&
              isNonEmptyString(issue.path) &&
              isNonEmptyString(issue.message)
            ) {
              issues.push({
                code: issue.code,
                path: issue.path,
                message: issue.message,
              });
            } else {
              issues.push({
                code: 'INVALID_VALIDATOR_ISSUE',
                path: '$',
                message: `Extension validator [${idx}] returned a malformed validation issue.`,
              });
            }
          }
        }
      } catch (err) {
        const errorMessage =
          err instanceof Error
            ? err.message
            : 'Extension validator threw an unexpected error.';
        issues.push({
          code: 'VALIDATOR_EXECUTION_ERROR',
          path: '$',
          message: `Extension validator [${idx}] failed: ${errorMessage}`,
        });
      }
    });
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

// Re-export type helpers for downstream consumers
export type ValidatedCoreEntities = {
  warehouses: Warehouse[];
  locations: Location[];
  skus: SKU[];
  epcs: EPC[];
  inventoryRecords: InventoryRecord[];
  documents: DocumentReference[];
};
