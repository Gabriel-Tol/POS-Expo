import { desc, eq } from "drizzle-orm";
import type { CreateCashierInput } from "@starter/shared/validators/users";
import { db } from "../db";
import { user } from "../db/schema";
import { auth } from "../lib/auth";
import { HttpError } from "../lib/http-error";

const userFields = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  banned: user.banned,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
};

export async function listUsers() {
  const rows = await db
    .select(userFields)
    .from(user)
    .orderBy(desc(user.createdAt), desc(user.id));
  return { data: rows };
}

export async function setUserRole(email: string, role: "user" | "admin") {
  const [updated] = await db
    .update(user)
    .set({ role, updatedAt: new Date() })
    .where(eq(user.email, email))
    .returning(userFields);
  return updated;
}

export async function findUserByEmail(email: string) {
  const [found] = await db
    .select(userFields)
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  return found;
}

export async function createCashier(
  input: CreateCashierInput,
  headers: Headers,
) {
  if (await findUserByEmail(input.email.toLowerCase()))
    throw new HttpError(
      409,
      "USER_EXISTS",
      "An account with this email already exists.",
    );
  try {
    const { user: created } = await auth.api.createUser({
      body: { ...input, role: "user" },
      headers,
    });
    return {
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      banned: created.banned,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code =
      typeof error === "object" && error !== null && "body" in error
        ? JSON.stringify(error.body)
        : "";
    if (
      code.includes("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") ||
      message.includes("USER_ALREADY_EXISTS") ||
      message.includes("User already exists") ||
      (typeof error === "object" &&
        error !== null &&
        "status" in error &&
        error.status === "BAD_REQUEST" &&
        message.includes("already exists"))
    )
      throw new HttpError(
        409,
        "USER_EXISTS",
        "An account with this email already exists.",
      );
    throw error;
  }
}

export async function deactivateUser(id: string, headers: Headers) {
  const [target] = await db
    .select(userFields)
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  if (!target) throw new HttpError(404, "NOT_FOUND", "User not found.");
  if (target.role !== "user")
    throw new HttpError(
      400,
      "CASHIER_ONLY",
      "Only cashier accounts can be deactivated.",
    );
  const { user: updated } = await auth.api.banUser({
    body: { userId: id, banReason: "Account deactivated by owner" },
    headers,
  });
  return {
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    banned: updated.banned,
    createdAt: updated.createdAt,
    updatedAt: updated.updatedAt,
  };
}
