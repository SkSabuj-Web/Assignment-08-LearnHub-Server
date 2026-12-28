
import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

import Stripe from "stripe";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
if (!stripeSecretKey) {
  console.warn("Warning: STRIPE_SECRET_KEY is not set in environment variables.");
}
const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

const port = process.env.PORT || 8800;
const app = express();

const clientBaseUrl = (process.env.CLIENT_URL || "http://localhost:3000")
  .trim()
  .replace(/\/+$/, "");

const allowedOrigins = Array.from(
  new Set(
    [
      "http://localhost:3000",
      "https://learnhub-social-events.vercel.app",
      clientBaseUrl,
    ].filter(Boolean)
  )
);

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options("/{*path}", cors(corsOptions));
app.use(express.json());

const client = new MongoClient(process.env.MONGODB_URI);

let db;

async function connectToMongoDB() {
  try {
    await client.connect();
    db = client.db("social_development");
    console.log("Successfully connected to MongoDB!");
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    process.exit(1);
  }
}

// Verify logged-in user
const JWKS = createRemoteJWKSet(
  new URL(`${clientBaseUrl}/api/auth/jwks`)
);

const verifyUser = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).send({ message: "Unauthorized!" });
  }

  try {
    const token = authHeader.split(" ")[1];
    const { payload } = await jwtVerify(token, JWKS);

    req.user = payload;
    next();
  } catch (error) {
    console.error("JWT verification failed:", error.message);
    return res.status(401).send({ message: "Invalid token!" });
  }
};

// Get authenticated user's email
const getUserEmail = (req) => req.user?.email;

// Home route
app.get("/", (req, res) => {
  res.send({ message: "Social Development Server is running!" });
});

// 1. Get upcoming events
app.get("/api/events", async (req, res) => {
  try {
    const events = await db.collection("events")
      .find({ date: { $gt: new Date() } })
      .sort({ date: 1 })
      .toArray();

    res.send(events);
  } catch (error) {
    res.status(500).send({ message: "Failed to get events" });
  }
});

// 2. Get recent 6 events for homepage
app.get("/api/events/recent", async (req, res) => {
  try {
    const events = await db.collection("events")
      .find({ date: { $gt: new Date() } })
      .sort({ date: 1 })
      .limit(6)
      .toArray();

    res.send(events);
  } catch (error) {
    res.status(500).send({ message: "Failed to get recent events" });
  }
});

// 3. Get single event details
app.get("/api/events/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).send({ message: "Invalid event ID" });
    }

    const event = await db.collection("events").findOne({
      _id: new ObjectId(req.params.id),
    });

    if (!event) {
      return res.status(404).send({ message: "Event not found" });
    }

    res.send(event);
  } catch (error) {
    res.status(500).send({ message: "Failed to get event" });
  }
});

// 4. Create event
app.post("/api/events", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    const { title, description, type, image, location, date } = req.body;

    if (!title || !description || !type || !image || !location || !date) {
      return res.status(400).send({ message: "All fields are required" });
    }

    const eventDate = new Date(date);

    if (Number.isNaN(eventDate.getTime()) || eventDate <= new Date()) {
      return res.status(400).send({ message: "Please select a future date" });
    }

    const newEvent = {
      title,
      description,
      type,
      image,
      location,
      date: eventDate,
      creatorEmail: email,
      createdAt: new Date(),
    };

    const result = await db.collection("events").insertOne(newEvent);

    res.status(201).send({
      message: "Event created successfully",
      insertedId: result.insertedId,
    });
  } catch (error) {
    res.status(500).send({ message: "Failed to create event" });
  }
});

// 5. Join an event

app.post("/api/events/:id/join", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);
    const { id } = req.params;

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid event ID" });
    }

    const event = await db.collection("events").findOne({
      _id: new ObjectId(id),
      date: { $gt: new Date() },
    });

    if (!event) {
      return res.status(404).send({ message: "Upcoming event not found" });
    }

    // Check Premium Membership
    const premiumUser = await db.collection("premiumUsers").findOne({
      email,
      isPremium: true,
    });

    if (!premiumUser) {
      return res.status(403).send({
        message: "Premium membership required to join events",
      });
    }

    // Check Already Joined
    const alreadyJoined = await db.collection("joinedEvents").findOne({
      eventId: event._id,
      userEmail: email,
    });

    if (alreadyJoined) {
      return res.status(409).send({ message: "You already joined this event" });
    }

    await db.collection("joinedEvents").insertOne({
      eventId: event._id,
      userEmail: email,
      eventTitle: event.title,
      eventDate: event.date,
      eventImage: event.image,
      eventLocation: event.location,
      joinedAt: new Date(),
    });

    res.status(201).send({ message: "Successfully joined the event" });
  } catch (error) {
    res.status(500).send({ message: "Failed to join event" });
  }
});




// 6. Get user's joined events
app.get("/api/joined-events", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    const events = await db.collection("joinedEvents")
      .find({ userEmail: email })
      .sort({ eventDate: 1 })
      .toArray();

    res.send(events);
  } catch (error) {
    res.status(500).send({ message: "Failed to get joined events" });
  }
});

// 7. Get events created by logged-in user
app.get("/api/my-events", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    const events = await db.collection("events")
      .find({ creatorEmail: email })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(events);
  } catch (error) {
    res.status(500).send({ message: "Failed to get your events" });
  }
});

// 8. Update own event
app.patch("/api/events/:id", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);
    const { id } = req.params;

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid event ID" });
    }

    const allowedFields = [
      "title", "description", "type", "image", "location", "date",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (updates.date !== undefined) {
      updates.date = new Date(updates.date);

      if (Number.isNaN(updates.date.getTime()) || updates.date <= new Date()) {
        return res.status(400).send({ message: "Please select a future date" });
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).send({ message: "No valid fields to update" });
    }

    const result = await db.collection("events").updateOne(
      { _id: new ObjectId(id), creatorEmail: email },
      { $set: updates }
    );

    if (!result.matchedCount) {
      return res.status(404).send({ message: "Event not found or access denied" });
    }

    res.send({ message: "Event updated successfully" });
  } catch (error) {
    res.status(500).send({ message: "Failed to update event" });
  }
});

// 9. Delete own event
app.delete("/api/events/:id", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);
    const { id } = req.params;

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid event ID" });
    }

    const result = await db.collection("events").deleteOne({
      _id: new ObjectId(id),
      creatorEmail: email,
    });

    if (!result.deletedCount) {
      return res.status(404).send({ message: "Event not found or access denied" });
    }

    await db.collection("joinedEvents").deleteMany({
      eventId: new ObjectId(id),
    });

    res.send({ message: "Event deleted successfully" });
  } catch (error) {
    res.status(500).send({ message: "Failed to delete event" });
  }
});
// 10. Get logged-in user's premium membership status
app.get("/api/premium-status", verifyUser, async (req, res) => {
  try {
    const email = getUserEmail(req);

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    const premiumUser = await db.collection("premiumUsers").findOne({
      email,
      isPremium: true,
    });

    res.send({
      isPremium: Boolean(premiumUser),
      paymentStatus: premiumUser?.paymentStatus || null,
      premiumSince: premiumUser?.premiumSince || null,
    });
  } catch (error) {
    console.error("Failed to fetch premium status:", error);
    res.status(500).send({ message: "Failed to fetch premium status" });
  }
});

// 11. Create Stripe Checkout Session
app.post("/api/create-checkout-session", verifyUser, async (req, res) => {
  try {
    if (!stripe) {
      console.error("Stripe checkout failed: STRIPE_SECRET_KEY is missing.");
      return res.status(500).send({ message: "Payment service is not configured" });
    }

    const email = getUserEmail(req);

    if (!email) {
      return res.status(403).send({ message: "User email not found" });
    }

    const existingPremium = await db.collection("premiumUsers").findOne({
      email,
      isPremium: true,
    });

    if (existingPremium) {
      return res.status(409).send({
        message: "You are already a LearnHub Premium member",
      });
    }

    const requestOrigin = req.headers.origin?.trim().replace(/\/+$/, "");
    const redirectBaseUrl = allowedOrigins.includes(requestOrigin)
      ? requestOrigin
      : clientBaseUrl;

    const session = await stripe.checkout.sessions.create({
      allowed_payment_method_types: ["card"],
      mode: "payment",
      customer_email: email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: "LearnHub Premium Membership",
            },
            unit_amount: 100, // $1.00 test price
          },
          quantity: 1,
        },
      ],
      metadata: { userEmail: email },
      success_url: `${redirectBaseUrl}/dashboard/payment-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${redirectBaseUrl}/dashboard/payment-cancel`,
    });

    res.send({ url: session.url, sessionId: session.id });
  } catch (error) {
    console.error("Create checkout session error:", error);
    const status =
      error?.statusCode >= 400 && error?.statusCode < 500 ? error.statusCode : 500;
    res.status(status).send({
      message: error?.type?.startsWith("Stripe")
        ? "Could not create Stripe checkout session. Please try again."
        : "Payment session creation failed",
    });
  }
});

// 12. Verify Stripe Payment
app.post("/api/verify-payment", verifyUser, async (req, res) => {
  try {
    if (!stripe) {
      console.error("Stripe verify failed: STRIPE_SECRET_KEY is missing.");
      return res.status(500).send({ message: "Payment service is not configured" });
    }

    const email = getUserEmail(req);
    const { sessionId } = req.body || {};

    if (!email) {
      return res.status(403).send({ message: "User email not found in token" });
    }

    if (!sessionId || typeof sessionId !== "string") {
      return res.status(400).send({ message: "Session ID required" });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    const sessionEmail = session.metadata?.userEmail || session.customer_email;

    if (
      session.payment_status !== "paid" ||
      session.status !== "complete" ||
      sessionEmail !== email
    ) {
      return res.status(400).send({ message: "Payment verification failed" });
    }

    const existingPremium = await db.collection("premiumUsers").findOne({
      email,
    });

    if (
      existingPremium?.isPremium &&
      existingPremium?.stripeSessionId === session.id
    ) {
      return res.send({
        success: true,
        alreadyVerified: true,
        isPremium: true,
        premiumSince: existingPremium.premiumSince,
        message: "Premium membership is already active!",
      });
    }

    const premiumSince = existingPremium?.premiumSince || new Date();

    await db.collection("premiumUsers").updateOne(
      { email },
      {
        $set: {
          email,
          isPremium: true,
          paymentStatus: session.payment_status,
          stripeSessionId: session.id,
          premiumSince,
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );

    res.send({
      success: true,
      isPremium: true,
      premiumSince,
      message: "Premium membership activated!",
    });
  } catch (error) {
    console.error("Verify payment error:", error);
    if (error?.type === "StripeInvalidRequestError") {
      return res.status(400).send({ message: "Invalid payment session" });
    }
    res.status(500).send({ message: "Payment verification failed" });
  }
});

// Start server
async function startServer() {
  await connectToMongoDB();

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer();
