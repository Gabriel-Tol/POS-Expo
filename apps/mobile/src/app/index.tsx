import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { BarChart3, Package, ShoppingCart, Store } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { getStoreName } from "@/features/store-profile/store";

const menus = [
  {
    href: "/kasir" as const,
    title: "Kasir",
    description: "Pilih produk, hitung total, terima pembayaran.",
    icon: ShoppingCart,
    testID: "menu-kasir",
  },
  {
    href: "/produk" as const,
    title: "Produk",
    description: "Tambah, ubah, dan pantau stok barang.",
    icon: Package,
    testID: "menu-produk",
  },
  {
    href: "/laporan" as const,
    title: "Laporan",
    description: "Omzet harian dan daftar transaksi.",
    icon: BarChart3,
    testID: "menu-laporan",
  },
];

export default function HomeScreen() {
  const router = useRouter();
  const [storeName, setStoreName] = useState("");

  useEffect(() => {
    void getStoreName().then((name) => setStoreName(name ?? "Toko"));
  }, []);

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 p-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: storeName }} />
      <View className="gap-1">
        <View className="flex-row items-center gap-2">
          <Icon as={Store} size={20} />
          <Text className="text-3xl font-semibold tracking-tight">
            {storeName}
          </Text>
        </View>
        <Text className="text-base text-muted-foreground">
          Mau jualan atau cek laporan hari ini?
        </Text>
      </View>

      <View className="gap-3">
        {menus.map((menu) => (
          <PressableMenu
            key={menu.href}
            menu={menu}
            onOpen={() => router.push(menu.href)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function PressableMenu({
  menu,
  onOpen,
}: {
  menu: (typeof menus)[number];
  onOpen: () => void;
}) {
  return (
    <Pressable
      onPress={onOpen}
      testID={menu.testID}
      className="flex-row items-center gap-4 rounded-xl border border-border bg-card px-5 py-4 active:bg-accent"
    >
      <View className="size-11 items-center justify-center rounded-lg bg-secondary">
        <Icon as={menu.icon} size={20} className="text-primary" />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base font-semibold">{menu.title}</Text>
        <Text className="mt-0.5 text-sm text-muted-foreground">
          {menu.description}
        </Text>
      </View>
    </Pressable>
  );
}
