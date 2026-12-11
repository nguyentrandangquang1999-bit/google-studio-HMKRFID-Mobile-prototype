import { ModuleRouteRenderer } from '../../app/Router';
import { P4_ROUTE_IDS } from './p4Routes';
import { EpcRadarSetupScreen } from './screens/EpcRadarSetupScreen';
import { RadarSearchingScreen } from './screens/RadarSearchingScreen';
import { RadarTargetQrScannerScreen } from './screens/RadarTargetQrScannerScreen';

export const P4_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P4_ROUTE_IDS.SETUP]: EpcRadarSetupScreen,
  [P4_ROUTE_IDS.QR_SCANNER]: RadarTargetQrScannerScreen,
  [P4_ROUTE_IDS.SEARCHING]: RadarSearchingScreen,
};
