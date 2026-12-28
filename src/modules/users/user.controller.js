import * as service from "./user.service.js";
import { publicUser } from "../../utils/ids.js";
import { sendSuccess } from "../../utils/response.js";

export async function me(req, res) {
  return sendSuccess(res, await service.getMe(req.currentUser));
}

export async function updateMe(req, res) {
  const user = await service.updateProfile(req.currentUser._id, req.body, req.currentUser);
  return sendSuccess(res, user, "Profile updated");
}

export async function list(req, res) {
  return sendSuccess(res, await service.listUsers(req.query));
}

export async function details(req, res) {
  return sendSuccess(res, await service.getUserDetails(req.params.id));
}

export async function ban(req, res) {
  const user = await service.setBanStatus(req.params.id, req.body.isBanned, req.currentUser._id);
  return sendSuccess(res, publicUser(user), req.body.isBanned ? "User banned" : "User unbanned");
}

export async function promote(req, res) {
  return sendSuccess(res, await service.promoteToSeller(req.params.id, req.currentUser._id), "User promoted to approved seller");
}
