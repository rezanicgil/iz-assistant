// Reads a drafted reply next to the records it cites and says which words they do not support.
// The model runs here, on the server of this site. iz/reader/README.md describes how it was made and measured.
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import names from "./reader/names.json" with { type: "json" };
import settings from "./reader/settings.json" with { type: "json" };
export { settings };

const file = (name) => readFile(new URL(`./reader/${name}`, import.meta.url));
let model;

async function open() {
  // The package reports usage to Microsoft unless this is set before it loads.
  process.env.ORT_DISABLE_TELEMETRY = "1";
  const [{ InferenceSession, Tensor }, { Tokenizer }, words, ...parts] = await Promise.all([
    import("onnxruntime-node"),
    import("@huggingface/tokenizers"),
    file("tokenizer.json"),
    ...settings.parts.map(file),
  ]);
  const session = await InferenceSession.create(Buffer.concat(parts), {
    intraOpNumThreads: Math.min(4, availableParallelism()),
  });
  return { session, Tensor, tokenizer: new Tokenizer(JSON.parse(words), {}) };
}

/** Opening takes about as long as a language model needs for its answer, so a reply can start it early. */
export function load() {
  model ??= open().catch((error) => {
    model = undefined;
    throw error;
  });
  return model;
}

const project = (id) => id.split(".")[0];
const named = Object.entries(names).map(([id, all]) => [
  id,
  new RegExp(`(?<![\\p{L}\\p{N}_])(?:${all.map((name) => name.replace(".", "\\.")).join("|")})(?![\\p{L}\\p{N}_])`, "u"),
]);

// A reply about Rezan himself often says more than the records it names, such as his city or his years of work.
// It is read next to all general records about him, and with a higher limit.
const general = ["bio", "profile", "engineering"];
const aboutHim = (evidence) => evidence.some((id) => [...general, "insider", "appcent"].includes(project(id)));

/** A reply that cites these records stays inside when its doubt is above this. */
export const limit = (evidence) => (aboutHim(evidence) ? settings.general : settings.limit);

/** The cited records first, then the rest about their projects, those the reply names and Rezan himself, then the question. */
export function source(evidence, facts, question, reply) {
  const wanted = new Set([...(aboutHim(evidence) ? general : ["bio"]), ...evidence.map(project), ...named.filter(([, name]) => name.test(reply)).map(([id]) => id)]);
  const rest = Object.keys(facts).filter((id) => wanted.has(project(id)) && !evidence.includes(id));
  const lines = [...evidence, ...rest].map((id) => `${facts[id][1]}: ${facts[id][2]}`);
  return `${lines.join("\n")}\n\n${question}`;
}

/** `doubt` is above `limit(evidence)` when the reply should stay inside. Each word carries its own doubt. */
export async function read({ text, evidence, question }, facts) {
  const { session, Tensor, tokenizer } = await load();
  const words = text.trim().split(/\s+/);
  const reply = words.join(" ").replace(/[▁<>]/g, "-"); // these mean something to the tokenizer
  const { ids } = tokenizer.encode(source(evidence, facts, question, reply), { text_pair: reply });
  const shape = [1, ids.length];
  const { marks } = await session.run({
    input_ids: new Tensor("int64", BigInt64Array.from(ids, BigInt), shape),
    attention_mask: new Tensor("int64", new BigInt64Array(ids.length).fill(1n), shape),
  });
  const pieces = tokenizer.tokenize(reply, { add_special_tokens: false });
  const own = Array.from(marks.data).slice(-1 - pieces.length, -1); // the last token closes the reply
  const strongest = own.toSorted((a, b) => b - a).slice(0, 3);
  let at = -1;
  const byWord = words.map((word) => ({ word, doubt: -Infinity }));
  pieces.forEach((piece, i) => {
    if (i === 0 || piece.startsWith("▁")) at += 1;
    if (byWord[at]) byWord[at].doubt = Math.max(byWord[at].doubt, own[i]);
  });
  return { ids, doubt: strongest.reduce((a, b) => a + b, 0) / strongest.length, words: byWord };
}
