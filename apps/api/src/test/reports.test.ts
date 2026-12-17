import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { exportTransactionsCsv } from "../services/reports.service";
import { agent, originHeader, setRole, signUp } from "./helpers";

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
      items: [{ productId: null, productName: "Matcha", price: 15000, qty: 1 }],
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
    expect(
      resA.body.data.transactions.map((t: { id: string }) => t.id),
    ).toEqual([txnLater.id, txnAtFrom.id]);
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

const PERIOD_QUERY = {
  from: "2026-12-01T00:00:00.000Z",
  to: "2026-12-31T00:00:00.000Z",
  utcOffsetMinutes: 420,
};

async function userIdOf(client: ReturnType<typeof agent>): Promise<string> {
  const session = await client.get("/api/auth/get-session").set(originHeader);
  return session.body.user.id;
}

describe("Period report API", () => {
  it("requires an authenticated session for summary and export", async () => {
    const client = agent(app);
    for (const path of ["/api/reports/summary", "/api/reports/export"]) {
      const response = await client
        .get(path)
        .query(PERIOD_QUERY)
        .set(originHeader);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHORIZED");
      expect(response.headers["cache-control"]).toContain("no-store");
    }
  });

  it("rejects ranges over 93 days, out-of-range offsets, and unknown keys", async () => {
    const client = agent(app);
    await signUp(client);

    for (const query of [
      { from: "2026-01-01T00:00:00.000Z", to: "2026-06-01T00:00:00.000Z" },
      { ...PERIOD_QUERY, from: PERIOD_QUERY.to, to: PERIOD_QUERY.from },
      { ...PERIOD_QUERY, utcOffsetMinutes: 900 },
      { ...PERIOD_QUERY, mode: "month" },
    ]) {
      const response = await client
        .get("/api/reports/summary")
        .query(query)
        .set(originHeader);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("returns an empty summary and a header-only CSV for an empty window", async () => {
    const client = agent(app);
    await signUp(client);

    const summary = await client
      .get("/api/reports/summary")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(summary.status).toBe(200);
    expect(summary.body.data).toEqual({
      totalOmzet: 0,
      transactionCount: 0,
      averageTicket: 0,
      topProducts: [],
      dailyBreakdown: [],
    });

    const csv = await client
      .get("/api/reports/export")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(csv.status).toBe(200);
    expect(csv.text).toBe(
      "no_receipt,sold_at,total,amount_paid,change,items\n",
    );
  });

  it("aggregates only the authenticated user's transactions by local date", async () => {
    const userA = agent(app);
    const userB = agent(app);
    await signUp(userA, "User A");
    await signUp(userB, "User B");

    // 18:00Z is 01:00 WIB the next day, so it must land on 2026-12-14.
    await userA
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-A1",
            soldAt: "2026-12-13T18:00:00.000Z",
            total: 24000,
            amountPaid: 50000,
            change: 26000,
            items: [
              {
                productId: null,
                productName: "Kopi Susu",
                price: 12000,
                qty: 2,
              },
            ],
          }),
          makeTxn({
            noReceipt: "=SUM(A1)",
            soldAt: "2026-12-10T03:00:00.000Z",
            total: 40000,
            amountPaid: 50000,
            change: 10000,
            items: [
              {
                productId: null,
                productName: "Teh Manis",
                price: 5000,
                qty: 4,
              },
              {
                productId: null,
                productName: "Roti Bakar",
                price: 10000,
                qty: 2,
              },
            ],
          }),
        ],
      })
      .expect(200);

    await userB
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-B1",
            soldAt: "2026-12-12T00:00:00.000Z",
            total: 15000,
            amountPaid: 20000,
            change: 5000,
            items: [
              { productId: null, productName: "Matcha", price: 15000, qty: 1 },
            ],
          }),
        ],
      })
      .expect(200);

    const summary = await userA
      .get("/api/reports/summary")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(summary.status).toBe(200);
    expect(summary.body.data.totalOmzet).toBe(64000);
    expect(summary.body.data.transactionCount).toBe(2);
    expect(summary.body.data.averageTicket).toBe(32000);
    expect(summary.body.data.dailyBreakdown).toEqual([
      { date: "2026-12-14", totalOmzet: 24000, transactionCount: 1 },
      { date: "2026-12-10", totalOmzet: 40000, transactionCount: 1 },
    ]);
    expect(summary.body.data.topProducts).toEqual([
      { name: "Teh Manis", qty: 4, revenue: 20000 },
      { name: "Kopi Susu", qty: 2, revenue: 24000 },
      { name: "Roti Bakar", qty: 2, revenue: 20000 },
    ]);

    const otherSummary = await userB
      .get("/api/reports/summary")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(otherSummary.body.data.totalOmzet).toBe(15000);
    expect(otherSummary.body.data.transactionCount).toBe(1);
    expect(
      otherSummary.body.data.topProducts.map((p: { name: string }) => p.name),
    ).toEqual(["Matcha"]);

    const csv = await userA
      .get("/api/reports/export")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain(
      'filename="laporan-kasir.csv"',
    );
    expect(csv.text.split("\n")).toEqual([
      "no_receipt,sold_at,total,amount_paid,change,items",
      '\'=SUM(A1),2026-12-10 10:00,40000,50000,10000,"2x Roti Bakar (10000); 4x Teh Manis (5000)"',
      'TRX-A1,2026-12-14 01:00,24000,50000,26000,"2x Kopi Susu (12000)"',
      "",
    ]);

    const otherCsv = await userB
      .get("/api/reports/export")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(otherCsv.text).not.toContain("TRX-A1");
    expect(otherCsv.text).toContain("TRX-B1");
  });

  it("caps topProducts at 10 entries", async () => {
    const client = agent(app);
    await signUp(client);

    const item = (n: number, qty: number) => ({
      productId: null,
      productName: `Produk ${String(n).padStart(2, "0")}`,
      price: 1000,
      qty,
    });
    const first = Array.from({ length: 10 }, (_, i) =>
      item(i + 1, 11 - (i + 1)),
    );
    const totalFirst = first.reduce((sum, i) => sum + i.price * i.qty, 0);

    await client
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-M1",
            soldAt: "2026-12-05T00:00:00.000Z",
            total: totalFirst,
            amountPaid: totalFirst,
            change: 0,
            items: first,
          }),
          makeTxn({
            noReceipt: "TRX-M2",
            soldAt: "2026-12-06T00:00:00.000Z",
            total: 1000,
            amountPaid: 1000,
            change: 0,
            items: [item(11, 1)],
          }),
        ],
      })
      .expect(200);

    const summary = await client
      .get("/api/reports/summary")
      .query(PERIOD_QUERY)
      .set(originHeader);
    expect(summary.body.data.topProducts).toHaveLength(10);
    expect(summary.body.data.topProducts[0]).toEqual({
      name: "Produk 01",
      qty: 10,
      revenue: 10000,
    });
    expect(
      summary.body.data.topProducts.some(
        (p: { name: string }) => p.name === "Produk 11",
      ),
    ).toBe(false);
  });

  it("refuses to export more rows than the cap allows", async () => {
    const client = agent(app);
    await signUp(client);
    await client
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-CAP",
            soldAt: "2026-12-05T00:00:00.000Z",
          }),
        ],
      })
      .expect(200);

    const userId = await userIdOf(client);
    await expect(
      exportTransactionsCsv(userId, PERIOD_QUERY, 0),
    ).rejects.toMatchObject({ status: 422, code: "EXPORT_TOO_LARGE" });
  });
});

describe("Admin multi-kasir reports", () => {
  const NOV_PERIOD_QUERY = {
    from: "2026-11-01T00:00:00.000Z",
    to: "2026-11-30T00:00:00.000Z",
    utcOffsetMinutes: 420,
  };

  it("requires authentication and reports:read-any permission", async () => {
    const anon = agent(app);
    for (const [path, query] of [
      [
        "/api/admin/reports/daily",
        { from: "2026-11-13T17:00:00.000Z", to: "2026-11-14T17:00:00.000Z" },
      ],
      ["/api/admin/reports/summary", NOV_PERIOD_QUERY],
      ["/api/admin/reports/export", NOV_PERIOD_QUERY],
    ] as const) {
      expect((await anon.get(path).query(query).set(originHeader)).status).toBe(
        401,
      );
    }

    const kasir = agent(app);
    await signUp(kasir, "Kasir");
    for (const [path, query] of [
      [
        "/api/admin/reports/daily",
        { from: "2026-11-13T17:00:00.000Z", to: "2026-11-14T17:00:00.000Z" },
      ],
      ["/api/admin/reports/summary", NOV_PERIOD_QUERY],
      ["/api/admin/reports/export", NOV_PERIOD_QUERY],
    ] as const) {
      const res = await kasir.get(path).query(query).set(originHeader);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
  });

  it("aggregates across cashiers, supports cashierId filter, and includes cashier column in CSV", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Pemilik Toko");
    await setRole(ownerEmail, "admin");

    const kasir1 = agent(app);
    await signUp(kasir1, "Budi");
    const kasir1Id = await userIdOf(kasir1);

    const kasir2 = agent(app);
    await signUp(kasir2, "Siti");
    const kasir2Id = await userIdOf(kasir2);

    await kasir1
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-K1",
            soldAt: "2026-11-14T08:00:00.000Z",
            total: 30000,
            amountPaid: 50000,
            change: 20000,
            items: [
              {
                productId: null,
                productName: "Kopi Susu",
                price: 15000,
                qty: 2,
              },
            ],
          }),
        ],
      })
      .expect(200);

    await kasir2
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({
        transactions: [
          makeTxn({
            noReceipt: "TRX-K2",
            soldAt: "2026-11-14T09:00:00.000Z",
            total: 50000,
            amountPaid: 50000,
            change: 0,
            items: [
              { productId: null, productName: "Matcha", price: 25000, qty: 2 },
            ],
          }),
        ],
      })
      .expect(200);

    const daily = await owner
      .get("/api/admin/reports/daily")
      .query({
        from: "2026-11-13T17:00:00.000Z",
        to: "2026-11-14T17:00:00.000Z",
      })
      .set(originHeader);
    expect(daily.status).toBe(200);
    expect(daily.body.data.totalOmzet).toBe(80000);
    expect(daily.body.data.transactionCount).toBe(2);
    expect(
      daily.body.data.transactions.map(
        (t: { noReceipt: string; cashierName?: string }) => ({
          noReceipt: t.noReceipt,
          cashierName: t.cashierName,
        }),
      ),
    ).toEqual([
      { noReceipt: "TRX-K2", cashierName: "Siti" },
      { noReceipt: "TRX-K1", cashierName: "Budi" },
    ]);

    const summary = await owner
      .get("/api/admin/reports/summary")
      .query(NOV_PERIOD_QUERY)
      .set(originHeader);
    expect(summary.status).toBe(200);
    expect(summary.body.data.totalOmzet).toBe(80000);
    expect(summary.body.data.transactionCount).toBe(2);
    expect(summary.body.data.cashierBreakdown).toEqual([
      {
        userId: kasir2Id,
        name: "Siti",
        totalOmzet: 50000,
        transactionCount: 1,
      },
      {
        userId: kasir1Id,
        name: "Budi",
        totalOmzet: 30000,
        transactionCount: 1,
      },
    ]);

    const filtered = await owner
      .get("/api/admin/reports/summary")
      .query({ ...NOV_PERIOD_QUERY, cashierId: kasir1Id })
      .set(originHeader);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.totalOmzet).toBe(30000);
    expect(filtered.body.data.transactionCount).toBe(1);
    expect(filtered.body.data.cashierBreakdown).toEqual([
      {
        userId: kasir1Id,
        name: "Budi",
        totalOmzet: 30000,
        transactionCount: 1,
      },
    ]);

    const csv = await owner
      .get("/api/admin/reports/export")
      .query(NOV_PERIOD_QUERY)
      .set(originHeader);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain(
      'filename="laporan-toko.csv"',
    );
    expect(csv.text.split("\n")).toEqual([
      "no_receipt,cashier,sold_at,total,amount_paid,change,items",
      'TRX-K1,Budi,2026-11-14 15:00,30000,50000,20000,"2x Kopi Susu (15000)"',
      'TRX-K2,Siti,2026-11-14 16:00,50000,50000,0,"2x Matcha (25000)"',
      "",
    ]);
  });
});
