import { View } from "react-native";
import { CloudCheck, CloudUpload, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useSyncStatus } from "@/features/sync/hooks";

export function SyncStatusBanner() {
  const { pendingCount, isSyncing, lastError, syncNow } = useSyncStatus();

  const statusText = isSyncing
    ? "Menyinkronkan…"
    : pendingCount > 0
      ? `Menunggu sync (${pendingCount})`
      : "Tersinkron";

  const icon = isSyncing
    ? RefreshCw
    : pendingCount > 0
      ? CloudUpload
      : CloudCheck;

  return (
    <View className="gap-1.5 rounded-xl border border-border bg-card px-4 py-3">
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
          <Icon
            as={icon}
            size={18}
            className={
              pendingCount > 0 ? "text-primary" : "text-muted-foreground"
            }
          />
          <Text className="text-sm font-medium" testID="sync-status-text">
            {statusText}
          </Text>
        </View>
        {pendingCount > 0 ? (
          <Button
            variant="outline"
            size="sm"
            testID="sync-now"
            aria-label="Sinkronkan transaksi"
            disabled={isSyncing}
            onPress={() => void syncNow()}
          >
            <Text>{isSyncing ? "Mengirim…" : "Sync sekarang"}</Text>
          </Button>
        ) : null}
      </View>
      {lastError ? (
        <Text className="text-xs text-destructive" role="alert">
          {lastError}
        </Text>
      ) : null}
    </View>
  );
}
