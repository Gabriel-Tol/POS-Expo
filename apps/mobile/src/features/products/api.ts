import type {
  DataResponse,
  ProductDto,
  SyncProductsResult,
} from "@starter/shared/types";
import type { SyncProductItemInput } from "@starter/shared/validators/products";
import { apiFetch } from "@/lib/api/client";

export async function fetchServerCatalog(
  signal?: AbortSignal,
): Promise<ProductDto[]> {
  const res = await apiFetch<DataResponse<ProductDto[]>>("/api/products", {
    method: "GET",
    signal,
  });
  return res.data;
}

export async function pushProductsBatch(
  products: SyncProductItemInput[],
  signal?: AbortSignal,
): Promise<SyncProductsResult> {
  const res = await apiFetch<DataResponse<SyncProductsResult>>(
    "/api/products/sync",
    { method: "POST", body: { products }, signal },
  );
  return res.data;
}
