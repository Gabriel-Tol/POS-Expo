import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UpdateProductInput } from "@starter/shared/validators/products";
import { productsKeys, productsListQuery } from "./queries";
import { createProduct, deleteProduct, updateProduct } from "./store";

export function useProducts(search: string) {
  return useQuery(productsListQuery(search));
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createProduct,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProductInput }) =>
      updateProduct(id, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteProduct,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}
