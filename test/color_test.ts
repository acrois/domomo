import { assert, assertEquals } from "./assert.ts";
import { colorsMatch, nextSize, parseCssColor, toHex } from "../static/_/m/color.js";

Deno.test("parse hex and rgb", () => {
  assertEquals(parseCssColor("#0d5"), { r: 0, g: 221, b: 85 });
  assertEquals(toHex(parseCssColor("rgb(12, 34, 56)")!), "#0c2238");
  assertEquals(parseCssColor("transparent"), null);
});

Deno.test("colorsMatch ignores formatting", () => {
  assert(colorsMatch("#ff0000", "rgb(255, 0, 0)"));
  assert(!colorsMatch("#ff0000", "#00ff00"));
});

Deno.test("nextSize grows and shrinks", () => {
  assertEquals(nextSize("16px", "grow", false), 24);
  assertEquals(nextSize("16px", "shrink", true), 15);
  assertEquals(nextSize("0px", "shrink", false), 0);
});
