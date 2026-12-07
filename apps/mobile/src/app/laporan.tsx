import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { ListState } from "@/components/list-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useDailyReport } from "@/features/reports/hooks";
import {
  dayKey,
  type DailyReport,
  type ReportTransaction,
} from "@/features/reports/report";
import { SyncStatusBanner } from "@/features/sync/components/sync-status";
import { formatRupiah } from "@/lib/money";

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
});

export default function LaporanScreen() {
  const [day, setDay] = useState(() => new Date());
  const [detail, setDetail] = useState<ReportTransaction | null>(null);
  const report = useDailyReport(day);
  const isToday = dayKey(day) === dayKey(new Date());

  const empty = useMemo(
    () =>
      report.data && report.data.transactions.length === 0
        ? "Belum ada transaksi pada tanggal ini."
        : null,
    [report.data],
  );

  return (
    <View className="flex-1 bg-background">
      <FlatList
        contentContainerClassName="gap-3 p-6"
        contentInsetAdjustmentBehavior="automatic"
        data={report.data?.transactions ?? []}
        keyExtractor={(txn) => txn.id}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setDetail(item)}
            testID={`txn-${item.no_receipt}`}
            className="rounded-xl border border-border bg-card px-5 py-4 active:bg-accent"
          >
            <View className="flex-row items-center justify-between gap-3">
              <View className="min-w-0 flex-1">
                <Text className="font-medium">{item.no_receipt}</Text>
                <Text className="mt-0.5 text-xs text-muted-foreground">
                  {timeFormat.format(new Date(item.sold_at))} ·{" "}
                  {item.items.length} jenis produk ·{" "}
                  {item.sync_status === "pending" ? "Pending" : "Tersinkron"}
                </Text>
              </View>
              <Text className="font-semibold text-primary">
                {formatRupiah(item.total)}
              </Text>
            </View>
          </Pressable>
        )}
        ListHeaderComponent={
          <View className="gap-3">
            <View className="flex-row items-center justify-between gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label="Hari sebelumnya"
                onPress={() =>
                  setDay(
                    (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1),
                  )
                }
              >
                <Icon as={ChevronLeft} size={16} />
              </Button>
              <Text
                className="flex-1 text-center font-medium"
                testID="report-date"
              >
                {dateFormat.format(day)}
              </Text>
              <Button
                variant="outline"
                size="icon"
                aria-label="Hari berikutnya"
                disabled={isToday}
                onPress={() =>
                  setDay(
                    (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1),
                  )
                }
              >
                <Icon as={ChevronRight} size={16} />
              </Button>
            </View>

            <SyncStatusBanner />
            <Summary report={report.data} loading={report.isPending} />
            {report.data && report.data.topProducts.length > 0 ? (
              <View className="gap-2 rounded-xl border border-border bg-card px-5 py-4">
                <Text className="text-sm font-semibold">Paling laris</Text>
                {report.data.topProducts.map((product) => (
                  <View
                    key={product.name}
                    className="flex-row justify-between gap-3"
                  >
                    <Text className="flex-1" numberOfLines={1}>
                      {product.name}
                    </Text>
                    <Text className="text-sm text-muted-foreground">
                      {product.qty} terjual
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
            <Text className="text-sm font-semibold">Transaksi</Text>
          </View>
        }
        ListEmptyComponent={
          <ListState
            loading={report.isPending}
            error={report.error}
            onRetry={() => void report.refetch()}
            empty={empty ?? "Belum ada transaksi."}
          />
        }
      />

      <Modal
        visible={detail !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDetail(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/50 p-6">
          <View className="w-full max-w-sm gap-4 rounded-2xl border border-border bg-background p-6">
            <Text className="text-center text-lg font-semibold">
              {detail?.no_receipt}
            </Text>
            {detail ? (
              <>
                <View className="gap-2">
                  {detail.items.map((item) => (
                    <View
                      key={item.name}
                      className="flex-row justify-between gap-3"
                    >
                      <Text className="flex-1" numberOfLines={1}>
                        {item.qty}× {item.name}
                      </Text>
                      <Text className="text-muted-foreground">
                        {formatRupiah(item.price * item.qty)}
                      </Text>
                    </View>
                  ))}
                </View>
                <View className="gap-1 border-t border-border pt-3">
                  <DetailRow label="Total" value={formatRupiah(detail.total)} />
                  <DetailRow
                    label="Diterima"
                    value={formatRupiah(detail.amount_paid)}
                  />
                  <DetailRow
                    label="Kembalian"
                    value={formatRupiah(detail.change)}
                  />
                </View>
              </>
            ) : null}
            <Button testID="detail-close" onPress={() => setDetail(null)}>
              <Text>Tutup</Text>
            </Button>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Summary({
  report,
  loading,
}: {
  report: DailyReport | undefined;
  loading: boolean;
}) {
  return (
    <View className="gap-3 rounded-xl border border-primary/30 bg-secondary px-5 py-5">
      <Text className="text-sm text-muted-foreground">
        {loading ? "Menghitung…" : "Total omzet"}
      </Text>
      <Text className="text-3xl font-semibold text-primary" testID="report-total">
        {formatRupiah(report?.totalOmzet ?? 0)}
      </Text>
      <Text className="text-sm text-muted-foreground" testID="report-count">
        {report?.transactionCount ?? 0} transaksi
      </Text>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between">
      <Text className="text-muted-foreground">{label}</Text>
      <Text className="font-medium">{value}</Text>
    </View>
  );
}
