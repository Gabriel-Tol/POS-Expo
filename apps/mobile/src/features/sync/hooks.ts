import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Network from "expo-network";
import { reportsKeys } from "@/features/reports/queries";
import { authClient, refreshSession } from "@/lib/auth-client";
import { countPendingProducts, countPendingTransactions } from "./store";
import { roleHasPermission } from "@starter/shared/permissions";
import {
  getSyncState,
  resetSyncBackoff,
  runSync,
  setSyncUser,
  subscribeSyncState,
} from "./sync";

export const syncKeys = {
  all: ["sync"] as const,
  pendingCount: (userId: string) => ["sync", "pendingCount", userId] as const,
};

export function usePendingSyncCount(userId?: string) {
  const { data: session } = authClient.useSession();
  const canManageProducts = roleHasPermission(session?.user.role, {
    products: ["manage"],
  });
  return useQuery({
    queryKey: syncKeys.pendingCount(userId ?? ""),
    queryFn: () =>
      canManageProducts
        ? Promise.all([
            countPendingTransactions(userId!),
            countPendingProducts(),
          ]).then(([txns, products]) => txns + products)
        : countPendingTransactions(userId!),
    enabled: Boolean(userId),
    networkMode: "offlineFirst",
  });
}

export function useSyncStatus() {
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id;
  const { data: pendingCount = 0 } = usePendingSyncCount(userId);
  const { isSyncing, lastError } = useSyncExternalStore(
    subscribeSyncState,
    getSyncState,
    getSyncState,
  );

  const syncNow = useCallback(async () => {
    if (!userId) return;
    const canManageProducts = roleHasPermission(session?.user.role, {
      products: ["manage"],
    });
    const res = await runSync(userId, {
      force: true,
      canManageProducts,
      onBatchSynced: () => {
        queryClient.invalidateQueries({ queryKey: syncKeys.all });
        queryClient.invalidateQueries({ queryKey: reportsKeys.all });
        queryClient.invalidateQueries({ queryKey: ["products"] });
      },
    });
    if (res.stoppedReason === "auth") refreshSession();
  }, [queryClient, userId, session?.user.role]);

  return { pendingCount, isSyncing, lastError, syncNow };
}

// Automatically pushes pending transactions on login, foreground resume,
// connectivity recovery, and scheduled backoff timers.
export function useAutoSync(enabled: boolean, userId?: string): void {
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const canManageProducts = roleHasPermission(session?.user.role, {
    products: ["manage"],
  });
  const { nextRetryAt } = useSyncExternalStore(
    subscribeSyncState,
    getSyncState,
    getSyncState,
  );

  const invalidateAfterBatch = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: syncKeys.all });
    queryClient.invalidateQueries({ queryKey: reportsKeys.all });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }, [queryClient]);

  useEffect(() => {
    setSyncUser(enabled && userId ? userId : null);
    if (!enabled || !userId) return;

    const trigger = () => {
      void runSync(userId, {
        onBatchSynced: invalidateAfterBatch,
        canManageProducts,
      }).then((res) => {
        if (res.stoppedReason === "auth") refreshSession();
      });
    };

    trigger();

    const netSub = Network.addNetworkStateListener((state) => {
      if (state.isConnected !== false) {
        resetSyncBackoff();
        trigger();
      }
    });

    const appSub = AppState.addEventListener("change", (appState) => {
      if (appState === "active") trigger();
    });

    return () => {
      netSub.remove();
      appSub.remove();
    };
  }, [enabled, userId, canManageProducts, invalidateAfterBatch]);

  useEffect(() => {
    if (!enabled || !userId || nextRetryAt === null) return;
    const waitMs = Math.max(0, nextRetryAt - Date.now());
    const timer = setTimeout(() => {
      void runSync(userId, {
        onBatchSynced: invalidateAfterBatch,
        canManageProducts,
      }).then((res) => {
        if (res.stoppedReason === "auth") refreshSession();
      });
    }, waitMs);
    return () => clearTimeout(timer);
  }, [enabled, userId, canManageProducts, nextRetryAt, invalidateAfterBatch]);
}
