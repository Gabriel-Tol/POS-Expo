import { useState } from "react";
import { Alert, FlatList, RefreshControl, View } from "react-native";
import { Trash2, User, UserPlus, Users } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import { ListState } from "@/components/list-state";
import { useAdminNotes, useDeleteAnyNote } from "@/features/admin/hooks";
import {
  useCreateCashier,
  useDeactivateUser,
  useListUsers,
} from "@/features/admin/hooks";
import { dateFormat } from "@/features/notes/components/note-item";
import { errorMessage } from "@/lib/api/client";
import { authClient } from "@/lib/auth-client";

// Reached only when the role allows it (the root layout's guard), and the API
// re-checks the permission on every request.
export default function AdminScreen() {
  const { data: session } = authClient.useSession();
  const notes = useAdminNotes();
  const remove = useDeleteAnyNote();
  const users = useListUsers();
  const create = useCreateCashier();
  const deactivate = useDeactivateUser();
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");

  return (
    <FlatList
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 p-6"
      contentInsetAdjustmentBehavior="automatic"
      data={[
        { id: "notes", title: "Kelola Catatan" },
        { id: "users", title: "Kelola Kasir" },
      ]}
      keyExtractor={(section) => section.id}
      renderItem={({ item }) =>
        item.id === "notes" ? (
          <NotesSection notes={notes} remove={remove} />
        ) : (
          <UsersSection
            users={users}
            create={create}
            deactivate={deactivate}
            newUserName={newUserName}
            setNewUserName={setNewUserName}
            newUserEmail={newUserEmail}
            setNewUserEmail={setNewUserEmail}
            newUserPassword={newUserPassword}
            setNewUserPassword={setNewUserPassword}
            currentUserId={session?.user.id}
          />
        )
      }
      ListEmptyComponent={
        <ListState
          loading={notes.isPending || users.isPending}
          error={notes.error || users.error}
          onRetry={() => {
            void notes.refetch();
            void users.refetch();
          }}
          empty="Tidak ada data."
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={notes.isRefetching || users.isRefetching}
          onRefresh={() => {
            void notes.refetch();
            void users.refetch();
          }}
        />
      }
    />
  );
}

function NotesSection({
  notes,
  remove,
}: {
  notes: ReturnType<typeof useAdminNotes>;
  remove: ReturnType<typeof useDeleteAnyNote>;
}) {
  return (
    <View className="gap-3">
      <Text className="text-lg font-semibold">Kelola Catatan</Text>
      <Text className="text-sm leading-6 text-muted-foreground">
        Catatan semua akun, terbaru di atas. Menghapus di sini akan menghapus
        catatan untuk pemiliknya juga.
      </Text>
      {remove.error ? (
        <Text role="alert" className="text-sm text-destructive">
          {errorMessage(remove.error)}
        </Text>
      ) : null}
      <FlatList
        data={notes.data?.data ?? []}
        keyExtractor={(note) => note.id}
        renderItem={({ item }) => (
          <View
            className="flex-row items-start justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4"
            testID="admin-note"
          >
            <View className="min-w-0 flex-1">
              <Text className="font-medium">{item.title}</Text>
              <Text className="mt-1 text-sm text-muted-foreground">
                {item.ownerName} · {item.ownerEmail}
              </Text>
              <Text className="mt-2 text-xs text-muted-foreground">
                {dateFormat.format(new Date(item.createdAt))}
              </Text>
            </View>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${item.title}`}
              disabled={remove.isPending}
              onPress={() => remove.mutate(item.id)}
            >
              <Icon as={Trash2} size={16} />
            </Button>
          </View>
        )}
        ListEmptyComponent={
          <ListState
            loading={notes.isPending}
            error={notes.error}
            onRetry={() => void notes.refetch()}
            empty="Belum ada catatan di akun manapun."
          />
        }
      />
    </View>
  );
}

function UsersSection({
  users,
  create,
  deactivate,
  newUserName,
  setNewUserName,
  newUserEmail,
  setNewUserEmail,
  newUserPassword,
  setNewUserPassword,
  currentUserId,
}: {
  users: ReturnType<typeof useListUsers>;
  create: ReturnType<typeof useCreateCashier>;
  deactivate: ReturnType<typeof useDeactivateUser>;
  newUserName: string;
  setNewUserName: (name: string) => void;
  newUserEmail: string;
  setNewUserEmail: (email: string) => void;
  newUserPassword: string;
  setNewUserPassword: (password: string) => void;
  currentUserId: string | undefined;
}) {
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-lg font-semibold flex-row items-center gap-2">
          <Icon as={Users} size={20} />
          Kelola Kasir
        </Text>
      </View>
      <Text className="text-sm leading-6 text-muted-foreground">
        Buat akun Kasir dan nonaktifkan akun tanpa menghapus riwayat transaksi.
      </Text>

      <View className="gap-4 rounded-xl border border-border bg-card px-5 py-5">
        <Text className="text-base font-semibold">Tambah Kasir Baru</Text>
        <View className="gap-3 mt-3">
          <View className="gap-2">
            <Label nativeID="new-user-name">Nama</Label>
            <Input
              aria-labelledby="new-user-name"
              testID="new-user-name"
              value={newUserName}
              onChangeText={setNewUserName}
              placeholder="Nama Kasir"
              autoComplete="name"
            />
          </View>
          <View className="gap-2">
            <Label nativeID="new-user-email">Email</Label>
            <Input
              aria-labelledby="new-user-email"
              testID="new-user-email"
              value={newUserEmail}
              onChangeText={setNewUserEmail}
              placeholder="email@kasir.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
          </View>
          <View className="gap-2">
            <Label nativeID="new-user-password">Kata sandi awal</Label>
            <Input
              aria-labelledby="new-user-password"
              testID="new-user-password"
              value={newUserPassword}
              onChangeText={setNewUserPassword}
              placeholder="Minimal 8 karakter"
              secureTextEntry
              autoComplete="new-password"
            />
          </View>
          <Button
            testID="add-user"
            onPress={async () => {
              try {
                await create.mutateAsync({
                  name: newUserName.trim(),
                  email: newUserEmail.trim(),
                  password: newUserPassword,
                });
                setNewUserName("");
                setNewUserEmail("");
                setNewUserPassword("");
              } catch {
                // Mutation error is displayed below.
              }
            }}
            disabled={
              !newUserName.trim() ||
              !newUserEmail.trim() ||
              newUserPassword.length < 8 ||
              create.isPending
            }
          >
            <Icon as={UserPlus} size={16} />
            <Text>{create.isPending ? "Menambah…" : "Tambah Kasir"}</Text>
          </Button>
          {create.error ? (
            <Text role="alert" className="text-sm text-destructive">
              {errorMessage(create.error)}
            </Text>
          ) : null}
          {deactivate.error ? (
            <Text role="alert" className="text-sm text-destructive">
              {errorMessage(deactivate.error)}
            </Text>
          ) : null}
        </View>
      </View>

      <FlatList
        data={users.data?.data ?? []}
        keyExtractor={(user) => user.id}
        renderItem={({ item }) => (
          <View
            className="flex-row items-start justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4"
            testID="admin-user"
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-3">
              <Icon as={User} size={20} className="text-muted-foreground" />
              <View>
                <Text className="font-medium">{item.name}</Text>
                <Text className="mt-1 text-sm text-muted-foreground">
                  {item.email}
                </Text>
                <Text className="mt-1 text-sm text-muted-foreground">
                  {item.banned
                    ? "Nonaktif"
                    : item.role === "admin"
                      ? "Pemilik"
                      : "Kasir"}
                </Text>
              </View>
            </View>
            {item.id === currentUserId ? (
              <Text className="text-xs text-muted-foreground">Anda</Text>
            ) : item.banned ? null : (
              <Button
                variant="ghost"
                size="sm"
                disabled={deactivate.isPending}
                onPress={() =>
                  Alert.alert(
                    "Nonaktifkan akun?",
                    `Akun ${item.name} (${item.email}) tidak bisa digunakan lagi. Riwayat transaksi tetap tersimpan.`,
                    [
                      { text: "Batal", style: "cancel" },
                      {
                        text: "Nonaktifkan",
                        style: "destructive",
                        onPress: () => deactivate.mutate(item.id),
                      },
                    ],
                  )
                }
              >
                <Text>Nonaktifkan</Text>
              </Button>
            )}
          </View>
        )}
        ListEmptyComponent={
          <ListState
            loading={users.isPending}
            error={users.error}
            onRetry={() => void users.refetch()}
            empty="Belum ada kasir terdaftar."
          />
        }
      />
    </View>
  );
}
