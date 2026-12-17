import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { Plus } from "lucide-react-native";
import { ListState } from "@/components/list-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import { ProductForm } from "@/features/products/components/product-form";
import { ProductItem } from "@/features/products/components/product-item";
import { useCreateProduct, useProducts } from "@/features/products/hooks";

export default function ProdukScreen() {
  const canManageProducts = true;
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const products = useProducts(search);
  const create = useCreateProduct();
  const items = products.data ?? [];

  return (
    <FlatList
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 p-6"
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      data={items}
      keyExtractor={(product) => product.id}
      renderItem={({ item }) => <ProductItem product={item} />}
      ListHeaderComponent={
        <View className="gap-4">
          <View className="gap-2">
            <Label nativeID="produk-search-label">Cari produk</Label>
            <Input
              aria-labelledby="produk-search-label"
              testID="produk-search"
              value={search}
              onChangeText={setSearch}
              placeholder="Nama produk…"
            />
          </View>
          {canManageProducts ? (
            <>
              {adding ? (
                <View className="gap-4 rounded-xl border border-border bg-card px-5 py-5">
                  <Text className="text-base font-semibold">Produk baru</Text>
                  <ProductForm
                    idPrefix="new-product"
                    submitLabel="Tambah produk"
                    pending={create.isPending}
                    error={create.error}
                    onSubmit={async (input) => {
                      await create.mutateAsync(input);
                      setAdding(false);
                    }}
                    onCancel={() => {
                      create.reset();
                      setAdding(false);
                    }}
                  />
                </View>
              ) : (
                <Button
                  className="self-start"
                  testID="add-product-toggle"
                  onPress={() => setAdding(true)}
                >
                  <Icon as={Plus} size={16} />
                  <Text>Tambah produk</Text>
                </Button>
              )}
            </>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <ListState
          loading={products.isPending}
          error={products.error}
          onRetry={() => void products.refetch()}
          empty={
            search
              ? "Produk tidak ditemukan."
              : canManageProducts
                ? "Belum ada produk. Tambah produk pertama di atas."
                : "Belum ada produk. Tunggu Pemilik menambah produk."
          }
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={products.isRefetching}
          onRefresh={() => void products.refetch()}
        />
      }
    />
  );
}
