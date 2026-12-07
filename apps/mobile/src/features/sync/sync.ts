import { ApiError, errorMessage } from "@/lib/api/client";
import { pushTransactionsBatch } from "./api";
import { listPendingTransactions, markTransactionsSynced } from "./store";

export type SyncStoppedReason =
  | "idle"
  | "offline"
  | "unacknowledged"
  | "auth"
  | "client_error"
  | "transient_error";

export type SyncRunResult = {
  synced: number;
  stoppedReason: SyncStoppedReason;
};

export type SyncState = {
  isSyncing: boolean;
  lastError: string | null;
  nextRetryAt: number | null;
};

const BATCH_SIZE = 25;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 120_000;

let state: SyncState = { isSyncing: false, lastError: null, nextRetryAt: null };
let retryAttempt = 0;
let inFlight: Promise<SyncRunResult> | null = null;
const listeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSyncState(): SyncState {
  return state;
}

export function resetSyncBackoff(): void {
  retryAttempt = 0;
  if (state.nextRetryAt !== null || state.lastError !== null) {
    setState({ nextRetryAt: null, lastError: null });
  }
}

export async function runSync(
  userId: string,
  options?: { force?: boolean; onBatchSynced?: () => void },
): Promise<SyncRunResult> {
  if (!userId) return { synced: 0, stoppedReason: "auth" };
  if (inFlight) return inFlight;

  const nextRetry = state.nextRetryAt;
  if (!options?.force && nextRetry !== null && Date.now() < nextRetry) {
    return { synced: 0, stoppedReason: "transient_error" };
  }

  const task = (async (): Promise<SyncRunResult> => {
    setState({ isSyncing: true, lastError: null });
    let synced = 0;
    try {
      while (true) {
        const batch = await listPendingTransactions(userId, BATCH_SIZE);
        if (batch.length === 0) {
          retryAttempt = 0;
          setState({ isSyncing: false, lastError: null, nextRetryAt: null });
          return { synced, stoppedReason: "idle" };
        }

        const res = await pushTransactionsBatch(batch);
        const sentIds = new Set(batch.map((t) => t.id));
        const acknowledged = Array.from(
          new Set(
            [...res.accepted, ...res.duplicates].filter((id) =>
              sentIds.has(id),
            ),
          ),
        );

        if (acknowledged.length > 0) {
          await markTransactionsSynced(acknowledged);
          synced += acknowledged.length;
          options?.onBatchSynced?.();
        }

        // Stop immediately if any transaction in the batch was not acknowledged,
        // so we never enter a tight loop against a mismatched server response.
        if (acknowledged.length < batch.length) {
          setState({
            isSyncing: false,
            lastError: "Sebagian transaksi belum dapat disinkronkan.",
            nextRetryAt: null,
          });
          return { synced, stoppedReason: "unacknowledged" };
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setState({ isSyncing: false, nextRetryAt: null });
        return { synced, stoppedReason: "auth" };
      }

      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        setState({
          isSyncing: false,
          lastError: errorMessage(error),
          nextRetryAt: null,
        });
        return { synced, stoppedReason: "client_error" };
      }

      retryAttempt += 1;
      const delay = Math.min(
        BASE_BACKOFF_MS * 3 ** (retryAttempt - 1),
        MAX_BACKOFF_MS,
      );
      setState({
        isSyncing: false,
        lastError:
          error instanceof ApiError
            ? errorMessage(error)
            : "Gagal menyinkronkan transaksi. Coba lagi nanti.",
        nextRetryAt: Date.now() + delay,
      });
      return { synced, stoppedReason: "transient_error" };
    } finally {
      inFlight = null;
    }
  })();

  inFlight = task;
  return task;
}

export async function triggerSync(
  userId: string,
  options?: { force?: boolean; onBatchSynced?: () => void },
): Promise<void> {
  await runSync(userId, options);
}
