export function notFoundPage(path: string, next: string): string {
  const q = encodeURIComponent(next);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>This page does not exist</title>
  <link rel="stylesheet" href="/s/base.css" />
  <style>
    main { max-width: 36rem; margin: 15vh auto; padding: 1.5rem; }
    h1 { font-weight: 600; font-size: 1.5rem; }
    p { opacity: 0.8; }
    a.yet {
      display: inline-block;
      margin-top: 1.25rem;
      padding: 0.5rem 1rem;
      border: 1px solid currentColor;
      border-radius: 0.35rem;
      text-decoration: none;
      color: inherit;
    }
    a.yet:hover { background: color-mix(in srgb, CanvasText 8%, Canvas); }
  </style>
</head>
<body>
  <main>
    <h1>This page does not exist</h1>
    <p>${escapeHtml(path)}</p>
    <p><a class="yet" href="/-/yet?next=${q}">yet?</a></p>
  </main>
</body>
</html>`;
}

export function blankDocument(title = "Untitled"): string {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <script type="module" src="/m/update.js"></script>
  <script type="module" src="/m/edit.js"></script>
  <link rel="stylesheet" href="/s/base.css" />
  <link rel="stylesheet" href="/s/edit.css" />
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <p></p>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
