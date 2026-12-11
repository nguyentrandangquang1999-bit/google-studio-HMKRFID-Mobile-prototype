import { ModuleRouteRenderer } from '../../app/Router';
import { P1_ROUTE_IDS } from './p1Routes';
import { SkuPickerScreen } from './screens/SkuPickerScreen';
import { TransferCreateSetupScreen } from './screens/TransferCreateSetupScreen';
import { TransferEditorScreen } from './screens/TransferEditorScreen';
import { TransferEpcDetailScreen } from './screens/TransferEpcDetailScreen';
import { TransferOutboundListScreen } from './screens/TransferOutboundListScreen';
import { TransferReadOnlyDetailScreen } from './screens/TransferReadOnlyDetailScreen';
import { TransferScannerScreen } from './screens/TransferScannerScreen';

export const P1_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P1_ROUTE_IDS.LIST]: TransferOutboundListScreen,
  [P1_ROUTE_IDS.CREATE_SETUP]: TransferCreateSetupScreen,
  [P1_ROUTE_IDS.EDITOR]: TransferEditorScreen,
  [P1_ROUTE_IDS.SCANNER]: TransferScannerScreen,
  [P1_ROUTE_IDS.SKU_PICKER]: SkuPickerScreen,
  [P1_ROUTE_IDS.READONLY_DETAIL]: TransferReadOnlyDetailScreen,
  [P1_ROUTE_IDS.EPC_DETAIL]: TransferEpcDetailScreen,
};
