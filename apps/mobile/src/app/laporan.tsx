import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, View } from "react-native";
import { ChevronLeft, ChevronRight, Share2, Users } from "lucide-react-native";
import type { PeriodReportDto } from "@starter/shared/types";
import { ListState } from "@/components/list-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  useAdminPeriodReport,
  useDailyReport,
  usePeriodReport,
} from "@/features/reports/hooks";
import {
  exportAdminPeriodReport,
  exportPeriodReport,
} from "@/features/reports/queries";
import {
  dayKey,
  periodWindow,
  type DailyReport,
  type PeriodMode,
  type ReportTransaction,
} from "@/features/reports/report";
import { SyncStatusBanner } from "@/features/sync/components/sync-status";
import { authClient } from "@/lib/auth-client";
import { formatRupiah } from "@/lib/money";
import { roleHasPermission } from "@starter/shared/permissions";

type ReportMode = "day" | PeriodMode;

const MODES: { id: ReportMode; label: string }[] = [
  { id: "day", label: "Harian" },
  { id: "week", label: "7 Hari" },
  { id: "month", label: "Bulan Ini" },
];

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const shortDateFormat = new Intl.DateTimeFormat("id-ID", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const timeFormat = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
});

function formatLocalDay(yyyyMmDd: string): string {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return shortDateFormat.format(new Date(y, (m ?? 1) - 1, d ?? 1));
}

function periodSubtitle(mode: PeriodMode, now: Date): string {
  const { from, to } = periodWindow(mode, now);
  const start = new Date(from);
  // `to` is exclusive tomorrow midnight, so subtract 1 ms to land on today.
  const end = new Date(Date.parse(to) - 1);
  return `${shortDateFormat.format(start)} – ${shortDateFormat.format(end)}`;
}

export default function LaporanScreen() {
  const { data: session } = authClient.useSession();
  const canReadAnyReports = roleHasPermission(session?.user.role, {
    reports: ["read-any"],
  });
  const [mode, setMode] = useState<ReportMode>("day");
  const [scope, setScope] = useState<"own" | "all">("own");

  const effectiveScope = canReadAnyReports ? scope : "own";

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row gap-2 border-b border-border px-6 py-3">
        {MODES.map((item) => {
          const active = mode === item.id;
          return (
            <Button
              key={item.id}
              testID={`mode-${item.id}`}
              variant={active ? "default" : "outline"}
              size="sm"
              className="flex-1"
              onPress={() => setMode(item.id)}
            >
              <Text>{item.label}</Text>
            </Button>
          );
        })}
      </View>

      {canReadAnyReports && mode !== "day" && (
        <View className="flex-row gap-2 border-b border-border px-6 py-2">
          {(["own", "all"] as const).map((s) => (
            <Button
              key={s}
              variant={effectiveScope === s ? "default" : "outline"}
              size="sm"
              className="flex-1"
              onPress={() => setScope(s)}
            >
              <Text>{s === "own" ? "Saya Saja" : "Semua Kasir"}</Text>
            </Button>
          ))}
        </View>
      )}

      {mode === "day" ? (
        <DailyView />
      ) : (
        <PeriodView key={mode} mode={mode} scope={effectiveScope} />
      )}
    </View>
  );
}

function DailyView() {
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
    <View className="flex-1">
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
                    (d) =>
                      new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1),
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
                    (d) =>
                      new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1),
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

function PeriodView({
  mode,
  scope,
}: {
  mode: PeriodMode;
  scope: "own" | "all";
}) {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;
  const [now] = useState(() => new Date());
  const isAdminScope = scope === "all";
  const adminReport = useAdminPeriodReport(mode, now);
  const ownReport = usePeriodReport(mode, now);
  const report = isAdminScope ? adminReport : ownReport;
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  async function handleExport() {
    if (exporting) return;
    if (!isAdminScope && !userId) return;
    setExporting(true);
    setFeedback(null);
    try {
      const result = isAdminScope
        ? await exportAdminPeriodReport(mode)
        : await exportPeriodReport(mode, userId!);
      if (result.ok) {
        setFeedback({
          text:
            result.method === "copied"
              ? "Disalin ke clipboard (CSV)."
              : "CSV siap dibagikan.",
          isError: false,
        });
      } else {
        setFeedback({ text: result.message, isError: true });
      }
    } catch {
      setFeedback({ text: "Gagal mengekspor CSV.", isError: true });
    } finally {
      setExporting(false);
    }
  }

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-3 p-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Text className="text-center text-sm text-muted-foreground">
        {periodSubtitle(mode, now)}
        {isAdminScope && " · Semua Kasir"}
      </Text>
      <SyncStatusBanner />
      <PeriodSummary report={report.data} loading={report.isPending} />

      <Button
        testID="export-csv"
        variant="outline"
        disabled={(!userId && !isAdminScope) || exporting}
        onPress={() => void handleExport()}
      >
        <Icon as={Share2} size={16} />
        <Text>{exporting ? "Menyiapkan CSV…" : "Ekspor CSV"}</Text>
      </Button>

      {feedback ? (
        <Text
          testID="export-feedback"
          className={
            feedback.isError
              ? "text-center text-sm text-destructive"
              : "text-center text-sm text-muted-foreground"
          }
        >
          {feedback.text}
        </Text>
      ) : null}

      {report.data && report.data.topProducts.length > 0 ? (
        <View className="gap-2 rounded-xl border border-border bg-card px-5 py-4">
          <Text className="text-sm font-semibold">
            Paling laris (Top 10){isAdminScope ? " · Semua Kasir" : ""}
          </Text>
          {report.data.topProducts.map((product) => (
            <View
              key={product.name}
              className="flex-row items-center justify-between gap-3"
            >
              <Text className="flex-1" numberOfLines={1}>
                {product.name}
              </Text>
              <Text className="text-sm text-muted-foreground">
                {product.qty} terjual · {formatRupiah(product.revenue)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="gap-2">
        <Text className="text-sm font-semibold">
          Rincian per hari{isAdminScope ? " · Semua Kasir" : ""}
        </Text>
        {report.data && report.data.dailyBreakdown.length > 0 ? (
          report.data.dailyBreakdown.map((row) => (
            <View
              key={row.date}
              className="flex-row items-center justify-between rounded-xl border border-border bg-card px-5 py-3.5"
            >
              <View>
                <Text className="font-medium">{formatLocalDay(row.date)}</Text>
                <Text className="text-xs text-muted-foreground">
                  {row.transactionCount} transaksi
                </Text>
              </View>
              <Text className="font-semibold text-primary">
                {formatRupiah(row.totalOmzet)}
              </Text>
            </View>
          ))
        ) : (
          <ListState
            loading={report.isPending}
            error={report.error}
            onRetry={() => void report.refetch()}
            empty={
              isAdminScope
                ? "Belum ada transaksi dari kasir manapun pada periode ini."
                : "Belum ada transaksi pada periode ini."
            }
          />
        )}
      </View>

      {isAdminScope && report.data && report.data.cashierBreakdown ? (
        <View className="gap-2">
          <Text className="text-sm font-semibold flex-row items-center gap-2">
            <Icon as={Users} size={14} />
            Per Kasir
          </Text>
          {report.data.cashierBreakdown.map((row) => (
            <View
              key={row.userId}
              className="flex-row items-center justify-between rounded-xl border border-border bg-card px-5 py-3.5"
            >
              <View>
                <Text className="font-medium">{row.name}</Text>
                <Text className="text-xs text-muted-foreground">
                  {row.transactionCount} transaksi
                </Text>
              </View>
              <Text className="font-semibold text-primary">
                {formatRupiah(row.totalOmzet)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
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
      <Text
        className="text-3xl font-semibold text-primary"
        testID="report-total"
      >
        {formatRupiah(report?.totalOmzet ?? 0)}
      </Text>
      <Text className="text-sm text-muted-foreground" testID="report-count">
        {report?.transactionCount ?? 0} transaksi
      </Text>
    </View>
  );
}

function PeriodSummary({
  report,
  loading,
}: {
  report: PeriodReportDto | undefined;
  loading: boolean;
}) {
  return (
    <View className="gap-2 rounded-xl border border-primary/30 bg-secondary px-5 py-5">
      <Text className="text-sm text-muted-foreground">
        {loading ? "Menghitung…" : "Total omzet"}
      </Text>
      <Text
        className="text-3xl font-semibold text-primary"
        testID="period-total"
      >
        {formatRupiah(report?.totalOmzet ?? 0)}
      </Text>
      <Text className="text-sm text-muted-foreground" testID="period-meta">
        {report?.transactionCount ?? 0} transaksi · Rata-rata{" "}
        {formatRupiah(report?.averageTicket ?? 0)}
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
