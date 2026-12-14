import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ListNotesInput } from "@starter/shared/validators/notes";
import { notesKeys } from "@/features/notes/queries";
import {
  createCashier,
  deactivateUser,
  deleteAnyNote,
  setUserRole,
} from "./api";
import type { CreateCashierInput } from "@starter/shared/validators/users";
import { adminKeys, adminNotesQuery, adminUsersQuery } from "./queries";

export function useAdminNotes(params?: ListNotesInput) {
  return useQuery(adminNotesQuery(params));
}

export function useDeleteAnyNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteAnyNote,
    // The deleted note may also be in the admin's own Notes cache.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: notesKeys.all }),
      ]),
  });
}

export function useListUsers() {
  return useQuery(adminUsersQuery());
}

export function useCreateCashier() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCashierInput) => createCashier(input),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.users() }),
  });
}

export function useDeactivateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deactivateUser,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.users() }),
  });
}

export function useSetUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, role }: { email: string; role: "user" | "admin" }) =>
      setUserRole(email, role),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: adminKeys.users() }),
  });
}
