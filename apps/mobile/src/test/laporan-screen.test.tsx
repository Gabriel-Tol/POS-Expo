import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { render, screen, userEvent } from "@testing-library/react-native";
import type { PeriodReportDto } from "@starter/shared/types";
import LaporanScreen from "@/app/laporan";
import type { DailyReport } from "@/features/reports/report";

const mockUseDailyReport = jest.fn();
const mockUsePeriodReport = jest.fn();
const mockUseAdminDailyReport = jest.fn();
const mockUseAdminPeriodReport = jest.fn();
const mockExportPeriodReport =
  jest.fn<
    (
      mode: "week" | "month",
      userId: string,
    ) => Promise<
      { ok: true; method: "shared" | "copied" } | { ok: false; message: string }
    >
  >();
const mockExportAdminPeriodReport = jest.fn();

jest.mock("lucide-react-native", () => ({
  ChevronLeft: () => null,
  ChevronRight: () => null,
  Share2: () => null,
  Users: () => null,
}));
jest.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user-1", role: "user" } } }),
  },
}));
jest.mock("@starter/shared/permissions", () => ({
  roleHasPermission: () => false,
}));
jest.mock("@/features/sync/components/sync-status", () => ({
  SyncStatusBanner: () => null,
}));
jest.mock("@/features/reports/hooks", () => ({
  useDailyReport: () => mockUseDailyReport(),
  usePeriodReport: (mode: "week" | "month") => mockUsePeriodReport(mode),
  useAdminDailyReport: () => mockUseAdminDailyReport(),
  useAdminPeriodReport: (mode: "week" | "month") =>
    mockUseAdminPeriodReport(mode),
}));
jest.mock("@/features/reports/queries", () => ({
  exportPeriodReport: (mode: "week" | "month", userId: string) =>
    mockExportPeriodReport(mode, userId),
  exportAdminPeriodReport: (mode: "week" | "month") =>
    mockExportAdminPeriodReport(mode),
}));

const dailyData: DailyReport = {
  totalOmzet: 24000,
  transactionCount: 1,
  topProducts: [{ name: "Kopi Susu", qty: 2 }],
  transactions: [],
};

const periodData: PeriodReportDto = {
  totalOmzet: 120000,
  transactionCount: 4,
  averageTicket: 30000,
  topProducts: [{ name: "Kopi Susu", qty: 8, revenue: 96000 }],
  dailyBreakdown: [
    { date: "2026-12-14", totalOmzet: 70000, transactionCount: 2 },
    { date: "2026-12-13", totalOmzet: 50000, transactionCount: 2 },
  ],
};

describe("LaporanScreen", () => {
  beforeEach(() => {
    mockUseDailyReport.mockReturnValue({
      data: dailyData,
      isPending: false,
      error: null,
      refetch: jest.fn(),
    });
    mockUsePeriodReport.mockReturnValue({
      data: periodData,
      isPending: false,
      error: null,
      refetch: jest.fn(),
    });
    mockExportPeriodReport.mockReset();
  });

  it("switches to 7 Hari, renders period stats, and surfaces export feedback", async () => {
    mockExportPeriodReport
      .mockResolvedValueOnce({ ok: true, method: "copied" })
      .mockResolvedValueOnce({
        ok: false,
        message: "Terlalu banyak transaksi.",
      });

    await render(<LaporanScreen />);
    const user = userEvent.setup();

    expect(screen.getByTestId("mode-day")).toBeTruthy();
    expect(screen.getByTestId("mode-week")).toBeTruthy();
    expect(screen.getByTestId("mode-month")).toBeTruthy();
    expect(screen.getByTestId("report-date")).toBeTruthy();

    await user.press(screen.getByTestId("mode-week"));

    expect(screen.getByText("120.000", { exact: false })).toBeTruthy();
    expect(screen.getByText("30.000", { exact: false })).toBeTruthy();
    expect(screen.getByText("Paling laris (Top 10)")).toBeTruthy();
    expect(screen.getByText("Rincian per hari")).toBeTruthy();

    await user.press(screen.getByTestId("export-csv"));
    expect(mockExportPeriodReport).toHaveBeenCalledWith("week", "user-1");
    expect(screen.getByTestId("export-feedback").props.children).toContain(
      "Disalin",
    );

    await user.press(screen.getByTestId("export-csv"));
    expect(screen.getByTestId("export-feedback").props.children).toBe(
      "Terlalu banyak transaksi.",
    );
  });
});
