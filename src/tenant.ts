export type Plan = "free" | "paid";

export type OidcConfig = {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  disabled?: boolean;
};

export type Tenant = {
  id: string;
  plan: Plan;
  domains: string[];
  oidc: OidcConfig;
};

export type Catalog = {
  defaultOidc: OidcConfig;
  tenants: Tenant[];
};

const DEFAULT_ISSUER = "https://keycloak.acrois.dev/realms/domomo";

export const defaultCatalog = (): Catalog => ({
  defaultOidc: {
    issuer: Deno.env.get("DEFAULT_OIDC_ISSUER") ?? DEFAULT_ISSUER,
    clientId: Deno.env.get("DEFAULT_OIDC_CLIENT_ID") ?? "domomo",
  },
  tenants: [],
});

export async function loadCatalog(path: string): Promise<Catalog> {
  try {
    const text = await Deno.readTextFile(path);
    const parsed = JSON.parse(text) as Catalog;
    return {
      defaultOidc: parsed.defaultOidc ?? defaultCatalog().defaultOidc,
      tenants: parsed.tenants ?? [],
    };
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return defaultCatalog();
    throw err;
  }
}

function hostnameOf(host: string): string {
  return host.split(":")[0]!.toLowerCase();
}

function tenantIdForHost(host: string): string {
  return host.replace(/[^a-z0-9._-]/gi, "_");
}

/** Resolve a tenant by Host. Unknown hosts become isolated free tenants. */
export function resolveTenant(catalog: Catalog, hostHeader: string): Tenant {
  const host = hostnameOf(hostHeader);
  const known = catalog.tenants.find((t) => t.domains.map((d) => d.toLowerCase()).includes(host));
  if (known) return known;
  return {
    id: tenantIdForHost(host),
    plan: "free",
    domains: [host],
    oidc: { ...catalog.defaultOidc },
  };
}
