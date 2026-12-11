/**
 * Phase 06 — P10: Module Route Renderers Registry
 * Maps all 8 P10 routes (2 preserved Foundation entry routes + 6 extended child routes).
 */

import { ModuleRouteRenderer } from '../../app/Router';
import { P10_ROUTE_IDS } from './p10Routes';
import { PackingListDetailScreen } from './screens/PackingListDetailScreen';
import { PackingListScreen } from './screens/PackingListScreen';
import { PackingListSelectionScreen } from './screens/PackingListSelectionScreen';
import { ReceivingEpcDetailScreen } from './screens/ReceivingEpcDetailScreen';
import { ReceivingQuantityScreen } from './screens/ReceivingQuantityScreen';
import { ReceivingRfidScannerScreen } from './screens/ReceivingRfidScannerScreen';
import { SupplierReceivingEditorScreen } from './screens/SupplierReceivingEditorScreen';
import { SupplierReceivingListScreen } from './screens/SupplierReceivingListScreen';

export const P10_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P10_ROUTE_IDS.PACKING_LISTS]: PackingListScreen,
  [P10_ROUTE_IDS.PACKING_LIST_DETAIL]: PackingListDetailScreen,
  [P10_ROUTE_IDS.RECEIVING_DOCUMENTS]: SupplierReceivingListScreen,
  [P10_ROUTE_IDS.SELECT_PACKING_LIST]: PackingListSelectionScreen,
  [P10_ROUTE_IDS.RECEIPT_DETAIL]: SupplierReceivingEditorScreen,
  [P10_ROUTE_IDS.RFID_SCANNER]: ReceivingRfidScannerScreen,
  [P10_ROUTE_IDS.EPC_DETAIL]: ReceivingEpcDetailScreen,
  [P10_ROUTE_IDS.QUANTITY_INPUT]: ReceivingQuantityScreen,
};
