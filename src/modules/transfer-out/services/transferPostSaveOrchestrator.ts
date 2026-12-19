import { TransferDocument, TransferStatus } from '../../../domain/models/transfer';
import { P1_ROUTE_PATHS } from '../p1Routes';
import { TransferMutationResult } from './transferOutboundService';

export type PostSaveActionIntent =
  | 'SAVE_DRAFT_OPEN_DETAIL'
  | 'SAVE_DRAFT_EXIT'
  | 'COMPLETE_OUTBOUND_OPEN_DETAIL';

export interface PostSaveNavigationTarget {
  documentId: string;
  documentCode: string;
  status: TransferStatus;
  targetPath: `/${string}`;
  intent: PostSaveActionIntent;
}

export type PostSaveExecutionOutcome =
  | {
      phase: 'PERSISTENCE_FAILED';
      mutation: TransferMutationResult;
      navigationAttempted: false;
      preservedTarget: null;
    }
  | {
      phase: 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED';
      mutation: TransferMutationResult & { document: TransferDocument };
      navigationAttempted: true;
      target: PostSaveNavigationTarget;
    }
  | {
      phase: 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED';
      mutation: TransferMutationResult & { document: TransferDocument };
      navigationAttempted: true;
      target: PostSaveNavigationTarget;
      navigationErrorMessage: string;
    };

/**
 * Shared P1 post-save / post-completion navigation orchestrator (Phase 08 Refinement #07).
 * Guarantees strict separation between:
 * - PERSISTENCE_FAILED (working data stays intact; retry runs business persistence)
 * - PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED (persisted document identity is preserved;
 *   user can open the persisted detail directly WITHOUT re-running business mutation or creating duplicates)
 * - PERSISTENCE_AND_NAVIGATION_SUCCEEDED (canonical persisted document detail opened cleanly)
 */
export function resolvePostSaveDestination(
  document: TransferDocument,
  intent: PostSaveActionIntent
): PostSaveNavigationTarget {
  if (intent === 'COMPLETE_OUTBOUND_OPEN_DETAIL') {
    return {
      documentId: document.id,
      documentCode: document.documentCode,
      status: document.status,
      targetPath: P1_ROUTE_PATHS.READONLY_DETAIL,
      intent,
    };
  }
  if (intent === 'SAVE_DRAFT_EXIT') {
    return {
      documentId: document.id,
      documentCode: document.documentCode,
      status: document.status,
      targetPath: P1_ROUTE_PATHS.LIST,
      intent,
    };
  }
  // Explicit Lưu tạm CTA opens persisted Draft Detail (TransferEditorScreen bound to persisted Draft ID)
  return {
    documentId: document.id,
    documentCode: document.documentCode,
    status: document.status,
    targetPath: P1_ROUTE_PATHS.EDITOR,
    intent,
  };
}

export function executePostSaveNavigationOrchestration(params: {
  intent: PostSaveActionIntent;
  runPersistence: () => TransferMutationResult;
  navigate: (targetPath: `/${string}`) => void;
  onPreserveNavigationTarget?: (target: PostSaveNavigationTarget) => void;
}): PostSaveExecutionOutcome {
  const mutation = params.runPersistence();
  if (!mutation.success || !mutation.document) {
    return {
      phase: 'PERSISTENCE_FAILED',
      mutation,
      navigationAttempted: false,
      preservedTarget: null,
    };
  }

  const target = resolvePostSaveDestination(mutation.document, params.intent);
  params.onPreserveNavigationTarget?.(target);

  try {
    params.navigate(target.targetPath);
    return {
      phase: 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED',
      mutation: mutation as TransferMutationResult & {
        document: TransferDocument;
      },
      navigationAttempted: true,
      target,
    };
  } catch (err) {
    const navigationErrorMessage =
      err instanceof Error && err.message
        ? err.message
        : `Phiếu ${target.documentCode} đã được lưu thành công nhưng không thể tự động chuyển màn hình.`;
    return {
      phase: 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED',
      mutation: mutation as TransferMutationResult & {
        document: TransferDocument;
      },
      navigationAttempted: true,
      target,
      navigationErrorMessage,
    };
  }
}
