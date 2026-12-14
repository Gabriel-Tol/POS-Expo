import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { agent, originHeader, signUp } from "./helpers";

const app = createApp();

function makeTxn(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    noReceipt: `TRX-261214-${Math.floor(Math.random() * 100000)}`,
    total: 24000,
    amountPaid: 50000,
    change: 26000,
    soldAt: "2026-12-14T08:00:00.000Z",
    items: [
      {
        productId: randomUUID(),
        productName: "Kopi Susu",
        price: 12000,
        qty: 2,
      },
    ],
    ...overrides,
  };
}

describe("Reports API", () => {
  it("requires an authenticated session and returns JSON 401", async () => {
    const client = agent(app);
    const response = await client
      .get("/api/reports/daily")
      .query({
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T17:00:00.000Z",
      })
      .set(originHeader);
    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: "UNAUTHORIZED", message: "Sign in to continue." },
    });
    expect(response.headers["cache-control"]).toContain("no-store");
  });

  it("rejects invalid query params with 422", async () => {
    const client = agent(app);
    await signUp(client);

    for (const query of [
      {},
      { from: "2026-12-14T00:00:00.000Z", to: "2026-12-14T00:00:00.000Z" },
      { from: "2026-12-14T10:00:00.000Z", to: "2026-12-14T09:00:00.000Z" },
      { from: "2026-12-13T17:00:00.000Z", to: "2026-12-14T18:00:00.000Z" },
      {
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T17:00:00.000Z",
        userId: "other",
      },
    ]) {
      const response = await client
        .get("/api/reports/daily")
        .query(query)
        .set(originHeader);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("returns empty daily report when no transactions exist in window", async () => {
    const client = agent(app);
    await signUp(client);

    const response = await client
      .get("/api/reports/daily")
      .query({
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T17:00:00.000Z",
      })
      .set(originHeader);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        totalOmzet: 0,
        transactionCount: 0,
        topProducts: [],
        transactions: [],
      },
    });
  });

  it("aggregates only the authenticated user's transactions in [from, to)", async () => {
    const userA = agent(app);
    const userB = agent(app);
    await signUp(userA, "User A");
    await signUp(userB, "User B");

    const from = "2026-12-13T17:00:00.000Z";
    const to = "2026-12-14T17:00:00.000Z";

    const txnAtFrom = makeTxn({
      noReceipt: "TRX-001",
      soldAt: from,
      total: 40000,
      amountPaid: 50000,
      change: 10000,
      items: [
        { productId: null, productName: "Teh Manis", price: 5000, qty: 4 },
        { productId: null, productName: "Roti Bakar", price: 10000, qty: 2 },
      ],
    });
    const txnLater = makeTxn({
      noReceipt: "TRX-002",
      soldAt: "2026-12-14T09:30:00.000Z",
      total: 46000,
      amountPaid: 50000,
      change: 4000,
      items: [
        { productId: null, productName: "Kopi Susu", price: 12000, qty: 3 },
        { productId: null, productName: "Nasi Goreng", price: 10000, qty: 1 },
      ],
    });
    const txnAtTo = makeTxn({
      noReceipt: "TRX-003",
      soldAt: to,
      total: 99000,
      amountPaid: 100000,
      change: 1000,
      items: [
        { productId: null, productName: "Es Jeruk", price: 99000, qty: 1 },
      ],
    });

    await userA
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txnAtFrom, txnLater, txnAtTo] })
      .expect(200);

    const txnB = makeTxn({
      noReceipt: "TRX-B1",
      soldAt: "2026-12-14T10:00:00.000Z",
      total: 15000,
      amountPaid: 20000,
      change: 5000,
      items: [
        { productId: null, productName: "Matcha", price: 15000, qty: 1 },
      ],
    });
    await userB
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txnB] })
      .expect(200);

    const resA = await userA
      .get("/api/reports/daily")
      .query({ from, to })
      .set(originHeader);
    expect(resA.status).toBe(200);
    expect(resA.body.data.totalOmzet).toBe(86000);
    expect(resA.body.data.transactionCount).toBe(2);
    expect(resA.body.data.topProducts).toEqual([
      { name: "Teh Manis", qty: 4 },
      { name: "Kopi Susu", qty: 3 },
      { name: "Roti Bakar", qty: 2 },
    ]);
    expect(resA.body.data.transactions.map((t: { id: string }) => t.id)).toEqual([
      txnLater.id,
      txnAtFrom.id,
    ]);
    expect(resA.body.data.transactions[0]).not.toHaveProperty("userId");

    const resB = await userB
      .get("/api/reports/daily")
      .query({ from, to })
      .set(originHeader);
    expect(resB.status).toBe(200);
    expect(resB.body.data.totalOmzet).toBe(15000);
    expect(resB.body.data.transactionCount).toBe(1);
    expect(resB.body.data.transactions[0].id).toBe(txnB.id);
  });
});
