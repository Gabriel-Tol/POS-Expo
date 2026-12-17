import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { ProductDto } from "@starter/shared/types";
import {
  applyServerCatalog,
  countPendingProducts,
  createProduct,
  deleteProduct,
  listPendingProducts,
  listProducts,
  markProductsSynced,
  updateProduct,
} from "@/features/products/store";

type ProductRow = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: "pending" | "synced";
};

const mockGetDb = jest.fn<() => Promise<unknown>>();
jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => ({
  getDb: () => mockGetDb(),
}));

let mockIdSeq = 0;
jest.mock("@/lib/id", () => ({
  newId: () =>
    `11111111-1111-4111-8111-${String(++mockIdSeq).padStart(12, "0")}`,
}));

function makeFakeProductDb(initial: ProductRow[] = []) {
  const rows: ProductRow[] = initial.map((r) => ({ ...r }));

  const execHandlers = {
    getFirstAsync: async (sql: string, ...params: unknown[]) => {
      if (sql.includes("COUNT(*)")) {
        return {
          count: rows.filter((r) => r.sync_status === "pending").length,
        };
      }
      if (sql.includes("FROM products WHERE id = ?")) {
        const id = params[0] as string;
        return rows.find((r) => r.id === id) ?? null;
      }
      return null;
    },
    getAllAsync: async (sql: string, ...params: unknown[]) => {
      if (sql.includes("WHERE sync_status = 'pending'")) {
        const limit = params[0] as number;
        return rows.filter((r) => r.sync_status === "pending").slice(0, limit);
      }
      if (sql.includes("deleted_at IS NULL")) {
        const term =
          typeof params[0] === "string"
            ? params[0].replace(/%/g, "").toLowerCase()
            : "";
        return rows
          .filter(
            (r) =>
              r.deleted_at === null &&
              (!term || r.name.toLowerCase().includes(term)),
          )
          .sort((a, b) => a.name.localeCompare(b.name));
      }
      return [];
    },
    runAsync: async (sql: string, ...params: unknown[]) => {
      if (
        sql.startsWith("INSERT INTO products") &&
        !sql.includes("ON CONFLICT")
      ) {
        const [id, name, price, stock, createdAt, updatedAt] = params as [
          string,
          string,
          number,
          number | null,
          string,
          string,
        ];
        rows.push({
          id,
          name,
          price,
          stock,
          deleted_at: null,
          created_at: createdAt,
          updated_at: updatedAt,
          sync_status: "pending",
        });
        return { changes: 1 };
      }
      if (sql.includes("ON CONFLICT(id) DO UPDATE")) {
        const [id, name, price, stock, deletedAt, createdAt, updatedAt] =
          params as [
            string,
            string,
            number,
            number | null,
            string | null,
            string,
            string,
          ];
        const existing = rows.find((r) => r.id === id);
        if (!existing) {
          rows.push({
            id,
            name,
            price,
            stock,
            deleted_at: deletedAt,
            created_at: createdAt,
            updated_at: updatedAt,
            sync_status: "synced",
          });
          return { changes: 1 };
        }
        if (existing.sync_status !== "pending") {
          existing.name = name;
          existing.price = price;
          existing.stock = stock;
          existing.deleted_at = deletedAt;
          existing.updated_at = updatedAt;
          existing.sync_status = "synced";
          return { changes: 1 };
        }
        return { changes: 0 };
      }
      if (
        sql.includes(
          "SET deleted_at = ?, updated_at = ?, sync_status = 'pending'",
        )
      ) {
        const [deletedAt, updatedAt, id] = params as [string, string, string];
        const row = rows.find((r) => r.id === id && r.deleted_at === null);
        if (!row) return { changes: 0 };
        row.deleted_at = deletedAt;
        row.updated_at = updatedAt;
        row.sync_status = "pending";
        return { changes: 1 };
      }
      if (sql.includes("SET") && sql.includes("sync_status = 'pending'")) {
        const [name, price, hasStock, stock, updatedAt, id] = params as [
          string | null,
          number | null,
          number,
          number | null,
          string,
          string,
        ];
        const row = rows.find((r) => r.id === id && r.deleted_at === null);
        if (!row) return { changes: 0 };
        if (name !== null) row.name = name;
        if (price !== null) row.price = price;
        if (hasStock) row.stock = stock;
        row.updated_at = updatedAt;
        row.sync_status = "pending";
        return { changes: 1 };
      }
      if (sql.includes("UPDATE products SET sync_status = 'synced'")) {
        const ids = new Set(params as string[]);
        for (const row of rows) {
          if (ids.has(row.id)) row.sync_status = "synced";
        }
        return { changes: ids.size };
      }
      if (
        sql.includes(
          "DELETE FROM products WHERE id = ? AND sync_status = 'synced'",
        )
      ) {
        const id = params[0] as string;
        const idx = rows.findIndex(
          (r) => r.id === id && r.sync_status === "synced",
        );
        if (idx >= 0) {
          rows.splice(idx, 1);
          return { changes: 1 };
        }
        return { changes: 0 };
      }
      if (sql.includes("DELETE FROM products WHERE deleted_at IS NOT NULL")) {
        let removed = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (rows[i].deleted_at !== null && rows[i].sync_status === "synced") {
            rows.splice(i, 1);
            removed += 1;
          }
        }
        return { changes: removed };
      }
      if (sql.startsWith("DELETE FROM products WHERE id IN")) {
        const ids = new Set(params as string[]);
        let removed = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (ids.has(rows[i].id) && rows[i].sync_status !== "pending") {
            rows.splice(i, 1);
            removed += 1;
          }
        }
        return { changes: removed };
      }
      return { changes: 0 };
    },
  };

  return {
    rows,
    db: {
      ...execHandlers,
      withExclusiveTransactionAsync: async (
        fn: (txn: typeof execHandlers) => Promise<void>,
      ) => fn(execHandlers),
    },
  };
}

describe("products offline store", () => {
  beforeEach(() => {
    mockIdSeq = 0;
    jest.clearAllMocks();
  });

  it("marks created, updated, and soft-deleted products as pending and excludes deleted rows from listProducts", async () => {
    const { db, rows } = makeFakeProductDb();
    mockGetDb.mockResolvedValue(db);

    const created = await createProduct({
      name: "Kopi Susu",
      price: 15000,
      stock: 10,
    });
    expect(created.name).toBe("Kopi Susu");
    expect(await countPendingProducts()).toBe(1);

    const updated = await updateProduct(created.id, { price: 16000 });
    expect(updated.price).toBe(16000);

    await deleteProduct(created.id);
    expect(await listProducts()).toEqual([]);
    expect(rows[0].deleted_at).toBeTruthy();
    expect(rows[0].sync_status).toBe("pending");

    const pending = await listPendingProducts();
    expect(pending).toHaveLength(1);
    expect(pending[0].deletedAt).toBe(rows[0].deleted_at);

    await markProductsSynced([created.id]);
    expect(await countPendingProducts()).toBe(0);
    // Synced tombstone is purged from SQLite.
    expect(rows).toHaveLength(0);
  });

  it("applies server catalog changes without overwriting local pending edits", async () => {
    const pendingId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const syncedId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const serverOnlyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const { db, rows } = makeFakeProductDb([
      {
        id: pendingId,
        name: "Edit Lokal",
        price: 19000,
        stock: 5,
        deleted_at: null,
        created_at: "2026-12-14T08:00:00.000Z",
        updated_at: "2026-12-14T10:00:00.000Z",
        sync_status: "pending",
      },
      {
        id: syncedId,
        name: "Produk Dihapus Server",
        price: 5000,
        stock: 2,
        deleted_at: null,
        created_at: "2026-12-14T08:00:00.000Z",
        updated_at: "2026-12-14T08:00:00.000Z",
        sync_status: "synced",
      },
    ]);
    mockGetDb.mockResolvedValue(db);

    const serverCatalog: ProductDto[] = [
      {
        id: pendingId,
        name: "Versi Lama Server",
        price: 12000,
        stock: 99,
        deletedAt: null,
        createdAt: "2026-12-14T08:00:00.000Z",
        updatedAt: "2026-12-14T09:00:00.000Z",
      },
      {
        id: syncedId,
        name: "Produk Dihapus Server",
        price: 5000,
        stock: 2,
        deletedAt: "2026-12-14T11:00:00.000Z",
        createdAt: "2026-12-14T08:00:00.000Z",
        updatedAt: "2026-12-14T11:00:00.000Z",
      },
      {
        id: serverOnlyId,
        name: "Roti Bakar",
        price: 12000,
        stock: 8,
        deletedAt: null,
        createdAt: "2026-12-14T09:00:00.000Z",
        updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ];

    await applyServerCatalog(serverCatalog);

    const active = await listProducts();
    expect(active.map((p) => p.name)).toEqual(["Edit Lokal", "Roti Bakar"]);
    // Synced tombstone from server was removed locally.
    expect(rows.some((r) => r.id === syncedId)).toBe(false);
    // Pending edit preserved intact.
    expect(rows.find((r) => r.id === pendingId)?.price).toBe(19000);
  });
});
