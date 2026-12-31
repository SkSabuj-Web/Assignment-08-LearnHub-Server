const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").trim().replace(/\/+$/, "");

const allowedOrigins = Array.from(
  new Set(
    [
      "http://localhost:3000",
      clientUrl,
      ...(process.env.CORS_ORIGINS || "").split(",").map((v) => v.trim().replace(/\/+$/, "")),
    ].filter(Boolean)
  )
);

export const env = {
  port: Number(process.env.PORT) || 8800,
  mongodbUri: process.env.MONGODB_URI,
  mongodbDb: process.env.MONGODB_DB || "social_development",
  clientUrl,
  allowedOrigins,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeCurrency: (process.env.STRIPE_CURRENCY || "usd").toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
};

export const corsOptions = {
  origin(origin, callback) {
    if (!origin || env.allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};
