import { Router } from "express";
import {
  listProductsQuerySchema,
  syncProductsSchema,
} from "@starter/shared/validators/products";
import { getAuth, requireAuth, requirePermission } from "../middleware/auth";
import { jsonBody } from "../middleware/body";
import { requireTrustedOrigin } from "../middleware/origin";
import { listProducts, syncProducts } from "../services/products.service";

export const productsRouter = Router();

productsRouter.use(requireAuth, requireTrustedOrigin);

productsRouter.get("/", async (req, res) => {
  const query = listProductsQuerySchema.parse(req.query);
  res.json({ data: await listProducts(query) });
});

productsRouter.post(
  "/sync",
  requirePermission({ products: ["manage"] }),
  jsonBody,
  async (req, res) => {
    const input = syncProductsSchema.parse(req.body);
    res.json({ data: await syncProducts(getAuth(req).user.id, input) });
  },
);
