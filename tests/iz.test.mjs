import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  address,
  seal,
  unseal,
  offensive,
  text,
  privateText,
  interview,
  operator,
  tag,
  ttl,
  invited,
} from "../api/_utils/iz/core.mjs";
import { review, guided, ask } from "../api/_utils/iz/ai.mjs";
import reference from "../api/_utils/iz/reference.json" with { type: "json" };
process.env.IZ_DATA_KEY = randomBytes(32).toString("hex");
process.env.IZ_BOOKING_URL = "https://calendar.app.google/OnlyForTesting";
const plan = {
  scope: "relevant",
  text: "Merhaba!",
  evidence: [],
  action: "none",
  meeting: "none",
  resolution: "conversation",
};
const resolve = (p, q = "") => review({ ...plan, ...p }, "tr", [], q, false);
test("One connection has one address, however it is written", () => {
  const of = (ip) => address({ "x-vercel-forwarded-for": ip });
  assert.equal(of("203.0.113.7, 10.0.0.1"), "203.0.113.7");
  assert.equal(of("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(of("2001:db8:0:1::5"), of("2001:0DB8:0000:0001:aaaa:bbbb:cccc:dddd"));
  assert.notEqual(of("2001:db8:0:1::5"), of("2001:db8:0:2::5"));
  assert.equal(address({}), "unknown");
});
test("Encrypted messages are bound to one conversation", () => {
  const v = { name: "Ada", body: "Merhaba İz" };
  const payload = seal("session:a", v);
  assert.equal(ttl, 2592000);
  assert.notEqual(payload, seal("session:a", v));
  assert.deepEqual(unseal("session:a", payload), v);
  assert.throws(() => unseal("session:b", payload));
  assert.throws(() => unseal("session:a", payload.slice(3)));
  assert.notEqual(tag("visitor:a"), tag("chat:a"));
  assert.equal(operator(""), false);
});
test("Sentence moderation respects word boundaries and common Turkish and English usage", () => {
  for (const line of [
    "Tasarım oldukça şık",
    "Sık sık iOS geliştiriyor mu?",
    "I got an email",
    "Bir örnek paylaşarak açıklar mısın?",
    "Öne koyduğum özellikler",
    'Bana "aptal" dedi',
  ])
    assert.equal(offensive(line), false, line);
  for (const line of [
    "s.i.k.t.i.r",
    "a m k",
    "aptalsın",
    "Sen salak mısın",
    "orospu",
    "oç",
  ])
    assert.ok(offensive(line), line);
  assert.ok(offensive("a m k", true));
});
test("Role, agenda and an approved booking domain are required", () => {
  assert.ok(invited());
  assert.equal(interview("Developer", "gel gel gel gel"), false);
  assert.equal(interview("Engineer", "Discuss our mobile design system"), true);
  assert.equal(
    interview(
      "Engineer",
      "Discuss our mobile design system https://example.org",
    ),
    false,
  );
});
test("Guided routes are allowlisted and usable without an AI grant", async () => {
  assert.equal((await ask({ view: "contact" }, {}, "", "tr")).kind, "contact");
  assert.throws(() => guided("__proto__", true));
  await assert.rejects(ask({ q: "Merhaba" }, {}, "", "tr"), { status: 428 });
  assert.ok(privateText("test@example.org"));
  assert.throws(() => text("a".repeat(1001)));
});
test("No external advice, unknown evidence, invented figures, markup or contact leakage", () => {
  for (const scope of ["unrelated", "advice"])
    assert.doesNotMatch(resolve({ scope, text: "BAD" }).text, /BAD/);
  for (const text of [
    "+90 555 123 45 67",
    "<img src=x>",
    "https://example.org",
    "500 saat",
  ])
    assert.equal(resolve({ text }).kind, "handoff");
  assert.equal(
    resolve({ resolution: "grounded", evidence: ["unknown"] }).kind,
    "handoff",
  );
  assert.equal(
    resolve({ resolution: "transfer", evidence: [] }).kind,
    "handoff",
  );
  assert.equal(resolve({ text: "Ben İz." }).text, "Ben İz.");
  assert.doesNotMatch(JSON.stringify(reference.cards), /\.pdf\b/i);
});
test("Intent opens the form but cannot grant calendar access, and files cannot trigger it", () => {
  const p = {
    ...plan,
    meeting: "requested",
    action: "contact",
  };
  const q = "yeni ekip için görüşelim";
  const r = resolve(p, q);
  assert.equal(r.kind, "interview");
  assert.equal(r.invite, undefined);
  assert.equal(r.invitation, undefined);
  assert.notEqual(review(p, "tr", [], q, true).kind, "interview");
});
