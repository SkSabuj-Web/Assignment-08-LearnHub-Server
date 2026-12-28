import { ObjectId } from "mongodb";

export function objectId(value, fieldName = "id") {
  if (value instanceof ObjectId) return value;
  if (typeof value === "string" && ObjectId.isValid(value)) return new ObjectId(value);
  const error = new Error(`Invalid ${fieldName}`);
  error.status = 400;
  throw error;
}

export function safeObjectId(value) {
  if (typeof value === "string" && ObjectId.isValid(value)) return new ObjectId(value);
  if (value instanceof ObjectId) return value;
  return null;
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    name: user.name || "",
    email: user.email || "",
    profileImage: user.profileImage || "",
    phone: user.phone || "",
    address: user.address || "",
    role: user.role || "user",
    sellerStatus: user.sellerStatus || "none",
    businessName: user.businessName || "",
    businessDescription: user.businessDescription || "",
    isBanned: Boolean(user.isBanned),
    wishlist: (user.wishlist || []).map(String),
    createdAt: user.createdAt || null,
  };
}
