import { DarkTheme, DefaultTheme, type Theme } from "expo-router";

// Navigation chrome (headers, screen backgrounds) cannot read CSS variables,
// so these mirror the tokens in src/global.css. Keep them in sync.
export const THEME = {
  light: {
    background: "hsl(210 17% 98%)", // #F8F9FA
    foreground: "hsl(0 0% 3.9%)",
    card: "hsl(0 0% 100%)",
    primary: "hsl(214 82% 51%)", // #1A73E8
    destructive: "hsl(0 84.2% 60.2%)",
    border: "hsl(210 17% 91%)",
    mutedForeground: "hsl(0 0% 45.1%)",
  },
  dark: {
    background: "hsl(0 0% 3.9%)",
    foreground: "hsl(0 0% 98%)",
    card: "hsl(0 0% 3.9%)",
    primary: "hsl(214 82% 51%)", // #1A73E8
    destructive: "hsl(0 70.9% 59.4%)",
    border: "hsl(0 0% 14.9%)",
    mutedForeground: "hsl(0 0% 63.9%)",
  },
};

export const NAV_THEME: Record<"light" | "dark", Theme> = {
  light: {
    ...DefaultTheme,
    colors: {
      background: THEME.light.background,
      border: THEME.light.border,
      card: THEME.light.card,
      notification: THEME.light.destructive,
      primary: THEME.light.primary,
      text: THEME.light.foreground,
    },
  },
  dark: {
    ...DarkTheme,
    colors: {
      background: THEME.dark.background,
      border: THEME.dark.border,
      card: THEME.dark.card,
      notification: THEME.dark.destructive,
      primary: THEME.dark.primary,
      text: THEME.dark.foreground,
    },
  },
};
