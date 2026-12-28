import { env } from "../../config/env.js";
import { COLLECTIONS, col } from "../../config/db.js";
import { requireStripe } from "../../config/stripe.js";
import { AppError } from "../../middleware/error.js";
import { objectId } from "../../utils/ids.js";
import { createNotification } from "../notifications/notification.service.js";

function returnBaseUrl(req) {
  const origin = req?.headers?.origin?.trim().replace(/\/+$/, "");
  return origin && env.allowedOrigins.includes(origin) ? origin : env.clientUrl;
}

function asMoney(amount) {
  return Math.round(Number(amount) * 100) / 100;
}

export async function createCheckoutForOrder(order, buyer, listing, req) {
  const stripe = requireStripe();
  const base = returnBaseUrl(req);
  const amount = asMoney(order.amount);
  const unitAmount = Math.round(amount * 100);
  const currency = env.stripeCurrency;

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    payment_intent_data: { capture_method: "automatic" },
    client_reference_id: String(order._id),
    customer_email: buyer.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency,
          unit_amount: unitAmount,
          product_data: {
            name: String(listing.title).slice(0, 120),
            description: `Bechedaw.com order ${order._id}`,
          },
        },
      },
    ],
    metadata: {
      orderId: String(order._id),
      listingId: String(order.listingId),
      buyerId: String(buyer._id),
      sellerId: String(order.sellerId),
      buyerEmail: buyer.email,
      productTitle: String(listing.title).slice(0, 120),
      amount: String(amount),
      currency,
    },
    success_url: `${base}/payment/success?session_id={CHECKOUT_SESSION_ID}&order_id=${order._id}`,
    cancel_url: `${base}/payment/cancel?order_id=${order._id}`,
  });

  const now = new Date();
  await col(COLLECTIONS.PAYMENTS).insertOne({
    orderId: order._id,
    stripeSessionId: session.id,
    transactionId: null,
    amount,
    currency,
    method: "stripe",
    status: "pending",
    gatewayResponse: { status: session.status, payment_status: session.payment_status },
    createdAt: now,
    updatedAt: now,
  });

  await col(COLLECTIONS.ORDERS).updateOne(
    { _id: order._id },
    { $set: { stripeSessionId: session.id, currency, updatedAt: now } }
  );

  return { sessionId: session.id, url: session.url };
}

function stripeFailure(error) {
  if (error?.type === "StripeInvalidRequestError") {
    throw new AppError(400, "Invalid payment session", "INVALID_STRIPE_SESSION");
  }
  // Never falsely mark a payment paid or failed on transient gateway/network errors
  throw new AppError(503, "Payment verification is temporarily unavailable. Please retry.", "STRIPE_UNAVAILABLE");
}

function assertSessionMatchesOrder(session, order, user) {
  const meta = session.metadata || {};
  if (!meta.orderId || meta.orderId !== String(order._id) || session.client_reference_id !== String(order._id)) {
    throw new AppError(400, "Payment session does not match this order", "SESSION_ORDER_MISMATCH");
  }
  if (String(order.buyerId) !== String(user._id) || meta.buyerId !== String(user._id)) {
    throw new AppError(403, "This payment does not belong to your account", "BUYER_MISMATCH");
  }
  if (meta.listingId !== String(order.listingId) || meta.sellerId !== String(order.sellerId)) {
    throw new AppError(400, "Payment references are inconsistent", "REFERENCE_MISMATCH");
  }
  if (session.customer_email && session.customer_email.toLowerCase() !== String(user.email).toLowerCase()) {
    throw new AppError(403, "Payment email does not match your account", "EMAIL_MISMATCH");
  }
  const expectedCents = Math.round(Number(order.amount) * 100);
  if (session.amount_total !== expectedCents || session.currency !== (order.currency || env.stripeCurrency)) {
    throw new AppError(400, "Payment amount or currency mismatch", "AMOUNT_MISMATCH");
  }
  if (meta.amount !== String(asMoney(order.amount))) {
    throw new AppError(400, "Payment metadata amount mismatch", "AMOUNT_MISMATCH");
  }
}

async function finalizePaidSession(session, order, user) {
  const now = new Date();
  const conflict = await col(COLLECTIONS.ORDERS).updateOne(
    { _id: order._id, paymentStatus: { $ne: "paid" } },
    { $set: { paymentStatus: "paid", status: "confirmed", stripeSessionId: session.id, updatedAt: now } }
  );

  if (!conflict.matchedCount) {
    const current = await col(COLLECTIONS.ORDERS).findOne({ _id: order._id });
    if (current?.paymentStatus === "paid" && current.stripeSessionId === session.id) {
      return { success: true, alreadyVerified: true, order: current };
    }
    throw new AppError(409, "This order has already been paid by another session", "ALREADY_PAID");
  }

  const transactionId =
    (typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id) ||
    session.id;

  await col(COLLECTIONS.PAYMENTS).updateOne(
    { orderId: order._id, stripeSessionId: session.id, status: { $ne: "paid" } },
    {
      $set: {
        status: "paid",
        transactionId,
        paidAt: now,
        updatedAt: now,
        gatewayResponse: {
          status: session.status,
          payment_status: session.payment_status,
          payment_intent: transactionId,
          amount_total: session.amount_total,
          currency: session.currency,
        },
      },
    }
  );

  await col(COLLECTIONS.LISTINGS).updateOne(
    { _id: order.listingId, status: "approved" },
    { $set: { status: "sold", updatedAt: now } }
  );

  const paidOrder = await col(COLLECTIONS.ORDERS).findOne({ _id: order._id });
  const payment = await col(COLLECTIONS.PAYMENTS).findOne({ orderId: order._id, stripeSessionId: session.id });

  await Promise.all([
    createNotification(order.sellerId, {
      type: "new_order",
      title: "New order received",
      message: `Order ${order._id} for "${order.listingSnapshot?.title || "your listing"}" has been paid. Prepare to ship.`,
      meta: { orderId: String(order._id) },
    }),
    createNotification(user._id, {
      type: "payment_success",
      title: "Payment successful",
      message: `Your payment for "${order.listingSnapshot?.title || "your order"}" is confirmed.`,
      meta: { orderId: String(order._id) },
    }),
  ]);

  return { success: true, alreadyVerified: false, order: paidOrder, payment };
}

export async function verifyCheckoutSession(sessionId, user, expectedOrderId = null) {
  const stripe = requireStripe();
  if (typeof sessionId !== "string" || !sessionId.startsWith("cs_")) {
    throw new AppError(400, "A valid Stripe Checkout Session ID is required");
  }

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch (error) {
    return stripeFailure(error);
  }

  const orderId = expectedOrderId || session.metadata?.orderId || session.client_reference_id;
  if (!orderId) throw new AppError(400, "Payment session has no order reference");
  const order = await col(COLLECTIONS.ORDERS).findOne({ _id: objectId(orderId, "order id") });
  if (!order) throw new AppError(404, "Order not found");

  assertSessionMatchesOrder(session, order, user);

  if (order.paymentStatus === "paid" && order.stripeSessionId === session.id) {
    const payment = await col(COLLECTIONS.PAYMENTS).findOne({ orderId: order._id, stripeSessionId: session.id });
    return { success: true, alreadyVerified: true, order, payment };
  }
  if (order.paymentStatus === "paid") {
    throw new AppError(409, "This order is already paid", "ALREADY_PAID");
  }

  if (session.payment_status !== "paid" || session.status !== "complete") {
    const isFinal =
      session.status === "expired" ||
      (session.status === "complete" && session.payment_status === "unpaid");

    if (isFinal) {
      await col(COLLECTIONS.PAYMENTS).updateOne(
        { orderId: order._id, stripeSessionId: session.id, status: "pending" },
        {
          $set: {
            status: "failed",
            updatedAt: new Date(),
            gatewayResponse: { status: session.status, payment_status: session.payment_status },
          },
        }
      );
      await col(COLLECTIONS.ORDERS).updateOne(
        { _id: order._id, paymentStatus: { $ne: "paid" } },
        { $set: { paymentStatus: "failed", updatedAt: new Date() } }
      );
      return {
        success: false,
        status: session.status,
        paymentStatus: "failed",
        retryable: true,
        message:
          session.status === "expired"
            ? "Checkout session expired. You can retry payment."
            : "Payment was not completed. You can retry payment.",
      };
    }

    return {
      success: false,
      status: session.status,
      paymentStatus: "unpaid",
      retryable: true,
      message: "Payment is still pending confirmation. You can retry verification or start a new checkout.",
    };
  }

  return finalizePaidSession(session, order, user);
}

export async function syncOrderPaymentStatus(order, user) {
  if (order.paymentStatus === "paid") {
    return { success: true, paymentStatus: "paid", orderStatus: order.status };
  }
  if (!order.stripeSessionId) {
    return { success: false, paymentStatus: "unpaid", orderStatus: order.status, message: "No active payment session" };
  }
  try {
    const result = await verifyCheckoutSession(order.stripeSessionId, user, String(order._id));
    return {
      success: Boolean(result.success),
      paymentStatus: result.success ? "paid" : result.paymentStatus || "unpaid",
      orderStatus: result.order?.status || order.status,
      message: result.message || null,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    return stripeFailure(error);
  }
}

export async function getPaymentByOrder(orderId) {
  return col(COLLECTIONS.PAYMENTS).findOne({ orderId: objectId(orderId, "order id") }, { sort: { createdAt: -1 } });
}
