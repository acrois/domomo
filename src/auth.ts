import * as jose from "jose";
import type { OidcConfig } from "./tenant.ts";

export type Session = {
  sub: string;
  email?: string;
  tenantId: string;
};

const SESSION_COOKIE = "domomo_session";
const encoder = new TextEncoder();

function secretKey(): Uint8Array {
  const raw = Deno.env.get("SESSION_SECRET") ?? "dev-only-not-secret";
  return encoder.encode(raw.padEnd(32, "0").slice(0, 32));
}

export function sessionCookieName() {
  return SESSION_COOKIE;
}

export async function signSession(session: Session): Promise<string> {
  return await new jose.SignJWT(session)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secretKey());
}

export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jose.jwtVerify(token, secretKey());
    if (typeof payload.sub !== "string" || typeof payload.tenantId !== "string") {
      return null;
    }
    return {
      sub: payload.sub,
      email: typeof payload.email === "string" ? payload.email : undefined,
      tenantId: payload.tenantId,
    };
  } catch {
    return null;
  }
}

export type OidcDiscovery = {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
};

const discoveryCache = new Map<string, OidcDiscovery>();

export async function discover(issuer: string): Promise<OidcDiscovery> {
  const cached = discoveryCache.get(issuer);
  if (cached) return cached;
  const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`OIDC discovery failed for ${issuer}: ${res.status}`);
  const json = await res.json() as OidcDiscovery;
  discoveryCache.set(issuer, json);
  return json;
}

export function authorizationUrl(
  discovery: OidcDiscovery,
  oidc: OidcConfig,
  redirectUri: string,
  state: string,
  codeChallenge: string,
): string {
  const u = new URL(discovery.authorization_endpoint);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", oidc.clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", codeChallenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

export async function exchangeCode(
  discovery: OidcDiscovery,
  oidc: OidcConfig,
  redirectUri: string,
  code: string,
  codeVerifier: string,
): Promise<{ sub: string; email?: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: oidc.clientId,
    code_verifier: codeVerifier,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (oidc.clientSecret) {
    headers.Authorization = `Basic ${btoa(`${oidc.clientId}:${oidc.clientSecret}`)}`;
  }
  const res = await fetch(discovery.token_endpoint, { method: "POST", headers, body });
  if (!res.ok) throw new Error(`OIDC token failed: ${res.status} ${await res.text()}`);
  const json = await res.json() as { id_token?: string; access_token: string };
  const jwt = json.id_token ?? json.access_token;
  const JWKS = jose.createRemoteJWKSet(new URL(discovery.jwks_uri));
  const { payload } = await jose.jwtVerify(jwt, JWKS, { issuer: oidc.issuer.replace(/\/$/, "") });
  return {
    sub: String(payload.sub),
    email: typeof payload.email === "string" ? payload.email : undefined,
  };
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { verifier, challenge: verifier }; // challenge filled async
}

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = btoa(String.fromCharCode(...verifierBytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { verifier, challenge };
}

export function authDisabled(oidc: OidcConfig): boolean {
  return oidc.disabled === true || Deno.env.get("DOMOMO_AUTH") === "off";
}
