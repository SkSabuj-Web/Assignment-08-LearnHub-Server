import { COLLECTIONS, col } from "../../config/db.js";
import { objectId, publicUser } from "../../utils/ids.js";
import { escapeRegex, isValidEmail, sanitizeText } from "../../utils/validate.js";
import { paginationMeta } from "../../utils/response.js";
import { AppError } from "../../middleware/error.js";
import { createNotification } from "../notifications/notification.service.js";
import { unreadCount } from "../notifications/notification.service.js";

export async function getMe(user) {
  const application = await col(COLLECTIONS.SELLER_APPLICATIONS).findOne(
    { userId: user._id },
    { sort: { createdAt: -1 } }
  );
  return {
    user: publicUser(user),
    unreadNotifications: await unreadCount(user._id),
    sellerApplication: application
      ? { id: String(application._id), status: application.status, createdAt: application.createdAt }
      : null,
  };
}

export async function updateProfile(userId, body, actor) {
  const _id = objectId(userId, "user id");
  const target = await col(COLLECTIONS.USERS).findOne({ _id });
  if (!target) throw new AppError(404, "User not found");
  if (actor.role !== "admin" && String(actor._id) !== String(target._id)) {
    throw new AppError(403, "You can only update your own profile");
  }

  const updates = { updatedAt: new Date() };
  if (body.name !== undefined) {
    const name = sanitizeText(body.name, 100);
    if (name.length < 2) throw new AppError(400, "Name must be at least 2 characters");
    updates.name = name;
  }
  if (body.profileImage !== undefined) updates.profileImage = sanitizeText(body.profileImage, 1_500_000);
  if (body.phone !== undefined) updates.phone = sanitizeText(body.phone, 30);
  if (body.address !== undefined) updates.address = sanitizeText(body.address, 300);
  if (body.businessName !== undefined && (target.role === "seller" || body.applyBusiness)) {
    updates.businessName = sanitizeText(body.businessName, 120);
  }
  if (body.businessDescription !== undefined && (target.role === "seller" || body.applyBusiness)) {
    updates.businessDescription = sanitizeText(body.businessDescription, 1000);
  }

  await col(COLLECTIONS.USERS).updateOne({ _id }, { $set: updates });
  return publicUser(await col(COLLECTIONS.USERS).findOne({ _id }));
}

export async function listUsers(query) {
  const page = Number.parseInt(query.page, 10) || 1;
  const pageSize = Math.min(Number.parseInt(query.limit, 10) || 20, 100);
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.sellerStatus) filter.sellerStatus = query.sellerStatus;
  if (query.isBanned === "true") filter.isBanned = true;
  if (query.q) {
    const regex = { $regex: escapeRegex(sanitizeText(query.q, 100)), $options: "i" };
    filter.$or = [{ name: regex }, { email: regex }];
  }
  const [users, total] = await Promise.all([
    col(COLLECTIONS.USERS)
      .find(filter, { projection: { passwordHash: 0, password: 0 } })
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray(),
    col(COLLECTIONS.USERS).countDocuments(filter),
  ]);
  return { users: users.map(publicUser), pagination: paginationMeta(page, pageSize, total) };
}

export async function getUserDetails(id) {
  const user = await col(COLLECTIONS.USERS).findOne(
    { _id: objectId(id, "user id") },
    { projection: { passwordHash: 0, password: 0 } }
  );
  if (!user) throw new AppError(404, "User not found");
  const [listingCount, orderCount] = await Promise.all([
    col(COLLECTIONS.LISTINGS).countDocuments({ sellerId: user._id, isDeleted: { $ne: true } }),
    col(COLLECTIONS.ORDERS).countDocuments({ buyerId: user._id }),
  ]);
  return { ...publicUser(user), listingCount, orderCount };
}

export async function setBanStatus(id, isBanned, adminId) {
  const _id = objectId(id, "user id");
  if (String(_id) === String(adminId)) throw new AppError(400, "You cannot ban your own admin account");
  const result = await col(COLLECTIONS.USERS).updateOne(
    { _id },
    { $set: { isBanned: Boolean(isBanned), updatedAt: new Date() } }
  );
  if (!result.matchedCount) throw new AppError(404, "User not found");
  await createNotification(_id, {
    type: isBanned ? "account_suspended" : "account_restored",
    title: isBanned ? "Account suspended" : "Account restored",
    message: isBanned
      ? "Your Bechedaw.com account has been suspended by an administrator."
      : "Your Bechedaw.com account is active again.",
  });
  return col(COLLECTIONS.USERS).findOne({ _id }, { projection: { passwordHash: 0 } });
}

export async function promoteToSeller(id, adminId) {
  const _id = objectId(id, "user id");
  const user = await col(COLLECTIONS.USERS).findOne({ _id });
  if (!user) throw new AppError(404, "User not found");
  if (user.role === "admin") throw new AppError(400, "Admin accounts cannot be promoted to sellers");
  await col(COLLECTIONS.USERS).updateOne(
    { _id },
    { $set: { role: "seller", sellerStatus: "approved", updatedAt: new Date() } }
  );
  await createNotification(_id, {
    type: "seller_approved",
    title: "You are now an approved seller",
    message: "An admin approved your seller account. You can now create listings.",
    meta: { reviewedBy: String(adminId) },
  });
  return publicUser(await col(COLLECTIONS.USERS).findOne({ _id }));
}

export async function isEmailTaken(email) {
  if (!isValidEmail(email)) return false;
  return Boolean(await col(COLLECTIONS.USERS).findOne({ email: email.trim().toLowerCase() }));
}
