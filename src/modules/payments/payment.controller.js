import * as service from "./payment.service.js";
import { getOrderForViewer, listAdminTransactions } from "../orders/order.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function verify(req, res) {
  const { sessionId, orderId } = req.body || {};
  const result = await service.verifyCheckoutSession(sessionId, req.currentUser, orderId || null);
  if (!result.success) {
    return sendSuccess(res, result, result.message, 200);
  }
  return sendSuccess(res, result, result.alreadyVerified ? "Payment already verified" : "Payment verified successfully");
}

export async function status(req, res) {
  const order = await getOrderForViewer(req.params.orderId, req.currentUser);
  const sync = await service.syncOrderPaymentStatus(order, req.currentUser);
  const fresh = await getOrderForViewer(req.params.orderId, req.currentUser);
  return sendSuccess(res, { ...sync, orderId: String(fresh._id), orderStatus: fresh.status, paymentStatus: fresh.paymentStatus });
}

export async function adminTransactions(req, res) {
  return sendSuccess(res, await listAdminTransactions(req.query));
}
