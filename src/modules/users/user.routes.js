import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./user.controller.js";

const router = Router();

// Auth session endpoint (uses the same verified JWT middleware)
router.get("/auth/me", authenticate, asyncHandler(controller.me));

router.patch("/users/me", authenticate, asyncHandler(controller.updateMe));

// Admin user management
router.get("/admin/users", authenticate, requireAdmin, asyncHandler(controller.list));
router.get("/admin/users/:id", authenticate, requireAdmin, asyncHandler(controller.details));
router.patch("/admin/users/:id/ban", authenticate, requireAdmin, asyncHandler(controller.ban));
router.post("/admin/users/:id/promote-seller", authenticate, requireAdmin, asyncHandler(controller.promote));

export default router;
