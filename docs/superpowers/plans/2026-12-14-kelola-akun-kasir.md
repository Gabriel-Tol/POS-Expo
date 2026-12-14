# Kelola Akun Kasir Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a store owner create cashier accounts directly and deactivate accounts without deleting transaction history.

**Architecture:** Keep account creation and deactivation behind authenticated, trusted-origin admin API routes with `users:manage-any`. Use Better Auth server-side APIs for password hashing, user creation, banning, and session handling; mobile sends only validated form data and displays account status.

**Tech Stack:** Express 5, Better Auth 1.7.7 admin plugin, Drizzle/PostgreSQL, shared Zod validators, Expo React Native, Jest/Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-kelola-akun-kasir-design.md`

## Global Constraints

- Use Better Auth and the installed admin plugin; do not store or hash passwords directly.
- Only `admin` with `users:manage-any` may create or deactivate accounts.
- Protect mutations with existing trusted-origin middleware.
- No new dependency or native module.
- New accounts always have role `user`; client cannot request a privileged role.
- Deactivation must preserve transactions and prevent the user from signing in.

## Review Focus

- Malformed or incomplete account details and passwords outside Better Auth's 8–128 character policy are rejected; test in API validator/route tests.
- Duplicate email does not create a second account or leak password material; test API error mapping.
- A non-admin cannot create, ban, or alter users; test each admin route with a cashier session.
- Owner cannot deactivate own account; test API route and retain owner access.
- Banned user cannot sign in, and existing sessions are handled as Better Auth specifies; test auth behavior where supported.

---

### Task 1: Shared user-management contracts and API

**Files:**

- Modify: `packages/shared/src/validators/users.ts` (create if needed)
- Modify: `packages/shared/src/types/api.ts`
- Modify: `packages/shared/package.json`
- Modify: `apps/api/src/routes/admin.routes.ts`
- Modify: `apps/api/src/services/users.service.ts`
- Test: `packages/shared/src/test/users.test.ts` (match package's existing test layout)
- Test: `apps/api/src/test/admin-users.test.ts`

**Interfaces:**

- Produces strict `createCashierSchema` with `{name, email, password}`; trim/cap name and email, require valid email and password length 8–128.
- Produces `createCashier`, `deactivateUser` service actions using Better Auth server APIs; response user DTO excludes password/hash.
- Routes: `POST /api/admin/users` and `POST /api/admin/users/:id/deactivate`, each guarded by auth, trusted origin, and `users:manage-any`.

- [x] Add strict shared schema; shared package has no test runner, so covered input bounds and role-field rejection through route tests.
- [x] Add API route tests proving admin can create user with role `user`, duplicate email returns a safe client error, password/hash absent in response, cashier gets 403, and owner self-deactivation is rejected; confirmed route tests failed before API implementation.
- [x] Implement Better Auth user creation and ban-based deactivation; return sanitized DTOs, map duplicate email to a safe conflict, reject own-account deactivation, and ensure user/session is banned through Better Auth rather than direct SQL.
- [x] Run full API tests (61 passing) and shared/API/mobile typechecks.

### Task 2: Mobile create/deactivate flows

**Files:**

- Modify: `apps/mobile/src/features/admin/api.ts`
- Modify: `apps/mobile/src/features/admin/queries.ts`
- Modify: `apps/mobile/src/features/admin/hooks.ts`
- Modify: `apps/mobile/src/app/admin.tsx`
- Test: `apps/mobile/src/test/admin-screen.test.tsx` (or extend existing admin screen test)

**Interfaces:**

- Mobile API calls the Task 1 endpoints with typed payloads and user DTO responses.
- `useCreateCashier()` and `useDeactivateUser()` mutations invalidate `adminKeys.users()`.
- User list shows active/banned state; creation inputs name/email/password; deactivate action confirms and is unavailable for current user or an already banned user.

- [x] Add screen tests for creation fields, successful submit clearing the form, confirmation before deactivation, and no self-deactivation control.
- [x] Replace the current “Tambah Kasir” role-edit placeholder with real account creation; remove the misleading delete-as-role-change action and add an explicit deactivate confirmation/action.
- [x] Display banned status without exposing sensitive data; after successful create/deactivate refresh user list.
- [x] Run targeted screen test (3 passing) and the mobile suite as part of `pnpm test`.

### Task 3: Full verification and review

**Files:**

- No planned production changes; fix issues in owning files if verification finds them.

- [x] Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm run doctor`.
- [x] Confirm API and mobile suite results; record unrelated Windows symlink failures separately.
- [x] Review final diff for permission checks, password exposure, self-deactivation, inaccurate UI copy, and accidental generated assets.
- [ ] Commit feature changes locally; do not push without an explicit request.
