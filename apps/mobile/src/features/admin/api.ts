import type {
  AdminNoteDto,
  DataResponse,
  Paginated,
  UserDto,
} from "@starter/shared/types";
import type { CreateCashierInput } from "@starter/shared/validators/users";
import type { ListNotesInput } from "@starter/shared/validators/notes";
import { apiFetch } from "@/lib/api/client";

// Cross-account endpoints. The API answers 403 unless the caller's stored role
// grants the permission; the app's role check only decides what to show.

export function listAnyNotes(params: ListNotesInput, signal?: AbortSignal) {
  return apiFetch<Paginated<AdminNoteDto>>("/api/admin/notes", {
    query: params,
    signal,
  });
}

export function deleteAnyNote(id: string) {
  return apiFetch<void>(`/api/admin/notes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listUsers(signal?: AbortSignal) {
  return apiFetch<Paginated<UserDto>>("/api/admin/users", { signal });
}

export function createCashier(input: CreateCashierInput) {
  return apiFetch<DataResponse<UserDto>>("/api/admin/users", {
    method: "POST",
    body: input,
  });
}

export function deactivateUser(id: string) {
  return apiFetch<DataResponse<UserDto>>(
    `/api/admin/users/${encodeURIComponent(id)}/deactivate`,
    { method: "POST", body: {} },
  );
}

export function setUserRole(
  email: string,
  role: "user" | "admin",
  signal?: AbortSignal,
) {
  return apiFetch<void>("/api/admin/users/role", {
    method: "POST",
    body: { email, role },
    signal,
  });
}
