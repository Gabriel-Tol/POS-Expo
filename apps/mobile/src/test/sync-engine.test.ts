import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { SyncTransactionsResult } from "@starter/shared/types";
import type { SyncTransactionInput } from "@starter/shared/validators/transactions";
import { ApiError } from "@/lib/api/client";
import {
  getSyncState,
  resetSyncBackoff,
  runSync,
} from "@/features/sync/sync";

const mockListPending =
  jest.fn<(userId: string, limit?: number) => Promise<SyncTransactionInput[]>>();
const mockMarkSynced = jest.fn<(ids: string[]) => Promise<void>>();
const mockPushBatch =
  jest.fn<(txns: SyncTransactionInput[]) => Promise<SyncTransactionsResult>>();

jest.mock("@/lib/auth-client", () => ({
  authClient: { getCookie: jest.fn(async () => null) },
  refreshSession: jest.fn(),
}));
jest.mock("@/features/sync/store", () => ({
  listPendingTransactions: (userId: string, limit?: number) =>
    mockListPending(userId, limit),
  markTransactionsSynced: (ids: string[]) => mockMarkSynced(ids),
}));
jest.mock("@/features/sync/api", () => ({
  pushTransactionsBatch: (txns: SyncTransactionInput[]) => mockPushBatch(txns),
}));

function makeInput(n: number): SyncTransactionInput {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id,
    noReceipt: `TRX-${n}`,
    total: 10000,
    amountPaid: 10000,
    change: 0,
    soldAt: "2026-12-07T08:00:00.000Z",
    items: [
      {
        productId: null,
        productName: "Kopi",
        price: 10000,
        qty: 1,
      },
    ],
  };
}

describe("runSync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    resetSyncBackoff();
  });

  it("pushes pending transactions in batches and marks accepted + duplicates as synced", async () => {
    const firstBatch = Array.from({ length: 25 }, (_, i) => makeInput(i + 1));
    const secondBatch = Array.from({ length: 5 }, (_, i) => makeInput(i + 26));
    mockListPending
      .mockResolvedValueOnce(firstBatch)
      .mockResolvedValueOnce(secondBatch)
      .mockResolvedValueOnce([]);

    mockPushBatch
      .mockResolvedValueOnce({
        accepted: firstBatch.slice(0, 24).map((t) => t.id),
        duplicates: [firstBatch[24].id],
      })
      .mockResolvedValueOnce({
        accepted: secondBatch.map((t) => t.id),
        duplicates: [],
      });

    const onBatchSynced = jest.fn();
    const res = await runSync("user-a", { onBatchSynced });

    expect(res).toEqual({ synced: 30, stoppedReason: "idle" });
    expect(mockPushBatch).toHaveBeenCalledTimes(2);
    expect(mockMarkSynced).toHaveBeenCalledTimes(2);
    expect(onBatchSynced).toHaveBeenCalledTimes(2);
    expect(getSyncState()).toMatchObject({
      isSyncing: false,
      lastError: null,
      nextRetryAt: null,
    });
  });

  it("shares the in-flight promise across concurrent calls", async () => {
    const batch = [makeInput(1)];
    let resolvePush!: (value: SyncTransactionsResult) => void;
    let markCalled!: () => void;
    const pushStarted = new Promise<void>((resolve) => {
      markCalled = resolve;
    });
    mockListPending.mockResolvedValueOnce(batch).mockResolvedValueOnce([]);
    mockPushBatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePush = resolve;
          markCalled();
        }),
    );

    const p1 = runSync("user-a");
    const p2 = runSync("user-a");
    await pushStarted;
    resolvePush({ accepted: [batch[0].id], duplicates: [] });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ synced: 1, stoppedReason: "idle" });
    expect(r2).toEqual({ synced: 1, stoppedReason: "idle" });
    expect(mockPushBatch).toHaveBeenCalledTimes(1);
  });

  it("stops immediately without looping when server omits an ID from accepted and duplicates", async () => {
    const batch = [makeInput(1), makeInput(2)];
    mockListPending.mockResolvedValueOnce(batch);
    mockPushBatch.mockResolvedValueOnce({
      accepted: [batch[0].id],
      duplicates: [],
    });

    const res = await runSync("user-a");
    expect(res).toEqual({ synced: 1, stoppedReason: "unacknowledged" });
    expect(mockMarkSynced).toHaveBeenCalledWith([batch[0].id]);
    expect(mockListPending).toHaveBeenCalledTimes(1);
    expect(getSyncState().lastError).toBeTruthy();
  });

  it("stops with client_error on 422 without deleting local rows or scheduling backoff", async () => {
    mockListPending.mockResolvedValueOnce([makeInput(1)]);
    mockPushBatch.mockRejectedValueOnce(
      new ApiError(422, "VALIDATION_ERROR", "Total tidak valid."),
    );

    const res = await runSync("user-a");
    expect(res).toEqual({ synced: 0, stoppedReason: "client_error" });
    expect(mockMarkSynced).not.toHaveBeenCalled();
    expect(getSyncState()).toMatchObject({
      isSyncing: false,
      lastError: "Total tidak valid.",
      nextRetryAt: null,
    });
  });

  it("stops with auth on 401 without scheduling backoff", async () => {
    mockListPending.mockResolvedValueOnce([makeInput(1)]);
    mockPushBatch.mockRejectedValueOnce(
      new ApiError(401, "UNAUTHORIZED", "Sign in to continue."),
    );

    const res = await runSync("user-a");
    expect(res).toEqual({ synced: 0, stoppedReason: "auth" });
    expect(mockMarkSynced).not.toHaveBeenCalled();
    expect(getSyncState().nextRetryAt).toBeNull();
  });

  it("applies exponential backoff (5s -> 15s -> 45s -> 120s cap) on transient errors and skips until due", async () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    const networkErr = new ApiError(0, "NETWORK_ERROR", "Offline");

    const expectedDelays = [5_000, 15_000, 45_000, 120_000, 120_000];
    for (const delay of expectedDelays) {
      mockListPending.mockResolvedValueOnce([makeInput(1)]);
      mockPushBatch.mockRejectedValueOnce(networkErr);

      const res = await runSync("user-a", { force: true });
      expect(res.stoppedReason).toBe("transient_error");
      expect(getSyncState().nextRetryAt).toBe(1_000_000 + delay);
    }

    // Calling without force while backoff is active skips network call.
    nowSpy.mockReturnValue(1_010_000);
    const skipped = await runSync("user-a");
    expect(skipped).toEqual({ synced: 0, stoppedReason: "transient_error" });
    expect(mockPushBatch).toHaveBeenCalledTimes(expectedDelays.length);
  });
});
