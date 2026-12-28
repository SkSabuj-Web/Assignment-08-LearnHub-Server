import { COLLECTIONS, col } from "../../config/db.js";
import { objectId } from "../../utils/ids.js";
import { paginationMeta } from "../../utils/response.js";
import { sanitizeText } from "../../utils/validate.js";
import { AppError } from "../../middleware/error.js";
import { createNotification } from "../notifications/notification.service.js";

export async function createReview(buyer, body) {
  const orderId = objectId(body.orderId, "order id");
  const order = await col(COLLECTIONS.ORDERS).findOne({ _id: orderId });
  if (!order) throw new AppError(404, "Order not found");
  if (String(order.buyerId) !== String(buyer._id)) {
    throw new AppError(403, "You can only review your own orders");
  }
  if (order.status !== "delivered") {
    throw new AppError(400, "You can only review an order after it has been delivered");
  }
  if (order.paymentStatus !== "paid") {
    throw new AppError(400, "Only paid orders can be reviewed");
  }
  const exists = await col(COLLECTIONS.REVIEWS).findOne({ orderId });
  if (exists) throw new AppError(409, "You have already reviewed this order");

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new AppError(400, "Rating must be an integer between 1 and 5");
  }

  const now = new Date();
  const result = await col(COLLECTIONS.REVIEWS).insertOne({
    orderId,
    reviewerId: buyer._id,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating,
    comment: sanitizeText(body.comment, 1500),
    createdAt: now,
  });

  await createNotification(order.sellerId, {
    type: "new_review",
    title: "You received a new review",
    message: `${buyer.name} left a ${rating}-star review.`,
    meta: { reviewId: String(result.insertedId), orderId: String(orderId) },
  });

  return col(COLLECTIONS.REVIEWS).findOne({ _id: result.insertedId });
}

function reviewLookup() {
  return [
    {
      $lookup: {
        from: COLLECTIONS.USERS,
        localField: "reviewerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, profileImage: 1 } }],
        as: "reviewer",
      },
    },
    { $addFields: { reviewer: { $first: "$reviewer" } } },
    {
      $lookup: {
        from: COLLECTIONS.LISTINGS,
        localField: "listingId",
        foreignField: "_id",
        pipeline: [{ $project: { title: 1, images: 1 } }],
        as: "listing",
      },
    },
    { $addFields: { listing: { $first: "$listing" } } },
  ];
}

export async function myReviews(userId) {
  return col(COLLECTIONS.REVIEWS)
    .aggregate([{ $match: { reviewerId: objectId(userId, "user id") } }, { $sort: { createdAt: -1 } }, ...reviewLookup()])
    .toArray();
}

export async function listingReviews(listingId) {
  return col(COLLECTIONS.REVIEWS)
    .aggregate([{ $match: { listingId: objectId(listingId, "listing id") } }, { $sort: { createdAt: -1 } }, ...reviewLookup()])
    .toArray();
}

export async function adminListReviews(query) {
  const page = Number.parseInt(query.page, 10) || 1;
  const pageSize = Math.min(Number.parseInt(query.limit, 10) || 20, 100);
  const filter = {};
  if (query.rating) filter.rating = Number(query.rating);
  const [reviews, total] = await Promise.all([
    col(COLLECTIONS.REVIEWS)
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
        ...reviewLookup(),
      ])
      .toArray(),
    col(COLLECTIONS.REVIEWS).countDocuments(filter),
  ]);
  return { reviews, pagination: paginationMeta(page, pageSize, total) };
}

export async function deleteReview(id) {
  const result = await col(COLLECTIONS.REVIEWS).deleteOne({ _id: objectId(id, "review id") });
  if (!result.deletedCount) throw new AppError(404, "Review not found");
  return { deleted: true };
}
