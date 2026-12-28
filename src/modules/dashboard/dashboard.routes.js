import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./dashboard.controller.js";

const router = Router();
router.get("/dashboard/overview", authenticate, asyncHandler(controller.overview));

export default router;
