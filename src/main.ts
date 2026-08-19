import { createApp, type AppEnv } from "./app.ts";
import { loadCatalog } from "./tenant.ts";
import { readProjectedToken, exchangeToken, tokenUrlFromIssuer } from "./exchange.ts";

async function loadClientSecrets(): Promise<Record<string, string>> {
  const path = Deno.env.get("OIDC_SECRETS_FILE");
  if (path) {
    try {
      return JSON.parse(await Deno.readTextFile(path)) as Record<string, string>;
    } catch (err) {
      console.error("failed to read OIDC_SECRETS_FILE", err);
    }
  }
  const single = Deno.env.get("OIDC_CLIENT_SECRET");
  return single ? { default: single } : {};
}

async function maybeExchange() {
  const audience = Deno.env.get("TOKEN_EXCHANGE_AUDIENCE");
  if (!audience) return;
  const issuer = Deno.env.get("DEFAULT_OIDC_ISSUER") ?? "https://keycloak.acrois.dev/realms/domomo";
  const subject = await readProjectedToken();
  if (!subject) {
    console.warn("token exchange requested but no projected SA token found");
    return;
  }
  const token = await exchangeToken({
    tokenUrl: tokenUrlFromIssuer(issuer),
    subjectToken: subject,
    audience,
    clientId: Deno.env.get("WORKLOAD_CLIENT_ID") ?? "domomo-workload",
    clientSecret: Deno.env.get("WORKLOAD_CLIENT_SECRET"),
  });
  Deno.env.set("EXCHANGED_TOKEN", token);
}

const catalogPath = Deno.env.get("TENANT_CATALOG") ?? `${Deno.cwd()}/config/tenants.json`;
const env: AppEnv = {
  catalog: await loadCatalog(catalogPath),
  dataDir: Deno.env.get("DOMOMO_DATA") ?? `${Deno.cwd()}/data`,
  clientSecrets: await loadClientSecrets(),
};

await maybeExchange();

const app = createApp(env);
const port = Number(Deno.env.get("PORT") ?? "3000");
const hostname = Deno.env.get("HOST") ?? "0.0.0.0";

Deno.serve({ port, hostname }, app.fetch);
