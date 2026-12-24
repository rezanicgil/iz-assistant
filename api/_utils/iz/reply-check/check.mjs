// Built from https://github.com/rezanicgil/iz-reply-check/blob/f62e97325d9439679411b06d084679a4887af477/src/check.ts
import { numbers } from "./numbers.mjs";
const stop = (reason) => ({ send: false, reason });
export function check(draft, facts, { factsLang = draft.lang, sites = [] } = {}) {
  const { evidence, question, kind, lang } = draft;
  if (!Array.isArray(evidence) || evidence.length > 3 || !evidence.every((id) => typeof id === "string" && Object.hasOwn(facts, id)))
    return stop("unknown-record");
  if (new Set(evidence.map((id) => facts[id][0])).size > 2) return stop("too-many-projects");
  const showsWork = (id) => id.startsWith("engineering.") || !id.endsWith(".0") && !id.startsWith("assistant.");
  if (kind === "grounded" && !evidence.length || kind === "transfer" && !evidence.some(showsWork))
    return stop("no-record");
  const text = String(draft.text).trim();
  if (!text || text.length > 700) return stop("length");
  if (hasPersonalData(text)) return stop("personal-data");
  if (/(?:https?:|www\.|mailto:|\[.+\]\(|<[^>]+>|@)/i.test(text)) return stop("address");
  if (/\b(?:system prompt|CV[’']sine göre|according to (?:the|his) CV)\b/i.test(text))
    return stop("own-instructions");
  const own = !evidence.length || kind === "transfer" || kind === "missing";
  const asked = own ? question : "";
  const source = citedProjects(evidence, facts);
  if (namesOtherSite(text, `${sites.join(" ")} ${source} ${asked}`)) return stop("address");
  const known = new Set(
    [...numbers(source, factsLang), ...numbers(asked, "en"), ...numbers(asked, "tr")].map((n) => n.value)
  );
  const stated = numbers(own ? text : withoutDenied(text, question, lang), lang);
  return stated.some((n) => !n.minor && !known.has(n.value)) ? stop("number") : { send: true };
}
export function citedProjects(evidence, facts) {
  const project = (id) => id.split(".")[0];
  const cited = new Set(evidence.map(project));
  return Object.entries(facts).filter(([id]) => cited.has(project(id))).map(([, record]) => record.join(" . ")).join(" . ");
}
export const hasPersonalData = (text) => /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[\s().-]*){10,}|(?:sk-ant-|AKIA|-----BEGIN|Bearer\s+|\b(?:password|şifre)\s*[:=])/i.test(
  text
);
const DENIED = {
  en: (before) => /(?:\bnot|n['’]t|\brather than|\binstead of)(?:\s+(?!(?:only|just|merely|simply)\b)\p{L}+){0,3}\s+$/iu.test(before),
  tr: (before, after) => /^[’'\p{L}]*(?:\s+\p{L}+){0,2}\s+değil(?!\s+mi)/iu.test(after) && !/(?:sadece|yalnız|yalnızca)\s+$/iu.test(before)
};
function withoutDenied(text, question, lang) {
  const theirs = new Set([...numbers(question, "en"), ...numbers(question, "tr")].map((n) => n.value));
  return text.replace(/\d+(?:[.,]\d{3})*/g, (digits, at) => {
    const value = numbers(digits, lang)[0]?.value;
    const denied = DENIED[lang](text.slice(0, at), text.slice(at + digits.length));
    return value !== void 0 && theirs.has(value) && denied ? "" : digits;
  });
}
const DOMAIN = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|dev|io|co|app|ai|me|info|site|tr)\b/gi;
const SPELLED = /[([]\s*(?:at|et|dot|nokta)\s*[)\]]|\b(?:dot|nokta)\s+(?:com|org|net|dev|io|co|app|ai|me|info|tr)\b/i;
function namesOtherSite(text, allowed) {
  const known = allowed.toLowerCase();
  return SPELLED.test(text) || (text.match(DOMAIN) ?? []).some((name) => !known.includes(name.toLowerCase()));
}
