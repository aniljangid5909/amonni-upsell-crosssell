import { Session } from "@shopify/shopify-api";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import type { PrismaClient } from "@prisma/client";

const OFFLINE_ACCESS_TOKEN_TYPE = "urn:shopify:params:oauth:token-type:offline-access-token";

// Turning on future.expiringOfflineAccessTokens only affects tokens obtained
// from now on. A stored offline session from before has no `expires`, so the
// library treats it as valid forever and never replaces it. This storage
// exchanges such a token for an expiring one the first time it is loaded
// (https://shopify.dev/docs/apps/build/authentication-authorization/migrate-to-expiring-offline-access-tokens).
//
// The exchange permanently invalidates the old token, so two requests for the
// same shop must not both use it. Within one instance the migration is shared
// through `inFlight`; across instances the loser gets invalid_subject_token and
// reloads the winner's session from the database.
export class MigratingPrismaSessionStorage extends PrismaSessionStorage<PrismaClient> {
  private inFlight = new Map<string, Promise<Session | undefined>>();

  constructor(
    prisma: PrismaClient,
    private readonly apiKey: string,
    private readonly apiSecretKey: string,
  ) {
    super(prisma);
  }

  async loadSession(id: string): Promise<Session | undefined> {
    const session = await super.loadSession(id);
    if (!session || !needsMigration(session)) return session;

    let pending = this.inFlight.get(session.shop);
    if (!pending) {
      pending = this.migrate(id, session).finally(() => this.inFlight.delete(session.shop));
      this.inFlight.set(session.shop, pending);
    }
    return pending;
  }

  private async migrate(id: string, old: Session): Promise<Session | undefined> {
    const res = await fetch(`https://${old.shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: this.apiKey,
        client_secret: this.apiSecretKey,
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        subject_token: old.accessToken,
        subject_token_type: OFFLINE_ACCESS_TOKEN_TYPE,
        requested_token_type: OFFLINE_ACCESS_TOKEN_TYPE,
        expiring: "1",
      }),
    }).catch((e: unknown) => {
      console.error(`Offline token migration request failed for ${old.shop}:`, e);
      return undefined;
    });

    // Network error or Shopify unavailable: the old token was not consumed, so
    // keep using it and try again on the next load.
    if (!res) return old;

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 400 && body.includes("invalid_subject_token")) {
        // Another instance probably migrated this shop first (or the app was
        // uninstalled). Use whatever is stored now; wait once if the winner has
        // not saved its session yet.
        for (const delay of [0, 1000]) {
          if (delay) await new Promise((r) => setTimeout(r, delay));
          const current = await super.loadSession(id);
          if (!current || !needsMigration(current)) return current;
        }
        console.error(`Offline token for ${old.shop} was rejected and no migrated session was stored`);
        return old;
      }
      console.error(`Offline token migration failed for ${old.shop}: ${res.status} ${body}`);
      return old;
    }

    const data = (await res.json()) as {
      access_token: string;
      scope: string;
      expires_in: number;
      refresh_token: string;
      refresh_token_expires_in: number;
    };
    const now = Date.now();
    const migrated = new Session({
      id: old.id,
      shop: old.shop,
      state: old.state ?? "",
      isOnline: false,
      accessToken: data.access_token,
      scope: data.scope,
      expires: new Date(now + data.expires_in * 1000),
      refreshToken: data.refresh_token,
      refreshTokenExpires: new Date(now + data.refresh_token_expires_in * 1000),
    });
    await this.storeSession(migrated);
    console.info(`Migrated ${old.shop} to an expiring offline access token`);
    return migrated;
  }
}

function needsMigration(session: Session): boolean {
  return !session.isOnline && Boolean(session.accessToken) && !session.expires && !session.refreshToken;
}
