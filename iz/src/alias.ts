import rules from "../data/name-policy.json";
const squeeze = (s: string) => s.replace(/(.)\1+/g, "$1");
const exact = new Set(rules.exact.map(squeeze)),
  strong = rules.strong.map(squeeze);
export function alias(value: string): "ok" | "invalid" | "blocked" {
  const s = value.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!s) return "ok";
  if (s.length > 32 || !/^\p{L}[\p{L}\p{M} ’'-]*$/u.test(s)) return "invalid";
  const simple = Array.from(
    s.normalize("NFKD").toLowerCase(),
    (c) => (rules.map as Record<string, string>)[c] ?? c,
  )
    .join("")
    .replace(/\p{M}/gu, "");
  const parts = simple.match(/[a-z]+/g) ?? [],
    together = squeeze(parts.join(""));
  if (
    exact.has(together) ||
    parts.some((w) => exact.has(squeeze(w))) ||
    strong.some((w) => together.includes(w))
  )
    return "blocked";
  return "ok";
}
