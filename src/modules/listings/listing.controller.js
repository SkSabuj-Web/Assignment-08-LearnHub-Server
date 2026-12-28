import * as service from "./listing.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function browse(req, res) {
  return sendSuccess(res, await service.queryListings(req.query, "public"));
}

export async function featured(req, res) {
  return sendSuccess(res, await service.getFeaturedListings(req.query.limit));
}

export async function mine(req, res) {
  return sendSuccess(
    res,
    await service.queryListings({ ...req.query, sellerId: String(req.currentUser._id) }, "mine")
  );
}

export async function adminList(req, res) {
  return sendSuccess(res, await service.queryListings(req.query, "admin"));
}

export async function getOne(req, res) {
  return sendSuccess(res, await service.getListingForViewer(req.params.id, req.currentUser));
}

export async function create(req, res) {
  const listing = await service.createListing(req.currentUser._id, req.body);
  return sendSuccess(res, listing, "Listing submitted for admin approval", 201);
}

export async function update(req, res) {
  const listing = await service.updateListing(req.params.id, req.currentUser, req.body);
  return sendSuccess(res, listing, "Listing updated");
}

export async function remove(req, res) {
  const result = await service.deleteListing(req.params.id, req.currentUser);
  return sendSuccess(
    res,
    result,
    result.historicalOrdersPreserved
      ? "Listing removed from marketplace; order history preserved"
      : "Listing deleted"
  );
}

export async function moderate(req, res) {
  const listing = await service.moderateListing(req.params.id, req.body);
  return sendSuccess(res, listing, "Listing updated");
}
