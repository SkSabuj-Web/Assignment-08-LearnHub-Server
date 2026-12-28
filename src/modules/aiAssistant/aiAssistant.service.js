import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { queryListings, CONDITIONS } from "../listings/listing.service.js";
import { listCategories } from "../categories/category.service.js";
import { sanitizeText } from "../../utils/validate.js";

const STOPWORDS = new Set([
  "i", "need", "want", "looking", "for", "a", "an", "the", "show", "me", "some",
  "please", "find", "buy", "purchase", "recommend", "suggest", "can", "you", "help",
  "under", "below", "above", "over", "less", "than", "more", "max", "budget", "around",
  "with", "in", "at", "near", "bdt", "taka", "usd", "tk", "price", "cheap", "good",
  "is", "are", "do", "have", "any", "available", "what", "how", "about", "and", "or",
]);

function parseNumber(raw) {
  if (!raw) return null;
  const value = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function extractSearchParams(message, categories = []) {
  const text = String(message || "").toLowerCase();
  const params = { limit: 8, sort: "newest" };

  const under = text.match(/(?:under|below|less than|within|max(?:imum)?|up to)\s*(\d[\d,]*)/);
  if (under) params.maxPrice = parseNumber(under[1]);
  const over = text.match(/(?:above|over|more than|at least|min(?:imum)?)\s*(\d[\d,]*)/);
  if (over) params.minPrice = parseNumber(over[1]);
  const budget = text.match(/(\d[\d,]*)\s*(?:bdt|taka|tk|usd|\$)?\s*(?:budget|or less|max)/);
  if (!params.maxPrice && budget) params.maxPrice = parseNumber(budget[1]);

  const conditionMatch = text.match(/\b(like[- ]new|refurbished|used|new)\b/);
  if (conditionMatch) {
    const value = conditionMatch[1].replace(" ", "-");
    if (CONDITIONS.includes(value)) params.condition = value;
  }

  let locationText = "";
  const inLocation = text.match(/\bin\s+([a-z][a-z\s-]{1,30}?)(?=[.,?!]|$|\s+(?:under|below|over|for|with|and)\b)/);
  if (inLocation) {
    params.location = sanitizeText(inLocation[1], 50);
    locationText = inLocation[1];
  }

  for (const category of categories) {
    const name = String(category.name || "").toLowerCase();
    if (name.length >= 3 && text.includes(name)) {
      params.category = String(category._id);
      break;
    }
  }

  const cleaned = text
    .replace(/\d[\d,]*/g, " ")
    .replace(locationText ? new RegExp(`\\bin\\s+${locationText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g") : /$^/, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word) && !(params.condition && word === params.condition.replace("-", " ")))
    .slice(0, 6)
    .join(" ");

  if (cleaned.trim()) params.q = cleaned.trim();
  return params;
}

function safeListings(listings) {
  return listings.map((l) => ({
    id: String(l._id),
    title: l.title,
    description: String(l.description || "").slice(0, 220),
    price: l.price,
    currency: env.stripeCurrency,
    condition: l.condition,
    location: l.location,
    category: l.categoryName,
    image: l.images?.[0] || null,
    views: l.views || 0,
  }));
}

function buildFallbackReply(message, listings, categories, aiNotice) {
  const lower = String(message || "").toLowerCase();
  if (/how.*sell|become.*seller|list.*product/.test(lower)) {
    return `${aiNotice} To sell on Bechedaw.com, register with the "Sell" option or submit a seller application from your buyer dashboard. Once an admin approves your seller account, create a listing with photos, price, category, condition, and location. Listings go live after admin moderation.`;
  }
  if (/how.*pay|payment|stripe|refund/.test(lower)) {
    return `${aiNotice} Payments use Stripe Checkout. The price always comes from the listing in our database, and our backend verifies your Stripe session before confirming an order. Cancelled checkout never logs you out, and you can retry payment from your order page.`;
  }
  if (/review|rating|deliver/.test(lower)) {
    return `${aiNotice} You can leave a 1–5 star review once your order has been paid and marked delivered. Each order can be reviewed only once.`;
  }
  if (!listings.length) {
    return `${aiNotice} I could not find any approved, available listings matching your request right now. You can explore categories such as ${categories.slice(0, 5).map((c) => c.name).join(", ")} or broaden your price and location filters.`;
  }
  const top = listings
    .slice(0, 3)
    .map((l) => `• ${l.title} — ${l.price} ${env.stripeCurrency.toUpperCase()} (${l.condition}, ${l.location}, ${l.categoryName})`)
    .join("\n");
  return `${aiNotice} Here are ${listings.length} real listing(s) currently available on Bechedaw.com that may match:\n${top}\n\nOpen a listing to view photos, details, and contact/Buy Now options.`;
}

async function askGemini(message, listings, categories) {
  const apiKey = env.geminiApiKey;
  if (!apiKey || apiKey === "PASTE_CURRENT_GEMINI_KEY_HERE") {
    return {
      aiAvailable: false,
      reply: buildFallbackReply(
        message,
        listings,
        categories,
        "Bechedaw Assistant is running in catalog-only mode because GEMINI_API_KEY is not configured on the backend. "
      ),
      notice: "GEMINI_API_KEY is not configured. Add it to app/.env to enable AI-generated replies.",
    };
  }

  const catalog = safeListings(listings);
  const prompt = `You are Bechedaw Assistant, the official shopping assistant for Bechedaw.com, a community buy & sell marketplace.

STRICT RULES:
- Only recommend products from the REAL_LISTINGS catalog below. Never invent products, prices, conditions, locations, sellers, or availability.
- Quote titles, prices, conditions, and locations exactly as shown in the catalog.
- If no listing matches, state that clearly and suggest relevant categories from CATEGORIES.
- Be concise, friendly, and practical. Do not claim to process payments or place orders.
- FAQs: buyers pay through Stripe Checkout with server-verified pricing; sellers need admin approval before listing; reviews are allowed only after a paid order is delivered; each order has one review.
- Currency code for prices: ${env.stripeCurrency.toUpperCase()}.

CATEGORIES: ${JSON.stringify(categories.map((c) => c.name))}

REAL_LISTINGS (approved and available only):
${JSON.stringify(catalog, null, 2)}

USER MESSAGE: ${sanitizeText(message, 600)}
`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: env.geminiModel,
      contents: prompt,
      config: { temperature: 0.3, maxOutputTokens: 700, httpOptions: { timeout: 12000 } },
    });
    const text = String(response.text || "").trim();
    if (!text) throw new Error("Empty Gemini response");
    return { aiAvailable: true, reply: text, notice: null };
  } catch (error) {
    console.error("Gemini API error:", error?.message || error);
    return {
      aiAvailable: false,
      reply: buildFallbackReply(
        message,
        listings,
        categories,
        "The AI service is temporarily unavailable, so here are real matching listings from Bechedaw.com. "
      ),
      notice: "AI assistant is temporarily unavailable; showing database-backed recommendations.",
    };
  }
}

export async function chat(message) {
  const clean = sanitizeText(message, 600);
  if (clean.length < 2) {
    return { reply: "Tell me what you are looking for, for example: 'I need a used iPhone under 30000 in Dhaka'.", listings: [], suggestedCategories: [] };
  }

  const categories = await listCategories({ activeOnly: "true" });
  const params = extractSearchParams(clean, categories);

  // Progressively relax filters when no exact match exists, keeping results database-grounded
  let effectiveParams = params;
  let { listings } = await queryListings(params, "public");
  if (!listings.length) {
    const relaxed = { ...params };
    delete relaxed.condition;
    effectiveParams = relaxed;
    ({ listings } = await queryListings(relaxed, "public"));
  }
  if (!listings.length) {
    const relaxed = { ...effectiveParams };
    delete relaxed.q;
    effectiveParams = relaxed;
    ({ listings } = await queryListings(relaxed, "public"));
  }

  // Also surface useful categories even when a filter was applied
  const suggestedCategories = categories.slice(0, 6);
  const ai = await askGemini(clean, listings, suggestedCategories);

  return {
    reply: ai.reply,
    listings: safeListings(listings),
    suggestedCategories: suggestedCategories.map((c) => ({ id: String(c._id), name: c.name, image: c.image || "" })),
    aiAvailable: ai.aiAvailable,
    notice: ai.notice,
    appliedFilters: effectiveParams,
  };
}
