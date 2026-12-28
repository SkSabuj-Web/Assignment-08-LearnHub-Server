import * as service from "./notification.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function list(req, res) {
  const data = await service.listNotifications(req.currentUser._id, req.query);
  return sendSuccess(res, data);
}

export async function markRead(req, res) {
  const found = await service.markNotificationRead(req.currentUser._id, req.params.id);
  if (!found) return sendSuccess(res, null, "Notification not found", 404);
  return sendSuccess(res, null, "Notification marked as read");
}

export async function markAllRead(req, res) {
  await service.markAllRead(req.currentUser._id);
  return sendSuccess(res, null, "All notifications marked as read");
}
