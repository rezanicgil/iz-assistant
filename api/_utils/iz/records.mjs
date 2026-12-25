import {
  db,
  key,
  clock,
  ttl,
  requireOk,
  text,
  name,
  hex,
  random,
  rate,
  tag,
  exclusive,
  get,
  put,
  indexed,
  remove,
  list,
  invited,
  interviewIssue,
  offensive,
  privateText,
} from "./core.mjs";
import { budget } from "./budget.mjs";

export const event = (type, extra = {}) => ({
  by: "event",
  at: clock(),
  text: "",
  event: type,
  ...extra,
});
export const message = (by, text, extra = {}) => ({
  by,
  at: clock(),
  text,
  ...extra,
});
export async function archive(id, ...items) {
  if (!items.length) return;
  const rec = await get("saved:" + id);
  if (!rec || rec.until <= clock()) return;
  const changed = items.map((item, i) => ({ ...item, id: rec.seq + i + 1 }));
  rec.seq += changed.length;
  rec.items.push(...changed);
  rec.at = clock();
  await save(id, rec);
}
export async function save(id, obj) {
  const left = obj.until - clock();
  if (left > 0)
    await Promise.all([
      put("saved:" + id, obj, left),
      indexed("summary", id, summary(obj), left),
    ]);
}
export async function enter(id, alias, b) {
  const existing = await get("session:" + id);
  requireOk(!existing?.closed, 410);
  const s = {
    name: alias,
    archive: b.archive === true,
    agreed: clock(),
    version: b.version,
    lang: existing?.languageChosen ? existing.lang : b.lang === "en" ? "en" : "tr",
    languageChosen: !!existing?.languageChosen,
    ...(existing?.ticket
      ? {
          ticket: existing.ticket,
          meetingStage: existing.meetingStage,
          invite: existing.invite,
          expires: existing.expires,
        }
      : {}),
  };
  if (s.archive) {
    const record = (await get("saved:" + id)) || {
      room: id,
      at: clock(),
      until: clock() + ttl,
      seq: 0,
      items: [],
    };
    await save(id, { ...record, name: alias });
  } else await clearHistory(id);
  await keep(id, s);
  return { ok: true };
}
// Only a short-lived eligibility marker survives inactivity. No conversation content.
export async function keep(id, s, elapsedMs = 0) {
  if (s.closed) {
    await put("session:" + id, s, 900);
    return;
  }
  // Batched activity reports describe a past interaction. Do not add the
  // batching delay to the visitor's idle period, or shorten newer activity.
  const now = clock();
  const age = Number.isFinite(elapsedMs)
    ? Math.max(0, Math.min(300, Math.floor(elapsedMs / 1000)))
    : 0;
  s.deadline = Math.max(s.deadline || 0, now + 300 - age);
  await Promise.all([
    put("session:" + id, s, Math.max(1, s.deadline - now)),
    put("eligibility:" + id, { version: s.version, archive: s.archive }, 1200),
  ]);
}
export async function clearHistory(id) {
  await Promise.all([
    remove("saved", id),
    remove("summary", id),
    remove("present", id),
  ]);
}
// Only an owned, saved interview can issue a calendar capability.
export function interviewResult(s, record) {
  delete s.invite;
  delete s.expires;
  s.ticket = record.ticket;
  const issue = interviewIssue(record.role, record.body);
  s.issue = issue;
  s.meetingStage = issue ? "details" : invited() ? "ready" : "unavailable";
  if (s.meetingStage === "ready") {
    s.invite = random();
    s.expires = clock() + 600;
  }
  return {
    ticket: record.ticket,
    stage: s.meetingStage,
    issue,
    invitation: s.invite,
  };
}
export async function savedInterview(id, s, ticket) {
  requireOk(hex(ticket) && s.ticket === ticket, 404);
  const record = await get("mail:" + ticket);
  requireOk(record?.owner === id && record.topic === "interview", 404);
  return record;
}
export async function mail(id, b, s, visitor) {
  requireOk(
    b.acknowledged === true &&
      hex(b.nonce) &&
      ["job", "interview", "project", "note", "collaboration"].includes(
        b.topic,
      ),
  );
  const type = b.topic,
    editing = b.ticket !== undefined;
  const ticket = tag("letter:" + id + ":" + b.nonce);
  if (editing)
    requireOk(
      type === "interview" && ticket === b.ticket && s.ticket === ticket,
      404,
    );
  const job = ["interview", "job"].includes(type);
  const letter = {
    topic: type,
    name: name(b.name),
    body: text(b.body, 2000, type === "interview" ? 2 : 3),
    role: text(b.role ?? "", 100, job ? 2 : 0),
    company: text(b.company ?? "", 100),
    workplace: ["hybrid", "remote", "onsite"].includes(b.workplace)
      ? b.workplace
      : "",
    reply: text(b.reply ?? "", 200, job ? 5 : 0),
  };
  if (letter.reply)
    requireOk(/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(letter.reply));
  requireOk(!offensive(letter.name, true) && !offensive(letter.body));
  return exclusive(
    "mail:" + ticket,
    async () => {
      let record = await get("mail:" + ticket);
      if (editing)
        requireOk(record?.owner === id && record.topic === "interview", 404);
      if (record) requireOk(record.owner === id && record.topic === type, 409);
      // Retries are idempotent. Edits keep the same inbox item and original expiry.
      const changed =
        editing && Object.keys(letter).some((k) => record[k] !== letter[k]);
      if (!record || changed) {
        await rate("letter:" + visitor, 8, 3600);
        const at = record?.at ?? clock();
        record = { ...letter, ticket, at, owner: id, opened: false };
        await indexed("mail", ticket, record, at + ttl - clock());
      }
      if (type === "interview") s.interviewNonce = b.nonce;
      return type === "interview" ? interviewResult(s, record) : { ticket };
    },
    true,
  );
}
export async function withdraw(id, b, s) {
  requireOk(hex(b.ticket));
  const existing = await get("mail:" + b.ticket);
  requireOk(existing?.owner === id, 404);
  await remove("mail", b.ticket);
  if (s.ticket === b.ticket) {
    delete s.invite;
    delete s.ticket;
    delete s.interviewNonce;
    delete s.meetingStage;
    delete s.expires;
  }
  return { ok: true };
}
export async function inbox(b) {
  if (b.ticket) {
    requireOk(hex(b.ticket));
    await exclusive("mail:" + b.ticket, async () => {
      const selected = await get("mail:" + b.ticket);
      if (selected && !selected.opened)
        await indexed(
          "mail",
          b.ticket,
          { ...selected, opened: true },
          selected.at + ttl - clock(),
        );
    });
  }
  const items = await list("mail", 500);
  const unread = items.filter((l) => !l.opened).length;
  if (b.summary) return { unread };
  const records = items.filter(
    (l) => !b.topic || b.topic === "all" || b.topic === l.topic,
  );
  const offset = Number.isSafeInteger(b.offset) ? Math.max(0, b.offset) : 0;
  const selected = items.find((l) => l.ticket === b.ticket) || null;
  return {
    letters: records
      .slice(offset, offset + 50)
      .map(({ ticket, at, topic, opened, name, role, company }) => ({
        ticket,
        at,
        topic,
        opened,
        name,
        role,
        company,
      })),
    selected,
    unread,
    total: records.length,
    more: records.length > offset + 50,
  };
}
function summary(rec) {
  const items = rec.items,
    events = items.filter((x) => x.event),
    score = rec.experience;
  const count = items.length - events.length;
  return {
    name: rec.name,
    room: rec.room,
    at: rec.at,
    count,
    events: events.length,
    rating: score?.rating ?? null,
    up: items.filter((x) => x.vote === 1).length,
    down: items.filter((x) => x.vote === -1).length,
    pauses: events.filter((x) => x.event === "pause").length,
    joined: +events.some((x) => x.event === "joined"),
    requested: +events.some((x) => x.event === "request"),
    ended: +(
      events.some((x) =>
        ["ended", "live_ended", "left", "idle"].includes(x.event),
      ) || !!rec.idle
    ),
    found: +(score?.outcome === "yes"),
    partial: +(score?.outcome === "part"),
  };
}
export async function history(b) {
  if (b.ref) {
    requireOk(hex(b.ref));
    const rec = await get("saved:" + b.ref);
    requireOk(rec, 404);
    if (
      !rec.items.some((x) => x.event === "ended" || x.event === "idle") &&
      rec.at + 300 <= clock() &&
      !(await get("session:" + b.ref))
    ) {
      rec.items.push({ ...event("idle"), id: rec.seq + 1, at: rec.at + 300 });
    }
    const all = rec.items.filter((item) => !b.before || item.id < b.before);
    return {
      ...summary(rec),
      experience: rec.experience || null,
      items: all.slice(-100),
      more: all.length > 100,
    };
  }
  const records = await list("summary", 1000);
  const rows = records
    .filter((r) => r.count || r.events || r.rating)
    .sort((a, b) => b.at - a.at);
  const rated = rows.filter((r) => r.rating);
  const temp = await list("ratings", 1000);
  const scores = [...rated, ...temp.filter((r) => r.rating)];
  const sum = (arr, k) => arr.reduce((v, o) => v + (o[k] || 0), 0);
  const stats = {
    total: rows.length,
    messages: sum(rows, "count"),
    rated: scores.length,
    average: scores.length ? sum(scores, "rating") / scores.length : null,
  };
  for (const k of [
    "up",
    "down",
    "pauses",
    "joined",
    "requested",
    "ended",
    "partial",
    "found",
  ])
    stats[k] = sum(rows, k);
  for (const k of ["up", "down", "partial", "found"]) stats[k] += sum(temp, k);
  if (b.stats_only) return { ...stats, aiBudget: await budget() };
  const offset = Number.isSafeInteger(b.offset) ? Math.max(0, b.offset) : 0;
  const filtered =
    b.group === "rated"
      ? rated
      : b.group === "paused"
        ? rows.filter((x) => x.pauses)
        : rows;
  return {
    stats,
    rooms: filtered.slice(offset, offset + 50),
    more: filtered.length > offset + 50,
  };
}
export async function feedback(id, b, op, s) {
  const r = s.archive ? await get("saved:" + id) : null;
  if (op === "forget") {
    if (r) {
      delete r.experience;
      r.items.forEach((m) => delete m.vote);
      await save(id, r);
    }
    await remove("ratings", id);
    delete s.memory;
  } else if (op === "vote") {
    requireOk(
      [-1, 0, 1].includes(b.vote) && hex(b.turn) && s.turns?.includes(b.turn),
    );
    if (r) {
      const found = r.items.find((m) => m.turn === b.turn);
      if (found) {
        found.vote = b.vote;
        await save(id, r);
      }
    } else {
      const record = (await get("ratings:" + id)) || {
        votes: {},
        until: clock() + ttl,
      };
      record.votes[b.turn] = b.vote;
      record.up = Object.values(record.votes).filter((v) => v === 1).length;
      record.down = Object.values(record.votes).filter((v) => v === -1).length;
      await indexed("ratings", id, record, record.until - clock());
    }
  } else {
    requireOk(
      s.closed &&
        Number.isSafeInteger(b.rating) &&
        b.rating >= 1 &&
        b.rating <= 5,
    );
    const comment = text(b.comment ?? "", 600);
    requireOk(
      !comment ||
        (b.consent === true &&
          !privateText(comment) &&
          !offensive(comment) &&
          !/(https?:|www\.)/i.test(comment)),
    );
    const survey = {
      rating: b.rating,
      outcome: ["yes", "part", "no"].includes(b.outcome) ? b.outcome : "",
      tags: Array.isArray(b.tags)
        ? b.tags
            .filter((x) => typeof x === "string" && /^[a-z]{1,20}$/.test(x))
            .slice(0, 6)
        : [],
      comment,
      at: clock(),
    };
    if (r) {
      r.experience = survey;
      await save(id, r);
    } else {
      const record = (await get("ratings:" + id)) || {
        votes: {},
        until: clock() + ttl,
      };
      await indexed(
        "ratings",
        id,
        {
          ...record,
          rating: survey.rating,
          found: +(survey.outcome === "yes"),
          partial: +(survey.outcome === "part"),
          experience: survey,
        },
        record.until - clock(),
      );
    }
  }
  return { ok: true };
}
