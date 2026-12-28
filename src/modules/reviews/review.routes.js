import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./review.controller.js";

const router = Router();
router.get("/listings/:listingId/reviews", asyncHandler(controller.forListing));
router.post("/reviews", authenticate, asyncHandler(controller.create));
router.get("/reviews/mine", authenticate, asyncHandler(controller.mine));
router.get("/admin/reviews", authenticate, requireAdmin, asyncHandler(controller.adminList));
router.delete("/admin/reviews/:id", authenticate, requireAdmin, asyncHandler(controller.adminRemove));

export default router;
