export function assert(cond: unknown, msg = "assertion failed") {
  if (!cond) throw new Error(msg);
}
export function assertEquals(a: unknown, b: unknown) {
  const same = a === b || JSON.stringify(a) === JSON.stringify(b);
  if (!same) throw new Error(`not equal:\n  ${JSON.stringify(a)}\n  ${JSON.stringify(b)}`);
}
export function assertStringIncludes(actual: string, needle: string) {
  if (!actual.includes(needle)) {
    throw new Error(`expected to include ${JSON.stringify(needle)} in ${JSON.stringify(actual).slice(0, 400)}`);
  }
}
