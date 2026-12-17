import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UpdateProductInput } from "@starter/shared/validators/products";
import { createProduct, deleteProduct, updateProduct } from "./store";
import {
  productsKeys,
  productsListQuery,
  refreshCatalogQuery,
} from "./queries";
import { applyServerCatalog } from "./store";
import { triggerSync } from "@/features/sync/sync";

// Components touch products only through these hooks.
export function useProducts(search: string) {
  return useQuery(productsListQuery(search));
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createProduct,
    networkMode: "offlineFirst",
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      triggerSync(""); // non-blocking, triggers product push
    },
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProductInput }) =>
      updateProduct(id, input),
    networkMode: "offlineFirst",
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      triggerSync(""); // non-blocking, triggers product push
    },
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteProduct,
    networkMode: "offlineFirst",
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      triggerSync(""); // non-blocking, triggers product push
    },
  });
}

export function useRefreshCatalog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const catalog = await queryClient.fetchQuery(refreshCatalogQuery());
      await applyServerCatalog(catalog);
      return catalog;
    },
    networkMode: "offlineFirst",
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}
