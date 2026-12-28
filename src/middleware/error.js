
import { sendError } from "../utils/response.js";

export class AppError extends Error {
  constructor(status, message, code = null, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err, req, res, _next) {
  if (res.headersSent) return;

  // Detailed logging for debugging checkout and payment errors
  console.error("[SERVER ERROR]", {
    method: req.method,
    path: req.originalUrl,
    name: err.name,
    message: err.message,
    code: err.code,
    type: err.type,
    status: err.status,
    statusCode: err.statusCode,
    keyPattern: err.keyPattern,
    keyValue: err.keyValue,
    details: err.details,
    stack: err.stack,
  });

  let status = err.status || err.statusCode || 500;
  let message = err.message || "Internal server error";
  let code = err.code || null;
  let details = err.details || null;

  if (err.name === "ZodError") {
    status = 400;
    message =
      err.issues?.map(
        (i) => `${i.path.join(".") || "input"}: ${i.message}`
      ).join("; ") || "Validation failed";

    code = "VALIDATION_ERROR";
    details = err.issues;
  } else if (err.code === 11000) {
    status = 409;
    message = "A record with these details already exists";
    code = "DUPLICATE_KEY";
    details = {
      keyPattern: err.keyPattern || null,
      keyValue: err.keyValue || null,
    };
  } else if (err.type && String(err.type).startsWith("Stripe")) {
    status =
      err.statusCode >= 400 && err.statusCode < 500
        ? err.statusCode
        : 502;

    message = "Payment gateway error. Please try again.";
    code = err.type;
  } else if (
    err.name === "MongoNetworkError" ||
    err.name === "MongoServerSelectionError"
  ) {
    status = 503;
    message = "Database temporarily unavailable";
  } else if (err.message === "Not allowed by CORS") {
    status = 403;
    message = "Origin not allowed by CORS";
  }

  if (status >= 500) {
    console.error("[INTERNAL SERVER ERROR]", err);

    if (code !== "STRIPE_NOT_CONFIGURED") {
      message = status === 503
        ? message
        : "Internal server error";
    }
  }

  return sendError(res, status, message, code, details);
}
