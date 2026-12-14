import { Router } from "express";
import {
  dailyReportQuerySchema,
  periodReportQuerySchema,
} from "@starter/shared/validators/reports";
import { getAuth, requireAuth } from "../middleware/auth";
import { requireTrustedOrigin } from "../middleware/origin";
import {
  exportTransactionsCsv,
  getDailyReport,
  getPeriodReport,
} from "../services/reports.service";

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireTrustedOrigin);

reportsRouter.get("/daily", async (req, res) => {
  const query = dailyReportQuerySchema.parse(req.query);
  res.json({ data: await getDailyReport(getAuth(req).user.id, query) });
});

reportsRouter.get("/summary", async (req, res) => {
  const query = periodReportQuerySchema.parse(req.query);
  res.json({ data: await getPeriodReport(getAuth(req).user.id, query) });
});

reportsRouter.get("/export", async (req, res) => {
  const query = periodReportQuerySchema.parse(req.query);
  const csv = await exportTransactionsCsv(getAuth(req).user.id, query);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="laporan-kasir.csv"',
  );
  res.send(csv);
});
