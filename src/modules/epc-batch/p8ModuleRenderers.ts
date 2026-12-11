import { ModuleRouteRenderer } from '../../app/Router';
import { P8_ROUTE_IDS } from './p8Routes';
import { EpcBatchDetailScreen } from './screens/EpcBatchDetailScreen';
import { EpcBatchListScreen } from './screens/EpcBatchListScreen';
import { EpcBatchQrScannerScreen } from './screens/EpcBatchQrScannerScreen';
import { EpcBatchRfidScannerScreen } from './screens/EpcBatchRfidScannerScreen';

/**
 * Route renderer registry for Phase 05B — P8:
 * M4-F5 Đối soát lô EPC (Mobile) & M4-F6 Hoàn thành lô EPC (Mobile).
 */
export const P8_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P8_ROUTE_IDS.LIST]: EpcBatchListScreen,
  [P8_ROUTE_IDS.DETAIL]: EpcBatchDetailScreen,
  [P8_ROUTE_IDS.RFID_SCANNER]: EpcBatchRfidScannerScreen,
  [P8_ROUTE_IDS.QR_SCANNER]: EpcBatchQrScannerScreen,
};
