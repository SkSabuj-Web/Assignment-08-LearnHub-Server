import * as service from "./wishlist.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function list(req, res) {
  return sendSuccess(res, await service.getWishlist(req.currentUser._id));
}

export async function add(req, res) {
  return sendSuccess(res, await service.addToWishlist(req.currentUser._id, req.params.listingId), "Added to wishlist");
}

export async function remove(req, res) {
  return sendSuccess(res, await service.removeFromWishlist(req.currentUser._id, req.params.listingId), "Removed from wishlist");
}
