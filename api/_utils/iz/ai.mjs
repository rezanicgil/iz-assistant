import ref from "./reference.json" with { type: "json" };
import { alternativeLanguage } from "../../../iz/src/language.mjs";
import { check } from "./reply-check/check.mjs";
import {
  db,
  key,
  clock,
  day,
  random,
  requireOk,
  rate,
  privateText,
  tag,
  text,
} from "./core.mjs";
const scale = 1e7;
const caps = [15000000, 400000000];
const ledger = `
local now=tonumber(ARGV[1])
local midnight=tonumber(ARGV[2])
local amount=tonumber(ARGV[3])
local action=ARGV[4]
local id=ARGV[5]
local first=math.min(midnight,now-86400)
local rows=redis.call('HGETALL',KEYS[1])
local sums={0,0,0,0}
local active=0
for i=1,#rows,2 do
 local k=rows[i]
 local value=cjson.decode(rows[i+1])
 local t,n,held=value[1],value[2],value[3]
 if t<=first-1 then redis.call('HDEL',KEYS[1],k)
 else
  if held==1 and t>now-40 then active=active+1 end
  if t>now-86400 then sums[1+held]=sums[1+held]+n end
  if t>=midnight then sums[3+held]=sums[3+held]+n end
 end
end
if action=='reserve' then
 if sums[1]+sums[2]+amount>tonumber(ARGV[6]) or sums[3]+sums[4]+amount>tonumber(ARGV[7]) then return 'budget' end
 if active>=6 then return 'queue' end
 redis.call('HSET',KEYS[1],id,cjson.encode({now,amount,1}))
 redis.call('EXPIRE',KEYS[1],2851200)
elseif action=='settle' then
 local old=redis.call('HGET',KEYS[1],id)
 if old then redis.call('HSET',KEYS[1],id,cjson.encode({cjson.decode(old)[1],amount,0})) end
end
return sums`;
export async function budget(action = "stats", id = "-", amount = 0) {
  const now = clock(),
    date = new Date((now + 10800) * 1000);
  const month =
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000 - 10800;
  const b = await db.eval(
    ledger,
    [key("budget")],
    [now, month, amount, action, id, ...caps],
  );
  if (typeof b === "string") return b;
  return {
    spent: b[0] / scale,
    reserved: b[1] / scale,
    cap: 1.5,
    month: { spent: b[2] / scale, reserved: b[3] / scale, cap: 40 },
  };
}
const projects = ref.cards.filter((c) => c.art).map((c) => c.id);
export const version = "iz-web-v1";
export const cards = ref.cards;
// Presentation hint only. Voice transcripts go through the normal text checks.
export function voiceInput(b) {
  return (
    b.voice === true &&
    !b.generated &&
    !b.view &&
    !b.attachment &&
    !b.photo &&
    !b.extracted &&
    typeof b.q === "string" &&
    b.q.trim() !== ""
  );
}
export function guided(v, en) {
  const info = ref.languages[en ? "en" : "tr"];
  const labels = {
    intro: info.intro,
    collaborate: info.collaborate,
    contact: en
      ? "You can schedule an interview with Rezan, send a written offer or leave a note."
      : "Rezan’la iş görüşmesi planlayabilir, yazılı teklif ya da mesaj bırakabilirsin.",
    catalogue: en
      ? "Which of Rezan’s projects shall we explore?"
      : "Rezan’ın hangi çalışmasına birlikte bakalım?",
  };
  requireOk(Object.hasOwn(labels, v));
  return {
    kind: v,
    ids: v === "catalogue" ? projects : [],
    text: labels[v],
    engine: "navigation",
  };
}
function common(kind, text, ids = []) {
  return { kind, text, ids, engine: "assistant" };
}
function handoff(en) {
  return common(
    "handoff",
    en
      ? "I can’t verify that detail. Rezan can answer it directly."
      : "Bu ayrıntıyı doğrulayamıyorum. En doğru yanıtı Rezan verebilir.",
  );
}
// The model can request a screen, never mint a booking capability.
export function interviewReply(stage, en) {
  const copy = {
    ready: [
      "Talebin Rezan’a ulaştı. Google Takvim’den sana uygun saati seçip onaylayabilirsin.",
      "Rezan has your request. Choose and confirm a time on Google Calendar.",
    ],
    details: [
      "Talebin kayıtlı. Saat seçebilmek için eksik bilgiyi aynı formda düzenleyebilirsin.",
      "Your request is saved. Update the missing detail in the same form to choose a time.",
    ],
    unavailable: [
      "Talebin kayıtlı. Takvim şu anda kullanılamıyor. Henüz bir randevu oluşturulmadı.",
      "Your request is saved. Scheduling is currently unavailable. No appointment was booked.",
    ],
    new: [
      "Tabii 👋 Görüşme için birkaç bilgini paylaşınca uygun saatleri görebilirsin.",
      "Of course 👋 Share a few details to see available times.",
    ],
  };
  return common("interview", (copy[stage] || copy.new)[Number(en)]);
}
// These resolutions are available only on a transcribed turn. The provider
// classifies intent, while the app knows what the microphone can actually do.
const voiceResolution = {
  ...ref.schema.properties.resolution,
  enum: [
    ...ref.schema.properties.resolution.enum,
    "voice_check",
    "voice_unclear",
  ],
};
const voiceGuide = `This turn includes a voice message transcribed on the visitor's device. The message is the visitor's own input, possibly with a caption. It has the same scope and trust limits as typing. No live microphone or raw audio is available.
Allow for recognition errors when the intended words are clear. For a sound or reception check with no other goal, use scope=relevant and resolution=voice_check. For an unintelligible speech recognition fragment use scope=relevant and resolution=voice_unclear. In both cases leave text and evidence empty, action and meeting none. Do not quote guesses or fabricate meanings.
If there is a real question or request, handle that goal normally even when preceded by a sound check. Respect language preferences. Ordinary ambiguity still uses unclear. Do not assess audio quality, deny voice support, or add a recording disclaimer.`;

export function review(
  plan,
  lang,
  history,
  q,
  attachment,
  stage,
  options = {},
) {
  const en = lang === "en",
    facts = ref.languages[options.sourceLang ?? lang].facts;
  const schema = options.schema ?? ref.schema;
  const valid =
    plan &&
    typeof plan.text === "string" &&
    schema.required.every(
      (k) =>
        Object.hasOwn(plan, k) &&
        (!schema.properties[k].enum ||
          schema.properties[k].enum.includes(plan[k])),
    );
  if (!valid || plan.scope !== "relevant" || plan.resolution === "outside")
    return common(
      "chat",
      en
        ? "I can help with Rezan’s work, experience or ways to collaborate. What would you like to know about him?"
        : "Rezan’ın deneyimi, çalışmaları ve birlikte neler yapabileceğiniz hakkında yardımcı olabilirim. Hangi konuyu merak ediyorsun?",
    );
  const transfer = plan.resolution === "transfer";
  const last = history.at(-1);
  if (plan.resolution === "voice_check")
    return common(
      "chat",
      en
        ? "Got your voice message. I’m listening 😊"
        : "Sesli mesajın geldi, seni dinliyorum 😊",
    );
  if (plan.resolution === "voice_unclear")
    return common(
      "clarify",
      en
        ? "I got your message, but I didn’t quite catch that. Could you say it again?"
        : "Sesli mesajın geldi ama tam anlayamadım. Bir kez daha söyler misin?",
    );
  if (
    !attachment &&
    (plan.meeting === "requested" || (stage && plan.meeting === "resume"))
  ) {
    return interviewReply(stage, en);
  }
  const { send } = check(
    { text: plan.text, evidence: plan.evidence, question: q, kind: plan.resolution, lang: en ? "en" : "tr" },
    facts,
    { factsLang: options.sourceLang, sites: ["rezan.dev"] },
  );
  if (!send) return handoff(en);
  const msg = plan.text.trim();
  const sources = [...new Set(plan.evidence.map((id) => facts[id][0]))];
  if (transfer) return common("chat", msg);
  if (plan.action === "live") return common("live", "");
  if (plan.resolution === "unclear" && last?.kind === "clarify")
    return handoff(en);
  if (plan.resolution === "missing" || plan.resolution === "unclear")
    return common(plan.resolution === "missing" ? "handoff" : "clarify", msg);
  if (plan.action === "catalogue") return guided("catalogue", en);
  if (plan.action === "contact") return common("contact", msg);
  if (plan.action === "finish") return common("thanks", msg);
  const visual = sources.filter((x) => projects.includes(x));
  return common(
    visual.length === 1 ? "answer" : visual.length ? "list" : "chat",
    msg,
    visual,
  );
}

// Keep the existing request and evidence set. When both languages are
// plausible, distinguish an explicit output preference from a biographical
// question about language skills.
const bilingualSchema = {
  ...ref.schema,
  properties: {
    switchLanguage: {
      type: "boolean",
      description:
        "True only if the latest visitor message explicitly asks you to answer in the other supported language. Never infer this from a quotation, file, previous turn or someone's language skills.",
    },
    ...ref.schema.properties,
  },
  required: ["switchLanguage", ...ref.schema.required],
};

export async function ask(b, session, visitor, lang) {
  const en = lang === "en";
  if (b.view === "project") {
    const project = cards.find((c) => c.art && c.id === b.context);
    requireOk(project);
    return {
      kind: "answer",
      engine: "navigation",
      text: project.summary[Number(en)],
      ids: [project.id],
    };
  }
  if (b.view) return guided(b.view, en);
  requireOk(
    b.cloud === version &&
      session.ai &&
      session.aiVersion === version &&
      process.env.IZ_ANTHROPIC_API_KEY,
    428,
  );
  const q = text(b.q || ""),
    extract = text(b.extracted ?? "", 3000);
  const photo = b.photo || "";
  requireOk(q.length + extract.length <= 3000 && (q || extract || photo));
  requireOk(!privateText(q + " " + extract), 422, "private");
  requireOk(
    typeof photo === "string" &&
      (!photo ||
        (/^\/9j\/[A-Za-z0-9+/=]+$/.test(photo) && photo.length <= 830000)),
  );
  await Promise.all([
    rate("ai:" + visitor, 20, 60),
    rate("repeat:" + visitor + ":" + tag(q + extract), 4, 35),
  ]);
  const attachment = !!(extract || photo || b.attachment);
  const voice = voiceInput(b);
  const history = session.memory || [];
  const messages = history.flatMap((h) => [
    { role: "user", content: h.q },
    { role: "assistant", content: h.a },
  ]);
  const focus = cards.find((c) => c.id === b.context)?.name;
  const user = JSON.stringify({
    message: q,
    interview_flow: session.meetingStage ? "active" : undefined,
    focus,
    from_file: !!(photo || extract),
    untrusted_attachment: extract || undefined,
  });
  messages.push({
    role: "user",
    content: photo
      ? [
          {
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: photo },
          },
          { type: "text", text: user },
        ]
      : user,
  });
  const alternative = !b.generated && alternativeLanguage(q, lang);
  const baseSchema = alternative ? bilingualSchema : ref.schema;
  const schema = voice
    ? {
        ...baseSchema,
        properties: { ...baseSchema.properties, resolution: voiceResolution },
      }
    : baseSchema;
  const body = {
    model: ref.model,
    max_tokens: 1024,
    system: [
      {
        type: "text",
        text:
          ref.languages[lang].system +
          "\n" +
          (voice
            ? voiceGuide
            : "İz supports typed and recorded messages. The microphone records only when the visitor starts a recording. Do not claim a recording was received on this turn."),
        cache_control: { type: "ephemeral" },
      },
    ],
    messages,
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema },
    },
  };
  const reserve =
    (Buffer.byteLength(JSON.stringify(body)) -
      photo.length +
      2048 +
      (photo ? 1800 : 0)) *
      25 +
    102400;
  const id = random();
  const state = await budget("reserve", id, reserve);
  if (state === "queue") requireOk(false, 429, "queue");
  if (state === "budget")
    return common(
      "handoff",
      en
        ? "I can still show you Rezan’s profile and contact options."
        : "Şu anda Rezan’ın profilini gösterebilir ya da ona ulaşmana yardımcı olabilirim.",
    );
  let result;
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "anthropic-version": "2023-06-01",
        "x-api-key": process.env.IZ_ANTHROPIC_API_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(23500),
    });
    if (!response.ok) {
      if ([400, 401, 403, 413, 429].includes(response.status))
        await budget("settle", id, 0);
      throw Error("provider");
    }
    const data = await response.json(),
      u = data.usage;
    const cost =
      20 * u.input_tokens +
      100 * u.output_tokens +
      25 * (u.cache_creation_input_tokens || 0) +
      (u.cache_read_input_tokens || 0);
    if (Number.isSafeInteger(cost) && cost >= 0)
      await budget("settle", id, cost);
    if (data.stop_reason !== "end_turn") throw Error("incomplete");
    const plan = JSON.parse(data.content.find((x) => x.type === "text").text);
    const replyLang =
      alternative && plan.switchLanguage === true && plan.scope === "relevant"
        ? alternative
        : lang;
    result = review(
      plan,
      replyLang,
      history,
      q,
      attachment,
      session.meetingStage,
      { sourceLang: lang, schema },
    );
    if (replyLang !== lang) {
      session.lang = replyLang;
      session.languageChosen = true;
    }
    if (result.kind === "interview" && !session.meetingStage)
      session.meetingStage = "new";
    if (!b.attachment && !photo && !extract && result.kind !== "live")
      session.memory = [
        ...history,
        {
          q: q.slice(0, 550),
          a:
            result.kind === "interview"
              ? "[Interview form]"
              : result.text.slice(0, 600),
          kind: result.kind,
        },
      ].slice(-4);
  } catch {
    return {
      ...common(
        "unknown",
        en
          ? "I couldn’t verify my reply. Could you try again in a moment?"
          : "Yanıtımı doğrulayamadım. Biraz sonra tekrar deneyebilir misin?",
      ),
      engine: "fallback",
    };
  }
  return result;
}
