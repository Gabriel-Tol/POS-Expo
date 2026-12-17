import { Pressable, ScrollView, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import {
  BarChart3,
  NotebookPen,
  Package,
  ShieldCheck,
  ShoppingCart,
} from "lucide-react-native";
import { roleHasPermission } from "@starter/shared/permissions";
import { SignOutButton } from "@/components/sign-out-button";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { SyncStatusBanner } from "@/features/sync/components/sync-status";
import { authClient } from "@/lib/auth-client";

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
  const { data: session } = authClient.useSession();
  if (!session) return null;
  const { user } = session;
  // Hiding the button is presentation only. The admin screen and API guard
  // themselves.
  const isAdmin = roleHasPermission(user.role, { notes: ["read-any"] });

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 p-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ headerRight: () => <SignOutButton /> }} />
      <View className="gap-1">
        <Text className="text-3xl font-semibold tracking-tight">
          Welcome, {user.name}.
        </Text>
        <Text className="text-base text-muted-foreground">
          Mau jualan atau cek laporan hari ini?
        </Text>
      </View>

      <SyncStatusBanner />

      <View className="gap-3">
        {menus.map((menu) => (
          <PressableMenu
            key={menu.href}
            menu={menu}
            onOpen={() => router.push(menu.href)}
          />
        ))}
      </View>

      {isAdmin && (
        <View className="gap-3 rounded-xl border border-border bg-card px-5 py-4">
          <Text className="text-sm leading-6 text-muted-foreground">
            Your role can read every account’s notes.
          </Text>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onPress={() => router.push("/admin")}
          >
            <Icon as={ShieldCheck} size={16} />
            <Text>Open admin</Text>
          </Button>
        </View>
      )}

      <View className="gap-3">
        <Button
          variant="outline"
          className="self-start"
          onPress={() => router.push("/notes")}
        >
          <Icon as={NotebookPen} size={16} />
          <Text>Open the Notes example</Text>
        </Button>
        <Text className="text-sm text-muted-foreground">
          Signed in as {user.email}
        </Text>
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
