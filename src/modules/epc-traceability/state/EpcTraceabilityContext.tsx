import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';

export type EpcTraceabilityActiveView = 'LIST' | 'DETAIL';

export interface EpcTraceabilityContextValue {
  dataset: SharedDomainDataset;
  loadError: string | null;
  retryLoadDataset: () => void;
  activeView: EpcTraceabilityActiveView;
  selectedEpcCode: string | null;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  clearSearchQuery: () => void;
  listScrollTop: number;
  setListScrollTop: (scrollTop: number) => void;
  openEpcDetail: (epcCode: string, currentScrollTop?: number) => void;
  returnToListView: () => void;
  resetTraceabilityViewForListEntry: () => void;
}

const EpcTraceabilityContext = createContext<
  EpcTraceabilityContextValue | undefined
>(undefined);

interface TraceabilityBrowserHistoryState {
  hmkRfidPath?: string;
  hmkStackDepth?: number;
  hmkParentPath?: string | null;
  epcTraceabilityDetailCode?: string | null;
}

/**
 * Strictly Read-Only State Provider for EPC History Traceability:
 * - Reads & subscribes to `mockDomainRepository` without EVER writing or seeding domain mutations.
 * - Preserves `searchQuery` and `listScrollTop` across List -> Detail -> Back / "Về danh sách".
 * - Synchronizes sub-view state with browser history under `/epc/history` so both in-app Back
 *   and hardware/browser Back return cleanly from Detail -> List -> Home (`/`).
 */
export const EpcTraceabilityProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeView, setActiveView] =
    useState<EpcTraceabilityActiveView>('LIST');
  const [selectedEpcCode, setSelectedEpcCode] = useState<string | null>(null);
  const [searchQuery, setSearchQueryState] = useState<string>('');
  const [listScrollTop, setListScrollTop] = useState<number>(0);

  useEffect(() => {
    const unsubscribe = mockDomainRepository.subscribe((nextSnapshot) => {
      setDataset(nextSnapshot);
      setLoadError(null);
    });
    return unsubscribe;
  }, []);

  const retryLoadDataset = useCallback(() => {
    try {
      const fresh = mockDomainRepository.getSnapshot();
      setDataset(fresh);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc dữ liệu kho để truy vết EPC.'
      );
    }
  }, []);

  // Listen to browser popstate so hardware Back from Detail View returns to List View cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      if (window.location.pathname !== '/epc/history') {
        setActiveView('LIST');
        setSelectedEpcCode(null);
        return;
      }

      const state = (event.state ?? null) as TraceabilityBrowserHistoryState | null;
      const detailCode = state?.epcTraceabilityDetailCode ?? null;
      if (detailCode) {
        setSelectedEpcCode(detailCode);
        setActiveView('DETAIL');
      } else {
        setActiveView('LIST');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const setSearchQuery = useCallback((query: string) => {
    setSearchQueryState(query);
    setListScrollTop(0);
  }, []);

  const clearSearchQuery = useCallback(() => {
    setSearchQueryState('');
    setListScrollTop(0);
  }, []);

  const openEpcDetail = useCallback(
    (epcCode: string, currentScrollTop?: number) => {
      const trimmed = epcCode.trim();
      if (!trimmed) return;
      if (typeof currentScrollTop === 'number' && Number.isFinite(currentScrollTop)) {
        setListScrollTop(Math.max(0, currentScrollTop));
      }
      setSelectedEpcCode(trimmed);
      setActiveView('DETAIL');

      if (typeof window !== 'undefined' && window.location.pathname === '/epc/history') {
        const existingState =
          (window.history.state as TraceabilityBrowserHistoryState | null) ?? {
            hmkRfidPath: '/epc/history',
            hmkStackDepth: 1,
            hmkParentPath: '/',
          };
        const detailState: TraceabilityBrowserHistoryState = {
          ...existingState,
          hmkRfidPath: '/epc/history',
          epcTraceabilityDetailCode: trimmed,
        };
        window.history.pushState(detailState, '', '/epc/history');
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    },
    []
  );

  const returnToListView = useCallback(() => {
    setActiveView('LIST');

    if (typeof window !== 'undefined') {
      const currentState =
        (window.history.state as TraceabilityBrowserHistoryState | null) ?? null;
      if (
        window.location.pathname === '/epc/history' &&
        currentState?.epcTraceabilityDetailCode
      ) {
        window.history.back();
        return;
      }
    }
  }, []);

  const resetTraceabilityViewForListEntry = useCallback(() => {
    setActiveView('LIST');
    setSelectedEpcCode(null);
  }, []);

  const value = useMemo<EpcTraceabilityContextValue>(
    () => ({
      dataset,
      loadError,
      retryLoadDataset,
      activeView,
      selectedEpcCode,
      searchQuery,
      setSearchQuery,
      clearSearchQuery,
      listScrollTop,
      setListScrollTop,
      openEpcDetail,
      returnToListView,
      resetTraceabilityViewForListEntry,
    }),
    [
      dataset,
      loadError,
      retryLoadDataset,
      activeView,
      selectedEpcCode,
      searchQuery,
      setSearchQuery,
      clearSearchQuery,
      listScrollTop,
      openEpcDetail,
      returnToListView,
      resetTraceabilityViewForListEntry,
    ]
  );

  return (
    <EpcTraceabilityContext.Provider value={value}>
      {children}
    </EpcTraceabilityContext.Provider>
  );
};

export function useEpcTraceability(): EpcTraceabilityContextValue {
  const ctx = useContext(EpcTraceabilityContext);
  if (!ctx) {
    throw new Error(
      'useEpcTraceability must be used within an EpcTraceabilityProvider'
    );
  }
  return ctx;
}
