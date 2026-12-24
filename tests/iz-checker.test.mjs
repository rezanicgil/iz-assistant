import test from "node:test";
import assert from "node:assert/strict";
import { numbers } from "../api/_utils/iz/reply-check/numbers.mjs";
import { review } from "../api/_utils/iz/ai.mjs";
import reference from "../api/_utils/iz/reference.json" with { type: "json" };

const values = (sentence, lang) => numbers(sentence, lang).map((n) => n.value);

test("A number has the same value in digits and in words", () => {
  for (const [sentence, lang, expected] of [
    ["six deliveries, 6 times", "en", [6, 6]],
    ["twenty-five views, over 90,000 views", "en", [25, 90000]],
    ["90 bini aşkın izlenme, on yedi kilometre", "tr", [90000, 17]],
    ["beş yüz elli beş, sıfır bir", "tr", [555, 0, 1]],
    ["yüz yüze görüşebiliriz, bu yüzden ona yaz", "tr", []],
    ["a 3D game", "en", []],
  ])
    assert.deepEqual(values(sentence, lang), expected, sentence);
});

test("A number may come from another record of the cited project, but not from another project", () => {
  const send = (text, evidence) =>
    review(
      { scope: "relevant", text, evidence, action: "none", meeting: "none", resolution: "grounded" },
      "en",
      [],
      "Is it on the App Store, and what is it built with?",
      false,
    ).text === text;
  const reply = "Yes, it has been on the App Store since December 22, 2026. It is built with Unity 6.";
  assert.ok(send(reply, ["chain-master.3"]));
  assert.ok(!send(reply, ["tatilzu.3"]));
  assert.ok(!send("It has 95 levels.", ["chain-master.4"]));
});

test("A visitor's wrong number may be denied but not confirmed", () => {
  const sent = (lang, q, text) =>
    review(
      { scope: "relevant", text, evidence: ["chain-master.4"], action: "none", meeting: "none", resolution: "grounded" },
      lang,
      [],
      q,
      false,
    ).text === text;
  const en = "So Chain Master has 200 levels?";
  const tr = "Chain Master'da 200 bölüm varmış, hepsi ücretsiz mi?";
  for (const text of ["It has 80 levels, not 200.", "It doesn’t have 200 levels. It has 80."])
    assert.ok(sent("en", en, text), text);
  for (const text of ["Chain Master’da 200 değil, 80 bölüm var.", "200 bölüm değil, 80 bölüm var."])
    assert.ok(sent("tr", tr, text), text);
  for (const text of ["Yes, it has 200 levels.", "It has not only 200 levels but a level editor.", "It has 80 levels, not 300.", "No, 200 levels are free."])
    assert.ok(!sent("en", en, text), text);
  for (const text of ["Evet, 200 bölüm var.", "Sadece 200 değil, daha fazlası var.", "200 bölümün hepsi ücretsiz, bu bir deneme değil."])
    assert.ok(!sent("tr", tr, text), text);
});

test("Every record İz can cite is also in its instructions, word for word", () => {
  for (const { facts, system } of Object.values(reference.languages))
    for (const [id, [, name, text]] of Object.entries(facts))
      assert.ok(system.includes(`[${id}] ${name} | ${text}`), id);
});
