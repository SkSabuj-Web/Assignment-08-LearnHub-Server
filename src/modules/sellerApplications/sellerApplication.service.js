import { COLLECTIONS, col } from "../../config/db.js";
import { objectId } from "../../utils/ids.js";
import { sanitizeText } from "../../utils/validate.js";
import { paginationMeta } from "../../utils/response.js";
import { AppError } from "../../middleware/error.js";
import { createNotification } from "../notifications/notification.service.js";

export async function applyToBecomeSeller(userId, body) {
  const _id = objectId(userId, "user id");
  const user = await col(COLLECTIONS.USERS).findOne({ _id });
  if (!user) throw new AppError(404, "User not found");
  if (user.role === "seller" && user.sellerStatus === "approved") {
    throw new AppError(409, "You are already an approved seller");
  }
  if (user.sellerStatus === "pending") {
    throw new AppError(409, "You already have a pending seller application");
  }

  const businessName = sanitizeText(body.businessName, 120);
  const businessDescription = sanitizeText(body.businessDescription, 1500);
  const nidOrDocument = sanitizeText(body.nidOrDocument, 1_500_000);
  if (businessName.length < 3) throw new AppError(400, "Business name must be at least 3 characters");
  if (businessDescription.length < 10) throw new AppError(400, "Business description must be at least 10 characters");
  if (!nidOrDocument) throw new AppError(400, "NID or supporting document is required");

  const now = new Date();
  const result = await col(COLLECTIONS.SELLER_APPLICATIONS).insertOne({
    userId: _id,
    businessName,
    businessDescription,
    nidOrDocument,
    status: "pending",
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  await col(COLLECTIONS.USERS).updateOne({ _id }, { $set: { sellerStatus: "pending", updatedAt: now } });
  return col(COLLECTIONS.SELLER_APPLICATIONS).findOne({ _id: result.insertedId });
}

export async function myApplications(userId) {
  return col(COLLECTIONS.SELLER_APPLICATIONS)
    .find({ userId: objectId(userId, "user id") })
    .sort({ createdAt: -1 })
    .toArray();
}

export async function listApplications(query = {}) {
  const page = Number.parseInt(query.page, 10) || 1;
  const pageSize = Math.min(Number.parseInt(query.limit, 10) || 20, 100);
  const filter = {};
  if (["pending", "approved", "rejected"].includes(query.status)) filter.status = query.status;

  const [applications, total] = await Promise.all([
    col(COLLECTIONS.SELLER_APPLICATIONS)
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
        {
          $lookup: {
            from: COLLECTIONS.USERS,
            localField: "userId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1, phone: 1, profileImage: 1 } }],
            as: "user",
          },
        },
        { $addFields: { user: { $first: "$user" } } },
      ])
      .toArray(),
    col(COLLECTIONS.SELLER_APPLICATIONS).countDocuments(filter),
  ]);

  return { applications, pagination: paginationMeta(page, pageSize, total) };
}

export async function reviewApplication(id, { status, adminId, reviewNote }) {
  if (!["approved", "rejected"].includes(status)) {
    throw new AppError(400, "Status must be approved or rejected");
  }
  const _id = objectId(id, "application id");
  const now = new Date();
  const result = await col(COLLECTIONS.SELLER_APPLICATIONS).updateOne(
    { _id, status: "pending" },
    {
      $set: {
        status,
        reviewedBy: objectId(adminId, "admin id"),
        reviewedAt: now,
        updatedAt: now,
        ...(reviewNote ? { reviewNote: sanitizeText(reviewNote, 500) } : {}),
      },
    }
  );
  if (!result.matchedCount) {
    const exists = await col(COLLECTIONS.SELLER_APPLICATIONS).findOne({ _id });
    if (!exists) throw new AppError(404, "Application not found");
    throw new AppError(409, "This application has already been reviewed");
  }

  const application = await col(COLLECTIONS.SELLER_APPLICATIONS).findOne({ _id });
  await col(COLLECTIONS.USERS).updateOne(
    { _id: application.userId },
    {
      $set: {
        role: status === "approved" ? "seller" : "user",
        sellerStatus: status,
        businessName: application.businessName,
        businessDescription: application.businessDescription,
        updatedAt: now,
      },
    }
  );

  await createNotification(application.userId, {
    type: "seller_" + status,
    title: status === "approved" ? "Seller application approved" : "Seller application rejected",
    message:
      status === "approved"
        ? `Congratulations! Your business "${application.businessName}" is approved. You can now list products.`
        : `Your seller application for "${application.businessName}" was not approved. You can apply again with updated details.`,
    meta: { applicationId: id, reviewedBy: String(adminId) },
  });

  return application;
}
