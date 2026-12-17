import "@/global.css";

import { useEffect, useState } from "react";
import { PortalHost } from "@rn-primitives/portal";
import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { siteConfig } from "@starter/shared/site";
import { getStoreName } from "@/features/store-profile/store";
import { createQueryClient } from "@/lib/query-client";
import { NAV_THEME } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { colorScheme } = useColorScheme();
  const [queryClient] = useState(createQueryClient);
  const [storeName, setStoreName] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(true);

  useEffect(() => {
    let active = true;
    void getStoreName()
      .then((name) => {
        if (active) setStoreName(name);
      })
      .finally(() => {
        if (active) {
          setIsPending(false);
          SplashScreen.hide();
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (isPending) return null;

  const configured = Boolean(storeName);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider
        value={NAV_THEME[colorScheme === "dark" ? "dark" : "light"]}
      >
        <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
        <Stack>
          <Stack.Protected guard={configured} redirectTo="/sign-in">
            <Stack.Screen
              name="index"
              options={{ title: storeName ?? siteConfig.name }}
            />
            <Stack.Screen name="kasir" options={{ title: "Kasir" }} />
            <Stack.Screen name="produk" options={{ title: "Produk" }} />
            <Stack.Screen name="laporan" options={{ title: "Laporan" }} />
          </Stack.Protected>
          <Stack.Protected guard={!configured} redirectTo="/">
            <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          </Stack.Protected>
        </Stack>
        <PortalHost />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
