import { COLLECTIONS, col } from "../../config/db.js";
import { objectId } from "../../utils/ids.js";
import { AppError } from "../../middleware/error.js";

const monthExpr = (field = "createdAt") => ({
  $dateToString: { format: "%Y-%m", date: `$${field}` },
});

export async function getAdminAnalytics() {
  const usersCol = col(COLLECTIONS.USERS);
  const listingsCol = col(COLLECTIONS.LISTINGS);
  const ordersCol = col(COLLECTIONS.ORDERS);
  const applicationsCol = col(COLLECTIONS.SELLER_APPLICATIONS);

  const [
    userStats,
    listingStatus,
    orderStats,
    monthlyRevenue,
    monthlyOrders,
    monthlyListings,
    popularCategories,
    sellerApprovalTrends,
    recentOrders,
  ] = await Promise.all([
    usersCol
      .aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            totalSellers: { $sum: { $cond: [{ $eq: ["$role", "seller"] }, 1, 0] } },
            approvedSellers: {
              $sum: { $cond: [{ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] }, 1, 0] },
            },
            pendingSellers: { $sum: { $cond: [{ $eq: ["$sellerStatus", "pending"] }, 1, 0] } },
            bannedUsers: { $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] } },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    listingsCol
      .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { count: -1 } }])
      .toArray(),
    ordersCol
      .aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
            totalRevenue: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { paymentStatus: "paid" } },
        { $group: { _id: monthExpr(), revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { month: "$_id", revenue: 1, orders: 1, _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $group: { _id: monthExpr(), orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { month: "$_id", orders: 1, _id: 0 } },
      ])
      .toArray(),
    listingsCol
      .aggregate([
        { $group: { _id: monthExpr(), listings: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { month: "$_id", listings: 1, _id: 0 } },
      ])
      .toArray(),
    listingsCol
      .aggregate([
        {
          $lookup: {
            from: COLLECTIONS.CATEGORIES,
            localField: "categoryId",
            foreignField: "_id",
            as: "category",
          },
        },
        { $addFields: { category: { $first: "$category" } } },
        { $group: { _id: "$category.name", count: { $sum: 1 } } },
        { $match: { _id: { $ne: null } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
        { $project: { name: "$_id", count: 1, _id: 0 } },
      ])
      .toArray(),
    applicationsCol
      .aggregate([
        { $group: { _id: monthExpr("reviewedAt"), approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } }, rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } } } },
        { $match: { _id: { $ne: null } } },
        { $sort: { _id: 1 } },
        { $project: { month: "$_id", approved: 1, rejected: 1, _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $sort: { createdAt: -1 } },
        { $limit: 8 },
        {
          $lookup: {
            from: COLLECTIONS.USERS,
            localField: "buyerId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1 } }],
            as: "buyer",
          },
        },
        { $addFields: { buyer: { $first: "$buyer" } } },
      ])
      .toArray(),
  ]);

  return {
    users: userStats[0] || {
      totalUsers: 0,
      totalSellers: 0,
      approvedSellers: 0,
      pendingSellers: 0,
      bannedUsers: 0,
    },
    pendingSellerApplications: await applicationsCol.countDocuments({ status: "pending" }),
    listings: {
      total: listingStatus.reduce((acc, s) => acc + s.count, 0),
      byStatus: Object.fromEntries(listingStatus.map((s) => [s._id, s.count])),
    },
    orders: orderStats[0] || { totalOrders: 0, paidOrders: 0, totalRevenue: 0 },
    monthlyRevenue,
    monthlyOrderTrends: monthlyOrders,
    monthlyListingTrends: monthlyListings,
    popularCategories,
    sellerApprovalTrends,
    recentOrders,
  };
}

export async function getSellerAnalytics(sellerId) {
  const seller = objectId(sellerId, "seller id");
  const listingsCol = col(COLLECTIONS.LISTINGS);
  const ordersCol = col(COLLECTIONS.ORDERS);

  const [listingStats, salesStats, monthlySales, pendingShipments, recentOrders] = await Promise.all([
    listingsCol
      .aggregate([
        { $match: { sellerId: seller, isDeleted: { $ne: true } } },
        {
          $group: {
            _id: null,
            totalListings: { $sum: 1 },
            activeListings: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
            pendingListings: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
            soldListings: { $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] } },
            rejectedListings: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
            totalViews: { $sum: "$views" },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { sellerId: seller } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
            revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { sellerId: seller, paymentStatus: "paid" } },
        { $group: { _id: monthExpr(), sales: { $sum: "$amount" }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { month: "$_id", sales: 1, orders: 1, _id: 0 } },
      ])
      .toArray(),
    ordersCol.countDocuments({ sellerId: seller, status: "confirmed", paymentStatus: "paid" }),
    ordersCol
      .aggregate([
        { $match: { sellerId: seller } },
        { $sort: { createdAt: -1 } },
        { $limit: 6 },
        {
          $lookup: {
            from: COLLECTIONS.USERS,
            localField: "buyerId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1 } }],
            as: "buyer",
          },
        },
        { $addFields: { buyer: { $first: "$buyer" } } },
      ])
      .toArray(),
  ]);

  return {
    listings: listingStats[0] || {
      totalListings: 0,
      activeListings: 0,
      pendingListings: 0,
      soldListings: 0,
      rejectedListings: 0,
      totalViews: 0,
    },
    sales: salesStats[0] || { totalOrders: 0, paidOrders: 0, revenue: 0 },
    pendingShipments,
    monthlySalesTrends: monthlySales,
    recentOrders,
  };
}

export async function getBuyerAnalytics(buyerId, user) {
  const buyer = objectId(buyerId, "user id");
  const ordersCol = col(COLLECTIONS.ORDERS);
  const reviewsCol = col(COLLECTIONS.REVIEWS);

  const [orderStats, recentOrders, recentReviews] = await Promise.all([
    ordersCol
      .aggregate([
        { $match: { buyerId: buyer } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalSpent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
            deliveredOrders: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        { $match: { buyerId: buyer } },
        { $sort: { createdAt: -1 } },
        { $limit: 6 },
        {
          $lookup: {
            from: COLLECTIONS.LISTINGS,
            localField: "listingId",
            foreignField: "_id",
            pipeline: [{ $project: { title: 1, images: 1, price: 1, status: 1 } }],
            as: "listing",
          },
        },
        { $addFields: { listing: { $first: "$listing" } } },
      ])
      .toArray(),
    reviewsCol
      .aggregate([
        { $match: { reviewerId: buyer } },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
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
      ])
      .toArray(),
  ]);

  return {
    orders: orderStats[0] || { totalOrders: 0, totalSpent: 0, deliveredOrders: 0 },
    wishlistCount: (user.wishlist || []).length,
    recentOrders,
    recentReviews,
  };
}

export async function getDashboardAnalytics(user) {
  if (user.role === "admin") return getAdminAnalytics();
  if (user.role === "seller") {
    if (user.sellerStatus !== "approved") {
      throw new AppError(403, "Approve your seller account to access seller analytics", "SELLER_APPROVAL_REQUIRED");
    }
    return getSellerAnalytics(user._id);
  }
  return getBuyerAnalytics(user._id, user);
}
