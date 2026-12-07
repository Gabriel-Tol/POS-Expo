import { Router } from "express";
import {
  listTransactionsSchema,
  syncTransactionsSchema,
} from "@starter/shared/validators/transactions";
import { getAuth, requireAuth } from "../middleware/auth";
import { jsonBody } from "../middleware/body";
import { requireTrustedOrigin } from "../middleware/origin";
import {
  listTransactions,
  syncTransactions,
} from "../services/transactions.service";

export const transactionsRouter = Router();

transactionsRouter.use(requireAuth, requireTrustedOrigin);

transactionsRouter.get("/", async (req, res) => {
  const query = listTransactionsSchema.parse(req.query);
  res.json(await listTransactions(getAuth(req).user.id, query));
});

transactionsRouter.post("/sync", jsonBody, async (req, res) => {
  const input = syncTransactionsSchema.parse(req.body);
  const result = await syncTransactions(getAuth(req).user.id, input);
  res.json({ data: result });
});
