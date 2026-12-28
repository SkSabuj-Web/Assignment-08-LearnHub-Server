import Stripe from "stripe";
import { env } from "./env.js";

export const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

export function requireStripe() {
  if (!stripe) {
    const error = new Error("Payment service is not configured. Set STRIPE_SECRET_KEY on the backend.");
    error.status = 503;
    error.code = "STRIPE_NOT_CONFIGURED";
    throw error;
  }
  return stripe;
}
