import { Router } from "express";
import { authenticate, optionalAuthenticate, requireAdmin, requireApprovedSeller } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./listing.controller.js";

const router = Router();

// Public
router.get("/listings", asyncHandler(controller.browse));
router.get("/listings/featured", asyncHandler(controller.featured));

// Authenticated seller (must precede /listings/:id)
router.get("/listings/mine", authenticate, requireApprovedSeller, asyncHandler(controller.mine));

router.get("/listings/:id", optionalAuthenticate, asyncHandler(controller.getOne));
router.post("/listings", authenticate, requireApprovedSeller, asyncHandler(controller.create));
router.patch("/listings/:id", authenticate, asyncHandler(controller.update));
router.delete("/listings/:id", authenticate, asyncHandler(controller.remove));

// Admin
router.get("/admin/listings", authenticate, requireAdmin, asyncHandler(controller.adminList));
router.patch("/admin/listings/:id", authenticate, requireAdmin, asyncHandler(controller.moderate));

export default router;
