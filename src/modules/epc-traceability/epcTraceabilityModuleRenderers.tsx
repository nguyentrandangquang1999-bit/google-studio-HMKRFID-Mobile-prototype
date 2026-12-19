import React from 'react';
import { ModuleRouteRenderer } from '../../app/Router';
import { EpcTraceabilityDetailScreen } from './screens/EpcTraceabilityDetailScreen';
import { EpcTraceabilityListScreen } from './screens/EpcTraceabilityListScreen';
import { useEpcTraceability } from './state/EpcTraceabilityContext';

const EpcTraceabilityEntryRenderer: ModuleRouteRenderer = ({
  activeWarehouse,
  onBack,
}) => {
  const { activeView, selectedEpcCode, returnToListView } =
    useEpcTraceability();

  if (activeView === 'DETAIL' && selectedEpcCode) {
    return (
      <EpcTraceabilityDetailScreen
        epcCode={selectedEpcCode}
        onReturnToList={returnToListView}
      />
    );
  }

  return (
    <EpcTraceabilityListScreen
      activeWarehouse={activeWarehouse}
      onBack={onBack}
    />
  );
};

export const EPC_TRACEABILITY_MODULE_RENDERERS: Readonly<
  Record<string, ModuleRouteRenderer>
> = {
  ROUTE_EPC_HISTORY: EpcTraceabilityEntryRenderer,
};
