import { ModuleRouteRenderer } from '../../app/Router';
import { P7_ROUTE_IDS } from './p7Routes';
import { DisposalCreateScreen } from './screens/DisposalCreateScreen';
import { DisposalDocumentDetailScreen } from './screens/DisposalDocumentDetailScreen';
import { DisposalEpcDetailScreen } from './screens/DisposalEpcDetailScreen';
import { DisposalScannerScreen } from './screens/DisposalScannerScreen';
import { EpcDisposalListScreen } from './screens/EpcDisposalListScreen';

/**
 * Route renderer registry for Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile).
 */
export const P7_MODULE_RENDERERS: Record<string, ModuleRouteRenderer> = {
  [P7_ROUTE_IDS.LIST]: EpcDisposalListScreen,
  [P7_ROUTE_IDS.CREATE]: DisposalCreateScreen,
  [P7_ROUTE_IDS.SCANNER]: DisposalScannerScreen,
  [P7_ROUTE_IDS.DETAIL]: DisposalDocumentDetailScreen,
  [P7_ROUTE_IDS.EPC_DETAIL]: DisposalEpcDetailScreen,
};
