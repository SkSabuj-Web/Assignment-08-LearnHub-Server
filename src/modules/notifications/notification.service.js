import { COLLECTIONS, col } from "../../config/db.js";
import { objectId, safeObjectId } from "../../utils/ids.js";
import { paginationMeta } from "../../utils/response.js";
import { parsePositiveInt } from "../../utils/validate.js";

export async function createNotification(userId, { type, title, message, meta = {} }) {
  const target = safeObjectId(userId);
  if (!target) return null;
  const now = new Date();
  return col(COLLECTIONS.NOTIFICATIONS).insertOne({
    userId: target,
    type,
    title,
    message,
    meta,
    isRead: false,
    createdAt: now,
  });
}

export async function listNotifications(userId, query) {
  const page = parsePositiveInt(query.page, 1, 1000);
  const pageSize = parsePositiveInt(query.limit, 20, 100);
  const filter = { userId: objectId(userId, "user id") };
  if (query.unread === "true") filter.isRead = false;

  const [items, total] = await Promise.all([
    col(COLLECTIONS.NOTIFICATIONS)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray(),
    col(COLLECTIONS.NOTIFICATIONS).countDocuments(filter),
  ]);

  return { notifications: items, pagination: paginationMeta(page, pageSize, total) };
}

export async function markNotificationRead(userId, notificationId) {
  const result = await col(COLLECTIONS.NOTIFICATIONS).updateOne(
    { _id: objectId(notificationId), userId: objectId(userId, "user id") },
    { $set: { isRead: true, readAt: new Date() } }
  );
  return result.matchedCount > 0;
}

export async function markAllRead(userId) {
  await col(COLLECTIONS.NOTIFICATIONS).updateMany(
    { userId: objectId(userId, "user id"), isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
}

export async function unreadCount(userId) {
  const id = safeObjectId(userId);
  if (!id) return 0;
  return col(COLLECTIONS.NOTIFICATIONS).countDocuments({ userId: id, isRead: false });
}
