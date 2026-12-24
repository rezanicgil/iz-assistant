// Built from https://github.com/rezanicgil/iz-reply-check/blob/f62e97325d9439679411b06d084679a4887af477/src/numbers.ts
const WORDS = {
  en: {
    small: {
      zero: 0,
      one: 1,
      first: 1,
      two: 2,
      second: 2,
      twice: 2,
      three: 3,
      third: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9
    },
    large: {
      ten: 10,
      eleven: 11,
      twelve: 12,
      thirteen: 13,
      fourteen: 14,
      fifteen: 15,
      sixteen: 16,
      seventeen: 17,
      eighteen: 18,
      nineteen: 19,
      twenty: 20,
      thirty: 30,
      forty: 40,
      fifty: 50,
      sixty: 60,
      seventy: 70,
      eighty: 80,
      ninety: 90,
      dozen: 12,
      dozens: 12,
      decade: 10,
      decades: 10
    },
    scale: {
      hundred: 100,
      hundreds: 100,
      thousand: 1e3,
      thousands: 1e3,
      million: 1e6,
      millions: 1e6,
      billion: 1e9,
      billions: 1e9
    }
  },
  tr: {
    small: { s\u0131f\u0131r: 0, bir: 1, iki: 2, \u00FC\u00E7: 3, d\u00F6rt: 4, be\u015F: 5, alt\u0131: 6, yedi: 7, sekiz: 8, dokuz: 9 },
    large: {
      yirmi: 20,
      otuz: 30,
      k\u0131rk: 40,
      elli: 50,
      altm\u0131\u015F: 60,
      yetmi\u015F: 70,
      seksen: 80,
      doksan: 90,
      d\u00FCzine: 12
    },
    scale: { bin: 1e3, milyon: 1e6, milyar: 1e9 }
  }
};
const EXACT = { on: 10, onlarca: 10, y\u00FCz: 100, y\u00FCzlerce: 100 };
const SUFFIX = "(?:[\u0131iu\xFC]|[ae]|[\u0131iu\xFC]n|[dt][ae]n?|l[\u0131iu\xFC]k|l[ae]rce|[\u0131iu\xFC]?nc[\u0131iu\xFC])?";
const stem = (list, end) => new RegExp(`^(${Object.keys(list).join("|")})${end}$`, "u");
const TR = {
  small: stem(WORDS.tr.small, "\\p{L}{0,9}"),
  large: stem(WORDS.tr.large, SUFFIX),
  scale: stem(WORDS.tr.scale, SUFFIX)
};
function meaning(word, next, lang) {
  if (lang === "en") {
    for (const kind of ["small", "large", "scale"])
      if (Object.hasOwn(WORDS.en[kind], word))
        return { kind, value: WORDS.en[kind][word] };
    return null;
  }
  if (word === "y\xFCz" && next === "y\xFCze") return null;
  if (Object.hasOwn(EXACT, word))
    return { kind: EXACT[word] === 100 ? "scale" : "large", value: EXACT[word] };
  for (const kind of ["large", "scale", "small"]) {
    const found = word.match(TR[kind]);
    if (found) return { kind, value: WORDS.tr[kind][found[1]] };
  }
  return null;
}
export function numbers(sentence, lang) {
  const tokens = [
    ...sentence.toLocaleLowerCase(lang).replace(/\b(?:[23][db]|b2b)\b/g, " ").matchAll(/\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+|\p{L}+/gu)
  ];
  const found = [];
  let run = null;
  const close = () => {
    if (run) found.push({ value: run.sum + run.part, minor: run.words && run.sum + run.part < 10 });
    run = null;
  };
  tokens.forEach((token, i) => {
    const text = token[0];
    const before = tokens[i - 1];
    const joined = before && /^[\s-]+$/.test(token.input.slice(before.index + before[0].length, token.index));
    if (!joined) close();
    if (/^\d/.test(text)) {
      close();
      run = { sum: 0, part: Number(text.replace(/[.,]/g, "")), words: false };
      return;
    }
    const word = meaning(text, tokens[i + 1]?.[0], lang);
    if (!word) return close();
    if (word.kind === "scale") {
      run ??= { sum: 0, part: 0, words: true };
      if (word.value === 100) run.part = (run.part || 1) * 100;
      else {
        run.sum += (run.part || 1) * word.value;
        run.part = 0;
      }
      return;
    }
    const room = word.kind === "small" ? 10 : 100;
    if (run && (!run.words || run.part % room || !run.part && !run.sum)) close();
    run ??= { sum: 0, part: 0, words: true };
    run.part += word.value;
  });
  close();
  return found;
}
