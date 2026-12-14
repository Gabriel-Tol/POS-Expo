import { Router } from "express";
import {
  listNotesSchema,
  noteIdSchema,
} from "@starter/shared/validators/notes";
import { createCashierSchema } from "@starter/shared/validators/users";
import {
  adminDailyReportQuerySchema,
  adminPeriodReportQuerySchema,
} from "@starter/shared/validators/reports";
import { HttpError } from "../lib/http-error";
import { fromNodeHeaders } from "better-auth/node";
import { getAuth, requireAuth, requirePermission } from "../middleware/auth";
import { jsonBody } from "../middleware/body";
import { requireTrustedOrigin } from "../middleware/origin";
import { deleteAnyNote, listAnyNotes } from "../services/notes.service";
import {
  createCashier,
  deactivateUser,
  listUsers,
  setUserRole,
} from "../services/users.service";
import {
  exportAnyTransactionsCsv,
  getAnyDailyReport,
  getAnyPeriodReport,
} from "../services/reports.service";
import { z } from "zod";

// Cross-account endpoints. Order matters: 401 without a session, 403 for an
// untrusted origin, then 403 without the permission — all before a service runs.
export const adminRouter = Router();

adminRouter.use(requireAuth, requireTrustedOrigin);

adminRouter.get(
  "/notes",
  requirePermission({ notes: ["read-any"] }),
  async (req, res) => {
    const query = listNotesSchema.parse(req.query);
    res.json(await listAnyNotes(query));
  },
);

adminRouter.delete(
  "/notes/:id",
  requirePermission({ notes: ["delete-any"] }),
  async (req, res) => {
    const id = noteIdSchema.parse(req.params.id);
    if (!(await deleteAnyNote(id)))
      throw new HttpError(404, "NOT_FOUND", "Note not found.");
    res.status(204).end();
  },
);

adminRouter.get(
  "/users",
  requirePermission({ users: ["read-any"] }),
  async (req, res) => {
    res.json(await listUsers());
  },
);

adminRouter.post(
  "/users",
  requirePermission({ users: ["manage-any"] }),
  jsonBody,
  async (req, res) => {
    const input = createCashierSchema.parse(req.body);
    const created = await createCashier(input, fromNodeHeaders(req.headers));
    res.status(201).json({ data: created });
  },
);

adminRouter.post(
  "/users/:id/deactivate",
  requirePermission({ users: ["manage-any"] }),
  jsonBody,
  async (req, res) => {
    const id = z.string().min(1).max(200).parse(req.params.id);
    if (id === getAuth(req).user.id)
      throw new HttpError(
        400,
        "CANNOT_DEACTIVATE_SELF",
        "You cannot deactivate your own account.",
      );
    const updated = await deactivateUser(id, fromNodeHeaders(req.headers));
    res.json({ data: updated });
  },
);

adminRouter.post(
  "/users/role",
  requirePermission({ users: ["manage-any"] }),
  async (req, res) => {
    const { email, role } = z
      .object({ email: z.string().email(), role: z.enum(["user", "admin"]) })
      .parse(req.body);
    const updated = await setUserRole(email, role);
    if (!updated) throw new HttpError(404, "NOT_FOUND", "User not found.");
    res.json({ data: updated });
  },
);

adminRouter.get(
  "/reports/daily",
  requirePermission({ reports: ["read-any"] }),
  async (req, res) => {
    const query = adminDailyReportQuerySchema.parse(req.query);
    res.json({ data: await getAnyDailyReport(query) });
  },
);

adminRouter.get(
  "/reports/summary",
  requirePermission({ reports: ["read-any"] }),
  async (req, res) => {
    const query = adminPeriodReportQuerySchema.parse(req.query);
    res.json({ data: await getAnyPeriodReport(query) });
  },
);

adminRouter.get(
  "/reports/export",
  requirePermission({ reports: ["read-any"] }),
  async (req, res) => {
    const query = adminPeriodReportQuerySchema.parse(req.query);
    const csv = await exportAnyTransactionsCsv(query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="laporan-toko.csv"',
    );
    res.send(csv);
  },
);
