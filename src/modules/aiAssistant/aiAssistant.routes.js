import { Router } from "express";
import { rateLimit } from "../../middleware/rateLimit.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./aiAssistant.controller.js";

const router = Router();
router.post("/ai/chat", rateLimit({ windowMs: 60_000, max: 20, prefix: "ai" }), asyncHandler(controller.chatHandler));

export default router;
