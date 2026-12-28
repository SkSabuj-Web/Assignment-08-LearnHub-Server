import "dotenv/config";
import { ObjectId } from "mongodb";
import { hashPassword } from "better-auth/crypto";
import { client, COLLECTIONS, ensureIndexes } from "../src/config/db.js";
import { env } from "../src/config/env.js";

const password = "Bechedaw123"; // development-only test password

function svgImage(label, bg, fg = "#ffffff") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${bg}"/><circle cx="520" cy="90" r="120" fill="${fg}" opacity="0.12"/><circle cx="110" cy="410" r="150" fill="${fg}" opacity="0.10"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="${fg}" font-family="Arial,sans-serif" font-size="46" font-weight="700">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const CATEGORIES = [
  { name: "Electronics", description: "Phones, laptops, cameras, and gadgets", color: "#0f766e", image: svgImage("Electronics", "#0f766e") },
  { name: "Furniture", description: "Chairs, tables, sofas, and home interiors", color: "#b45309", image: svgImage("Furniture", "#b45309") },
  { name: "Vehicles", description: "Bikes, cars, and spare parts", color: "#1d4ed8", image: svgImage("Vehicles", "#1d4ed8") },
  { name: "Books", description: "Textbooks, novels, and study materials", color: "#7c3aed", image: svgImage("Books", "#7c3aed") },
  { name: "Fashion", description: "Clothing, shoes, and accessories", color: "#be185d", image: svgImage("Fashion", "#be185d") },
  { name: "Home Appliances", description: "Fridges, fans, ovens, and kitchen tools", color: "#0e7490", image: svgImage("Appliances", "#0e7490") },
];

const USERS = [
  { key: "admin", name: "Bechedaw Admin", email: "admin@bechedaw.test", role: "admin", sellerStatus: "approved", phone: "+880 1700 000001", address: "Dhaka, Bangladesh" },
  { key: "buyer", name: "Test Buyer", email: "buyer@bechedaw.test", role: "user", sellerStatus: "none", phone: "+880 1700 000002", address: "Mirpur, Dhaka" },
  { key: "seller", name: "Dhaka Bazaar", email: "seller@bechedaw.test", role: "seller", sellerStatus: "approved", businessName: "Dhaka Bazaar", businessDescription: "Verified pre-loved electronics and home goods.", phone: "+880 1700 000003", address: "Dhanmondi, Dhaka" },
];

const LISTINGS = [
  { title: "iPhone 12 64GB - Great Condition", description: "Battery health 88%, original box and cable included. No scratches on the display. Perfect for daily use.", price: 28500, condition: "like-new", category: "Electronics", location: "Dhanmondi, Dhaka", featured: true, views: 142 },
  { title: "Samsung 24 inch LED Monitor", description: "Full HD monitor with HDMI cable. Clean screen, minimal signs of use, ideal for home office.", price: 8200, condition: "used", category: "Electronics", location: "Uttara, Dhaka", featured: true, views: 88 },
  { title: "Solid Wood Study Desk", description: "Sturdy oak study desk with two drawers. Recently polished, dimensions 120x60 cm.", price: 6500, condition: "used", category: "Furniture", location: "Banani, Dhaka", featured: true, views: 64 },
  { title: "Engineering Mathematics Textbook", description: "Clean second-hand copy with no missing pages. Useful for first-year university courses.", price: 450, condition: "used", category: "Books", location: "Mirpur, Dhaka", featured: false, views: 31 },
  { title: "Mountain Bike 26 inch", description: "Refurbished with new brake pads and tires. Ready to ride, recently serviced.", price: 11500, condition: "refurbished", category: "Vehicles", location: "Gulshan, Dhaka", featured: true, views: 105 },
  { title: "Winter Jacket - Size M", description: "Warm hooded jacket worn only a few times. Zippers and stitching in perfect condition.", price: 1800, condition: "like-new", category: "Fashion", location: "Mohakhali, Dhaka", featured: false, views: 47 },
  { title: "Mixer Grinder 750W", description: "Working perfectly with all three jars. Includes original warranty card.", price: 3400, condition: "used", category: "Home Appliances", location: "Bashundhara, Dhaka", featured: true, views: 59 },
  { title: "MacBook Air M1 2020", description: "8GB RAM, 256GB SSD, 92% battery. Includes charger and sleeve. Great for students and developers.", price: 54000, condition: "like-new", category: "Electronics", location: "Dhanmondi, Dhaka", featured: true, views: 210 },
];

async function seed() {
  await client.connect();
  const db = client.db(env.mongodbDb);
  await ensureIndexes(db);

  const usersCol = db.collection(COLLECTIONS.USERS);
  const accountsCol = db.collection("account");
  const categoriesCol = db.collection(COLLECTIONS.CATEGORIES);
  const listingsCol = db.collection(COLLECTIONS.LISTINGS);

  const now = new Date();
  const passwordHash = await hashPassword(password);
  const userIds = {};

  for (const item of USERS) {
    const existing = await usersCol.findOne({ email: item.email });
    const userId = existing?._id || new ObjectId();
    userIds[item.key] = userId;
    await usersCol.updateOne(
      { _id: userId },
      {
        $set: {
          name: item.name,
          email: item.email,
          emailVerified: true,
          image: "",
          profileImage: "",
          phone: item.phone,
          address: item.address,
          role: item.role,
          sellerStatus: item.sellerStatus,
          businessName: item.businessName || "",
          businessDescription: item.businessDescription || "",
          isBanned: false,
          wishlist: existing?.wishlist || [],
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );
    await accountsCol.updateOne(
      { userId, providerId: "credential" },
      {
        $set: { accountId: String(userId), password: passwordHash, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );
  }

  const categoryIds = {};
  for (const cat of CATEGORIES) {
    const existing = await categoriesCol.findOne({ name: cat.name });
    const _id = existing?._id || new ObjectId();
    categoryIds[cat.name] = _id;
    await categoriesCol.updateOne(
      { _id },
      {
        $set: {
          name: cat.name,
          description: cat.description,
          image: cat.image,
          isActive: true,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );
  }

  let created = 0;
  for (const item of LISTINGS) {
    const exists = await listingsCol.findOne({ title: item.title, sellerId: userIds.seller });
    if (exists) continue;
    await listingsCol.insertOne({
      title: item.title,
      description: item.description,
      images: [svgImage(item.title.slice(0, 18), "#1e293b", "#f59e0b")],
      price: item.price,
      categoryId: categoryIds[item.category],
      condition: item.condition,
      location: item.location,
      sellerId: userIds.seller,
      status: "approved",
      isFeatured: item.featured,
      isDeleted: false,
      views: item.views,
      createdAt: now,
      updatedAt: now,
    });
    created += 1;
  }

  console.log("Seed complete (development only).");
  console.log("Test accounts (password: " + password + "):");
  for (const item of USERS) console.log(`  ${item.role.padEnd(6)} ${item.email}`);
  console.log(`Categories: ${CATEGORIES.length}, new listings: ${created}`);
  await client.close();
}

seed().catch(async (error) => {
  console.error("Seed failed:", error);
  await client.close().catch(() => {});
  process.exit(1);
});
