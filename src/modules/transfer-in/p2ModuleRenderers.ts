import { ModuleRouteRenderer } from '../../app/Router';
import { P2_ROUTE_IDS } from './p2Routes';
import { ReceivingDetailScreen } from './screens/ReceivingDetailScreen';
import { ReceivingEpcDetailScreen } from './screens/ReceivingEpcDetailScreen';
import { ReceivingScannerScreen } from './screens/ReceivingScannerScreen';
import { TransferInboundListScreen } from './screens/TransferInboundListScreen';

export const P2_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P2_ROUTE_IDS.LIST]: TransferInboundListScreen,
  [P2_ROUTE_IDS.DETAIL]: ReceivingDetailScreen,
  [P2_ROUTE_IDS.SCANNER]: ReceivingScannerScreen,
  [P2_ROUTE_IDS.EPC_DETAIL]: ReceivingEpcDetailScreen,
};
