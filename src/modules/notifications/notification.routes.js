import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./notification.controller.js";

const router = Router();
router.get("/notifications", authenticate, asyncHandler(controller.list));
router.patch("/notifications/read-all", authenticate, asyncHandler(controller.markAllRead));
router.patch("/notifications/:id/read", authenticate, asyncHandler(controller.markRead));

export default router;
