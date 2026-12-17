import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { agent, originHeader, setRole, signUp } from "./helpers";

const app = createApp();

describe("Products Sync API", () => {
  it("requires authentication and trusted origins", async () => {
    const client = agent(app);
    expect((await client.get("/api/products").set(originHeader)).status).toBe(
      401,
    );
    expect(
      (
        await client
          .post("/api/products/sync")
          .set(originHeader)
          .send({ products: [] })
      ).status,
    ).toBe(401);

    await signUp(client, "Kasir");
    expect(
      (
        await client
          .post("/api/products/sync")
          .set({ Origin: "https://untrusted.example" })
          .send({ products: [] })
      ).status,
    ).toBe(403);
  });

  it("allows cashiers (user) to read products but rejects product writes with 403", async () => {
    const kasir = agent(app);
    await signUp(kasir, "Kasir");

    const list = await kasir.get("/api/products").set(originHeader);
    expect(list.status).toBe(200);

    const push = await kasir
      .post("/api/products/sync")
      .set(originHeader)
      .send({
        products: [
          {
            id: randomUUID(),
            name: "Es Teh",
            price: 5000,
            stock: 10,
            deletedAt: null,
            updatedAt: "2026-12-14T10:00:00.000Z",
          },
        ],
      });
    expect(push.status).toBe(403);
    expect(push.body.error.code).toBe("FORBIDDEN");
  });

  it("lets admin push/update/soft-delete with LWW and shares catalog with cashiers", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Pemilik");
    await setRole(ownerEmail, "admin");

    const kasir = agent(app);
    await signUp(kasir, "Kasir");

    const kopiId = randomUUID();
    const tehId = randomUUID();

    const push = await owner
      .post("/api/products/sync")
      .set(originHeader)
      .send({
        products: [
          {
            id: kopiId,
            name: "Kopi Susu",
            price: 15000,
            stock: 10,
            deletedAt: null,
            updatedAt: "2026-12-14T10:00:00.000Z",
          },
          {
            id: tehId,
            name: "Teh Manis",
            price: 6000,
            stock: null,
            deletedAt: null,
            updatedAt: "2026-12-14T10:00:00.000Z",
          },
        ],
      });
    expect(push.status).toBe(200);
    expect(push.body.data.accepted).toEqual([kopiId, tehId]);

    // Stale edit (older updatedAt) must NOT overwrite newer server price.
    const stale = await owner
      .post("/api/products/sync")
      .set(originHeader)
      .send({
        products: [
          {
            id: kopiId,
            name: "Kopi Lama",
            price: 9000,
            stock: 1,
            deletedAt: null,
            updatedAt: "2026-12-14T09:00:00.000Z",
          },
        ],
      });
    expect(stale.status).toBe(200);
    expect(stale.body.data.accepted).toEqual([kopiId]);

    // Soft delete Teh Manis at newer timestamp.
    const del = await owner
      .post("/api/products/sync")
      .set(originHeader)
      .send({
        products: [
          {
            id: tehId,
            name: "Teh Manis",
            price: 6000,
            stock: null,
            deletedAt: "2026-12-14T11:00:00.000Z",
            updatedAt: "2026-12-14T11:00:00.000Z",
          },
        ],
      });
    expect(del.status).toBe(200);

    const kasirCatalog = await kasir.get("/api/products").set(originHeader);
    expect(kasirCatalog.status).toBe(200);
    const kopi = kasirCatalog.body.data.find(
      (p: { id: string }) => p.id === kopiId,
    );
    const teh = kasirCatalog.body.data.find(
      (p: { id: string }) => p.id === tehId,
    );
    expect(kopi).toMatchObject({ name: "Kopi Susu", price: 15000, stock: 10 });
    expect(teh.deletedAt).toBe("2026-12-14T11:00:00.000Z");

    // Incremental ?since= returns only changes at/after the timestamp.
    const delta = await kasir
      .get("/api/products")
      .query({ since: "2026-12-14T10:30:00.000Z" })
      .set(originHeader);
    expect(delta.status).toBe(200);
    expect(delta.body.data.some((p: { id: string }) => p.id === tehId)).toBe(
      true,
    );
    expect(delta.body.data.some((p: { id: string }) => p.id === kopiId)).toBe(
      false,
    );
  });

  it("decrements tracked stock once per newly synced transaction and clamps at 0", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Pemilik");
    await setRole(ownerEmail, "admin");

    const kasir = agent(app);
    await signUp(kasir, "Kasir");

    const trackedId = randomUUID();
    const untrackedId = randomUUID();
    await owner
      .post("/api/products/sync")
      .set(originHeader)
      .send({
        products: [
          {
            id: trackedId,
            name: "Roti Bakar",
            price: 12000,
            stock: 3,
            deletedAt: null,
            updatedAt: "2026-12-14T08:00:00.000Z",
          },
          {
            id: untrackedId,
            name: "Air Mineral",
            price: 4000,
            stock: null,
            deletedAt: null,
            updatedAt: "2026-12-14T08:00:00.000Z",
          },
        ],
      });

    const txn1 = {
      id: randomUUID(),
      noReceipt: "TRX-STOCK-1",
      total: 32000,
      amountPaid: 50000,
      change: 18000,
      soldAt: "2026-12-14T09:00:00.000Z",
      items: [
        {
          productId: trackedId,
          productName: "Roti Bakar",
          price: 12000,
          qty: 2,
        },
        {
          productId: untrackedId,
          productName: "Air Mineral",
          price: 4000,
          qty: 2,
        },
      ],
    };

    const sync1 = await kasir
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txn1] });
    expect(sync1.status).toBe(200);
    expect(sync1.body.data.accepted).toEqual([txn1.id]);

    // Retrying the same transaction must NOT decrement stock a second time.
    const retry = await kasir
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txn1] });
    expect(retry.status).toBe(200);
    expect(retry.body.data.duplicates).toEqual([txn1.id]);

    let catalog = await kasir.get("/api/products").set(originHeader);
    expect(
      catalog.body.data.find((p: { id: string }) => p.id === trackedId).stock,
    ).toBe(1);
    expect(
      catalog.body.data.find((p: { id: string }) => p.id === untrackedId).stock,
    ).toBeNull();

    // Selling 5 when server stock is 1 clamps at 0 instead of failing sync.
    const txn2 = {
      id: randomUUID(),
      noReceipt: "TRX-STOCK-2",
      total: 60000,
      amountPaid: 60000,
      change: 0,
      soldAt: "2026-12-14T09:05:00.000Z",
      items: [
        {
          productId: trackedId,
          productName: "Roti Bakar",
          price: 12000,
          qty: 5,
        },
      ],
    };
    const sync2 = await kasir
      .post("/api/transactions/sync")
      .set(originHeader)
      .send({ transactions: [txn2] });
    expect(sync2.status).toBe(200);

    catalog = await kasir.get("/api/products").set(originHeader);
    expect(
      catalog.body.data.find((p: { id: string }) => p.id === trackedId).stock,
    ).toBe(0);
  });
});
