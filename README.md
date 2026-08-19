# domomo

Hypermedia CMS: the document is the AST, the browser is the editor.

Any device that can render a page can edit it. Read is public. Write redirects to that tenant’s OIDC issuer (Keycloak) only when you mutate. Each hostname is an isolated SQLite file. One Service answers every domain.

[Architecture, motivation, and learnings](docs/the-browser-is-the-editor.md)

## Run

Requires [Deno](https://deno.com) 2.x.

```bash
export DOMOMO_AUTH=off   # local: skip OIDC
deno task dev            # http://localhost:3000
```

PUT a page, then GET it back:

```bash
curl -X PUT -H 'Content-Type: text/html' -H 'Host: localhost' \
  --data-binary @static/localhost/index.html \
  http://127.0.0.1:3000/
curl -H 'Host: localhost' http://127.0.0.1:3000/
```

Unknown paths return **this page does not exist** with a **yet?** control that creates the page (after login when auth is on).

```bash
deno task test
```

## Edit

On a page, double-tap Control for design mode. Then:

| Shortcut | Action |
| --- | --- |
| `c` | Color target: cursor becomes a swatch; matching elements outline |
| `Enter` or `Shift+c` | Hex field, color wheel, or eyedropper; apply to matches |
| `r` then arrows | Resize selected box (Shift = 1px) |
| Esc | Leave color/resize mode |
| Ctrl+Shift +/- | Cycle heading level |
| Drag | Move nodes (edges: above / below / left / right) |

## Tenants

[`config/tenants.json`](config/tenants.json) lists known domains and per-tenant OIDC. Unknown `Host` values still work: each becomes its own free tenant with `defaultOidc`. Data is `data/<tenantId>.sqlite`.

Workload credentials use OIDC token exchange from a projected ServiceAccount JWT (`TOKEN_EXCHANGE_AUDIENCE`, `OIDC_TOKEN_FILE`). Client secrets come from OpenBao via External Secrets (`OIDC_SECRETS_FILE`).

## Kubernetes

Ingress only — certs and DNS are cluster business. Overlays:

```bash
kubectl apply -k k8s/overlays/free   # slow pool, scale 0–1, sqlite PVC
kubectl apply -k k8s/overlays/paid   # same sqlite writer, more memory
```

Free tenants: `nodeSelector acrois.dev/pool=slow`, KEDA `minReplicaCount: 0`, `maxReplicaCount: 1`. Point hostnames at the `domomo` Service.
