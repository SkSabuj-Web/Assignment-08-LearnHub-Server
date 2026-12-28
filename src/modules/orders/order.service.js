import { env } from "../../config/env.js";
import { COLLECTIONS, col } from "../../config/db.js";
import { AppError } from "../../middleware/error.js";
import { objectId, safeObjectId } from "../../utils/ids.js";
import { escapeRegex, parsePositiveInt, sanitizeText } from "../../utils/validate.js";
import { paginationMeta } from "../../utils/response.js";
import { createNotification } from "../notifications/notification.service.js";
import { createCheckoutForOrder, getPaymentByOrder } from "../payments/payment.service.js";

const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"];

function orderLookupPipeline() {
  return [
    {
      $lookup: {
        from: COLLECTIONS.LISTINGS,
        localField: "listingId",
        foreignField: "_id",
        pipeline: [
          {
            $project: {
              title: 1,
              images: 1,
              price: 1,
              condition: 1,
              location: 1,
              status: 1,
              isDeleted: 1,
            },
          },
        ],
        as: "listing",
      },
    },
    {
      $lookup: {
        from: COLLECTIONS.USERS,
        localField: "buyerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, email: 1, profileImage: 1, phone: 1 } }],
        as: "buyer",
      },
    },
    {
      $lookup: {
        from: COLLECTIONS.USERS,
        localField: "sellerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, email: 1, profileImage: 1, businessName: 1, phone: 1, address: 1 } }],
        as: "seller",
      },
    },
    {
      $lookup: {
        from: COLLECTIONS.REVIEWS,
        localField: "_id",
        foreignField: "orderId",
        pipeline: [{ $project: { rating: 1, comment: 1, createdAt: 1 } }],
        as: "reviewDocs",
      },
    },
    {
      $addFields: {
        listing: { $first: "$listing" },
        buyer: { $first: "$buyer" },
        seller: { $first: "$seller" },
        review: { $first: "$reviewDocs" },
        hasReview: { $gt: [{ $size: "$reviewDocs" }, 0] },
      },
    },
    { $project: { reviewDocs: 0 } },
  ];
}

export async function enrichOrders(filter, query = {}, options = {}) {
  const page = parsePositiveInt(query.page, 1, 1000);
  const pageSize = parsePositiveInt(query.limit, 20, 100);
  const sort = query.sort === "oldest" ? { createdAt: 1 } : { createdAt: -1 };

  const [orders, total] = await Promise.all([
    col(COLLECTIONS.ORDERS)
      .aggregate([
        { $match: filter },
        { $sort: sort },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
        ...orderLookupPipeline(),
      ])
      .toArray(),
    col(COLLECTIONS.ORDERS).countDocuments(filter),
  ]);

  return { orders, pagination: paginationMeta(page, pageSize, total) };
}

function validateShippingAddress(input) {
  const address = {
    street: sanitizeText(input?.street || input?.address, 250),
    city: sanitizeText(input?.city, 100),
    state: sanitizeText(input?.state || "", 100),
    postalCode: sanitizeText(input?.postalCode || input?.zip, 30),
    phone: sanitizeText(input?.phone, 30),
  };
  if (!address.street || !address.city || !address.phone) {
    throw new AppError(400, "Shipping address must include street, city, and phone number");
  }
  return address;
}

export async function createCheckoutOrder(buyer, body, req) {
  if (buyer.role === "admin") throw new AppError(403, "Admin accounts cannot purchase listings");
  const listingId = objectId(body.listingId, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({
    _id: listingId,
    status: "approved",
    isDeleted: { $ne: true },
  });
  if (!listing) throw new AppError(404, "Listing is not available for purchase");
  if (String(listing.sellerId) === String(buyer._id)) {
    throw new AppError(400, "You cannot purchase your own listing");
  }
  const seller = await col(COLLECTIONS.USERS).findOne({ _id: listing.sellerId });
  if (!seller || seller.isBanned) throw new AppError(400, "Seller is not currently available");

  const shippingAddress = validateShippingAddress(body.shippingAddress);
  const amount = Math.round(Number(listing.price) * 100) / 100;
  if (!(amount > 0)) throw new AppError(400, "Listing price is invalid");

  // Reuse an existing unpaid order for the same listing/buyer to avoid duplicate orders
  let order = await col(COLLECTIONS.ORDERS).findOne({
    buyerId: buyer._id,
    listingId,
    status: "pending",
    paymentStatus: { $in: ["unpaid", "failed"] },
  });

  if (order) {
    await col(COLLECTIONS.ORDERS).updateOne(
      { _id: order._id },
      { $set: { shippingAddress, updatedAt: new Date() } }
    );
    order = await col(COLLECTIONS.ORDERS).findOne({ _id: order._id });
  } else {
    const now = new Date();
    const result = await col(COLLECTIONS.ORDERS).insertOne({
      buyerId: buyer._id,
      sellerId: listing.sellerId,
      listingId,
      amount,
      currency: env.stripeCurrency,
      status: "pending",
      paymentStatus: "unpaid",
      shippingAddress,
      listingSnapshot: {
        title: listing.title,
        description: String(listing.description || "").slice(0, 400),
        image: listing.images?.[0] || "",
        price: amount,
        condition: listing.condition,
        location: listing.location,
      },
      stripeSessionId: null,
      createdAt: now,
      updatedAt: now,
    });
    order = await col(COLLECTIONS.ORDERS).findOne({ _id: result.insertedId });
  }

  const checkout = await createCheckoutForOrder(order, buyer, listing, req);
  return { orderId: String(order._id), sessionId: checkout.sessionId, url: checkout.url };
}

export async function retryPayment(orderId, buyer, req) {
  const order = await col(COLLECTIONS.ORDERS).findOne({ _id: objectId(orderId, "order id") });
  if (!order) throw new AppError(404, "Order not found");
  if (String(order.buyerId) !== String(buyer._id)) throw new AppError(403, "Access denied");
  if (order.paymentStatus === "paid") throw new AppError(409, "This order is already paid");
  if (order.status !== "pending") throw new AppError(400, "This order is no longer eligible for payment");

  const listing = await col(COLLECTIONS.LISTINGS).findOne({ _id: order.listingId });
  if (!listing || listing.status !== "approved" || listing.isDeleted) {
    throw new AppError(409, "The listing is no longer available for purchase");
  }

  const checkout = await createCheckoutForOrder(order, buyer, listing, req);
  return { orderId: String(order._id), sessionId: checkout.sessionId, url: checkout.url };
}

export async function getOrderForViewer(id, user) {
  const _id = objectId(id, "order id");
  const [order] = await col(COLLECTIONS.ORDERS)
    .aggregate([{ $match: { _id } }, ...orderLookupPipeline()])
    .toArray();
  if (!order) throw new AppError(404, "Order not found");
  const isBuyer = String(order.buyerId) === String(user._id);
  const isSeller = String(order.sellerId) === String(user._id);
  if (user.role !== "admin" && !isBuyer && !isSeller) throw new AppError(403, "Access denied");
  const payment = await getPaymentByOrder(_id);
  return { ...order, payment: payment || null };
}

export async function listMyOrders(userId, query = {}) {
  const filter = { buyerId: objectId(userId, "user id") };
  if (["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"].includes(query.status)) {
    filter.status = query.status;
  }
  if (["paid", "unpaid", "failed", "refunded"].includes(query.paymentStatus)) {
    filter.paymentStatus = query.paymentStatus;
  }
  return enrichOrders(filter, query);
}

export async function listMyPurchasesAsSeller(userId, query = {}) {
  return listMyOrders(userId, query);
}

export async function listSellerOrders(sellerId, query = {}) {
  const filter = { sellerId: objectId(sellerId, "seller id") };
  if (ORDER_STATUSES.includes(query.status)) filter.status = query.status;
  if (["paid", "unpaid", "failed", "refunded"].includes(query.paymentStatus)) {
    filter.paymentStatus = query.paymentStatus;
  }
  return enrichOrders(filter, query);
}

export async function listAdminOrders(query = {}) {
  const filter = {};
  if (ORDER_STATUSES.includes(query.status)) filter.status = query.status;
  if (["paid", "unpaid", "failed", "refunded"].includes(query.paymentStatus)) {
    filter.paymentStatus = query.paymentStatus;
  }
  if (query.q) {
    const regex = { $regex: escapeRegex(sanitizeText(query.q, 100)), $options: "i" };
    filter.$or = [{ _id: safeObjectId(query.q) }, { "listingSnapshot.title": regex }].filter(
      (clause) => clause._id !== null
    );
    if (!filter.$or.length) delete filter.$or;
  }
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from && !Number.isNaN(Date.parse(query.from))) filter.createdAt.$gte = new Date(query.from);
    if (query.to && !Number.isNaN(Date.parse(query.to))) filter.createdAt.$lte = new Date(query.to);
  }
  return enrichOrders(filter, query);
}

export async function updateOrderStatus(id, user, nextStatus) {
  if (!ORDER_STATUSES.includes(nextStatus)) throw new AppError(400, "Invalid order status");
  const _id = objectId(id, "order id");
  const order = await col(COLLECTIONS.ORDERS).findOne({ _id });
  if (!order) throw new AppError(404, "Order not found");

  const isAdmin = user.role === "admin";
  const isBuyer = String(order.buyerId) === String(user._id);
  const isSeller = String(order.sellerId) === String(user._id);
  if (!isAdmin && !isBuyer && !isSeller) throw new AppError(403, "Access denied");

  const allowed = {
    shipped: {
      roles: ["seller", "admin"],
      from: ["confirmed"],
      requirePaid: true,
    },
    delivered: {
      roles: ["buyer", "admin"],
      from: ["shipped"],
      requirePaid: true,
    },
    cancelled: {
      roles: ["admin"],
      from: ["pending", "confirmed"],
      requirePaid: false,
    },
    refunded: {
      roles: ["admin"],
      from: ["confirmed", "shipped", "delivered"],
      requirePaid: true,
    },
  }[nextStatus];

  if (!allowed) throw new AppError(400, "This status transition is not supported");
  if (!isAdmin && !allowed.roles.includes(user.role) && !(allowed.roles.includes("seller") && isSeller) && !(allowed.roles.includes("buyer") && isBuyer)) {
    throw new AppError(403, "You are not allowed to perform this status change");
  }
  if (allowed.requirePaid && order.paymentStatus !== "paid") {
    throw new AppError(400, "Order must be paid before this action");
  }
  if (!allowed.from.includes(order.status)) {
    throw new AppError(409, `Cannot change order from "${order.status}" to "${nextStatus}"`);
  }

  const updates = { status: nextStatus, updatedAt: new Date() };
  if (nextStatus === "refunded") updates.paymentStatus = "refunded";
  const result = await col(COLLECTIONS.ORDERS).updateOne(
    { _id, status: order.status },
    { $set: updates }
  );
  if (!result.matchedCount) throw new AppError(409, "Order status changed concurrently. Please refresh.");

  if (nextStatus === "refunded" || nextStatus === "cancelled") {
    await col(COLLECTIONS.PAYMENTS).updateMany(
      { orderId: _id, status: "paid" },
      { $set: { status: "refunded", updatedAt: new Date() } }
    );
    await col(COLLECTIONS.LISTINGS).updateOne(
      { _id: order.listingId, status: "sold" },
      { $set: { status: "approved", updatedAt: new Date() } }
    );
  }

  if (nextStatus === "shipped") {
    await createNotification(order.buyerId, {
      type: "order_shipped",
      title: "Your order has shipped",
      message: `Order ${order._id} is on its way. Mark it delivered once you receive it.`,
      meta: { orderId: String(_id) },
    });
  } else if (nextStatus === "delivered") {
    await createNotification(order.sellerId, {
      type: "order_delivered",
      title: "Order delivered",
      message: `Order ${order._id} was marked delivered by the buyer.`,
      meta: { orderId: String(_id) },
    });
  } else if (nextStatus === "refunded") {
    await Promise.all([
      createNotification(order.buyerId, {
        type: "order_refunded",
        title: "Order refunded",
        message: `Order ${order._id} has been refunded by an administrator.`,
        meta: { orderId: String(_id) },
      }),
      createNotification(order.sellerId, {
        type: "order_refunded",
        title: "Order refunded",
        message: `Order ${order._id} was refunded and the listing is available again.`,
        meta: { orderId: String(_id) },
      }),
    ]);
  }

  return getOrderForViewer(id, user);
}

export async function getReceipt(id, user) {
  const order = await getOrderForViewer(id, user);
  if (order.paymentStatus !== "paid") {
    throw new AppError(400, "Receipt is available only for paid orders");
  }
  const payment = await getPaymentByOrder(order._id);
  return {
    orderId: String(order._id),
    transactionId: payment?.transactionId || order.stripeSessionId,
    amount: order.amount,
    currency: order.currency,
    paidAt: payment?.paidAt || order.updatedAt,
    createdAt: order.createdAt,
    buyer: order.buyer,
    seller: order.seller,
    listing: order.listingSnapshot,
    shippingAddress: order.shippingAddress,
    status: order.status,
  };
}

export async function listAdminTransactions(query = {}) {
  const page = parsePositiveInt(query.page, 1, 1000);
  const pageSize = parsePositiveInt(query.limit, 20, 100);
  const filter = {};
  if (["paid", "pending", "failed", "refunded"].includes(query.status)) filter.status = query.status;
  if (query.method) filter.method = query.method;

  const [payments, total] = await Promise.all([
    col(COLLECTIONS.PAYMENTS)
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
        {
          $lookup: {
            from: COLLECTIONS.ORDERS,
            localField: "orderId",
            foreignField: "_id",
            pipeline: [{ $project: { buyerId: 1, sellerId: 1, status: 1, listingSnapshot: 1 } }],
            as: "order",
          },
        },
        { $addFields: { order: { $first: "$order" } } },
        {
          $lookup: {
            from: COLLECTIONS.USERS,
            localField: "order.buyerId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1 } }],
            as: "buyer",
          },
        },
        {
          $lookup: {
            from: COLLECTIONS.USERS,
            localField: "order.sellerId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1 } }],
            as: "seller",
          },
        },
        { $addFields: { buyer: { $first: "$buyer" }, seller: { $first: "$seller" } } },
      ])
      .toArray(),
    col(COLLECTIONS.PAYMENTS).countDocuments(filter),
  ]);

  return { transactions: payments, pagination: paginationMeta(page, pageSize, total) };
}
