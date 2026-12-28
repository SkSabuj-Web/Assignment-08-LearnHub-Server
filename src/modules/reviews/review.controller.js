import * as service from "./review.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function create(req, res) {
  return sendSuccess(res, await service.createReview(req.currentUser, req.body), "Review submitted", 201);
}

export async function mine(req, res) {
  return sendSuccess(res, await service.myReviews(req.currentUser._id));
}

export async function forListing(req, res) {
  return sendSuccess(res, await service.listingReviews(req.params.listingId));
}

export async function adminList(req, res) {
  return sendSuccess(res, await service.adminListReviews(req.query));
}

export async function adminRemove(req, res) {
  return sendSuccess(res, await service.deleteReview(req.params.id), "Review removed");
}
