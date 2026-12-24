import { detectAll } from "tinyld";
import { languageHints } from "../../../iz/src/language.mjs";

// Never infer the conversation language from files, the browser or buttons.
export function messageLanguage(input, established = false) {
  const { lang, sample } = languageHints(input, established);
  if (lang || !sample) return lang;
  const [first, second] = detectAll(sample, { only: ["tr", "en"] });
  // Require a larger lead before changing an ongoing conversation.
  if (
    first &&
    first.accuracy - (second?.accuracy ?? 0) >= (established ? 0.16 : 0.08)
  )
    return first.lang;
}

export function chooseLanguage(session, input) {
  const detected = input && messageLanguage(input, !!session.languageChosen);
  if (detected) {
    session.lang = detected;
    session.languageChosen = true;
  }
  return session.lang === "en" ? "en" : "tr";
}
