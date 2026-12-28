import express from "express";
import cors from "cors";
import { corsOptions } from "./config/env.js";
import { errorHandler } from "./middleware/error.js";
import { sendError, sendSuccess } from "./utils/response.js";

import categoryRoutes from "./modules/categories/category.routes.js";
import listingRoutes from "./modules/listings/listing.routes.js";
import userRoutes from "./modules/users/user.routes.js";
import sellerApplicationRoutes from "./modules/sellerApplications/sellerApplication.routes.js";
import wishlistRoutes from "./modules/wishlist/wishlist.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";
import paymentRoutes from "./modules/payments/payment.routes.js";
import reviewRoutes from "./modules/reviews/review.routes.js";
import notificationRoutes from "./modules/notifications/notification.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import aiAssistantRoutes from "./modules/aiAssistant/aiAssistant.routes.js";
import contactRoutes from "./modules/contact/contact.routes.js";

export const app = express();
app.set("trust proxy", 1);
app.use(cors(corsOptions));
app.options("/{*path}", cors(corsOptions));
app.use(express.json({ limit: "5mb" }));

app.get("/", (_req, res) =>
  sendSuccess(res, { service: "Bechedaw.com Marketplace API", status: "running" })
);

app.get("/api/health", (_req, res) =>
  sendSuccess(res, { status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() })
);

const routers = [
  categoryRoutes,
  listingRoutes,
  userRoutes,
  sellerApplicationRoutes,
  wishlistRoutes,
  orderRoutes,
  paymentRoutes,
  reviewRoutes,
  notificationRoutes,
  dashboardRoutes,
  aiAssistantRoutes,
  contactRoutes,
];
routers.forEach((router) => app.use("/api", router));

app.use("/{*path}", (_req, res) => sendError(res, 404, "API endpoint not found", "NOT_FOUND"));
app.use(errorHandler);

export default app;
