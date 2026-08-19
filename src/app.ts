import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  applyOps,
  fetchTree,
  openTenantDb,
  putTree,
  subscribe,
  type TenantDb,
} from "./db.ts";
import { astToHTML, htmlToAST } from "./html.ts";
import { diffTrees, type HastNode, type Operation } from "./ast.ts";
import { resolveTenant, type Catalog, type Tenant } from "./tenant.ts";
import {
  authDisabled,
  authorizationUrl,
  discover,
  exchangeCode,
  pkce,
  sessionCookieName,
  signSession,
  verifySession,
  type Session,
} from "./auth.ts";
import { blankDocument, notFoundPage } from "./notfound.ts";

export type AppEnv = {
  catalog: Catalog;
  dataDir: string;
  publicUrl?: string;
  clientSecrets: Record<string, string>;
};

type Variables = {
  tenant: Tenant;
  db: TenantDb;
  session: Session | null;
  path: string;
};

const STATIC_ROOT = `${Deno.cwd()}/static/_`;

function documentPath(url: URL): string {
  const p = url.pathname === "" ? "/" : url.pathname;
  return p.replace(/\/+$/, "") || "/";
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

async function fileResponse(path: string): Promise<Response | null> {
  try {
    const data = await Deno.readFile(path);
    const ext = path.split(".").pop();
    const types: Record<string, string> = {
      js: "text/javascript; charset=utf-8",
      css: "text/css; charset=utf-8",
      ico: "image/x-icon",
      html: "text/html; charset=utf-8",
    };
    return new Response(data, {
      headers: { "content-type": types[ext ?? ""] ?? "application/octet-stream" },
    });
  } catch {
    return null;
  }
}

function needsAuth(method: string, pathname: string): boolean {
  if (pathname.startsWith("/-/yet")) return true;
  if (pathname.startsWith("/-/edit")) return true;
  if (method === "PUT" || method === "POST" || method === "PATCH" || method === "DELETE") {
    return true;
  }
  return false;
}

export function createApp(env: AppEnv) {
  const app = new Hono<{ Variables: Variables }>();

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/readyz", (c) => c.text("ok"));

  app.use("*", async (c, next) => {
    const host = c.req.header("host") ?? "localhost";
    const tenant = resolveTenant(env.catalog, host);
    const oidcSecret = env.clientSecrets[tenant.id] ?? env.clientSecrets.default;
    if (oidcSecret) tenant.oidc.clientSecret = oidcSecret;
    c.set("tenant", tenant);
    c.set("db", openTenantDb(tenant.id, `${env.dataDir}/${tenant.id}.sqlite`));
    c.set("session", await verifySession(getCookie(c, sessionCookieName())));
    c.set("path", documentPath(new URL(c.req.url)));
    await next();
  });

  app.get("/m/*", async (c) => {
    const rel = c.req.path.replace(/^\/m\//, "");
    return await fileResponse(`${STATIC_ROOT}/m/${rel}`) ?? c.notFound();
  });
  app.get("/s/*", async (c) => {
    const rel = c.req.path.replace(/^\/s\//, "");
    return await fileResponse(`${STATIC_ROOT}/s/${rel}`) ?? c.notFound();
  });
  app.get("/w/*", async (c) => {
    const rel = c.req.path.replace(/^\/w\//, "");
    return await fileResponse(`${STATIC_ROOT}/w/${rel}`) ?? c.notFound();
  });
  app.get("/favicon.ico", async (c) => {
    return await fileResponse(`${STATIC_ROOT}/favicon.ico`) ?? c.body(null, 404);
  });

  app.get("/-/oidc/start", async (c) => {
    const tenant = c.get("tenant");
    if (authDisabled(tenant.oidc)) {
      const token = await signSession({ sub: "dev", tenantId: tenant.id, email: "dev@localhost" });
      setCookie(c, sessionCookieName(), token, { httpOnly: true, path: "/", sameSite: "Lax" });
      const next = c.req.query("next") ?? "/";
      return c.redirect(next);
    }
    const discovery = await discover(tenant.oidc.issuer);
    const { verifier, challenge } = await pkce();
    const state = crypto.randomUUID();
    const next = c.req.query("next") ?? "/";
    setCookie(c, "oidc_state", JSON.stringify({ state, verifier, next, tenantId: tenant.id }), {
      httpOnly: true,
      path: "/",
      sameSite: "Lax",
      maxAge: 600,
    });
    const redirectUri = `${originOf(c)}/-/oidc/callback`;
    return c.redirect(authorizationUrl(discovery, tenant.oidc, redirectUri, state, challenge));
  });

  app.get("/-/oidc/callback", async (c) => {
    const tenant = c.get("tenant");
    const raw = getCookie(c, "oidc_state");
    deleteCookie(c, "oidc_state", { path: "/" });
    if (!raw) return c.text("missing oauth state", 400);
    const st = JSON.parse(raw) as { state: string; verifier: string; next: string; tenantId: string };
    if (c.req.query("state") !== st.state) return c.text("state mismatch", 400);
    const code = c.req.query("code");
    if (!code) return c.text("missing code", 400);
    const discovery = await discover(tenant.oidc.issuer);
    const identity = await exchangeCode(
      discovery,
      tenant.oidc,
      `${originOf(c)}/-/oidc/callback`,
      code,
      st.verifier,
    );
    const token = await signSession({
      sub: identity.sub,
      email: identity.email,
      tenantId: tenant.id,
    });
    setCookie(c, sessionCookieName(), token, { httpOnly: true, path: "/", sameSite: "Lax" });
    return c.redirect(st.next || "/");
  });

  app.get("/-/yet", async (c) => {
    const tenant = c.get("tenant");
    const next = c.req.query("next") ?? "/";
    if (!authDisabled(tenant.oidc) && !c.get("session")) {
      return c.redirect(`/-/oidc/start?next=${encodeURIComponent(`/-/yet?next=${next}`)}`);
    }
    const db = c.get("db");
    const path = documentPath(new URL(next, originOf(c)));
    if (!fetchTree(db, path)) {
      const title = path === "/" ? "Home" : path.replace(/^\//, "");
      const ast = await htmlToAST(blankDocument(title));
      putTree(db, path, ast);
    }
    return c.redirect(path);
  });

  app.use("*", async (c, next) => {
    const tenant = c.get("tenant");
    if (!needsAuth(c.req.method, c.req.path)) {
      await next();
      return;
    }
    if (c.req.path.startsWith("/-/oidc/")) {
      await next();
      return;
    }
    if (authDisabled(tenant.oidc)) {
      await next();
      return;
    }
    if (c.get("session") && c.get("session")!.tenantId === tenant.id) {
      await next();
      return;
    }
    const nextUrl = c.req.path + (c.req.url.includes("?") ? `?${new URL(c.req.url).searchParams}` : "");
    return c.redirect(`/-/oidc/start?next=${encodeURIComponent(nextUrl)}`);
  });

  app.post("/!", async (c) => {
    const ops = await c.req.json() as Operation[];
    const referer = c.req.header("referer");
    const path = referer ? documentPath(new URL(referer)) : "/";
    applyOps(c.get("db"), path, ops);
    return c.text("ok");
  });

  app.put("*", async (c) => {
    const contentType = c.req.header("content-type") ?? "";
    let tree: HastNode;
    if (contentType.includes("text/html")) {
      tree = await htmlToAST(await c.req.text());
    } else {
      tree = await c.req.json() as HastNode;
    }
    putTree(c.get("db"), c.get("path"), tree);
    return c.body(null, 200);
  });

  app.get("*", async (c) => {
    const path = c.get("path");
    const db = c.get("db");
    const accept = c.req.header("accept") ?? "";
    const tree = fetchTree(db, path);

    if (accept.includes("text/event-stream")) {
      return sse(db.tenantId, path, () => fetchTree(db, path));
    }

    if (!tree) {
      return htmlResponse(notFoundPage(path, path), 404);
    }

    if (c.req.query("raw") !== undefined) {
      return c.json(tree);
    }
    return htmlResponse(astToHTML(tree));
  });

  return app;
}

function originOf(c: { req: { url: string; header: (n: string) => string | undefined } }): string {
  const u = new URL(c.req.url);
  const xfProto = c.req.header("x-forwarded-proto");
  const xfHost = c.req.header("x-forwarded-host") ?? c.req.header("host");
  if (xfHost) {
    return `${xfProto ?? u.protocol.replace(":", "")}://${xfHost}`;
  }
  return u.origin;
}

function sse(tenantId: string, path: string, load: () => HastNode | null): Response {
  let initial = load();
  const encoder = new TextEncoder();
  let unsub: () => void = () => {};
  let keepalive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      if (initial) send("init", initial);
      unsub = subscribe(tenantId, path, () => {
        const next = load();
        if (!initial || !next) return;
        const d = diffTrees(initial, next);
        if (d.length > 0) {
          send("diff", d);
          initial = next;
        }
      });
      keepalive = setInterval(() => {
        controller.enqueue(encoder.encode(`: keepalive\n\n`));
      }, 15000);
    },
    cancel() {
      unsub();
      if (keepalive) clearInterval(keepalive);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}
