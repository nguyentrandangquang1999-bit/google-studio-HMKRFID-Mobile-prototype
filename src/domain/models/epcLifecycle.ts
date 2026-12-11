/**
 * Unified Product EPC & Supplier Tag Lifecycle Normalization — Phase 07 R2.0
 * Authority: RFID High level v1.5, RFID - App - v1, RFID - Web - v1
 *
 * Strictly separates:
 * 1. Supplier Tag Provisioning State (BatchTagReceiptState in epcBatch.ts):
 *    CREATED, RECEIPT_CONFIRMED, CANCELLED_BY_BATCH, LOST, CANCELLED_OPERATIONAL
 * 2. Product EPC Operational State (ProductEpcLifecycleState below):
 *    ACTIVE, LOST, SOLD, RETURNED, CANCELLED_OPERATIONAL (with 'DISPOSED' preserved
 *    as a backward-compatible alias for historical records), IN_TRANSACTION, IN_TRANSIT
 */

export enum ProductEpcLifecycleState {
  ACTIVE = 'ACTIVE',
  LOST = 'LOST',
  SOLD = 'SOLD',
  RETURNED = 'RETURNED',
  CANCELLED_OPERATIONAL = 'CANCELLED_OPERATIONAL',
  /** Backward-compatible operational cancellation alias from v1.6.0–v1.9.0 */
  DISPOSED = 'DISPOSED',
  IN_TRANSACTION = 'IN_TRANSACTION',
  IN_TRANSIT = 'IN_TRANSIT',
}

/**
 * Returns true if the product EPC has been operationally cancelled/disposed via P7
 * (`CANCELLED_OPERATIONAL` or legacy `'DISPOSED'`).
 */
export function isProductEpcOperationallyCancelled(
  lifecycleState: string | null | undefined
): boolean {
  return (
    lifecycleState === ProductEpcLifecycleState.CANCELLED_OPERATIONAL ||
    lifecycleState === ProductEpcLifecycleState.DISPOSED
  );
}

/**
 * Returns true if the product EPC is in a permanently non-recoverable terminal state
 * for warehouse operational Auto-Fix (`SOLD` or operational cancellation).
 */
export function isProductEpcNonRecoverableTerminal(
  lifecycleState: string | null | undefined
): boolean {
  return (
    lifecycleState === ProductEpcLifecycleState.SOLD ||
    isProductEpcOperationallyCancelled(lifecycleState)
  );
}

/**
 * Returns unified Vietnamese operational status labels for product EPC lifecycle states.
 */
export function getProductEpcLifecycleLabel(
  lifecycleState: string | null | undefined
): string {
  switch (lifecycleState) {
    case ProductEpcLifecycleState.ACTIVE:
      return 'Hoạt động (Active)';
    case ProductEpcLifecycleState.LOST:
      return 'Thất lạc (Lost)';
    case ProductEpcLifecycleState.SOLD:
      return 'Đã bán (Sold)';
    case ProductEpcLifecycleState.RETURNED:
      return 'Hàng trả (Returned)';
    case ProductEpcLifecycleState.CANCELLED_OPERATIONAL:
    case ProductEpcLifecycleState.DISPOSED:
      return 'Hủy (Tác nghiệp)';
    case ProductEpcLifecycleState.IN_TRANSACTION:
      return 'Đang trong giao dịch';
    case ProductEpcLifecycleState.IN_TRANSIT:
      return 'Đang vận chuyển';
    default:
      return lifecycleState ?? 'Không xác định';
  }
}
