import { useState } from "react";
import { View } from "react-native";
import { Pencil, Trash2 } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { localError } from "@/lib/error";
import { formatRupiah } from "@/lib/money";
import { useDeleteProduct, useUpdateProduct } from "../hooks";
import type { Product } from "../store";
import { ProductForm } from "./product-form";

export function ProductItem({ product }: { product: Product }) {
  const [editing, setEditing] = useState(false);
  const update = useUpdateProduct();
  const remove = useDeleteProduct();

  if (editing)
    return (
      <View className="rounded-xl border border-border bg-card px-5 py-4">
        <ProductForm
          idPrefix={`edit-${product.id}`}
          initial={product}
          submitLabel="Simpan perubahan"
          pending={update.isPending}
          error={update.error}
          onSubmit={async (input) => {
            await update.mutateAsync({ id: product.id, input });
            setEditing(false);
          }}
          onCancel={() => {
            update.reset();
            setEditing(false);
          }}
        />
      </View>
    );

  return (
    <View className="rounded-xl border border-border bg-card px-5 py-4">
      <View className="flex-row items-start justify-between gap-4">
        <View className="min-w-0 flex-1">
          <Text className="font-medium" testID={`product-${product.name}`}>
            {product.name}
          </Text>
          <Text className="mt-1 text-sm text-primary">
            {formatRupiah(product.price)}
          </Text>
          <Text className="mt-1 text-xs text-muted-foreground">
            {product.stock === null
              ? "Stok tidak dilacak"
              : product.stock > 0
                ? `Sisa stok: ${product.stock}`
                : "Habis"}
          </Text>
        </View>
        <View className="shrink-0 flex-row gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Ubah ${product.name}`}
            onPress={() => setEditing(true)}
          >
            <Icon as={Pencil} size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Hapus ${product.name}`}
            disabled={remove.isPending}
            onPress={() => remove.mutate(product.id)}
          >
            <Icon as={Trash2} size={16} />
          </Button>
        </View>
      </View>
      {remove.error ? (
        <Text role="alert" className="mt-2 text-sm text-destructive">
          {localError(remove.error)}
        </Text>
      ) : null}
    </View>
  );
}
