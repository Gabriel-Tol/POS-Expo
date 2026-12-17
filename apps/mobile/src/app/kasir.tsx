import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, View } from "react-native";
import { Minus, Plus, ShoppingCart, Trash2, X } from "lucide-react-native";
import { ListState } from "@/components/list-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import {
  addLine,
  canAdd,
  cartCount,
  cartTotal,
  changeDue,
  checkoutError,
  findLine,
  removeLine,
  setQty,
  toCheckoutLines,
  type CartLine,
  type CartProduct,
} from "@/features/kasir/cart";
import { useCheckout } from "@/features/kasir/hooks";
import {
  enqueueCartDraftWrite,
  readCartDraft,
  writeCartDraft,
} from "@/features/kasir/cart-store";
import type { Receipt } from "@/features/kasir/store";
import { useProducts } from "@/features/products/hooks";
import type { Product } from "@/features/products/store";
import { authClient } from "@/lib/auth-client";
import { localError } from "@/lib/error";
import { formatRupiah, parseAmount } from "@/lib/money";

export default function KasirScreen() {
  const [search, setSearch] = useState("");
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;
  const [cartState, setCartState] = useState<{
    userId: string | null;
    lines: CartLine[];
    ready: boolean;
  }>({ userId: null, lines: [], ready: false });
  const cart = cartState.userId === userId ? cartState.lines : [];
  const cartReady = cartState.userId === userId && cartState.ready;
  const [cartLoadError, setCartLoadError] = useState<{
    userId: string;
    error: unknown;
  } | null>(null);
  const [draftError, setDraftError] = useState<unknown>(null);
  const draftErrorRef = useRef<unknown>(null);
  const cartRef = useRef<CartLine[]>([]);
  const writeQueue = useRef(Promise.resolve());
  const [payOpen, setPayOpen] = useState(false);
  const [amountPaid, setAmountPaid] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const products = useProducts(search);
  const checkout = useCheckout();

  useEffect(() => {
    let active = true;
    cartRef.current = [];
    if (!userId) return;

    void readCartDraft(userId)
      .then((draft) => {
        if (!active) return;
        cartRef.current = draft;
        setCartState({ userId, lines: draft, ready: true });
        setCartLoadError(null);
        draftErrorRef.current = null;
        setDraftError(null);
      })
      .catch((error: unknown) => {
        if (active) setCartLoadError({ userId, error });
      })
      .finally(() => {
        if (active) {
          setCartState((state) =>
            state.userId === userId ? { ...state, ready: true } : state,
          );
        }
      });
    return () => {
      active = false;
    };
  }, [userId]);

  function updateCart(update: (lines: CartLine[]) => CartLine[]) {
    if (
      !cartReady ||
      (cartLoadError?.userId === userId && cartLoadError) ||
      checkout.isPending
    )
      return;
    const next = update(cartRef.current);
    cartRef.current = next;
    setCartState({ userId, lines: next, ready: true });
    writeQueue.current = enqueueCartDraftWrite(writeQueue.current, () =>
      userId ? writeCartDraft(userId, next) : Promise.resolve(),
    ).then(
      () => {
        draftErrorRef.current = null;
        setDraftError(null);
      },
      (error: unknown) => {
        draftErrorRef.current = error;
        setDraftError(error);
      },
    );
  }

  const total = cartTotal(cart);
  const paid = parseAmount(amountPaid);
  const payError = checkoutError(cart, paid);

  function add(product: CartProduct) {
    if (!cartReady) return;
    updateCart((lines) => addLine(lines, product));
  }

  async function pay() {
    if (
      payError ||
      checkout.isPending ||
      !cartReady ||
      (cartLoadError?.userId === userId && cartLoadError) ||
      draftError
    )
      return;
    try {
      await writeQueue.current;
      if (draftErrorRef.current) {
        setDraftError(draftErrorRef.current);
        return;
      }
      const saved = await checkout.mutateAsync({
        amountPaid: paid,
        lines: toCheckoutLines(cart),
      });
      cartRef.current = [];
      setCartState({ userId, lines: [], ready: true });
      setAmountPaid("");
      setPayOpen(false);
      setReceipt(saved);
    } catch (error: unknown) {
      if (error !== checkout.error) setDraftError(error);
    }
  }

  return (
    <View className="flex-1 bg-background">
      <FlatList
        className="flex-1"
        contentContainerClassName="gap-3 p-6"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        data={products.data ?? []}
        keyExtractor={(product) => product.id}
        renderItem={({ item }) => (
          <ProductRow product={item} cart={cart} onAdd={add} />
        )}
        ListHeaderComponent={
          <View className="gap-2 pb-1">
            <Label nativeID="kasir-search-label">Cari produk</Label>
            <Input
              aria-labelledby="kasir-search-label"
              testID="kasir-search"
              value={search}
              onChangeText={setSearch}
              placeholder="Ketuk produk untuk memasukkan ke keranjang…"
            />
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
                : "Belum ada produk. Tambahkan dulu di menu Produk."
            }
          />
        }
      />

      {/* Bottom bar: running total and the pay button. */}
      <View className="flex-row items-center justify-between gap-4 border-t border-border bg-card px-6 py-4">
        <View>
          <Text className="text-xs text-muted-foreground">
            {cartLoadError?.userId === userId
              ? "Keranjang gagal dimuat. Tutup lalu buka layar lagi."
              : cartReady
                ? `${cartCount(cart)} item`
                : "Memuat keranjang…"}
          </Text>
          <Text
            className="text-lg font-semibold text-primary"
            testID="cart-total"
          >
            {formatRupiah(total)}
          </Text>
        </View>
        <Button
          testID="open-pay"
          disabled={
            !cartReady ||
            (cartLoadError?.userId === userId && Boolean(cartLoadError)) ||
            cart.length === 0
          }
          onPress={() => {
            checkout.reset();
            setPayOpen(true);
          }}
        >
          <Icon as={ShoppingCart} size={16} />
          <Text>Bayar</Text>
        </Button>
      </View>

      {/* Cart review + payment. */}
      <Modal
        visible={payOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPayOpen(false)}
      >
        <View className="flex-1 justify-end bg-black/50">
          <View className="max-h-[85%] rounded-t-2xl border-t border-border bg-background px-6 py-5">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-4 pb-4"
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-semibold">Keranjang</Text>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Tutup keranjang"
                  onPress={() => setPayOpen(false)}
                >
                  <Icon as={X} size={18} />
                </Button>
              </View>

              {cart.length === 0 ? (
                <Text className="py-6 text-center text-sm text-muted-foreground">
                  Keranjang kosong.
                </Text>
              ) : (
                cart.map((line) => (
                  <View
                    key={line.productId}
                    className="flex-row items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="font-medium" numberOfLines={1}>
                        {line.name}
                      </Text>
                      <Text className="mt-0.5 text-sm text-primary">
                        {formatRupiah(line.price * line.qty)}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Kurangi ${line.name}`}
                        onPress={() =>
                          updateCart((lines) =>
                            setQty(lines, line.productId, line.qty - 1),
                          )
                        }
                      >
                        <Icon as={Minus} size={14} />
                      </Button>
                      <Text
                        className="w-8 text-center text-sm font-medium"
                        testID={`qty-${line.name}`}
                      >
                        {line.qty}
                      </Text>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Tambah ${line.name}`}
                        disabled={line.stock !== null && line.qty >= line.stock}
                        onPress={() =>
                          updateCart((lines) =>
                            setQty(lines, line.productId, line.qty + 1),
                          )
                        }
                      >
                        <Icon as={Plus} size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Hapus ${line.name} dari keranjang`}
                        onPress={() =>
                          updateCart((lines) =>
                            removeLine(lines, line.productId),
                          )
                        }
                      >
                        <Icon as={Trash2} size={14} />
                      </Button>
                    </View>
                  </View>
                ))
              )}

              <View className="flex-row items-center justify-between rounded-xl bg-secondary px-4 py-3">
                <Text className="font-medium">Total</Text>
                <Text className="text-lg font-semibold text-primary">
                  {formatRupiah(total)}
                </Text>
              </View>

              <View className="gap-2">
                <Label nativeID="pay-amount-label">Uang diterima</Label>
                <Input
                  aria-labelledby="pay-amount-label"
                  testID="pay-amount"
                  value={amountPaid}
                  onChangeText={(text) =>
                    setAmountPaid(text.replace(/\D/g, ""))
                  }
                  keyboardType="number-pad"
                  placeholder="Contoh: 50000"
                />
              </View>

              <View className="flex-row items-center justify-between">
                <Text className="text-muted-foreground">Kembalian</Text>
                <Text className="text-base font-semibold" testID="pay-change">
                  {paid >= total ? formatRupiah(changeDue(total, paid)) : "—"}
                </Text>
              </View>

              {draftError ||
              checkout.error ||
              (cart.length > 0 && paid > 0 && payError) ? (
                <Text
                  role="alert"
                  className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm leading-6 text-destructive"
                >
                  {draftError
                    ? localError(draftError)
                    : checkout.error
                      ? localError(checkout.error)
                      : checkoutError(cart, paid)}
                </Text>
              ) : null}

              <Button
                testID="pay-submit"
                size="lg"
                disabled={
                  Boolean(payError || draftError) ||
                  (cartLoadError?.userId === userId &&
                    Boolean(cartLoadError)) ||
                  checkout.isPending ||
                  !cartReady
                }
                onPress={() => void pay()}
              >
                <Text>
                  {checkout.isPending
                    ? "Menyimpan…"
                    : `Selesaikan · ${formatRupiah(total)}`}
                </Text>
              </Button>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Receipt after a successful sale. */}
      <Modal
        visible={receipt !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReceipt(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/50 p-6">
          <View className="w-full max-w-sm gap-4 rounded-2xl border border-border bg-background p-6">
            <Text className="text-center text-lg font-semibold text-primary">
              Transaksi berhasil
            </Text>
            {receipt ? (
              <>
                <Text className="text-center text-sm text-muted-foreground">
                  {receipt.noReceipt}
                </Text>
                <View className="gap-2">
                  {receipt.items.map((item) => (
                    <View
                      key={item.name}
                      className="flex-row justify-between gap-3"
                    >
                      <Text className="flex-1" numberOfLines={1}>
                        {item.qty}× {item.name}
                      </Text>
                      <Text className="text-muted-foreground">
                        {formatRupiah(item.price * item.qty)}
                      </Text>
                    </View>
                  ))}
                </View>
                <View className="gap-1 border-t border-border pt-3">
                  <Row label="Total" value={formatRupiah(receipt.total)} />
                  <Row
                    label="Diterima"
                    value={formatRupiah(receipt.amountPaid)}
                  />
                  <Row label="Kembalian" value={formatRupiah(receipt.change)} />
                </View>
              </>
            ) : null}
            <Button
              size="lg"
              testID="receipt-close"
              onPress={() => setReceipt(null)}
            >
              <Text>Selesai</Text>
            </Button>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between">
      <Text className="text-muted-foreground">{label}</Text>
      <Text className="font-medium">{value}</Text>
    </View>
  );
}

function ProductRow({
  product,
  cart,
  onAdd,
}: {
  product: Product;
  cart: CartLine[];
  onAdd: (product: CartProduct) => void;
}) {
  const inCart = findLine(cart, product.id)?.qty ?? 0;
  const enabled = canAdd(cart, product);
  const stockLabel =
    product.stock === null
      ? "Stok tidak dilacak"
      : product.stock <= 0
        ? "Habis"
        : inCart >= product.stock
          ? `Sisa ${product.stock} (semua di keranjang)`
          : `Sisa ${product.stock}`;

  return (
    <Pressable
      disabled={!enabled}
      onPress={() => onAdd(product)}
      testID={`kasir-product-${product.name}`}
      className={`rounded-xl border border-border bg-card px-5 py-4 ${enabled ? "active:bg-accent" : "opacity-60"}`}
    >
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="font-medium">{product.name}</Text>
          <Text className="mt-0.5 text-sm text-primary">
            {formatRupiah(product.price)}
          </Text>
          <Text className="mt-0.5 text-xs text-muted-foreground">
            {stockLabel}
            {inCart > 0 ? ` · di keranjang: ${inCart}` : ""}
          </Text>
        </View>
        <Icon
          as={Plus}
          size={18}
          className={enabled ? "text-primary" : "text-muted-foreground"}
        />
      </View>
    </Pressable>
  );
}
