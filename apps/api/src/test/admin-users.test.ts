import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { agent, originHeader, setRole, signUp } from "./helpers";

const app = createApp();
const cashierPassword = "Cashier-password-123!";

describe("admin cashier accounts", () => {
  it("creates a cashier with the user role and never returns password fields", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Owner");
    await setRole(ownerEmail, "admin");
    const email = `cashier-${randomUUID()}@example.com`;

    const response = await owner
      .post("/api/admin/users")
      .set(originHeader)
      .send({ name: "New Cashier", email, password: cashierPassword });

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      name: "New Cashier",
      email,
      role: "user",
    });
    expect(response.body.data).not.toHaveProperty("password");
    expect(response.body.data).not.toHaveProperty("passwordHash");
    const login = await agent(app)
      .post("/api/auth/sign-in/email")
      .set(originHeader)
      .send({ email, password: cashierPassword });
    expect(login.status).toBe(200);
  });

  it("rejects invalid inputs and duplicate emails safely", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Owner");
    await setRole(ownerEmail, "admin");

    expect(
      (
        await owner.post("/api/admin/users").set(originHeader).send({
          name: "Cashier",
          email: "bad-email",
          password: cashierPassword,
        })
      ).status,
    ).toBe(422);
    const inputs = [
      {
        input: {
          name: "Cashier",
          email: ownerEmail,
          password: cashierPassword,
        },
        status: 409,
      },
      {
        input: {
          name: "Cashier",
          email: `short-${randomUUID()}@example.com`,
          password: "short",
        },
        status: 422,
      },
      {
        input: {
          name: " ",
          email: `blank-${randomUUID()}@example.com`,
          password: cashierPassword,
        },
        status: 422,
      },
      {
        input: {
          name: "x".repeat(121),
          email: `long-${randomUUID()}@example.com`,
          password: cashierPassword,
        },
        status: 422,
      },
      {
        input: {
          name: "Cashier",
          email: `long-pass-${randomUUID()}@example.com`,
          password: "x".repeat(129),
        },
        status: 422,
      },
      {
        input: {
          name: "Cashier",
          email: `role-${randomUUID()}@example.com`,
          password: cashierPassword,
          role: "admin",
        },
        status: 422,
      },
    ];
    for (const { input, status } of inputs) {
      const response = await owner
        .post("/api/admin/users")
        .set(originHeader)
        .send(input);
      expect(response.status).toBe(status);
    }
  });

  it("only allows an admin to create or deactivate accounts", async () => {
    const cashier = agent(app);
    await signUp(cashier);
    const unauthorizedCreate = await cashier
      .post("/api/admin/users")
      .set(originHeader)
      .send({
        name: "Cashier",
        email: `new-${randomUUID()}@example.com`,
        password: cashierPassword,
      });
    expect(unauthorizedCreate.status).toBe(403);
    const unauthorizedDeactivate = await cashier
      .post(`/api/admin/users/${randomUUID()}/deactivate`)
      .set(originHeader)
      .send({});
    expect(unauthorizedDeactivate.status).toBe(403);
  });

  it("deactivates a cashier without deleting the account and blocks sign-in", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Owner");
    await setRole(ownerEmail, "admin");
    const created = await owner
      .post("/api/admin/users")
      .set(originHeader)
      .send({
        name: "Cashier",
        email: `cashier-${randomUUID()}@example.com`,
        password: cashierPassword,
      });
    expect(created.status).toBe(201);

    const cashier = agent(app);
    expect(
      (
        await cashier
          .post("/api/auth/sign-in/email")
          .set(originHeader)
          .send({ email: created.body.data.email, password: cashierPassword })
      ).status,
    ).toBe(200);

    const response = await owner
      .post(`/api/admin/users/${created.body.data.id}/deactivate`)
      .set(originHeader)
      .send({});
    expect(response.status).toBe(200);
    expect(response.body.data.banned).toBe(true);
    expect((await cashier.get("/api/notes")).status).toBe(401);
    expect(
      (
        await agent(app)
          .post("/api/auth/sign-in/email")
          .set(originHeader)
          .send({ email: created.body.data.email, password: cashierPassword })
      ).status,
    ).not.toBe(200);
  });

  it("does not let an owner deactivate their own account", async () => {
    const owner = agent(app);
    const ownerEmail = await signUp(owner, "Owner");
    await setRole(ownerEmail, "admin");
    const response = await owner
      .post(
        `/api/admin/users/${(await owner.get("/api/admin/users")).body.data.find((u: { email: string }) => u.email === ownerEmail).id}/deactivate`,
      )
      .set(originHeader)
      .send({});
    expect(response.status).toBe(400);
  });
});
