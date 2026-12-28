import * as service from "./order.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function checkout(req, res) {
  return sendSuccess(res, await service.createCheckoutOrder(req.currentUser, req.body, req), "Checkout session created", 201);
}

export async function retryPayment(req, res) {
  return sendSuccess(res, await service.retryPayment(req.params.id, req.currentUser, req), "Checkout session created", 201);
}

export async function getOne(req, res) {
  return sendSuccess(res, await service.getOrderForViewer(req.params.id, req.currentUser));
}

export async function mine(req, res) {
  return sendSuccess(res, await service.listMyOrders(req.currentUser._id, req.query));
}

export async function sellerPurchases(req, res) {
  return sendSuccess(res, await service.listMyPurchasesAsSeller(req.currentUser._id, req.query));
}

export async function sellerSales(req, res) {
  return sendSuccess(res, await service.listSellerOrders(req.currentUser._id, req.query));
}

export async function adminList(req, res) {
  return sendSuccess(res, await service.listAdminOrders(req.query));
}

export async function updateStatus(req, res) {
  return sendSuccess(
    res,
    await service.updateOrderStatus(req.params.id, req.currentUser, req.body.status),
    "Order status updated"
  );
}

export async function receipt(req, res) {
  return sendSuccess(res, await service.getReceipt(req.params.id, req.currentUser));
}
