import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { kv } from "@vercel/kv";
import { AsyncLocalStorage } from "node:async_hooks";
import names from "../../../iz/data/name-policy.json" with { type: "json" };
export const clock = () => Math.floor(Date.now() / 1000),
  day = 86400,
  ttl = 30 * day;
const space = process.env.IZ_TEST_PREFIX || "1";
const traffic = new AsyncLocalStorage();
export const withTraffic = (tests, fn) => traffic.run(tests === true, fn);
export const testTraffic = () => traffic.getStore() === true;
export const db = kv;
export function key(k) {
  // Keep actual spending and throttling global. A socket's scope is carried
  // inside its sealed ticket, so redemption can look it up before knowing it.
  const shared = k === "budget" || k.startsWith("rate:") || k.startsWith("socket:");
  const prefix = testTraffic() && !shared ? "tests:" : "";
  return "iz:" + space + ":" + prefix + k;
}
export function requireOk(ok, code = 422, reason = "invalid") {
  if (!ok) throw Object.assign(Error(reason), { status: code });
}
export const random = () => randomBytes(24).toString("hex");
export const hex = (x) => typeof x === "string" && /^[a-f0-9]{48}$/.test(x);
export function master() {
  const secret = process.env.IZ_DATA_KEY;
  requireOk(/^[a-f0-9]{64}$/.test(secret || ""), 503);
  return Buffer.from(secret, "hex");
}
export const tag = (value) =>
  createHmac("sha256", master()).update(value).digest("hex").slice(0, 48);
export function operator(token) {
  return (
    typeof token === "string" &&
    /^[a-f0-9]{64}$/.test(token) &&
    /^[a-f0-9]{64}$/.test(process.env.IZ_OPERATOR_HASH || "") &&
    timingSafeEqual(
      createHash("sha256").update(token).digest(),
      Buffer.from(process.env.IZ_OPERATOR_HASH, "hex"),
    )
  );
}
export function seal(name, obj) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", master(), iv);
  cipher.setAAD(Buffer.from(key(name)));
  const payload = Buffer.concat([
    cipher.update(JSON.stringify(obj), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), payload]).toString(
    "base64url",
  );
}
export function unseal(name, data) {
  if (typeof data !== "string" || !data) return null;
  const b = Buffer.from(data, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", master(), b.subarray(0, 12));
  cipher.setAAD(Buffer.from(key(name)));
  cipher.setAuthTag(b.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString(),
  );
}
export async function get(name) {
  return unseal(name, await db.get(key(name)));
}
export async function put(name, obj, seconds) {
  return db.set(key(name), seal(name, obj), { ex: Math.max(1, seconds) });
}
export async function indexed(group, id, item, seconds) {
  const name = group + ":" + id,
    now = clock();
  await db
    .multi()
    .set(key(name), seal(name, item), { ex: Math.max(1, seconds) })
    .zadd(key(group), { score: now + seconds, member: id })
    .zremrangebyscore(key(group), 0, now)
    .expire(key(group), ttl)
    .exec();
}
export async function list(group, limit = 300) {
  const ids = await db.zrange(key(group), "+inf", clock() + 1, {
    byScore: true,
    rev: true,
    offset: 0,
    count: limit,
  });
  if (!ids.length) return [];
  const rows = await db.mget(...ids.map((id) => key(group + ":" + id)));
  return rows.map((r, i) => unseal(group + ":" + ids[i], r)).filter(Boolean);
}
export async function remove(group, id) {
  await db
    .multi()
    .zrem(key(group), id)
    .del(key(group + ":" + id))
    .exec();
}
export async function exclusive(id, fn, wait = false) {
  const lock = key("lock:" + id),
    value = random();
  for (let attempt = 0; ; attempt++) {
    if (await db.set(lock, value, { nx: true, ex: 39 })) break;
    requireOk(wait && attempt < 5, 409, "busy");
    await new Promise((resolve) => setTimeout(resolve, 80 * (1 + attempt)));
  }
  try {
    return await fn();
  } finally {
    await db
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
        [lock],
        [value],
      )
      .catch(() => {});
  }
}
export async function rate(name, max, window) {
  const n = await db.eval(
    "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n",
    [key("rate:" + name)],
    [window],
  );
  requireOk(Number(n) <= max, 429, "queue");
}
// Vercel sets these headers itself, so a visitor cannot choose the address. One
// IPv6 connection has a whole /64, so only the first half identifies it.
export function address(headers) {
  const ip = String(
    headers["x-vercel-forwarded-for"] || headers["x-real-ip"] || "unknown",
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1);
  const [left, right] = ip
    .split("::")
    .map((side) => side.split(":").filter(Boolean));
  const groups = right
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left;
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}
export function text(v, max = 1000, min = 0) {
  requireOk(
    typeof v === "string" &&
      Array.from(v).length <= max &&
      v.trim().length >= min &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(v),
  );
  return v.trim();
}
export function name(v) {
  const n = text(v ?? "", 32);
  requireOk(!n || /^\p{L}[\p{L}\p{M} ’'-]*$/u.test(n));
  return n;
}
export const privateText = (s) =>
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[\s().-]*){10,}|(?:sk-ant-|AKIA|-----BEGIN|Bearer\s+|\b(?:password|şifre)\s*[:=])/i.test(
    s,
  );
const simple = (s) =>
  Array.from(s.normalize("NFKD").toLowerCase(), (c) => names.map[c] ?? c)
    .join("")
    .replace(/\p{M}/gu, "");
const squash = (s) => s.replace(/(.)\1+/g, "$1");
const exact = new Set(names.exact.map(squash)),
  strong = names.strong.map(squash);
const ambiguous = new Set([
  "got",
  "pic",
  "oc",
  "sik",
  "kopek",
  "koydugum",
  "kodumun",
  "aq",
]);
const wordsBlocked = new Set(
  [
    ...names.exact.filter((x) => !ambiguous.has(x)),
    "amq",
    "mkoyim",
    "amck",
    "sktr",
    "sktir",
    "fck",
    "beyinsiz",
    "adiherif",
  ].map(squash),
);
const stems = [
  ...names.strong.filter((x) => !ambiguous.has(x)),
  "siktim",
  "siktin",
  "sikicem",
  "sikecem",
  "sikeceg",
  "sikiyor",
  "sikmis",
  "siktig",
  "yaragim",
  "boktan",
  "bokun",
  "sokayim",
  "yavusak",
  "kahpenin",
  "gavat",
  "salaksin",
  "aptalsin",
  "malsin",
  "salagin",
  "amcigin",
].map(squash);
export function offensive(str, alias = false) {
  if (alias) {
    const words = simple(str).match(/[a-z]+/g) || [],
      all = squash(words.join(""));
    return (
      exact.has(all) ||
      words.some((w) => exact.has(squash(w))) ||
      strong.some((w) => all.includes(w))
    );
  }
  let raw = str
    .normalize("NFKC")
    .replaceAll("İ", "i")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "");
  if (
    /(?:dedi|yazdı|söyledi|kelime|hakaret|küfür|reported|called|said|insult|word)/u.test(
      raw,
    )
  )
    raw = raw.replace(
      /["“«][^"”»\n]{1,160}["”»]|['‘][^'’\n]{1,160}['’]/gu,
      " ",
    );
  if (
    /(?<!\p{L})(?:oç|piç(?:sin|lik|ler|in)?|göt(?:sün|lük|ün)?|amına|yar{2,}am\p{L}*)(?!\p{L})/u.test(
      raw,
    )
  )
    return true;
  raw = raw.replace(/(?<!\p{L})(?:ş[ıi]k|sık)\p{L}*/gu, " ");
  const folded = simple(
    raw.replace(
      /[013457@$]/g,
      (c) =>
        ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" })[
          c
        ],
    ),
  )
    .replace(/(?<=[a-z])[.*_!·-]+(?=[a-z])/g, "")
    .replace(/(?<![a-z])(?:[a-z][^a-z]+){2,}[a-z](?![a-z])/g, (m) =>
      m.replace(/[^a-z]/g, ""),
    );
  const words = (folded.match(/[a-z]+/g) || []).map(squash);
  if (["oc", "aq", "mal", "pic", "sik"].includes(words.join(""))) return true;
  return words.some(
    (w, i) =>
      wordsBlocked.has(w) ||
      stems.some((x) => w.startsWith(x)) ||
      (w === "mal" && (words[i + 1] === "misin" || words[i - 1] === "sen")) ||
      /^(?:aminakoy|aminakod|aminasok|amnakoy|aminisik|ananisik|ananisok|anansik|anaskm|ananinsik|anasinisik|gerizekali|gotveren)/.test(
        words.slice(i, i + 3).join(""),
      ),
  );
}
// A short, coherent agenda is valid. No language-specific phrase matching.
export function interviewIssue(role, body) {
  const fields = [role, body].map((x) =>
    x.normalize("NFKC").toLowerCase().trim(),
  );
  if (fields.some((v) => /https?:\/\/|www\.|@/i.test(v) || privateText(v)))
    return "contact";
  const usable = (value) => {
    const words = value.match(/[\p{L}\p{N}]+/gu) || [];
    const letters = value.match(/\p{L}/gu) || [];
    return (
      letters.length > 0 &&
      new Set(value.replace(/\s/g, "")).size >= 2 &&
      (words.length < 3 || new Set(words).size > 1)
    );
  };
  if (!usable(fields[0])) return "role";
  if (!usable(fields[1])) return "topic";
  return "";
}
export const interview = (role, body) => !interviewIssue(role, body);
export const invited = () =>
  /^https:\/\/calendar\.app\.google\/[a-zA-Z0-9]{8,60}$/.test(
    process.env.IZ_BOOKING_URL || "",
  );
