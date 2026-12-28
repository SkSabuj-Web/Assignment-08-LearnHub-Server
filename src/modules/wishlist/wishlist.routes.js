import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error.js";
import * as controller from "./wishlist.controller.js";

const router = Router();
router.get("/wishlist", authenticate, asyncHandler(controller.list));
router.post("/wishlist/:listingId", authenticate, asyncHandler(controller.add));
router.delete("/wishlist/:listingId", authenticate, asyncHandler(controller.remove));

export default router;
