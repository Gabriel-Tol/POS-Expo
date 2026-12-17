import { ApiError, errorMessage } from "@/lib/api/client";
import { pushTransactionsBatch } from "./api";
import { listPendingTransactions, markTransactionsSynced } from "./store";
import {
  applyServerCatalog,
  listPendingProducts,
  markProductsSynced,
} from "@/features/products/store";
import { fetchServerCatalog, pushProductsBatch } from "@/features/products/api";

export type SyncStoppedReason =
  "idle" | "unacknowledged" | "auth" | "client_error" | "transient_error";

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
let activeUserId: string | null = null;
let generation = 0;
let retryAttempt = 0;
let autoRetryPausedReason: "unacknowledged" | "client_error" | null = null;
let rerunRequested = false;
let inFlight: Promise<SyncRunResult> | null = null;
let inFlightUserId: string | null = null;
let inFlightController: AbortController | null = null;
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

export function setSyncUser(userId: string | null): void {
  if (userId === activeUserId) return;
  activeUserId = userId;
  generation += 1;
  inFlightController?.abort();
  inFlightController = null;
  inFlight = null;
  inFlightUserId = null;
  rerunRequested = false;
  retryAttempt = 0;
  autoRetryPausedReason = null;
  setState({ isSyncing: false, lastError: null, nextRetryAt: null });
}

export function resetSyncBackoff(options?: {
  resumeAutoRetry?: boolean;
}): void {
  retryAttempt = 0;
  if (options?.resumeAutoRetry) {
    autoRetryPausedReason = null;
  }
  if (
    !autoRetryPausedReason &&
    (state.nextRetryAt !== null || state.lastError !== null)
  ) {
    setState({ nextRetryAt: null, lastError: null });
  }
}

export async function runSync(
  userId: string,
  options?: {
    force?: boolean;
    rerunIfActive?: boolean;
    canManageProducts?: boolean;
    onBatchSynced?: () => void;
  },
): Promise<SyncRunResult> {
  if (!userId) return { synced: 0, stoppedReason: "auth" };
  if (activeUserId !== userId) {
    setSyncUser(userId);
  }

  if (inFlight && inFlightUserId === userId) {
    if (options?.force || options?.rerunIfActive) {
      rerunRequested = true;
    }
    return inFlight;
  }

  if (!options?.force && autoRetryPausedReason) {
    return { synced: 0, stoppedReason: autoRetryPausedReason };
  }

  const nextRetry = state.nextRetryAt;
  if (!options?.force && nextRetry !== null && Date.now() < nextRetry) {
    return { synced: 0, stoppedReason: "transient_error" };
  }

  if (options?.force) {
    autoRetryPausedReason = null;
  }

  const canManageProducts = options?.canManageProducts ?? false;

  const runGen = generation;
  const controller = new AbortController();
  inFlightUserId = userId;
  inFlightController = controller;

  const task = (async (): Promise<SyncRunResult> => {
    setState({ isSyncing: true, lastError: null });
    let synced = 0;
    try {
      // Step 1: Push pending transactions
      while (true) {
        if (runGen !== generation) {
          return { synced, stoppedReason: "auth" };
        }
        const batch = await listPendingTransactions(userId, BATCH_SIZE);
        if (runGen !== generation) {
          return { synced, stoppedReason: "auth" };
        }
        if (batch.length === 0) {
          if (rerunRequested) {
            rerunRequested = false;
            continue;
          }
          break; // move to product sync
        }

        const res = await pushTransactionsBatch(batch, controller.signal);
        if (runGen !== generation) {
          return { synced, stoppedReason: "auth" };
        }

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
          if (runGen === generation) options?.onBatchSynced?.();
        }

        // Stop immediately if any transaction in the batch was not acknowledged,
        // so we never enter a tight loop against a mismatched server response.
        if (acknowledged.length < batch.length) {
          autoRetryPausedReason = "unacknowledged";
          setState({
            isSyncing: false,
            lastError: "Sebagian transaksi belum dapat disinkronkan.",
            nextRetryAt: null,
          });
          return { synced, stoppedReason: "unacknowledged" };
        }
      }

      // Step 2: Push pending products (admin only)
      if (canManageProducts) {
        while (true) {
          if (runGen !== generation) {
            return { synced, stoppedReason: "auth" };
          }
          const productBatch = await listPendingProducts(BATCH_SIZE);
          if (runGen !== generation) {
            return { synced, stoppedReason: "auth" };
          }
          if (productBatch.length === 0) break;

          const prodRes = await pushProductsBatch(
            productBatch,
            controller.signal,
          );
          if (runGen !== generation) {
            return { synced, stoppedReason: "auth" };
          }

          const acknowledgedProd = Array.from(
            new Set(
              prodRes.accepted.filter((id) =>
                productBatch.some((p) => p.id === id),
              ),
            ),
          );

          if (acknowledgedProd.length > 0) {
            await markProductsSynced(acknowledgedProd);
            if (runGen === generation) options?.onBatchSynced?.();
          }

          if (acknowledgedProd.length < productBatch.length) {
            autoRetryPausedReason = "unacknowledged";
            setState({
              isSyncing: false,
              lastError: "Sebagian produk belum dapat disinkronkan.",
              nextRetryAt: null,
            });
            return { synced, stoppedReason: "unacknowledged" };
          }
        }
      }

      // Step 3: Pull server catalog
      if (runGen !== generation) {
        return { synced, stoppedReason: "auth" };
      }
      const serverCatalog = await fetchServerCatalog(controller.signal);
      if (runGen !== generation) {
        return { synced, stoppedReason: "auth" };
      }
      await applyServerCatalog(serverCatalog);
      if (runGen === generation) options?.onBatchSynced?.();

      retryAttempt = 0;
      autoRetryPausedReason = null;
      setState({ isSyncing: false, lastError: null, nextRetryAt: null });
      return { synced, stoppedReason: "idle" };
    } catch (error) {
      if (runGen !== generation) {
        return { synced, stoppedReason: "auth" };
      }

      if (error instanceof ApiError && error.status === 401) {
        setState({ isSyncing: false, nextRetryAt: null });
        return { synced, stoppedReason: "auth" };
      }

      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        autoRetryPausedReason = "client_error";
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
      if (inFlightController === controller) {
        inFlight = null;
        inFlightUserId = null;
        inFlightController = null;
        rerunRequested = false;
      }
    }
  })();

  inFlight = task;
  return task;
}

export async function triggerSync(
  userId: string,
  options?: {
    force?: boolean;
    onBatchSynced?: () => void;
    canManageProducts?: boolean;
  },
): Promise<void> {
  await runSync(userId, options);
}
