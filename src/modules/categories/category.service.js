import { COLLECTIONS, col } from "../../config/db.js";
import { objectId } from "../../utils/ids.js";
import { escapeRegex, sanitizeText } from "../../utils/validate.js";
import { AppError } from "../../middleware/error.js";

const fields = (body) => ({
  name: sanitizeText(body.name, 80),
  description: sanitizeText(body.description, 500),
  image: sanitizeText(body.image, 1000),
  isActive: body.isActive !== false,
  updatedAt: new Date(),
});

export async function listCategories(query = {}, isAdmin = false) {
  const filter = {};
  if (!isAdmin || query.activeOnly === "true") filter.isActive = true;
  if (query.search) filter.name = { $regex: escapeRegex(sanitizeText(query.search, 80)), $options: "i" };
  return col(COLLECTIONS.CATEGORIES).find(filter).sort({ name: 1 }).toArray();
}

export async function getCategory(id) {
  const category = await col(COLLECTIONS.CATEGORIES).findOne({ _id: objectId(id, "category id") });
  if (!category) throw new AppError(404, "Category not found");
  return category;
}

export async function createCategory(body) {
  const data = fields(body);
  if (!data.name) throw new AppError(400, "Category name is required");
  const now = new Date();
  const result = await col(COLLECTIONS.CATEGORIES).insertOne({ ...data, createdAt: now });
  return col(COLLECTIONS.CATEGORIES).findOne({ _id: result.insertedId });
}

export async function updateCategory(id, body) {
  const data = fields(body);
  if (!data.name) throw new AppError(400, "Category name is required");
  const result = await col(COLLECTIONS.CATEGORIES).updateOne(
    { _id: objectId(id, "category id") },
    { $set: data }
  );
  if (!result.matchedCount) throw new AppError(404, "Category not found");
  return getCategory(id);
}

export async function deleteCategory(id, reassignToId) {
  const _id = objectId(id, "category id");
  const category = await col(COLLECTIONS.CATEGORIES).findOne({ _id });
  if (!category) throw new AppError(404, "Category not found");

  const listingCount = await col(COLLECTIONS.LISTINGS).countDocuments({ categoryId: _id });
  if (listingCount > 0) {
    if (!reassignToId) {
      throw new AppError(
        409,
        `This category is used by ${listingCount} listing(s). Choose another category to reassign them or remove those listings first.`,
        "CATEGORY_IN_USE"
      );
    }
    const target = await getCategory(reassignToId);
    if (target._id.equals(_id)) throw new AppError(400, "Reassignment category must be different");
    await col(COLLECTIONS.LISTINGS).updateMany(
      { categoryId: _id },
      { $set: { categoryId: target._id, updatedAt: new Date() } }
    );
  }
  await col(COLLECTIONS.CATEGORIES).deleteOne({ _id });
  return { reassignedListings: listingCount };
}
