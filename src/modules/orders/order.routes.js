import { Router } from "express";
import { authenticate, requireAdmin, requireApprovedSeller } from "../../middleware/auth.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./order.controller.js";

const router = Router();

router.post("/checkout", authenticate, rateLimit({ windowMs: 60_000, max: 15, prefix: "checkout" }), asyncHandler(controller.checkout));
router.get("/orders/mine", authenticate, asyncHandler(controller.mine));
router.get("/orders/:id", authenticate, asyncHandler(controller.getOne));
router.get("/orders/:id/receipt", authenticate, asyncHandler(controller.receipt));
router.post("/orders/:id/retry-payment", authenticate, rateLimit({ windowMs: 60_000, max: 15, prefix: "retry" }), asyncHandler(controller.retryPayment));
router.patch("/orders/:id/status", authenticate, asyncHandler(controller.updateStatus));

// Seller dashboards
router.get("/seller/sales", authenticate, requireApprovedSeller, asyncHandler(controller.sellerSales));
router.get("/seller/purchases", authenticate, requireApprovedSeller, asyncHandler(controller.sellerPurchases));

// Admin
router.get("/admin/orders", authenticate, requireAdmin, asyncHandler(controller.adminList));

export default router;
