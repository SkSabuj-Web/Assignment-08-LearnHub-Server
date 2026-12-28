import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./payment.controller.js";

const router = Router();

router.post(
  "/payments/verify",
  authenticate,
  rateLimit({ windowMs: 60_000, max: 30, prefix: "verify" }),
  asyncHandler(controller.verify)
);
router.get("/payments/status/:orderId", authenticate, asyncHandler(controller.status));
router.get("/admin/transactions", authenticate, requireAdmin, asyncHandler(controller.adminTransactions));

export default router;
