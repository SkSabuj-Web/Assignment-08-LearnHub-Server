import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./sellerApplication.controller.js";

const router = Router();
router.post("/seller-applications", authenticate, asyncHandler(controller.apply));
router.get("/seller-applications/me", authenticate, asyncHandler(controller.mine));
router.get("/admin/seller-applications", authenticate, requireAdmin, asyncHandler(controller.list));
router.patch("/admin/seller-applications/:id", authenticate, requireAdmin, asyncHandler(controller.review));

export default router;
