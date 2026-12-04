
import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const port = process.env.PORT || 8800;
const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL,
  credentials: true,
}));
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
  new URL(`${process.env.CLIENT_URL}/api/auth/jwks`)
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

// Start server
async function startServer() {
  await connectToMongoDB();

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer();
