import { describe, expect, it, jest } from "@jest/globals";
import { render, screen, userEvent } from "@testing-library/react-native";
import { SyncStatusBanner } from "@/features/sync/components/sync-status";

const mockUseSyncStatus = jest.fn<
  () => {
    pendingCount: number;
    isSyncing: boolean;
    lastError: string | null;
    syncNow: () => Promise<void>;
  }
>();

jest.mock("lucide-react-native", () => ({
  CloudCheck: () => null,
  CloudUpload: () => null,
  RefreshCw: () => null,
}));
jest.mock("@/features/sync/hooks", () => ({
  useSyncStatus: () => mockUseSyncStatus(),
}));

describe("SyncStatusBanner", () => {
  it("shows Tersinkron when there are no pending transactions", async () => {
    mockUseSyncStatus.mockReturnValue({
      pendingCount: 0,
      isSyncing: false,
      lastError: null,
      syncNow: jest.fn(async () => {}),
    });

    await render(<SyncStatusBanner />);
    expect(screen.getByTestId("sync-status-text").props.children).toBe(
      "Tersinkron",
    );
    expect(screen.queryByTestId("sync-now")).toBeNull();
  });

  it("shows pending count and triggers syncNow on button press", async () => {
    const syncNow = jest.fn(async () => {});
    mockUseSyncStatus.mockReturnValue({
      pendingCount: 3,
      isSyncing: false,
      lastError: null,
      syncNow,
    });

    await render(<SyncStatusBanner />);
    const user = userEvent.setup();
    expect(screen.getByText("Menunggu sync (3)")).toBeTruthy();
    await user.press(screen.getByTestId("sync-now"));
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("displays lastError alert when sync fails", async () => {
    mockUseSyncStatus.mockReturnValue({
      pendingCount: 2,
      isSyncing: false,
      lastError: "Koneksi gagal",
      syncNow: jest.fn(async () => {}),
    });

    await render(<SyncStatusBanner />);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Koneksi gagal")).toBeTruthy();
  });
});
