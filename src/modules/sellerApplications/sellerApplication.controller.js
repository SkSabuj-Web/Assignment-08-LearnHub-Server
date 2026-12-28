import * as service from "./sellerApplication.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function apply(req, res) {
  return sendSuccess(res, await service.applyToBecomeSeller(req.currentUser._id, req.body), "Seller application submitted", 201);
}

export async function mine(req, res) {
  return sendSuccess(res, await service.myApplications(req.currentUser._id));
}

export async function list(req, res) {
  return sendSuccess(res, await service.listApplications(req.query));
}

export async function review(req, res) {
  return sendSuccess(
    res,
    await service.reviewApplication(req.params.id, {
      status: req.body.status,
      adminId: req.currentUser._id,
      reviewNote: req.body.reviewNote,
    }),
    "Application reviewed"
  );
}
