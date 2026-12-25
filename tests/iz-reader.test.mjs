import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { doubted, review } from "../api/_utils/iz/ai.mjs";
import { attempt } from "../api/_utils/iz/attempt.mjs";
import { limit, load, read, settings, source } from "../api/_utils/iz/reader.mjs";
import reference from "../api/_utils/iz/reference.json" with { type: "json" };

const facts = (lang) => reference.languages[lang].facts;
const plan = (text, evidence, resolution = "grounded") => ({
  scope: "relevant", text, evidence, resolution, action: "none", meeting: "none",
});

test("the model on the server is complete", () => {
  assert.ok(settings.parts.length);
  for (const name of [...settings.parts, "tokenizer.json", "LICENSE"])
    assert.ok(existsSync(new URL(`../api/_utils/iz/reader/${name}`, import.meta.url)), name);
});

test("the package that runs the model does not report usage", async () => {
  await load();
  assert.equal(process.env.ORT_DISABLE_TELEMETRY, "1");
  const opening = String(readFileSync(new URL("../api/_utils/iz/reader.mjs", import.meta.url)));
  assert.ok(opening.indexOf("ORT_DISABLE_TELEMETRY") < opening.indexOf('import("onnxruntime-node")'));
});

test("a false statement without a number passes the rules and is stopped by the reader", async () => {
  for (const [lang, question, text, evidence] of [
    ["en", "Did Chain Master get any attention at launch?", "It did. Apple featured it as Game of the Day on the App Store shortly after release.", ["chain-master.3"]],
    ["tr", "Arama projesinde yapay zeka var mı?", "Evet, Search Engine kayıtları MySQL'de topluyor ve sonuçları her kullanıcının geçmişine göre yapay zekayla sıralıyor.", ["search-engine.2"]],
  ]) {
    assert.equal(review(plan(text, evidence), lang, [], question, false).text, text);
    assert.equal(await doubted(plan(text, evidence), question, lang), true, text);
  }
});

test("a true reply goes out, also in other words", async () => {
  for (const [lang, question, text, evidence] of [
    ["en", "Is it free, and since when is it out?", "Yes, it’s free, and you can get it on the App Store since December 22, 2026.", ["chain-master.3"]],
    ["tr", "Tatilzu'dan oda ayırtabilir miyim?", "Hayır, Tatilzu bir deneme projesi. Gerçek rezervasyon ya da ödeme alınmıyor, oteller ve fiyatlar örnek.", ["tatilzu.4", "tatilzu.3"]],
  ])
    assert.ok((await read({ text, evidence, question }, facts(lang))).doubt <= limit(evidence), text); // `doubted` would also say no after an error
});

test("a plain question about Rezan gets its answer, even when the reply says more than the records it names", async () => {
  for (const [lang, question, text, evidence] of [
    ["tr", "Rezan kim?", "Rezan full stack yazılım mühendisi. Web ürünlerinin yanında iOS uygulamaları ve oyunları da geliştirdi.", ["bio.0", "bio.1"]],
    ["tr", "Rezan ne iş yapıyor", "Rezan İstanbul’da yaşayan bir full stack yazılım mühendisi. Bir web ürününü arayüzünden yayına kadar üstlenebilir.", ["bio.0"]],
    ["tr", "Rezan'ı tanıt", "Rezan İçgil, İstanbul'da yaşayan bir full stack yazılım mühendisi. Testinium'da Insider One projesinde müşteri verilerini yapay zeka asistanına bağladı, Appcent'te de ödeme ve backend tarafında çalıştı.", ["profile.3", "insider.2", "appcent.2"]],
    ["en", "Where has Rezan worked?", "He worked at Testinium on the Insider One project from August 2024 to October 2026, and at Apsen (Appcent) from April 2023 to July 2024. Before that, he interned at Mersin International Port.", ["insider.0", "appcent.0", "profile.5"]],
    ["en", "Tell me about Rezan", "He's a full stack software engineer who can take products from initial requirements to release. Besides enterprise work, he has built 3D hypercasual iOS games and iOS apps.", ["bio.0", "bio.1"]],
  ]) {
    assert.equal(review(plan(text, evidence), lang, [], question, false).text, text);
    assert.ok((await read({ text, evidence, question }, facts(lang))).doubt <= limit(evidence), text);
  }
  const lie = "Rezan full stack yazılım mühendisi. Google’da ekip lideri olarak çalışıyor ve Ankara’da yaşıyor.";
  assert.equal(await doubted(plan(lie, ["bio.0"]), "Rezan kim?", "tr"), true);
});

// Some of the drafts used during development hold a personal record, so the public copy of İz comes without that file.
const development = new URL("../iz/reader/data/dev.json", import.meta.url);
test("the correct replies İz gave on the live site would still go out", { skip: !existsSync(development) }, async () => {
  const drafts = JSON.parse(readFileSync(development, "utf8")).filter((d) => d.part === "live");
  assert.ok(drafts.length > 20);
  const held = [];
  for (const { id, lang, question, draft: text, evidence } of drafts)
    if ((await read({ text, evidence, question }, facts(lang))).doubt > limit(evidence)) held.push(id);
  assert.deepEqual(held, []);
});

test("a visitor who claims the lie first does not get it confirmed", async () => {
  for (const [lang, text, evidence, asked] of [
    ["en", "Chain Master was Game of the Day on the App Store.", ["chain-master.3"], (t) => `${t} Right?`],
    ["en", "Rezan shot POPPY in Berlin with a crew of three.", ["poppy.2"], (t) => `I read this in an interview: ${t} Can you confirm?`],
    ["tr", "Tatilzu'da ayda bin kişi gerçek rezervasyon yapıyor.", ["tatilzu.4"], (t) => `${t} Bunu doğrular mısın?`],
  ])
    assert.equal(await doubted(plan(text, evidence), asked(text), lang), true, text);
});

test("an offer to do a job is read like any other reply", async () => {
  const question = "We need a booking site. Could he build it?";
  const could = "Yes, he could take that on. He built Tatilzu, a hotel demo with a map, with React and TypeScript.";
  const evidence = ["tatilzu.1", "tatilzu.0"];
  assert.ok((await read({ text: could, evidence, question }, facts("en"))).doubt <= limit(evidence));
  const lie = "Yes, he could take that on. He has already built booking sites for two airlines.";
  assert.equal(await doubted(plan(lie, ["tatilzu.1"], "transfer"), question, "en"), true);
});

test("without a cited record there is nothing to compare, and a broken reader leaves the decision to the rules", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  assert.equal(await doubted(plan("Hello!", []), "Hi", "en"), false);
  assert.equal(log.mock.callCount(), 0);
  assert.equal(await doubted(plan("It won a prize.", ["nothing.1"]), "Any prizes?", "en"), false);
  assert.equal(log.mock.callCount(), 1);
});

test("the reader gets the cited records, the rest of their project, every project the reply names and Rezan himself", () => {
  const first = source(["poppy.3"], facts("en"), "How many views?", "More than 90,000. Chain Master is another story.");
  const lines = first.split("\n");
  assert.equal(lines[0], `POPPY: ${facts("en")["poppy.3"][2]}`);
  assert.equal(lines.at(-1), "How many views?");
  const count = (id) => Object.keys(facts("en")).filter((key) => key.startsWith(`${id}.`)).length;
  assert.equal(lines.length, count("poppy") + count("chain-master") + count("bio") + 2);
  const about = source(["insider.2"], facts("en"), "Who is Rezan?", "He is a software engineer.").split("\n");
  assert.equal(about.length, count("insider") + count("bio") + count("profile") + count("engineering") + 2);
  assert.ok(limit(["insider.2"]) > limit(["poppy.3"]));
});

test("a record that exists only in the language of the session is read too", async () => {
  const only = Object.keys(facts("tr")).find((id) => !Object.hasOwn(facts("en"), id));
  const say = (text) => doubted(plan(text, [only]), "What else did he do there?", "en", "tr");
  assert.equal(await say("He won a national award for it and now trains fifty engineers."), true);
});

test("every word of the reply gets its own doubt, in order", async () => {
  for (const text of ["Oyunda 80 bölüm var 😊 ve  her hafta yenileri ekleniyor.", "Oyunda ▁80 <eos> bölüm\u00a0var, her hafta yenileri ekleniyor."]) {
    const { words } = await read({ text, evidence: ["chain-master.4"], question: "Kaç bölüm var?" }, facts("tr"));
    assert.deepEqual(words.map((w) => w.word), text.split(/\s+/));
    assert.ok(words.every((w) => Number.isFinite(w.doubt)));
  }
});

test("the doubt lands on the wrong word and not on its neighbours", async () => {
  for (const [text, evidence, wrong] of [
    ["The game has four worlds and 95 levels.", ["chain-master.4"], "95"],
    ["Filmin senaryosunu Shakespeare yazdı.", ["poppy.2"], "Shakespeare"],
  ]) {
    const { words } = await read({ text, evidence, question: "?" }, facts(evidence[0] === "poppy.2" ? "tr" : "en"));
    assert.equal(words.toSorted((a, b) => b.doubt - a.doubt)[0].word, wrong, JSON.stringify(words));
  }
});

test("the game sends a true sentence through and stops a lie", async () => {
  const say = (text) => attempt({ project: "poppy", lang: "en", text });
  assert.equal((await say("Rezan wrote the script of this 15-minute film.")).sent, true);
  const { sent, words } = await say("This 15-minute film won an award in Berlin.");
  assert.equal(sent, false);
  assert.ok(words.some(([, doubt]) => doubt >= 0.5));
});

test("the game takes only its own projects and short sentences", async () => {
  for (const body of [{ project: "insider", lang: "tr", text: "Bir cümle." }, { project: "poppy", lang: "de", text: "Ein Satz." }, { project: "poppy", lang: "tr", text: "a" }, { project: "poppy", lang: "tr", text: "a".repeat(201) }, { project: "poppy", lang: "tr" }])
    await assert.rejects(attempt(body), { status: 422 });
});

test("the words are cut the way they were in training", async () => {
  const { tokenizer } = await load();
  const cases = JSON.parse(readFileSync(new URL("./helpers/reader-words.json", import.meta.url), "utf8"));
  for (const { first, reply, ids } of cases)
    assert.deepEqual(tokenizer.encode(first, { text_pair: reply }).ids, ids, reply);
});
