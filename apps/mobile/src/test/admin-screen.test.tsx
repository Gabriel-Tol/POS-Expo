import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Alert } from "react-native";
import { render, screen, userEvent } from "@testing-library/react-native";
import AdminScreen from "@/app/admin";

const mockCreateCashier =
  jest.fn<
    (input: {
      name: string;
      email: string;
      password: string;
    }) => Promise<unknown>
  >();
const mockDeactivateUser = jest.fn();
let mockUsers: Record<string, unknown>[];
const cashier = {
  id: "cashier-1",
  name: "Rina",
  email: "rina@example.com",
  role: "user",
  banned: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
jest.mock("@/features/admin/hooks", () => ({
  useAdminNotes: () => ({
    data: { data: [] },
    isPending: false,
    isRefetching: false,
    refetch: jest.fn(),
    error: null,
  }),
  useDeleteAnyNote: () => ({
    mutate: jest.fn(),
    isPending: false,
    error: null,
  }),
  useListUsers: () => ({
    data: { data: mockUsers },
    isPending: false,
    isRefetching: false,
    refetch: jest.fn(),
    error: null,
  }),
  useCreateCashier: () => ({
    mutateAsync: mockCreateCashier,
    isPending: false,
    error: null,
  }),
  useDeactivateUser: () => ({
    mutate: mockDeactivateUser,
    isPending: false,
    error: null,
  }),
}));
jest.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "owner-1" } } }) },
}));
jest.mock("lucide-react-native", () => ({
  Trash2: () => null,
  User: () => null,
  UserPlus: () => null,
  Users: () => null,
}));

beforeEach(() => {
  mockUsers = [cashier];
  mockCreateCashier.mockReset().mockResolvedValue({ data: cashier });
  mockDeactivateUser.mockReset();
});

describe("Kelola Kasir", () => {
  it("creates a cashier with all required fields and clears the form", async () => {
    mockCreateCashier.mockImplementation(async () => ({ data: cashier }));
    await render(<AdminScreen />);
    const user = userEvent.setup();
    await user.type(screen.getByTestId("new-user-name"), "Rina");
    await user.type(screen.getByTestId("new-user-email"), "rina@example.com");
    await user.type(screen.getByTestId("new-user-password"), "Kasir-pass-123");
    await user.press(screen.getByTestId("add-user"));

    expect(mockCreateCashier).toHaveBeenCalledWith({
      name: "Rina",
      email: "rina@example.com",
      password: "Kasir-pass-123",
    });
    expect(screen.getByTestId("new-user-name").props.value).toBe("");
    expect(screen.getByTestId("new-user-password").props.value).toBe("");
  });

  it("does not show a deactivation action for the current owner", async () => {
    mockUsers = [{ ...cashier, id: "owner-1" }];
    await render(<AdminScreen />);
    expect(screen.queryByText("Nonaktifkan")).toBeNull();
  });

  it("asks for confirmation before deactivating another account", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(<AdminScreen />);
    await userEvent.setup().press(screen.getByText("Nonaktifkan"));
    expect(alert).toHaveBeenCalledWith(
      "Nonaktifkan akun?",
      expect.stringContaining("Riwayat transaksi tetap tersimpan"),
      expect.any(Array),
    );
    alert.mockRestore();
  });
});
