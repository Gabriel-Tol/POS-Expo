import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import { saveStoreName } from "@/features/store-profile/store";

export default function StoreSetupScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    const storeName = name.trim();
    if (!storeName) {
      setError("Nama toko wajib diisi.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveStoreName(storeName);
      router.replace("/");
    } catch {
      setError("Nama toko gagal disimpan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 justify-center bg-background p-6"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View className="gap-5 rounded-2xl border border-border bg-card p-6">
        <View className="gap-1">
          <Text className="text-2xl font-semibold">Siapkan toko</Text>
          <Text className="text-sm text-muted-foreground">
            Masukkan nama toko untuk mulai menggunakan kasir. Data disimpan di
            perangkat ini.
          </Text>
        </View>
        <View className="gap-2">
          <Label nativeID="store-name-label">Nama toko</Label>
          <Input
            aria-labelledby="store-name-label"
            testID="store-name-input"
            value={name}
            onChangeText={setName}
            placeholder="Contoh: Toko Melati"
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
          />
        </View>
        {error ? (
          <Text className="text-sm text-destructive">{error}</Text>
        ) : null}
        <Button
          testID="store-setup-submit"
          onPress={() => void submit()}
          disabled={saving}
        >
          <Text>{saving ? "Menyimpan…" : "Mulai"}</Text>
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
}
