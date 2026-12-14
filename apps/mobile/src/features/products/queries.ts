import { queryOptions } from "@tanstack/react-query";
import { listProducts } from "./store";
import { fetchServerCatalog } from "./api";

export const productsKeys = {
  all: ["products"] as const,
  lists: () => [...productsKeys.all, "list"] as const,
};

// Local reads must run even without a connection, so they opt out of the
// client's default networkMode ("online" pauses queries while offline).
export function productsListQuery(search: string) {
  return queryOptions({
    queryKey: [...productsKeys.lists(), search],
    queryFn: () => listProducts(search),
    networkMode: "offlineFirst",
  });
}

export function refreshCatalogQuery() {
  return queryOptions({
    queryKey: [...productsKeys.all, "refresh"],
    queryFn: () => fetchServerCatalog(),
    networkMode: "offlineFirst",
    retry: false,
  });
}
