// High-information tokens help where character statistics have little signal.
// These are language markers, not intents. No answers depend on the vocabulary.
const vocabulary = (words) => new Set(words.trim().split(/\s+/));
const tr = vocabulary(`
  merhaba merhabalar selam selamlar sa slm mrb nasilsin nasilsiniz naber
  gunaydin iyi aksamlar evet hayir tamam tesekkurler tesekkur lutfen ben bana
  benim sen sana senin biz bizim bize onun bir bu su da de ve veya icin ile
  var yok mi mu misin musun nasil neden ne neler nerede nerden nereden kim
  kimdir hangi kac zaman kadar cok sey daha peki ya mesela acaba goster anlat
  istiyorum olur yapar yapiyor calisiyor goruselim iletisim teklif deneyim
  yazilim
`);
const en = vocabulary(`
  hi hello hey howdy greetings morning yes no thanks please i me my we us our
  you your he him his she they their it its a an the this that here there and
  or for with about of in on to at from can could would will should does do
  did are am has have what where when why who which how much many show tell
  want need help work job interview meeting resume hire call english
`);
// Product names and stand-alone stack terms occur in both languages.
const neutral = vocabulary(`
  rezan icgil iz poppy deskminute tatilzu adalara linkedin github cv pdf
  ok okay okey by bye bb thx lol haha wow cool nice hmm
  ios android api ai web java react native typescript javascript node js go
  python flutter backend frontend full stack fullstack developer freelance
  saas istanbul
`);
// Courtesy and filler alone are weak evidence in an ongoing exchange.
const reaction = vocabulary(`
  hi hello hey yes no thank thanks you very much great good sure amazing
  selam merhaba evet hayir tamam sag ol tesekkurler tesekkur ederim
  cok iyi guzel harika aynen peki super gunler aksamlar
`);
const question = vocabulary(
  "kim kimdir neden nedir ne nasil nerede hangi when where why who what how",
);
function fold(word) {
  return word.normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i");
}

// A stand-alone control can be handled exactly like the language button.
// Match the entire utterance. Quoted text, negations, third-person questions
// and messages with an additional task must go through normal conversation.
export function languageCommand(input) {
  const value = fold(input.trim().toLowerCase())
    .replace(/[.!?,:;…]+$/u, "")
    .replace(/[, ]+/g, " ")
    .replace(/^(?:iz |please |lutfen |bundan sonra |artik )+/, "")
    .replace(/ (?:please|lutfen|from now on)$/, "");
  const tr = value.match(
    /^(?:bana |benimle )?(ingilizce|turkce)(?:ye)? (?:konus|yaz|cevap ver|yanit ver|yanitla|gec|gecelim|gecebilir miyiz|devam et|devam edelim|devam edebilir miyiz|konusalim|konusabilir mi(?:yiz|sin|siniz)|konusur musun|yazar misin|cevap verir misin|yanit verir misin|olsun)$/,
  );
  const en = value.match(
    /^(?:(?:can|could|would) (?:we|you) (?:please )?|let['’]?s )?(?:(?:speak|reply|respond|answer|write|chat|talk|continue)(?: (?:to|with) me)?(?: in)?|switch to|use) (english|turkish)$/,
  );
  const target =
    tr?.[1] ??
    en?.[1] ??
    value.match(/^(?:in )?(english|turkish|ingilizce|turkce)$/)?.[1];
  if (target)
    return target === "english" || target === "ingilizce" ? "en" : "tr";
}

// A visitor can ask a substantive question in one language and explicitly
// request the answer in the other. Only the visitor's own text is eligible.
export function alternativeLanguage(q, lang) {
  const text = fold(q.toLowerCase()).replace(
    /(?:https?:\/\/|www\.)\S+|^>.*$|\x60[^\x60]*\x60|“[^”]*”|"[^"]*"/gmu,
    " ",
  );
  if (lang === "tr" && /\b(?:english|ingilizce(?:ye)?)\b/.test(text))
    return "en";
  if (lang === "en" && /\b(?:turkish|turkce(?:ye)?)\b/.test(text)) return "tr";
}

export function languageHints(input, established = false) {
  const requested = languageCommand(input);
  if (requested) return { lang: requested };
  let score = 0;
  const tokens =
    input
      .normalize("NFC")
      .toLowerCase()
      .replace(/\u0307/g, "")
      .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/gu, " ")
      .replace(/^>.*$|\x60[^\x60]*\x60|“[^”]*”|"[^"]*"/gmu, " ")
      .replace(/\b(\p{L})\.(\p{L})\.?(?!\p{L})/gu, "$1$2")
      .replace(/['’](?:s|re|ve|d|ll|t|m)\b/gu, " ")
      .replace(
        /['’](?:a|e|i|ı|u|ü|in|ın|un|ün|nin|nın|nun|nün|de|da|den|dan|le|la|yi|yı|yu|yü)(?!\p{L})/gu,
        () => {
          score++;
          return " ";
        },
      )
      .match(/\p{L}+/gu) ?? [];
  const words = [];
  let substantive = false;
  let interrogative = false;
  for (const word of tokens) {
    const key = fold(word).replace(/(.)\1{2,}/g, "$1");
    if (neutral.has(key) || /^(?:o+k+(?:a+y+)?|by+e*|h[am]+)$/.test(key))
      continue;
    words.push(word);
    if (!reaction.has(key)) substantive = true;
    if (question.has(key)) interrogative = true;
    if (tr.has(key)) score++;
    else if (en.has(key)) score--;
    else if (
      /[çğıöşü]/u.test(word) ||
      /(?:ler|lar|leri|lari|mesi|masi|iyor|iyoruz|misiniz|abilir|ebilir)$/.test(
        key,
      )
    )
      score++;
  }
  const sample = words.join(" ");
  if (sample.length < 2) return {};
  // Once a language is established, isolated words and short ambiguous
  // reactions should never flip the conversation.
  if (established) {
    if (!substantive || tokens.length < 2) return {};
    if (!interrogative && (new Set(words).size < 2 || sample.length < 6))
      return {};
  }
  if (
    score &&
    (!established || interrogative || words.length >= 3 || Math.abs(score) >= 2)
  )
    return { lang: score > 0 ? "tr" : "en" };
  if (!established || (words.length >= 3 && sample.length >= 12))
    return { sample };
  return {};
}
