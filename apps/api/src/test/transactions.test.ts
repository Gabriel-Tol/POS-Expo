import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import {
  agent,
  APP_ORIGIN,
  BROWSER_ORIGIN,
  originHeader,
  signUp,
} from "./helpers";

const app = createApp();

function makeTxn(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    noReceipt: `TRX-261207-${Math.floor(Math.random() * 100000)}`,
    total: 24000,
    amountPaid: 50000,
    change: 26000,
    soldAt: "2026-12-07T08:00:00.000Z",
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

describe("Transactions API", () => {
  it("requires an authenticated session and returns JSON 401", async () => {
    const client = agent(app);
    for (const [method, url] of [
      ["get", "/api/transactions"],
      ["post", "/api/transactions/sync"],
    ] as const) {
      const response = await client[method](url).set(originHeader);
      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        error: { code: "UNAUTHORIZED", message: "Sign in to continue." },
      });
      expect(response.headers["cache-control"]).toContain("no-store");
    }
  });

  it("rejects untrusted origins and invalid payloads", async () => {
    const client = agent(app);
    await signUp(client);

    for (const headers of [
      {},
      { Origin: "https://untrusted.example" },
      { "expo-origin": "otherapp://" },
      { Origin: "https://untrusted.example", "expo-origin": APP_ORIGIN },
    ]) {
      const response = await client
        .post("/api/transactions/sync")
        .set(headers)
        .send({ transactions: [makeTxn()] });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN_ORIGIN");
    }

    for (const body of [
      {},
      { transactions: [] },
      { transactions: [makeTxn({ total: 1000 })] },
      { transactions: [makeTxn({ userId: "injected" })] },
      { transactions: Array.from({ length: 26 }, () => makeTxn()) },
    ]) {
      const response = await client
        .post("/api/transactions/sync")
        .set(originHeader)
        .send(body);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }

    const fromBrowser = await client
      .post("/api/transactions/sync")
      .set({ Origin: BROWSER_ORIGIN })
      .send({ transactions: [makeTxn()] });
    expect(fromBrowser.status).toBe(200);
  });

  it("persists transactions idempotently without duplicating items or crashing on identical noReceipt", async () => {
    const client = agent(app);
    await signUp(client);

    const first = makeTxn({
      noReceipt: "TRX-261207-080000001",
      soldAt: "2026-12-07T08:00:00.000Z",
    });
    const res1 = await client
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [first] });
    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({
      data: { accepted: [first.id], duplicates: [] },
    });

    // Re-send `first` alongside a second transaction that happens to share the same noReceipt,
    // and repeat `second` twice within the same batch to verify items are not duplicated.
    const second = makeTxn({
      noReceipt: "TRX-261207-080000001",
      soldAt: "2026-12-07T09:00:00.000Z",
    });
    const res2 = await client
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [first, second, second] });
    expect(res2.status).toBe(200);
    expect(res2.body).toEqual({
      data: { accepted: [second.id], duplicates: [first.id] },
    });

    const listed = await client.get("/api/transactions");
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(2);
    expect(listed.body.data[0].id).toBe(second.id);
    expect(listed.body.data[0].items).toHaveLength(1);
    expect(listed.body.data[1].id).toBe(first.id);
    expect(listed.body.data[1]).not.toHaveProperty("userId");
    expect(listed.body.data[1].items).toHaveLength(1);
    expect(listed.body.data[1].items[0]).toMatchObject({
      productName: "Kopi Susu",
      price: 12000,
      qty: 2,
    });
  });

  it("isolates transactions across accounts and never leaks or overwrites another user's UUID", async () => {
    const owner = agent(app);
    await signUp(owner);
    const txn = makeTxn();
    await owner
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txn] });

    const stranger = agent(app);
    await signUp(stranger);
    expect((await stranger.get("/api/transactions")).body.data).toEqual([]);

    const collision = await stranger
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txn] });
    expect(collision.status).toBe(200);
    expect(collision.body).toEqual({
      data: { accepted: [], duplicates: [] },
    });
    expect((await stranger.get("/api/transactions")).body.data).toEqual([]);
    expect((await owner.get("/api/transactions")).body.data).toHaveLength(1);
  });
});
