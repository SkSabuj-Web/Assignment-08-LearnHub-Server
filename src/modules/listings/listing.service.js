import { COLLECTIONS, col } from "../../config/db.js";
import { objectId, safeObjectId } from "../../utils/ids.js";
import { escapeRegex, parsePositiveInt, sanitizeArrayOfStrings, sanitizeText } from "../../utils/validate.js";
import { paginationMeta } from "../../utils/response.js";
import { AppError } from "../../middleware/error.js";
import { createNotification } from "../notifications/notification.service.js";

export const CONDITIONS = ["new", "like-new", "used", "refurbished"];
export const LISTING_STATUSES = ["pending", "approved", "rejected", "sold", "removed"];

export function listingLookupPipeline() {
  return [
    {
      $lookup: {
        from: COLLECTIONS.CATEGORIES,
        localField: "categoryId",
        foreignField: "_id",
        as: "category",
      },
    },
    {
      $lookup: {
        from: COLLECTIONS.USERS,
        localField: "sellerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, profileImage: 1, businessName: 1, phone: 1, address: 1 } }],
        as: "seller",
      },
    },
    { $addFields: { category: { $first: "$category" }, seller: { $first: "$seller" } } },
  ];
}

export function formatListing(doc) {
  if (!doc) return null;
  return {
    ...doc,
    categoryName: doc.category?.name || "Uncategorized",
    seller: doc.seller
      ? {
          id: String(doc.seller._id),
          name: doc.seller.name,
          profileImage: doc.seller.profileImage || "",
          businessName: doc.seller.businessName || "",
          location: doc.seller.address || "",
        }
      : null,
  };
}

export function buildListingFilter(query = {}, scope = "public") {
  const filter = {};
  if (scope === "public") {
    filter.status = "approved";
    filter.isDeleted = { $ne: true };
  } else if (scope === "mine") {
    filter.sellerId = objectId(query.sellerId, "seller id");
    filter.isDeleted = { $ne: true };
  } else if (scope === "admin") {
    filter.isDeleted = { $ne: true };
  }

  if (query.status && LISTING_STATUSES.includes(query.status)) filter.status = query.status;
  if (query.featured === "true") filter.isFeatured = true;
  if (query.condition && CONDITIONS.includes(query.condition)) filter.condition = query.condition;

  if (query.q) {
    const regex = { $regex: escapeRegex(sanitizeText(query.q, 120)), $options: "i" };
    filter.$or = [{ title: regex }, { description: regex }];
  }
  if (query.category) {
    const id = safeObjectId(query.category);
    if (!id) throw new AppError(400, "Invalid category filter");
    filter.categoryId = id;
  }
  if (query.seller) {
    const id = safeObjectId(query.seller);
    if (!id) throw new AppError(400, "Invalid seller filter");
    filter.sellerId = id;
  }
  const minPrice = Number(query.minPrice);
  const maxPrice = Number(query.maxPrice);
  if (query.minPrice !== undefined && query.minPrice !== "" && Number.isFinite(minPrice)) {
    filter.price = { ...(filter.price || {}), $gte: Math.max(0, minPrice) };
  }
  if (query.maxPrice !== undefined && query.maxPrice !== "" && Number.isFinite(maxPrice)) {
    filter.price = { ...(filter.price || {}), $lte: Math.max(0, maxPrice) };
  }
  if (query.location) {
    filter.location = { $regex: escapeRegex(sanitizeText(query.location, 100)), $options: "i" };
  }
  return filter;
}

const SORTS = {
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  newest: { createdAt: -1 },
  popular: { views: -1, createdAt: -1 },
};

export async function queryListings(query = {}, scope = "public") {
  const page = parsePositiveInt(query.page, 1, 1000);
  const pageSize = parsePositiveInt(query.limit, 12, 50);
  const filter = buildListingFilter(query, scope);
  const sort = SORTS[query.sort] || SORTS.newest;

  const [listings, total] = await Promise.all([
    col(COLLECTIONS.LISTINGS)
      .aggregate([
        { $match: filter },
        { $sort: sort },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
        ...listingLookupPipeline(),
      ])
      .toArray(),
    col(COLLECTIONS.LISTINGS).countDocuments(filter),
  ]);

  return {
    listings: listings.map(formatListing),
    pagination: paginationMeta(page, pageSize, total),
  };
}

export async function getFeaturedListings(limit = 8) {
  const listings = await col(COLLECTIONS.LISTINGS)
    .aggregate([
      { $match: { status: "approved", isFeatured: true, isDeleted: { $ne: true } } },
      { $sort: { createdAt: -1 } },
      { $limit: Math.min(Math.max(Number(limit) || 8, 1), 20) },
      ...listingLookupPipeline(),
    ])
    .toArray();
  return listings.map(formatListing);
}

export async function getListingForViewer(id, user) {
  const _id = objectId(id, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({ _id, isDeleted: { $ne: true } });
  if (!listing) throw new AppError(404, "Listing not found");

  const isOwner = user && String(listing.sellerId) === String(user._id);
  const isAdmin = user?.role === "admin";
  const hasOrdered = user
    ? Boolean(await col(COLLECTIONS.ORDERS).findOne({ listingId: _id, buyerId: user._id }, { projection: { _id: 1 } }))
    : false;

  if (listing.status !== "approved" && !isOwner && !isAdmin && !hasOrdered) {
    throw new AppError(404, "Listing not found");
  }

  if (!isOwner && !isAdmin) {
    await col(COLLECTIONS.LISTINGS).updateOne({ _id }, { $inc: { views: 1 } });
    listing.views = (listing.views || 0) + 1;
  }

  const [enriched] = await col(COLLECTIONS.LISTINGS)
    .aggregate([{ $match: { _id } }, ...listingLookupPipeline()])
    .toArray();

  return formatListing(enriched || listing);
}

async function validateListingInput(body, partial = false) {
  const updates = {};
  if (!partial || body.title !== undefined) {
    const title = sanitizeText(body.title, 120);
    if (title.length < 5) throw new AppError(400, "Title must be at least 5 characters");
    updates.title = title;
  }
  if (!partial || body.description !== undefined) {
    const description = sanitizeText(body.description, 4000);
    if (description.length < 10) throw new AppError(400, "Description must be at least 10 characters");
    updates.description = description;
  }
  if (!partial || body.condition !== undefined) {
    if (!CONDITIONS.includes(body.condition)) {
      throw new AppError(400, `Condition must be one of: ${CONDITIONS.join(", ")}`);
    }
    updates.condition = body.condition;
  }
  if (!partial || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) {
      throw new AppError(400, "Price must be a positive number");
    }
    updates.price = Math.round(price * 100) / 100;
  }
  if (!partial || body.location !== undefined) {
    const location = sanitizeText(body.location, 120);
    if (!location) throw new AppError(400, "Location is required");
    updates.location = location;
  }
  if (body.categoryId !== undefined || !partial) {
    const categoryId = safeObjectId(body.categoryId);
    if (!categoryId) throw new AppError(400, "A valid category is required");
    const category = await col(COLLECTIONS.CATEGORIES).findOne({ _id: categoryId, isActive: true });
    if (!category) throw new AppError(400, "Selected category is not available");
    updates.categoryId = categoryId;
  }
  if (!partial || body.images !== undefined) {
    const images = sanitizeArrayOfStrings(body.images, 8, 1_500_000);
    if (images.length === 0) throw new AppError(400, "At least one product image is required");
    updates.images = images;
  }
  return updates;
}

export async function createListing(sellerId, body) {
  const data = await validateListingInput(body);
  const now = new Date();
  const doc = {
    ...data,
    sellerId: safeObjectId(sellerId),
    status: "pending",
    isFeatured: false,
    isDeleted: false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  };
  const result = await col(COLLECTIONS.LISTINGS).insertOne(doc);
  return col(COLLECTIONS.LISTINGS).findOne({ _id: result.insertedId });
}

export async function updateListing(id, user, body) {
  const _id = objectId(id, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({ _id, isDeleted: { $ne: true } });
  if (!listing) throw new AppError(404, "Listing not found");
  const isAdmin = user.role === "admin";
  if (!isAdmin && String(listing.sellerId) !== String(user._id)) {
    throw new AppError(403, "You can only edit your own listings");
  }

  const paidOrder = await col(COLLECTIONS.ORDERS).findOne({
    listingId: _id,
    paymentStatus: "paid",
  });

  let data;
  if (paidOrder && !isAdmin) {
    // Preserve purchased product terms; allow only non-contractual updates
    data = {};
    if (body.description !== undefined) data.description = sanitizeText(body.description, 4000);
    if (body.images !== undefined) {
      const images = sanitizeArrayOfStrings(body.images, 8, 1_500_000);
      if (images.length) data.images = images;
    }
    if (body.location !== undefined) data.location = sanitizeText(body.location, 120);
    if (Object.keys(data).length === 0) {
      throw new AppError(400, "This listing has paid orders. Only description, images, and location can be edited.");
    }
  } else {
    data = await validateListingInput(body, true);
  }

  if (Object.keys(data).length === 0) throw new AppError(400, "No valid fields to update");
  data.updatedAt = new Date();
  if (!isAdmin && !paidOrder && listing.status !== "sold") data.status = "pending";

  await col(COLLECTIONS.LISTINGS).updateOne({ _id }, { $set: data });
  return getListingForViewer(id, user);
}

export async function deleteListing(id, user) {
  const _id = objectId(id, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({ _id, isDeleted: { $ne: true } });
  if (!listing) throw new AppError(404, "Listing not found");
  if (user.role !== "admin" && String(listing.sellerId) !== String(user._id)) {
    throw new AppError(403, "You can only delete your own listings");
  }

  const orderCount = await col(COLLECTIONS.ORDERS).countDocuments({ listingId: _id });
  if (orderCount > 0) {
    await col(COLLECTIONS.LISTINGS).updateOne(
      { _id },
      { $set: { isDeleted: true, status: "removed", updatedAt: new Date() } }
    );
  } else {
    await col(COLLECTIONS.LISTINGS).deleteOne({ _id });
  }
  await col(COLLECTIONS.USERS).updateMany({}, { $pull: { wishlist: id } });
  return { historicalOrdersPreserved: orderCount > 0 };
}

export async function moderateListing(id, body) {
  const _id = objectId(id, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({ _id });
  if (!listing) throw new AppError(404, "Listing not found");

  const updates = { updatedAt: new Date() };
  if (body.status !== undefined) {
    if (!LISTING_STATUSES.includes(body.status)) throw new AppError(400, "Invalid listing status");
    updates.status = body.status;
  }
  if (body.isFeatured !== undefined) {
    updates.isFeatured = Boolean(body.isFeatured);
    if (updates.isFeatured && updates.status === undefined && listing.status !== "approved") {
      throw new AppError(400, "Only approved listings can be featured");
    }
  }

  if (body.status === "removed") return deleteListing(id, { role: "admin", _id: null });

  await col(COLLECTIONS.LISTINGS).updateOne({ _id }, { $set: updates });

  if (body.status === "approved" || body.status === "rejected") {
    await createNotification(listing.sellerId, {
      type: "listing_" + body.status,
      title: `Listing ${body.status}`,
      message:
        body.status === "approved"
          ? `Your listing "${listing.title}" is now live on Bechedaw.com.`
          : `Your listing "${listing.title}" was rejected. Please review our guidelines and update it.`,
      meta: { listingId: id },
    });
  }
  return col(COLLECTIONS.LISTINGS).findOne({ _id });
}

export async function sellerStats(sellerId) {
  const pipeline = [
    { $match: { sellerId: safeObjectId(sellerId), isDeleted: { $ne: true } } },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
        totalViews: { $sum: "$views" },
      },
    },
  ];
  return col(COLLECTIONS.LISTINGS).aggregate(pipeline).toArray();
}
