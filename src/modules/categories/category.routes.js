import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./category.controller.js";

const router = Router();
router.get("/categories", asyncHandler(controller.list));
router.get("/categories/:id", asyncHandler(controller.getOne));
router.post("/categories", authenticate, requireAdmin, asyncHandler(controller.create));
router.put("/categories/:id", authenticate, requireAdmin, asyncHandler(controller.update));
router.delete("/categories/:id", authenticate, requireAdmin, asyncHandler(controller.remove));

export default router;
