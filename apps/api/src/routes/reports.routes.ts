import { Router } from "express";
import { dailyReportQuerySchema } from "@starter/shared/validators/reports";
import { getAuth, requireAuth } from "../middleware/auth";
import { requireTrustedOrigin } from "../middleware/origin";
import { getDailyReport } from "../services/reports.service";

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireTrustedOrigin);

reportsRouter.get("/daily", async (req, res) => {
  const query = dailyReportQuerySchema.parse(req.query);
  res.json({ data: await getDailyReport(getAuth(req).user.id, query) });
});
