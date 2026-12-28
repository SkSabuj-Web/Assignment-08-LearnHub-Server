import { getDashboardAnalytics } from "./dashboard.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function overview(req, res) {
  return sendSuccess(res, await getDashboardAnalytics(req.currentUser));
}
