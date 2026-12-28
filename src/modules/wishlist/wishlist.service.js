import { COLLECTIONS, col } from "../../config/db.js";
import { objectId, safeObjectId } from "../../utils/ids.js";
import { AppError } from "../../middleware/error.js";
import { formatListing, listingLookupPipeline } from "../listings/listing.service.js";

async function getUserWishlistIds(userId) {
  const user = await col(COLLECTIONS.USERS).findOne({ _id: userId }, { projection: { wishlist: 1 } });
  return (user?.wishlist || []).map(String);
}

export async function getWishlist(userId) {
  const ids = await getUserWishlistIds(userId)
    .then((list) => list.map(safeObjectId).filter(Boolean));
  if (!ids.length) return [];
  const listings = await col(COLLECTIONS.LISTINGS)
    .aggregate([
      { $match: { _id: { $in: ids }, status: "approved", isDeleted: { $ne: true } } },
      { $sort: { createdAt: -1 } },
      ...listingLookupPipeline(),
    ])
    .toArray();
  return listings.map(formatListing);
}

export async function addToWishlist(userId, listingId) {
  const _id = objectId(listingId, "listing id");
  const listing = await col(COLLECTIONS.LISTINGS).findOne({
    _id,
    status: "approved",
    isDeleted: { $ne: true },
  });
  if (!listing) throw new AppError(404, "Listing not available");
  if (String(listing.sellerId) === String(userId)) {
    throw new AppError(400, "You cannot add your own listing to your wishlist");
  }
  await col(COLLECTIONS.USERS).updateOne(
    { _id: userId },
    { $addToSet: { wishlist: String(_id) }, $set: { updatedAt: new Date() } }
  );
  return getWishlist(userId);
}

export async function removeFromWishlist(userId, listingId) {
  const _id = objectId(listingId, "listing id");
  await col(COLLECTIONS.USERS).updateOne(
    { _id: userId },
    { $pull: { wishlist: String(_id) }, $set: { updatedAt: new Date() } }
  );
  return getWishlist(userId);
}
