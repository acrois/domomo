# The browser is the editor

Domomo started as a stubborn idea: a website should not need a second website to change it. If a device can render a page, it can edit that page. The first implementation proved the loop. This rewrite keeps the loop and throws away the parts that fought it.

## Motivation

Content tools usually split the world in two. There is the *page* (what readers see) and the *admin* (forms, blocks, a canvas that almost looks like the page). That split is where caching gets hard, where “what you see” stops being “what you get,” and where a phone becomes a second-class editor.

The original brief was smaller and more honest: use the mouse and a handful of keyboard shortcuts to *edit* instead of merely *interact*. Double-tap Control and the document is designable. Hover outlines a node. Drag it. Change a heading with Control-Shift. The browser already knows how to do this — `document.designMode`, `contentEditable`, `MutationObserver`, CSS `resize`. We just stopped being embarrassed about using them.

The future we want is universal: any kiosk, laptop, or phone that can show HTML is an editor when you are allowed to write. No plugin. No native app. Auth happens only when you actually mutate something, not when you read.

## What the first demo actually did

The first service stored a Hypertext AST (HAST) in Postgres. HTML went in with `PUT`. The server parsed it with rehype, exploded the tree into `node` / `node_attachment` rows (elements, text, attributes, doctype), and reconstructed HTML on `GET`. Every node had an identity. The client opened an EventSource on the same URL, received an `init` tree, then `diff` events. Local edits were captured with a `MutationObserver`, turned into insert/update/delete operations, and posted to `/!`.

That architecture is still the product:

```
browser  --GET HTML / SSE diffs / POST ops-->  app
app      --tree rows per tenant-------------->  sqlite (free) 
Host header picks the tenant. One Service answers every domain.
```

What did not survive: Bun as the runtime, Cloudflare Zero Trust as the only gate, a shared Postgres for every hostname, and Docker Compose as the development story.

## Key learnings from the initial implementation

**The DOM-as-graph model is right.** Identity on every node is what makes a diff a patch instead of a rewrite. Undo, replication, and “the cache is this node” all fall out of that choice. Do not go back to storing blobs of HTML.

**Isomorphic TypeScript is a superpower, until the runtime is a trap.** Sharing `diffTrees` between server and `edit.js` meant one bug, one fix. Bun made that easy and then made everything else harder: a git dependency whose `postinstall` nested `bun install` never materialized; a default 10s `idleTimeout` that killed the process when the live-update stream went quiet; a Docker base image (`oven/bun`) that could not be pulled in a restricted network. Deno keeps the language and drops the special-case runtime. It is a single binary, Web-standard `Request`/`Response`, and `node:sqlite` is enough for a tenant file.

**Polling SSE is not streaming.** The demo re-fetched the tree every ten seconds and diffed. Postgres `LISTEN` was a comment. For a scale-1 SQLite tenant, an in-process `EventTarget` is honest. Cross-replica fan-out can wait until a paying tenant outgrows a single writer.

**Editor chrome leaks into the document.** Class names like `selected` and `dropper`, `draggable`, `contentEditable`, and `data-cmd` are not content. The observer has to ignore them or you persist the editor. That filter is a functional requirement, not a style nit.

**Auth in the wrong place feels like lock-in.** Validating Cloudflare Access JWTs meant every write assumed one vendor’s cookie. Readers should never be bounced. Writers redirect to the tenant’s OIDC issuer (Keycloak at `keycloak.acrois.dev`) only for `PUT`/`POST` and the “yet?” path that creates a missing page. Per-tenant client ids live in OpenBao and land in the pod through External Secrets. Workload credentials are OIDC token exchange from a projected ServiceAccount JWT — no long-lived keys in the image.

**Shared databases lie about isolation.** A `domains` table in one Postgres is a software promise. A file per tenant (`data/<tenant>.sqlite`) is a physical one. Unknown hostnames still get an answer: the Service is a default backend; a new host is a new free tenant with the default issuer. Paying customers can move later. Free tenants stay at one replica on the slow pool so they cannot crowd the paid ones, and they scale to zero when idle.

**Nested Docker is not a development environment.** Compose needed Hub blobs and overlay-in-overlay. Deno plus a SQLite file in `$DOMOMO_DATA` is the whole local stack.

## Future state

Kubernetes is boring on purpose. One Deployment, one Service, one Ingress. We do not mint certs or DNS; we emit Ingress rules and let the cluster’s existing controllers do that work. External Secrets Operator talks to OpenBao. KEDA `minReplicaCount: 0` (with the HTTP add-on in front when you have it) is how idle free tenants cost nothing. The free overlay pins `maxReplicaCount: 1` and a `slow` node selector. A PVC keeps the sqlite files across scale-to-zero.

The missing editor feelings from the first brief are now shortcuts, not a toolbar:

- `c` in design mode samples the color under the cursor, changes the cursor into a swatch, and outlines every element with that computed color or background.
- `Enter` or `Shift+c` opens a tiny popover: hex field, native color wheel, eyedropper where `EyeDropper` exists.
- `r` then arrow keys resize the selected element’s box (Shift for 1px). Mouse `resize: both` still works.

A missing page is not an empty 404. It says **this page does not exist**, and a **yet?** control creates it — after OIDC if you are not already signed in for that tenant.

What we are still willing to not build: a CMS UI, CRDTs before two editors actually collide, a second database product before sqlite files hurt, plugins, and anything that cannot run in a browser.

The revolution is not a new format. It is refusing to maintain a shadow of the document somewhere else. The page is the source. The graph is how it moves. The browser is the editor. The cluster is just where the files sit until someone types.
