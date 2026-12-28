import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { COLLECTIONS, col } from "../config/db.js";
import { safeObjectId } from "../utils/ids.js";
import { sendError } from "../utils/response.js";

const JWKS = createRemoteJWKSet(new URL(`${env.clientUrl}/api/auth/jwks`));

export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return sendError(res, 401, "Authentication required", "UNAUTHORIZED");
  }

  try {
    const token = authHeader.slice(7).trim();
    const { payload } = await jwtVerify(token, JWKS);
    req.auth = payload;
    req.user = payload; // preserve existing middleware contract

    const id = safeObjectId(payload.sub);
    const user = id
      ? await col(COLLECTIONS.USERS).findOne({ _id: id })
      : await col(COLLECTIONS.USERS).findOne({ email: String(payload.email || "").toLowerCase() });

    if (!user) return sendError(res, 401, "Account not found", "ACCOUNT_MISSING");
    if (user.isBanned) return sendError(res, 403, "This account has been suspended", "ACCOUNT_BANNED");

    req.currentUser = user;
    return next();
  } catch (error) {
    if (error.code === "ACCOUNT_MISSING" || error.code === "ACCOUNT_BANNED") throw error;
    console.error("JWT verification failed:", error.message);
    return sendError(res, 401, "Invalid or expired token", "INVALID_TOKEN");
  }
}

export async function optionalAuthenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return next();
  try {
    const token = authHeader.slice(7).trim();
    const { payload } = await jwtVerify(token, JWKS);
    const id = safeObjectId(payload.sub);
    const user = id
      ? await col(COLLECTIONS.USERS).findOne({ _id: id })
      : await col(COLLECTIONS.USERS).findOne({ email: String(payload.email || "").toLowerCase() });
    if (user && !user.isBanned) {
      req.auth = payload;
      req.user = payload;
      req.currentUser = user;
    }
  } catch {
    // Public route: ignore invalid optional token
  }
  return next();
}

export function requireRoles(...roles) {
  return (req, res, next) => {
    const role = req.currentUser?.role || "user";
    if (!roles.includes(role)) {
      return sendError(res, 403, "You do not have permission to perform this action", "FORBIDDEN");
    }
    return next();
  };
}

export const requireAdmin = requireRoles("admin");
export const requireSellerRole = requireRoles("seller", "admin");

export function requireApprovedSeller(req, res, next) {
  const user = req.currentUser;
  if (user?.role !== "seller" || user.sellerStatus !== "approved") {
    return sendError(
      res,
      403,
      "Only approved sellers can perform this action. Complete seller approval first.",
      "SELLER_APPROVAL_REQUIRED"
    );
  }
  return next();
}

export function requireBuyer(req, res, next) {
  if (req.currentUser?.role === "admin") {
    return sendError(res, 403, "Admin accounts cannot make purchases", "FORBIDDEN");
  }
  return next();
}
