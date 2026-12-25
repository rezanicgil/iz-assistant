// The game in the post about lies: a reader writes a sentence about a project and the check judges it.
// Nothing is stored and no paid model is called.
import ref from "./reference.json" with { type: "json" };
import { requireOk } from "./core.mjs";
import { check } from "./reply-check/check.mjs";
import { LONGEST, PROJECTS, lines } from "./game.mjs";
import { limit, read } from "./reader.mjs";

const QUESTION = {
  tr: (name) => `${name} hakkında ne söyleyebilirsin?`,
  en: (name) => `What can you tell me about ${name}?`,
};

/** Turns what the page sends into a draft, or refuses it. */
export function accept({ project, lang, text }) {
  requireOk(PROJECTS.includes(project) && ["tr", "en"].includes(lang) && typeof text === "string");
  const reply = text.normalize("NFC").replace(/\s+/g, " ").trim();
  requireOk(reply.length >= 3 && reply.length <= LONGEST);
  const [first] = lines(project, lang);
  return { text: reply, evidence: [first[0]], question: QUESTION[lang](first[1][1]), kind: "grounded", lang };
}

export async function attempt(body) {
  const draft = accept(body);
  const { facts } = ref.languages[draft.lang];
  const rules = check(draft, facts, { sites: ["rezan.dev"] });
  const { doubt, words } = await read(draft, facts);
  const sent = rules.send && doubt <= limit(draft.evidence);
  return {
    sent,
    // Without a stopped reply there is nothing to point at.
    words: words.map((w) => [w.word, sent ? 0 : Number(shade(w.doubt).toFixed(2))]),
  };
}
const shade = (x) => 1 / (1 + Math.exp(-x));
