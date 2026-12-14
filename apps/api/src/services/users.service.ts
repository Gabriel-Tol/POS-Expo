import { desc, eq } from "drizzle-orm";
import { db } from "../db";
import { user } from "../db/schema";

const userFields = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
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