import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import {
  createProductSchema,
  type CreateProductInput,
} from "@starter/shared/validators/products";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import { localError } from "@/lib/error";
import { parseAmount } from "@/lib/money";
import type { Product } from "../store";

// Used for both adding and editing. The parent supplies the mutation; this
// component only owns the fields.
export function ProductForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
  idPrefix,
}: {
  initial?: Product;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (input: CreateProductInput) => Promise<unknown>;
  onCancel?: () => void;
  idPrefix: string;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [price, setPrice] = useState(
    initial ? String(initial.price) : "",
  );
  const [stock, setStock] = useState(
    initial?.stock != null ? String(initial.stock) : "",
  );
  const [formError, setFormError] = useState("");

  async function submit() {
    if (pending) return;
    setFormError("");
    // Empty stock means "not tracked"; everything else must be whole numbers.
    const parsed = createProductSchema.safeParse({
      name,
      price: parseAmount(price),
      stock: stock.trim() === "" ? null : parseAmount(stock),
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Input tidak valid.");
      return;
    }
    try {
      await onSubmit(parsed.data);
      if (!initial) {
        setName("");
        setPrice("");
        setStock("");
      }
    } catch {
      // The mutation's error state renders below.
    }
  }

  return (
    <View className="gap-4" aria-busy={pending}>
      <View className="gap-2">
        <Label nativeID={`${idPrefix}-name-label`}>Nama produk</Label>
        <Input
          aria-labelledby={`${idPrefix}-name-label`}
          testID={`${idPrefix}-name`}
          value={name}
          onChangeText={setName}
          maxLength={120}
          placeholder="Misal: Indomie Goreng"
        />
      </View>
      <View className="gap-2">
        <Label nativeID={`${idPrefix}-price-label`}>Harga (Rp)</Label>
        <Input
          aria-labelledby={`${idPrefix}-price-label`}
          testID={`${idPrefix}-price`}
          value={price}
          onChangeText={(text) => setPrice(text.replace(/\D/g, ""))}
          keyboardType="number-pad"
          placeholder="10000"
        />
      </View>
      <View className="gap-2">
        <Label nativeID={`${idPrefix}-stock-label`}>
          Stok (kosong = tidak dilacak)
        </Label>
        <Input
          aria-labelledby={`${idPrefix}-stock-label`}
          testID={`${idPrefix}-stock`}
          value={stock}
          onChangeText={(text) => setStock(text.replace(/\D/g, ""))}
          keyboardType="number-pad"
          placeholder="100"
        />
      </View>
      {formError || error ? (
        <Text
          role="alert"
          className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm leading-6 text-destructive"
        >
          {formError || localError(error)}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          onPress={submit}
          disabled={pending}
          testID={`${idPrefix}-submit`}
        >
          {pending ? (
            <ActivityIndicator className="text-primary-foreground" />
          ) : null}
          <Text>{pending ? "Menyimpan…" : submitLabel}</Text>
        </Button>
        {onCancel && (
          <Button variant="ghost" onPress={onCancel}>
            <Text>Batal</Text>
          </Button>
        )}
      </View>
    </View>
  );
}
