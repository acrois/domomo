/**
 * Workload identity: exchange the projected ServiceAccount JWT for an
 * audience-restricted access token at Keycloak (token-exchange).
 * Used for OpenBao and any other credentialed backend — never long-lived keys.
 */
export type ExchangeRequest = {
  tokenUrl: string;
  subjectToken: string;
  audience: string;
  clientId: string;
  clientSecret?: string;
  requestedTokenType?: string;
};

export async function readProjectedToken(path?: string): Promise<string | null> {
  const p = path ??
    Deno.env.get("OIDC_TOKEN_FILE") ??
    "/var/run/secrets/oidc/token";
  try {
    return (await Deno.readTextFile(p)).trim();
  } catch {
    return null;
  }
}

export async function exchangeToken(req: ExchangeRequest): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    subject_token: req.subjectToken,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    requested_token_type: req.requestedTokenType ??
      "urn:ietf:params:oauth:token-type:access_token",
    audience: req.audience,
    client_id: req.clientId,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (req.clientSecret) {
    headers.Authorization = `Basic ${btoa(`${req.clientId}:${req.clientSecret}`)}`;
  }
  const res = await fetch(req.tokenUrl, { method: "POST", headers, body });
  if (!res.ok) {
    throw new Error(`token exchange failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json() as { access_token: string };
  return json.access_token;
}

export function tokenUrlFromIssuer(issuer: string): string {
  return `${issuer.replace(/\/$/, "")}/protocol/openid-connect/token`;
}
