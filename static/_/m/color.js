/** Color targeting and keyboard resize — used by the in-page editor. */

export function parseCssColor(input) {
  if (!input) return null;
  const s = String(input).trim().toLowerCase();
  if (s === "transparent") return null;
  const hex = s.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) {
      h = h.split("").map((c) => c + c).join("");
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }
  const rgb = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgb) {
    return { r: +rgb[1], g: +rgb[2], b: +rgb[3] };
  }
  return null;
}

export function colorsMatch(a, b, slop = 2) {
  const pa = parseCssColor(a);
  const pb = parseCssColor(b);
  if (!pa || !pb) return false;
  return Math.abs(pa.r - pb.r) <= slop &&
    Math.abs(pa.g - pb.g) <= slop &&
    Math.abs(pa.b - pb.b) <= slop;
}

export function toHex({ r, g, b }) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function cursorForColor(hex) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="8" cy="8" r="7" fill="${hex}" stroke="#000" stroke-width="1"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 8 8, crosshair`;
}

const STEP = 8;
const FINE = 1;

export function nextSize(currentPx, direction, fine) {
  const n = Number.parseInt(String(currentPx), 10);
  const base = Number.isFinite(n) ? n : 0;
  const delta = fine ? FINE : STEP;
  if (direction === "grow") return Math.max(0, base + delta);
  return Math.max(0, base - delta);
}
