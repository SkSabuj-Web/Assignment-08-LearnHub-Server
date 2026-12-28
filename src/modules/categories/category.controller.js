import * as service from "./category.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function list(req, res) {
  const categories = await service.listCategories(req.query, req.currentUser?.role === "admin");
  return sendSuccess(res, categories);
}

export async function getOne(req, res) {
  return sendSuccess(res, await service.getCategory(req.params.id));
}

export async function create(req, res) {
  return sendSuccess(res, await service.createCategory(req.body), "Category created", 201);
}

export async function update(req, res) {
  return sendSuccess(res, await service.updateCategory(req.params.id, req.body), "Category updated");
}

export async function remove(req, res) {
  const result = await service.deleteCategory(req.params.id, req.query.reassignTo);
  return sendSuccess(res, result, "Category deleted");
}
