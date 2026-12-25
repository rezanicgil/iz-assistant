import {
  db,
  key,
  clock,
  requireOk,
  operator,
  invited,
  interview,
  hex,
  random,
  tag,
  rate,
  exclusive,
  put,
  get,
  remove,
  offensive,
  text,
  name,
  withTraffic,
  address,
  day,
} from "./_utils/iz/core.mjs";
import { isStudioTraffic } from "./_utils/studio-traffic.mjs";
import { languageCommand } from "../iz/src/language.mjs";
import { chooseLanguage } from "./_utils/iz/language.mjs";
import { cards, ask, version, voiceInput } from "./_utils/iz/ai.mjs";
import {
  enter,
  keep,
  event,
  message,
  archive,
  clearHistory,
  mail,
  withdraw,
  interviewResult,
  savedInterview,
  feedback,
  inbox,
  history,
} from "./_utils/iz/records.mjs";
import {
  desk,
  isOnline,
  busy,
  visitorLive,
  syncDesk,
} from "./_utils/iz/live.mjs";
import { accept, attempt } from "./_utils/iz/attempt.mjs";
import { ticket, wake, studioSession } from "./_utils/iz/realtime.mjs";
import { signal } from "./_utils/iz/live.mjs";
import notice from "../iz/data/notice.json" with { type: "json" };
export const config = { maxDuration: 40 };
const admin = new Set(["desk", "inbox", "history"]);
const paths = new Set([
  "entry",
  "resume",
  "socket",
  "signal",
  "activity",
  "finish",
  "permission",
  "language",
  "ask",
  "letter",
  "withdraw",
  "booking",
  "interview-status",
  "live",
  "erase-history",
  "forget",
  "survey",
  "vote",
]);
const seconds = () => clock();
// A new cookie costs nothing, so what costs money or fills the desk is also
// counted by network address. Homes, offices and mobile networks share one, so
// these limits are far above what the people behind it would use.
const perAddress = {
  entry: [60, 3600],
  ask: [100, day],
  letter: [20, 3600],
  request: [20, 3600],
  survey: [20, 3600],
  attempt: [60, 3600],
};
function costly(op, b) {
  if (op === "live") return b.op === "request" ? "request" : "";
  return op === "ask" && b.view ? "" : op;
}
export async function dispatch(op, b, id, visitor, now = seconds()) {
  const active = "session:" + id;
  let s = await get(active);
  if (!s && op === "finish" && b.idle === true)
    s = await get("eligibility:" + id);
  if (op === "entry") {
    requireOk(
      b.read === true &&
        b.version === notice.version &&
        typeof b.archive === "boolean",
      428,
    );
    await rate("entry:" + visitor, 12, 60);
    const alias = name(b.alias);
    if (offensive(alias, true)) {
      const n = await db.incr(key("alias:" + visitor));
      if (n === 1) await db.expire(key("alias:" + visitor), 120);
      if (n >= 3) {
        await put(
          "blocked:" + visitor,
          { until: now + 300, reason: "name" },
          300,
        );
        requireOk(false, 429, "name");
      }
      requireOk(false, 422, "alias");
    }
    return enter(id, alias, b);
  }
  requireOk(
    s &&
      s.version === notice.version &&
      (!s.closed ||
        ["forget", "finish", "survey", "erase-history"].includes(op)),
    410,
    "chat_ended",
  );
  if (op !== "finish" && !s.closed) {
    requireOk(
      s.deadline > clock() &&
        (!s.liveEnded ||
          (op === "live" && ["poll", "presence", "away"].includes(b.op)) ||
          op === "erase-history" ||
          op === "socket"),
      410,
      "chat_ended",
    );
  }
  if (op === "resume") {
    requireOk(s.archive && s.deadline > clock(), 410, "chat_ended");
    const room = await get("rooms:" + id);
    const live =
      room && ["active", "waiting"].includes(room.state)
        ? {
            room: room.room,
            state: room.state,
            name: room.name,
            items: room.items,
            receipts: room.receipts || {},
          }
        : null;
    requireOk(room?.items?.at(-1)?.event !== "live_ended", 410, "chat_ended");
    let interview;
    if (s.ticket && s.interviewNonce) {
      const record = await get("mail:" + s.ticket);
      if (record?.owner === id && record.topic === "interview") {
        const { name, reply, body, workplace, role, company } = record;
        interview = {
          name,
          reply,
          body,
          workplace,
          role,
          company,
          nonce: s.interviewNonce,
          receipt: {
            ticket: s.ticket,
            stage: s.meetingStage,
            invitation: s.invite,
            issue: s.issue || "",
          },
        };
      }
    }
    return {
      remaining: Math.max(0, s.deadline - clock()),
      name: s.name,
      lang: s.lang,
      languageChosen: !!s.languageChosen,
      ai: s.ai === true && s.aiVersion === version,
      turns: s.resume || [],
      live,
      interview,
    };
  }
  if (op === "socket") return ticket(id, visitor);
  const source = op === "ask" && voiceInput(b) ? { voice: true } : {};
  const passive =
    op === "live" && ["presence", "away", "status", "poll"].includes(b.op);
  if (!passive && ["ask", "letter", "live", "survey"].includes(op)) {
    const input =
      op === "ask"
        ? text(b.q ?? "") + " " + text(b.extracted ?? "", 3000)
        : op === "letter"
          ? [b.body, b.role, b.company, b.name]
              .filter((x) => typeof x === "string")
              .join(" ")
          : text(op === "survey" ? (b.comment ?? "") : (b.text ?? ""));
    if (offensive(input)) {
      await put(
        "blocked:" + visitor,
        { reason: "language", until: now + 300 },
        300,
      );
      const items = ["ask", "live"].includes(op)
        ? [message("visitor", input.trim(), { ...source, flagged: true })]
        : [];
      await archive(
        id,
        ...items,
        event("pause", { reason: "language", until: now + 300 }),
      );
      requireOk(false, 429, "language");
    }
  }
  let result = { ok: true };
  if (op === "language") {
    requireOk(b.lang === "tr" || b.lang === "en");
    s.lang = b.lang;
    // An explicit selection during an active session takes effect immediately.
    s.languageChosen = true;
    result = { lang: s.lang, languageChosen: true };
  } else if (op === "permission") {
    requireOk(b.version === version && typeof b.allow === "boolean", 428);
    s.ai = b.allow;
    s.aiAt = now;
    s.aiVersion = version;
    if (!s.ai) delete s.memory;
  } else if (op === "ask") {
    requireOk(!(await busy(id)), 409, "live");
    requireOk(!b.view || typeof b.view === "string");
    await rate("query:" + visitor, 50, 60);
    const q = text(b.q ?? "");
    const authored = !b.view && b.generated !== true;
    const lang = chooseLanguage(s, authored ? q : "");
    const localSwitch = authored && !b.attachment && !b.photo && !b.extracted && languageCommand(q);
    result = localSwitch
      ? {
          kind: "chat",
          engine: "navigation",
          ids: [],
          text: lang === "en"
            ? "Of course! Let’s continue in English."
            : "Tabii, Türkçe devam edelim.",
        }
      : await ask(b, s, visitor, lang);
    const en = s.lang === "en";
    if (result.kind === "live") {
      result.online = await isOnline();
      result.text = result.online
        ? en
          ? "Rezan is online. Would you like to chat?"
          : "Rezan şu an çevrimiçi. İstersen canlı sohbet isteyebilirsin."
        : en
          ? "Rezan is offline right now."
          : "Rezan şu an çevrimdışı.";
    }
    result.lang = s.lang;
    result.languageChosen = !!s.languageChosen;
    result.turn = random();
    if (s.archive) {
      const media = b.photo
        ? en
          ? "[Image]"
          : "[Görsel]"
        : b.extracted
          ? "[PDF]"
          : "";
      const at = clock() * 1000;
      s.resume = [
        ...(s.resume || []).slice(-29),
        {
          q: [q, media].filter(Boolean).join(" "),
          sent: now * 1000,
          received: at,
          key: result.turn,
          vote: 0,
          result,
        },
      ];
    }
    s.turns = [...(s.turns || []).slice(-29), result.turn];
    if (s.archive)
      await archive(
        id,
        message(
          "visitor",
          [q, b.extracted || "", b.photo ? (en ? "[Image]" : "[Görsel]") : ""]
            .filter(Boolean)
            .join("\n"),
          source,
        ),
        message("iz", result.text, { turn: result.turn }),
      );
  } else if (op === "finish") {
    if (!s.closed) {
      if (s.archive)
        await archive(id, event(b.idle === true ? "idle" : "ended"));
      await Promise.all([remove("present", id), remove("rooms", id)]);
      await wake("desk");
      s = { closed: true, archive: s.archive, version: s.version };
      await db.del(key("eligibility:" + id));
    }
  } else if (op === "letter") result = await mail(id, b, s, visitor);
  else if (op === "withdraw")
    result = await exclusive("mail:" + text(b.ticket, 48), () =>
      withdraw(id, b, s),
    );
  else if (op === "interview-status") {
    result = interviewResult(s, await savedInterview(id, s, b.ticket));
  } else if (op === "booking") {
    requireOk(
      hex(b.token) &&
        s.invite === b.token &&
        s.expires > now &&
        invited() &&
        s.meetingStage === "ready",
      410,
    );
    const record = await savedInterview(id, s, s.ticket);
    requireOk(interview(record.role, record.body), 410);
    result = { url: process.env.IZ_BOOKING_URL };
    if (s.archive) await archive(id, event("booking"));
  } else if (op === "live") {
    result = await visitorLive(id, s, b);
    if (passive) return result;
    if (b.op === "request" || b.op === "say") {
      result.lang = chooseLanguage(s, text(b.text, 1000, 1));
      result.languageChosen = !!s.languageChosen;
    }
  } else if (op === "erase-history") {
    await clearHistory(id);
    s.archive = false;
    delete s.resume;
  } else if (["forget", "survey", "vote"].includes(op))
    await feedback(id, b, op, s);
  if (op === "vote" && s.resume)
    for (const turn of s.resume) if (turn.key === b.turn) turn.vote = b.vote;
  if (!s.closed || op === "finish") {
    await keep(id, s, op === "activity" ? b.elapsedMs : 0);
    if (!s.closed) await syncDesk(id, s);
  } else if (op === "erase-history") await put(active, s, 900);
  if (op === "erase-history") await wake("desk");
  return result;
}
export default async function iz(req, res) {
  // Studio reads default to visitors, including on a marked browser. Public
  // requests cannot select their data set with a query string or body flag.
  const tests = admin.has(req.query.op)
    ? req.query.traffic === "tests"
    : isStudioTraffic(req.headers);
  return withTraffic(tests, () => handle(req, res));
}
/** The post about lies lets a reader write one. It needs no chat, no cookie and no paid model. */
async function game({ method, headers, body }) {
  requireOk(method === "POST", 405);
  requireOk(
    headers.origin === "https://" + headers.host &&
      headers["x-iz"] === "1" &&
      /^application\/json(?:;|$)/i.test(headers["content-type"] || ""),
    403,
  );
  requireOk(body && typeof body === "object" && Buffer.byteLength(JSON.stringify(body)) <= 2000, 413);
  if (process.env.VERCEL_ENV === "production") {
    const network = tag(address(headers));
    await rate("attempt-network:" + network, ...perAddress.attempt);
    await rate("attempt-network-day:" + network, 120, day);
    accept(body); // what the model never reads does not use up the game for others
    // The plan includes four hours of processor time a month, and every page of the site needs some of it.
    await rate("attempt", 600, day);
    await rate("attempt-month", 4000, 30 * day);
  }
  return attempt(body);
}
async function handle(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const op = req.query.op;
  try {
    if (op === "attempt") return res.status(200).json(await game(req));
    requireOk(
      ["www.rezan.dev", "rezan.dev"].includes(req.headers.host) &&
        process.env.VERCEL_ENV === "production",
      404,
    );
    requireOk(
      typeof op === "string" && ["catalog", ...admin, ...paths].includes(op),
      404,
    );
    if (admin.has(op)) {
      requireOk(req.method === "POST", 401);
      if (!operator(req.headers["x-iz-owner"])) {
        requireOk(
          req.headers["x-iz"] === "1" &&
            /^application\/json(?:;|$)/i.test(
              req.headers["content-type"] || "",
            ),
          401,
        );
        const bound = await studioSession(req.headers);
        requireOk(bound, 401);
        if (op === "desk" && req.body?.op === "socket")
          return res.status(200).json(await ticket("desk", bound));
      }
      requireOk(
        req.body && typeof req.body === "object" && !Array.isArray(req.body),
      );
      requireOk(Buffer.byteLength(JSON.stringify(req.body)) <= 15000, 413);
      const value =
        op === "desk"
          ? await desk(req.body)
          : op === "history"
            ? await history(req.body)
            : await inbox(req.body);
      return res.status(200).json(value);
    }
    const cookie = (req.headers.cookie || "").match(
      /(?:^|;\s*)__Host-iz=([0-9a-f]{48})\.([0-9a-f]{48})(?:;|$)/,
    );
    const hasCookie = cookie && tag("cookie:" + cookie[1]) === cookie[2];
    const code = hasCookie ? cookie[1] : random(),
      visitor = tag("visitor:" + code);
    if (op === "catalog") {
      requireOk(req.method === "GET", 405);
      if (!hasCookie)
        res.setHeader(
          "Set-Cookie",
          "__Host-iz=" +
            code +
            "." +
            tag("cookie:" + code) +
            "; HttpOnly; Secure; Path=/; SameSite=Strict",
        );
      const blocked = await get("blocked:" + visitor);
      const enabled = !!process.env.IZ_ANTHROPIC_API_KEY;
      return res.status(200).json({
        ai: enabled,
        cloud: enabled ? version : null,
        cards,
        cooldown: blocked ? Math.max(0, blocked.until - clock()) : 0,
        pauseReason: blocked?.reason,
      });
    }
    requireOk(req.method === "POST", 405);
    requireOk(
      hasCookie &&
        req.headers.origin === "https://" + req.headers.host &&
        req.headers["x-iz"] === "1" &&
        /^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""),
      403,
    );
    const b = req.body;
    requireOk(b && typeof b === "object" && hex(b.session));
    requireOk(
      Buffer.byteLength(JSON.stringify(b)) <= (op === "ask" ? 880000 : 15000),
      413,
    );
    const id = tag("chat:" + visitor + ":" + b.session);
    const network = tag(address(req.headers));
    const read =
      op === "live" && ["presence", "poll", "status", "away"].includes(b.op);
    if (!read) {
      await rate("network:" + network, 400, 60);
      if (["entry", "ask", "letter", "live", "survey"].includes(op)) {
        const block = await get("blocked:" + visitor);
        if (block && block.until > clock())
          throw Object.assign(Error(block.reason), {
            status: 429,
            seconds: block.until - clock(),
          });
      }
      const action = costly(op, b);
      if (Object.hasOwn(perAddress, action))
        await rate(action + "-network:" + network, ...perAddress[action]);
    } else await rate("pulse:" + visitor, 100, 60);
    if (op === "signal") {
      const result = await signal(id, b);
      return res.status(200).json(result);
    }
    const run = () => dispatch(op, b, id, visitor);
    // Ticket issuance is read-only. Do not hold the conversation lock
    // while a second tab or a reconnect is establishing its channel.
    const result =
      op === "socket" ? await run() : await exclusive(id, run, true);
    return res.status(200).json(result);
  } catch (error) {
    if (op === "attempt" && !error.status) console.error("The game could not read a sentence:", error.message);
    const status =
      error.status &&
      [400, 401, 403, 404, 405, 409, 410, 413, 422, 428, 429, 503].includes(
        error.status,
      )
        ? error.status
        : 503;
    const detail = [
      "chat_ended",
      "language",
      "name",
      "busy",
      "live",
      "private",
      "queue",
      "alias",
    ].includes(error.message)
      ? error.message
      : "unavailable";
    if (detail === "chat_ended") res.setHeader("X-Iz-Ended", "1");
    if (status === 429) {
      const blocked = ["language", "name"].includes(detail);
      res.setHeader("Retry-After", String(blocked ? error.seconds || 300 : 15));
      if (blocked) {
        res.setHeader("X-Iz-Reason", detail);
        res.setHeader("X-Iz-Cooldown", String(error.seconds || 300));
      } else if (op === "ask") res.setHeader("X-Iz-AI-Wait", "queue");
    }
    return res.status(status).json({ detail });
  }
}
