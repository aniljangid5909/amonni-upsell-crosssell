import type { Session } from "@shopify/shopify-api";
import { apiVersion } from "./shopify.server";

// @shopify/shopify-app-remix v4 removed `admin.rest`, so the price rule calls go
// straight to the REST Admin API with the session's access token. They stay on
// REST (not GraphQL discountCodeBasicCreate) because the GraphQL discount
// mutations need the write_discounts scope, and this app is granted
// write_price_rules. Moving to GraphQL means adding that scope and having every
// merchant approve it.
async function restRequest(
  session: Session,
  method: "POST" | "DELETE",
  path: string,
  body?: unknown
): Promise<any> {
  if (!session.accessToken) throw new Error("Session has no access token");
  const res = await fetch(
    `https://${session.shop}/admin/api/${apiVersion}/${path}.json`,
    {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Shopify-Access-Token": session.accessToken,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }
  );
  if (!res.ok) {
    throw new Error(`${method} ${path} failed: ${res.status} ${await res.text()}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function createFunnelDiscount(
  session: Session,
  funnelId: string,
  offerProductId: string,
  discountType: string,
  discountValue: number
): Promise<{ code: string; ruleId: string }> {
  if (discountType === "none" || discountValue <= 0) return { code: "", ruleId: "" };

  try {
    const valueType = discountType === "percent" ? "percentage" : "fixed_amount";
    const code = `AMONI-${funnelId.slice(-8).toUpperCase()}`;

    const ruleBody = await restRequest(session, "POST", "price_rules", {
      price_rule: {
        title: code,
        target_type: "line_item",
        target_selection: "entitled",
        allocation_method: "each",
        value_type: valueType,
        value: `-${discountValue}`,
        customer_selection: "all",
        entitled_product_ids: [parseInt(offerProductId, 10)],
        starts_at: new Date().toISOString(),
      },
    });

    const ruleId = String(ruleBody?.price_rule?.id ?? "");
    if (!ruleId) return { code: "", ruleId: "" };

    await restRequest(session, "POST", `price_rules/${ruleId}/discount_codes`, {
      discount_code: { code },
    });

    return { code, ruleId };
  } catch (e) {
    console.error("createFunnelDiscount failed:", e);
    return { code: "", ruleId: "" };
  }
}

export async function deleteFunnelDiscount(
  session: Session,
  ruleId: string
): Promise<void> {
  if (!ruleId) return;
  try {
    await restRequest(session, "DELETE", `price_rules/${ruleId}`);
  } catch {}
}
