import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type {
  ProductDto,
  SyncProductsResult,
  SyncTransactionsResult,
} from "@starter/shared/types";
import type { SyncProductItemInput } from "@starter/shared/validators/products";
import type { SyncTransactionInput } from "@starter/shared/validators/transactions";
import { ApiError } from "@/lib/api/client";
import {
  getSyncState,
  resetSyncBackoff,
  runSync,
  setSyncUser,
} from "@/features/sync/sync";

const mockListPending =
  jest.fn<
    (userId: string, limit?: number) => Promise<SyncTransactionInput[]>
  >();
const mockMarkSynced = jest.fn<(ids: string[]) => Promise<void>>();
const mockPushBatch =
  jest.fn<
    (
      txns: SyncTransactionInput[],
      signal?: AbortSignal,
    ) => Promise<SyncTransactionsResult>
  >();
const mockListPendingProducts =
  jest.fn<(limit?: number) => Promise<SyncProductItemInput[]>>();
const mockMarkProductsSynced = jest.fn<(ids: string[]) => Promise<void>>();
const mockApplyServerCatalog =
  jest.fn<(items: ProductDto[]) => Promise<void>>();
const mockPushProductsBatch =
  jest.fn<
    (
      products: SyncProductItemInput[],
      signal?: AbortSignal,
    ) => Promise<SyncProductsResult>
  >();
const mockFetchServerCatalog =
  jest.fn<(signal?: AbortSignal) => Promise<ProductDto[]>>();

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
  pushTransactionsBatch: (txns: SyncTransactionInput[], signal?: AbortSignal) =>
    mockPushBatch(txns, signal),
}));
jest.mock("@/features/products/store", () => ({
  listPendingProducts: (limit?: number) => mockListPendingProducts(limit),
  markProductsSynced: (ids: string[]) => mockMarkProductsSynced(ids),
  applyServerCatalog: (items: ProductDto[]) => mockApplyServerCatalog(items),
}));
jest.mock("@/features/products/api", () => ({
  pushProductsBatch: (products: SyncProductItemInput[], signal?: AbortSignal) =>
    mockPushProductsBatch(products, signal),
  fetchServerCatalog: (signal?: AbortSignal) => mockFetchServerCatalog(signal),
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
    mockListPendingProducts.mockReset();
    mockFetchServerCatalog.mockReset();
    mockPushProductsBatch.mockReset();
    mockMarkProductsSynced.mockReset();
    mockApplyServerCatalog.mockReset();
    mockListPendingProducts.mockResolvedValue([]);
    mockFetchServerCatalog.mockResolvedValue([]);
    setSyncUser(null);
  });

  it("pushes pending transactions in batches and marks accepted + duplicates as synced", async () => {
    const firstBatch = Array.from({ length: 25 }, (_, i) => makeInput(i + 1));
    const secondBatch = Array.from({ length: 5 }, (_, i) => makeInput(i + 26));
    mockListPending
      .mockResolvedValueOnce(firstBatch)
      .mockResolvedValueOnce(secondBatch)
      .mockResolvedValueOnce([]);
    mockFetchServerCatalog.mockResolvedValueOnce([]);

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
    // onBatchSynced called for: 2 transaction batches + 1 catalog pull
    expect(onBatchSynced).toHaveBeenCalledTimes(3);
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

  it("keeps 4xx auto-retry paused across network reconnect until forced or resumed", async () => {
    mockListPending.mockResolvedValueOnce([makeInput(1)]);
    mockPushBatch.mockRejectedValueOnce(
      new ApiError(422, "VALIDATION_ERROR", "Total tidak valid."),
    );

    await runSync("user-a");
    resetSyncBackoff();
    const skipped = await runSync("user-a");
    expect(skipped).toEqual({ synced: 0, stoppedReason: "client_error" });
    expect(mockPushBatch).toHaveBeenCalledTimes(1);

    mockListPending
      .mockResolvedValueOnce([makeInput(1)])
      .mockResolvedValueOnce([]);
    mockPushBatch.mockResolvedValueOnce({
      accepted: [makeInput(1).id],
      duplicates: [],
    });
    const forced = await runSync("user-a", { force: true });
    expect(forced).toEqual({ synced: 1, stoppedReason: "idle" });
  });

  it("aborts in-flight sync on account switch and never marks User A rows synced", async () => {
    const txnA = makeInput(1);
    const txnB = makeInput(2);
    let resolveUserAPush!: (value: SyncTransactionsResult) => void;
    let userASignal: AbortSignal | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });

    mockListPending.mockResolvedValueOnce([txnA]);
    mockPushBatch.mockImplementationOnce((_txns, signal) => {
      userASignal = signal;
      markStarted();
      return new Promise((resolve) => {
        resolveUserAPush = resolve;
      });
    });

    const pUserA = runSync("user-a");
    await started;

    mockListPending.mockResolvedValueOnce([txnB]).mockResolvedValueOnce([]);
    mockPushBatch.mockResolvedValueOnce({
      accepted: [txnB.id],
      duplicates: [],
    });

    setSyncUser("user-b");
    expect(userASignal?.aborted).toBe(true);

    const resB = await runSync("user-b");
    resolveUserAPush({ accepted: [txnA.id], duplicates: [] });
    const resA = await pUserA;

    expect(resB).toEqual({ synced: 1, stoppedReason: "idle" });
    expect(resA).toEqual({ synced: 0, stoppedReason: "auth" });
    expect(mockMarkSynced).toHaveBeenCalledTimes(1);
    expect(mockMarkSynced).toHaveBeenCalledWith([txnB.id]);
  });

  it("pushes pending products and pulls catalog when canManageProducts is true", async () => {
    const pendingProduct: SyncProductItemInput = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Kopi Susu",
      price: 15000,
      stock: 10,
      deletedAt: null,
      updatedAt: "2026-12-14T10:00:00.000Z",
    };
    const serverCatalog: ProductDto[] = [
      {
        ...pendingProduct,
        createdAt: "2026-12-14T10:00:00.000Z",
      },
    ];
    mockListPending.mockResolvedValueOnce([]);
    mockListPendingProducts
      .mockResolvedValueOnce([pendingProduct])
      .mockResolvedValueOnce([]);
    mockPushProductsBatch.mockResolvedValueOnce({
      accepted: [pendingProduct.id],
    });
    mockFetchServerCatalog.mockResolvedValueOnce(serverCatalog);
    mockMarkProductsSynced.mockResolvedValueOnce(undefined);
    mockApplyServerCatalog.mockResolvedValueOnce(undefined);

    const onBatchSynced = jest.fn();
    const res = await runSync("admin-1", {
      canManageProducts: true,
      onBatchSynced,
    });
    expect(res).toEqual({ synced: 0, stoppedReason: "idle" }); // synced only counts txns
    expect(mockPushProductsBatch).toHaveBeenCalledWith(
      [pendingProduct],
      expect.any(Object),
    );
    expect(mockMarkProductsSynced).toHaveBeenCalledWith([pendingProduct.id]);
    expect(mockFetchServerCatalog).toHaveBeenCalledTimes(1);
    expect(mockApplyServerCatalog).toHaveBeenCalledWith(serverCatalog);
    // onBatchSynced called for: product batch + catalog pull
    expect(onBatchSynced).toHaveBeenCalledTimes(2);
  });

  it("skips product push for non-admin cashiers and still pulls shared catalog", async () => {
    const serverCatalog: ProductDto[] = [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Roti Bakar",
        price: 12000,
        stock: 5,
        deletedAt: null,
        createdAt: "2026-12-14T09:00:00.000Z",
        updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ];
    mockListPending.mockResolvedValueOnce([]);
    mockFetchServerCatalog.mockResolvedValueOnce(serverCatalog);

    const res = await runSync("kasir-1", { canManageProducts: false });

    expect(res).toEqual({ synced: 0, stoppedReason: "idle" });
    expect(mockListPendingProducts).not.toHaveBeenCalled();
    expect(mockPushProductsBatch).not.toHaveBeenCalled();
    expect(mockFetchServerCatalog).toHaveBeenCalledTimes(1);
    expect(mockApplyServerCatalog).toHaveBeenCalledWith(serverCatalog);
  });
});
