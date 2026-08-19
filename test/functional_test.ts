import { assert, assertEquals, assertStringIncludes } from "./assert.ts";
import { createApp, type AppEnv } from "../src/app.ts";
import { closeTenantDb } from "../src/db.ts";
import { treeText } from "../src/ast.ts";
import { htmlToAST, astToHTML } from "../src/html.ts";
import { rowsToTrees, treeToRows } from "../src/ast.ts";

async function tmpDir(): Promise<string> {
  return await Deno.makeTempDir({ prefix: "domomo-test-" });
}

function testEnv(dataDir: string): AppEnv {
  return {
    catalog: {
      defaultOidc: { issuer: "https://keycloak.acrois.dev/realms/domomo", clientId: "domomo", disabled: true },
      tenants: [{
        id: "t1",
        plan: "free",
        domains: ["a.test"],
        oidc: { issuer: "https://keycloak.acrois.dev/realms/domomo", clientId: "a", disabled: true },
      }, {
        id: "t2",
        plan: "free",
        domains: ["b.test"],
        oidc: { issuer: "https://keycloak.acrois.dev/realms/domomo", clientId: "b", disabled: true },
      }],
    },
    dataDir,
    clientSecrets: {},
  };
}

function appFetch(env: AppEnv, req: Request): Promise<Response> {
  return Promise.resolve(createApp(env).fetch(req));
}

Deno.test("PUT HTML then GET reconstructs document content", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  const html =
    `<!doctype html><html><head><title>Cloud Agent E2E</title></head><body><h1>Hello from the domomo dev environment</h1><p>Stored as an AST and reconstructed on read.</p></body></html>`;
  const put = await appFetch(
    env,
    new Request("http://a.test/e2e", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "a.test" },
      body: html,
    }),
  );
  assertEquals(put.status, 200);
  const get = await appFetch(env, new Request("http://a.test/e2e", { headers: { host: "a.test" } }));
  assertEquals(get.status, 200);
  const body = await get.text();
  assertStringIncludes(body, "Cloud Agent E2E");
  assertStringIncludes(body, "Hello from the domomo dev environment");
  assertStringIncludes(body, "Stored as an AST and reconstructed on read.");
  closeTenantDb("t1");
});

Deno.test("second PUT replaces the document", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  await appFetch(
    env,
    new Request("http://a.test/page", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "a.test" },
      body: `<!doctype html><html><head><title>Old</title></head><body><p>old text</p></body></html>`,
    }),
  );
  await appFetch(
    env,
    new Request("http://a.test/page", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "a.test" },
      body: `<!doctype html><html><head><title>New</title></head><body><p>new text</p></body></html>`,
    }),
  );
  const get = await appFetch(env, new Request("http://a.test/page", { headers: { host: "a.test" } }));
  const body = await get.text();
  assertStringIncludes(body, "New");
  assertStringIncludes(body, "new text");
  assert(!body.includes("old text"));
  closeTenantDb("t1");
});

Deno.test("unknown path GET is 404 with yet? affordance", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  const get = await appFetch(env, new Request("http://a.test/missing", { headers: { host: "a.test" } }));
  assertEquals(get.status, 404);
  const body = await get.text();
  assertStringIncludes(body, "This page does not exist");
  assertStringIncludes(body, "yet?");
  assertStringIncludes(body, "/-/yet?");
  closeTenantDb("t1");
});

Deno.test("tenants cannot read each other's documents", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  await appFetch(
    env,
    new Request("http://a.test/secret", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "a.test" },
      body: `<!doctype html><html><body><p>only-on-a</p></body></html>`,
    }),
  );
  const fromB = await appFetch(env, new Request("http://b.test/secret", { headers: { host: "b.test" } }));
  assertEquals(fromB.status, 404);
  const fromA = await appFetch(env, new Request("http://a.test/secret", { headers: { host: "a.test" } }));
  assertEquals(fromA.status, 200);
  assertStringIncludes(await fromA.text(), "only-on-a");
  closeTenantDb("t1");
  closeTenantDb("t2");
});

Deno.test("unknown host still served as its own free tenant", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  await appFetch(
    env,
    new Request("http://brand-new.example/hello", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "brand-new.example" },
      body: `<!doctype html><html><body><p>isolated</p></body></html>`,
    }),
  );
  const get = await appFetch(
    env,
    new Request("http://brand-new.example/hello", { headers: { host: "brand-new.example" } }),
  );
  assertEquals(get.status, 200);
  assertStringIncludes(await get.text(), "isolated");
  const other = await appFetch(env, new Request("http://a.test/hello", { headers: { host: "a.test" } }));
  assertEquals(other.status, 404);
  closeTenantDb("brand-new.example");
  closeTenantDb("t1");
});

Deno.test("yet? creates a page then GET succeeds", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  const yet = await appFetch(
    env,
    new Request("http://a.test/-/yet?next=/fresh", { headers: { host: "a.test" }, redirect: "manual" }),
  );
  assertEquals(yet.status, 302);
  assertEquals(yet.headers.get("location"), "/fresh");
  const get = await appFetch(env, new Request("http://a.test/fresh", { headers: { host: "a.test" } }));
  assertEquals(get.status, 200);
  assertStringIncludes(await get.text(), "fresh");
  closeTenantDb("t1");
});

Deno.test("GET does not redirect to OIDC; PUT does when auth is on", async () => {
  const dir = await tmpDir();
  Deno.env.delete("DOMOMO_AUTH");
  const env: AppEnv = {
    catalog: {
      defaultOidc: { issuer: "https://keycloak.acrois.dev/realms/domomo", clientId: "domomo" },
      tenants: [{
        id: "authd",
        plan: "free",
        domains: ["auth.test"],
        oidc: { issuer: "https://keycloak.acrois.dev/realms/domomo", clientId: "x" },
      }],
    },
    dataDir: dir,
    clientSecrets: {},
  };
  const get = await appFetch(env, new Request("http://auth.test/nope", { headers: { host: "auth.test" } }));
  assertEquals(get.status, 404);
  const put = await appFetch(
    env,
    new Request("http://auth.test/nope", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "auth.test" },
      body: "<html></html>",
      redirect: "manual",
    }),
  );
  assertEquals(put.status, 302);
  assertStringIncludes(put.headers.get("location") ?? "", "/-/oidc/start");
  closeTenantDb("authd");
});

Deno.test("POST /! updates text visible on subsequent GET", async () => {
  const dir = await tmpDir();
  Deno.env.set("DOMOMO_DATA", dir);
  const env = testEnv(dir);
  await appFetch(
    env,
    new Request("http://a.test/note", {
      method: "PUT",
      headers: { "content-type": "text/html", host: "a.test" },
      body: `<!doctype html><html><body><p>before</p></body></html>`,
    }),
  );
  const raw = await appFetch(
    env,
    new Request("http://a.test/note?raw", { headers: { host: "a.test" } }),
  );
  const tree = await raw.json() as { type: string; children?: unknown[] };
  const text = (function find(n: Record<string, unknown>): Record<string, unknown> | null {
    if (n.type === "text" && n.value === "before") return n;
    for (const c of (n.children as Record<string, unknown>[] | undefined) ?? []) {
      const f = find(c);
      if (f) return f;
    }
    return null;
  })(tree as Record<string, unknown>);
  if (!text?.data) throw new Error("missing text node");
  const id = (text.data as { id: string }).id;
  const post = await appFetch(
    env,
    new Request("http://a.test/!", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "a.test",
        referer: "http://a.test/note",
      },
      body: JSON.stringify([{ type: "update", id, node: { type: "text", value: "after" } }]),
    }),
  );
  assertEquals(post.status, 200);
  const get = await appFetch(env, new Request("http://a.test/note", { headers: { host: "a.test" } }));
  const body = await get.text();
  assertStringIncludes(body, "after");
  assert(!body.includes("before"));
  closeTenantDb("t1");
});

Deno.test("html AST rows round-trip preserves semantic text", async () => {
  const html =
    `<!doctype html><html><head><title>Round</title></head><body><h1>Header</h1><p>Hello <a href="https://example.com">link</a></p></body></html>`;
  const ast = await htmlToAST(html);
  const packed = treeToRows(ast, "/round");
  const trees = rowsToTrees(packed);
  const out = astToHTML(trees[0]!);
  assertStringIncludes(treeText(trees[0]!), "Header");
  assertStringIncludes(treeText(trees[0]!), "Hello");
  assertStringIncludes(treeText(trees[0]!), "link");
  assertStringIncludes(out, "Round");
});

Deno.test("health endpoints", async () => {
  const env = testEnv(await tmpDir());
  const z = await appFetch(env, new Request("http://a.test/healthz"));
  const r = await appFetch(env, new Request("http://a.test/readyz"));
  assertEquals(z.status, 200);
  assertEquals(await z.text(), "ok");
  assertEquals(r.status, 200);
});
