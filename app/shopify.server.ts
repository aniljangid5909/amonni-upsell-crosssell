import "@shopify/shopify-app-remix/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-remix/server";
import type { BillingConfig } from "@shopify/shopify-api";

// Line-item format required by @shopify/shopify-api 12+. The app creates
// subscriptions itself (appSubscriptionCreate in app.billing / api.billing);
// this config is only registered with shopifyApp().
export const BILLING_PLANS: BillingConfig = {
  "Amoni Upsell Growth (Monthly)": {
    trialDays: 7,
    lineItems: [
      { amount: 19.99, currencyCode: "USD", interval: BillingInterval.Every30Days },
    ],
  },
  "Amoni Upsell Growth (Yearly)": {
    trialDays: 7,
    lineItems: [
      { amount: 191.88, currencyCode: "USD", interval: BillingInterval.Annual },
    ],
  },
  "Amoni Upsell Pro (Monthly)": {
    trialDays: 7,
    lineItems: [
      { amount: 49.99, currencyCode: "USD", interval: BillingInterval.Every30Days },
    ],
  },
  "Amoni Upsell Pro (Yearly)": {
    trialDays: 7,
    lineItems: [
      { amount: 479.88, currencyCode: "USD", interval: BillingInterval.Annual },
    ],
  },
};
import { MigratingPrismaSessionStorage } from "./session-storage.server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
export { prisma };

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY!,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.January25,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new MigratingPrismaSessionStorage(
    prisma,
    process.env.SHOPIFY_API_KEY!,
    process.env.SHOPIFY_API_SECRET || "",
  ),
  distribution: AppDistribution.AppStore,
  billing: BILLING_PLANS,
  future: {
    unstable_newEmbeddedAuthStrategy: true,
    expiringOfflineAccessTokens: true,
  },
});

export default shopify;
export const apiVersion = ApiVersion.January25;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
