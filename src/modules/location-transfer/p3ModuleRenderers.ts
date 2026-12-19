import { ModuleRouteRenderer } from '../../app/Router';
import { P3_ROUTE_IDS } from './p3Routes';
import { LocationEpcDetailScreen } from './screens/LocationEpcDetailScreen';
import { LocationQrScannerScreen } from './screens/LocationQrScannerScreen';
import { LocationRfidScannerScreen } from './screens/LocationRfidScannerScreen';
import { LocationTransferDetailScreen } from './screens/LocationTransferDetailScreen';
import { LocationTransferListScreen } from './screens/LocationTransferListScreen';
import { LocationTransferResultScreen } from './screens/LocationTransferResultScreen';
import { LocationTransferSetupScreen } from './screens/LocationTransferSetupScreen';

export const P3_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P3_ROUTE_IDS.LIST]: LocationTransferListScreen,
  [P3_ROUTE_IDS.SETUP]: LocationTransferSetupScreen,
  [P3_ROUTE_IDS.DETAIL]: LocationTransferDetailScreen,
  [P3_ROUTE_IDS.QR_SCANNER]: LocationQrScannerScreen,
  [P3_ROUTE_IDS.EPC_SCANNER]: LocationRfidScannerScreen,
  [P3_ROUTE_IDS.RESULTS]: LocationTransferResultScreen,
  [P3_ROUTE_IDS.EPC_DETAIL]: LocationEpcDetailScreen,
};
