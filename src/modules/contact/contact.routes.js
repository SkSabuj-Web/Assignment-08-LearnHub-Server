import { Router } from "express";
import { COLLECTIONS, col } from "../../config/db.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { asyncHandler, AppError } from "../../middleware/error.js";
import { sanitizeText, isValidEmail } from "../../utils/validate.js";
import { sendSuccess } from "../../utils/response.js";

const router = Router();

router.post(
  "/contact",
  rateLimit({ windowMs: 60_000, max: 5, prefix: "contact" }),
  asyncHandler(async (req, res) => {
    const name = sanitizeText(req.body?.name, 100);
    const email = sanitizeText(req.body?.email, 120);
    const subject = sanitizeText(req.body?.subject, 160);
    const message = sanitizeText(req.body?.message, 2000);
    if (!name || !isValidEmail(email) || !subject || !message) {
      throw new AppError(400, "Name, valid email, subject, and message are required");
    }
    await col(COLLECTIONS.CONTACT_MESSAGES).insertOne({ name, email, subject, message, createdAt: new Date() });
    return sendSuccess(res, { received: true }, "Message received. Our team will get back to you.", 201);
  })
);

export default router;
