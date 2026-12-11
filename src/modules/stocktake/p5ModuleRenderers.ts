import { ModuleRouteRenderer } from '../../app/Router';
import { P5_ROUTE_IDS } from './p5Routes';
import { StocktakeCreateScreen } from './screens/StocktakeCreateScreen';
import { StocktakeDetailScreen } from './screens/StocktakeDetailScreen';
import { StocktakeEpcDetailScreen } from './screens/StocktakeEpcDetailScreen';
import { StocktakeListScreen } from './screens/StocktakeListScreen';
import { StocktakeQrScannerScreen } from './screens/StocktakeQrScannerScreen';
import { StocktakeResultScreen } from './screens/StocktakeResultScreen';
import { StocktakeRfidScannerScreen } from './screens/StocktakeRfidScannerScreen';
import { StocktakeSummaryScreen } from './screens/StocktakeSummaryScreen';

/**
 * Route renderer registry for Phase 04 — P5: M2-F3 Kiểm kê RFID.
 */
export const P5_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P5_ROUTE_IDS.LIST]: StocktakeListScreen,
  [P5_ROUTE_IDS.CREATE]: StocktakeCreateScreen,
  [P5_ROUTE_IDS.QR_SCANNER]: StocktakeQrScannerScreen,
  [P5_ROUTE_IDS.DETAIL]: StocktakeDetailScreen,
  [P5_ROUTE_IDS.SCANNER]: StocktakeRfidScannerScreen,
  [P5_ROUTE_IDS.RESULTS]: StocktakeResultScreen,
  [P5_ROUTE_IDS.EPC_DETAIL]: StocktakeEpcDetailScreen,
  [P5_ROUTE_IDS.SUMMARY]: StocktakeSummaryScreen,
};
