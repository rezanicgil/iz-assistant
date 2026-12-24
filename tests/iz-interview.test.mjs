import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { review } from "../api/_utils/iz/ai.mjs";
import { interviewResult } from "../api/_utils/iz/records.mjs";
import { interviewIssue, random, clock } from "../api/_utils/iz/core.mjs";
process.env.IZ_DATA_KEY = randomBytes(32).toString("hex");
const url = "https://calendar.app.google/Testing123456";
const plan = {
  scope: "relevant",
  resolution: "conversation",
  meeting: "requested",
  action: "contact",
  text: "Model text must not decide form status",
  evidence: [],
};
test("A scheduling intent needs no transcript pattern or purpose quote", () => {
  for (const q of [
    "İlk tur",
    "Could we catch up?",
    "Birlikte çalışmayı konuşalım",
  ]) {
    const reply = review(plan, "tr", [], q, false);
    assert.equal(reply.kind, "interview");
    assert.equal(reply.invitation, undefined);
    assert.doesNotMatch(reply.text, /Model text|https/);
  }
  for (const scope of ["unrelated", "advice"])
    assert.equal(review({ ...plan, scope }, "tr", [], "", false).kind, "chat");
  assert.equal(
    review({ ...plan, meeting: "none" }, "tr", [], "", false, "ready").kind,
    "contact",
  );
});
test("Resume uses only the session stage. A link to a portfolio project stays independent", () => {
  const follow = { ...plan, meeting: "resume" };
  for (const [stage, expected] of [
    ["details", /düzenle/],
    ["ready", /Takvim/],
    ["unavailable", /kullanılamıyor/],
  ]) {
    const a = review(follow, "tr", [], "?", false, stage);
    assert.equal(a.kind, "interview");
    assert.match(a.text, expected);
    assert.equal(a.invitation, undefined);
  }
  assert.notEqual(review(follow, "tr", [], "?", false).kind, "interview");
  assert.equal(
    review(
      { ...plan, meeting: "none", action: "none" },
      "tr",
      [],
      "",
      false,
      "ready",
    ).kind,
    "chat",
  );
});
test("Short agendas, including a word in the position, work in either language", () => {
  for (const [role, topic] of [
    ["Mobil geliştirici", "Mobil"],
    ["Full stack", "İşe alım"],
    ["C++", "Intro"],
    ["3D", "Oyun"],
    ["Backend", "API"],
  ]) {
    assert.equal(interviewIssue(role, topic), "");
  }
  assert.equal(interviewIssue("Dev", "..."), "topic");
  assert.equal(interviewIssue("Dev", "a a a"), "topic");
  assert.equal(interviewIssue("!!!", "Intro"), "role");
  assert.equal(interviewIssue("Dev", "https://example.org"), "contact");
});
test("A correction replaces the previous capability. Missing calendar configuration is not a form error", () => {
  const s = {},
    record = { role: "Engineer", body: "...", ticket: random() };
  process.env.IZ_BOOKING_URL = url;
  const missing = interviewResult(s, record);
  assert.equal(missing.stage, "details");
  assert.equal(missing.invitation, undefined);
  record.body = "Payments";
  const ready = interviewResult(s, record);
  assert.equal(ready.stage, "ready");
  assert.equal(ready.ticket, missing.ticket);
  assert.equal(s.invite, ready.invitation);
  assert.ok(s.expires > clock());
  assert.notEqual(interviewResult(s, record).invitation, ready.invitation);
  process.env.IZ_BOOKING_URL = "https://example.org";
  assert.equal(interviewResult(s, record).stage, "unavailable");
  assert.equal(s.invite, undefined);
  assert.equal(s.expires, undefined);
});
