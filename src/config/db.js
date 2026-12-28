import { MongoClient } from "mongodb";
import { env } from "./env.js";

export const COLLECTIONS = {
  USERS: "user", // BetterAuth user collection (reused for marketplace profile fields)
  CATEGORIES: "categories",
  LISTINGS: "listings",
  ORDERS: "orders",
  PAYMENTS: "payments",
  REVIEWS: "reviews",
  SELLER_APPLICATIONS: "sellerApplications",
  NOTIFICATIONS: "notifications",
  CONTACT_MESSAGES: "contactMessages",
};

export const client = new MongoClient(env.mongodbUri);
let db;

export function getDb() {
  if (!db) throw new Error("Database is not connected");
  return db;
}

export function col(name) {
  return getDb().collection(name);
}

export async function connectToMongoDB() {
  await client.connect();
  db = client.db(env.mongodbDb);
  await ensureIndexes(db);
  console.log(`Connected to MongoDB database "${env.mongodbDb}"`);
}

async function safeCreateIndex(collection, keys, options = {}) {
  try {
    await collection.createIndex(keys, options);
  } catch (error) {
    if (error?.code === 11000) {
      console.warn(`Skipping index on ${collection.collectionName} (${JSON.stringify(keys)}): duplicate existing values`);
      return;
    }
    throw error;
  }
}

export async function ensureIndexes(database) {
  await Promise.all([
    safeCreateIndex(database.collection(COLLECTIONS.USERS), { email: 1 }, { unique: true }),
    database.collection(COLLECTIONS.CATEGORIES).createIndex({ name: 1 }, { unique: true }),
    database.collection(COLLECTIONS.LISTINGS).createIndex({ status: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.LISTINGS).createIndex({ sellerId: 1, status: 1 }),
    database.collection(COLLECTIONS.LISTINGS).createIndex({ categoryId: 1, status: 1 }),
    database.collection(COLLECTIONS.LISTINGS).createIndex({ price: 1 }),
    database.collection(COLLECTIONS.LISTINGS).createIndex({ views: -1 }),
    database.collection(COLLECTIONS.ORDERS).createIndex({ buyerId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.ORDERS).createIndex({ sellerId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.ORDERS).createIndex({ listingId: 1 }),
    database.collection(COLLECTIONS.ORDERS).createIndex(
      { stripeSessionId: 1 },
      { unique: true, sparse: true }
    ),
    database.collection(COLLECTIONS.PAYMENTS).createIndex({ orderId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.PAYMENTS).createIndex(
      { stripeSessionId: 1 },
      { unique: true, sparse: true }
    ),
    database.collection(COLLECTIONS.PAYMENTS).createIndex(
      { transactionId: 1 },
      { unique: true, sparse: true }
    ),
    database.collection(COLLECTIONS.REVIEWS).createIndex({ orderId: 1 }, { unique: true }),
    database.collection(COLLECTIONS.REVIEWS).createIndex({ sellerId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.REVIEWS).createIndex({ listingId: 1 }),
    database.collection(COLLECTIONS.SELLER_APPLICATIONS).createIndex({ userId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.NOTIFICATIONS).createIndex({ userId: 1, createdAt: -1 }),
    database.collection(COLLECTIONS.NOTIFICATIONS).createIndex({ userId: 1, isRead: 1 }),
    database.collection(COLLECTIONS.CONTACT_MESSAGES).createIndex({ createdAt: -1 }),
  ]);
}
