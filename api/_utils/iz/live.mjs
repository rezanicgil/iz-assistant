import {
  db,
  key,
  clock,
  get,
  put,
  remove,
  indexed,
  list,
  exclusive,
  hex,
  requireOk,
  random,
  rate,
  text,
} from "./core.mjs";
import { message, event, archive } from "./records.mjs";
import { ticket, wake } from "./realtime.mjs";
const enabled = (r) => ["active", "waiting"].includes(r?.state);
export async function isOnline() {
  return !!(await db.exists(key("online")));
}
export async function busy(id) {
  return enabled(await get("rooms:" + id));
}
const projection = (r) => ({
  room: r.room,
  name: r.name,
  items: r.items,
  state: r.state,
  receipts: r.receipts || {},
});
// A chat belongs to the desk until its visitor deadline. Tab visibility and
// WebSocket availability affect delivery, never eligibility for takeover.
const current = (s) => s && !s.closed && !s.liveEnded && s.deadline > clock();
export async function syncDesk(id, s) {
  if (!current(s)) return;
  const room = await get("rooms:" + id);
  if (enabled(room)) {
    if (room.deadline !== s.deadline || (room.saved && !s.archive)) {
      room.saved = s.archive;
      room.deadline = s.deadline;
      await indexed("rooms", id, room, s.deadline - clock());
      await wake("desk");
    }
    return;
  }
  if (!s.archive || !s.turns?.length) return;
  await indexed(
    "present",
    id,
    {
      ref: id,
      name: s.name,
      deadline: s.deadline,
      turn: s.turns.at(-1),
    },
    s.deadline - clock(),
  );
  await wake("desk");
}
async function write(id, r, ...items) {
  for (const item of items) {
    r.seq = (r.seq || 0) + 1;
    r.items.push({ ...item, id: r.seq });
  }
  r.items = r.items.slice(-90);
  await indexed("rooms", id, r, enabled(r) ? r.deadline - clock() : 65);
  await archive(id, ...items);
  await Promise.all([wake("desk"), wake(id)]);
  if (!enabled(r))
    await indexed("recent", r.room, { name: r.name, ...items.at(-1) }, 90);
}
// Read and delivery cursors only advance for messages actually in this
// room. Neither receipt updates nor typing renew the visitor's session.
export async function signal(id, b) {
  requireOk(hex(b.room));
  const owner = id === "desk";
  await rate("signal:" + id, owner ? 240 : 90, 60);
  if (owner) {
    const found = (await list("rooms", 80)).find((r) => r.room === b.room);
    requireOk(found, 404);
    id = found.owner;
  }
  return exclusive(
    id,
    async () => {
      const [r, s] = await Promise.all([
        get("rooms:" + id),
        get("session:" + id),
      ]);
      requireOk(current(s) && enabled(r) && r.room === b.room, 404);
      const source = owner ? "rezan" : "visitor",
        target = owner ? "visitor" : "rezan";
      const valid = (n) =>
        Number.isInteger(n) &&
        n > 0 &&
        r.items.some((i) => i.id === n && i.by === target)
          ? n
          : 0;
      r.receipts ??= {};
      const previous = r.receipts[source] || {};
      const read = Math.max(previous.read || 0, valid(b.read));
      const delivered = Math.max(
        read,
        previous.delivered || 0,
        valid(b.delivered),
      );
      const typing =
        b.typing === true && r.state === "active" ? clock() + 4 : 0;
      if (
        read !== previous.read ||
        delivered !== previous.delivered ||
        typing !== previous.typing
      ) {
        r.receipts[source] = { read, delivered, typing };
        r.deadline = s.deadline;
        await indexed("rooms", id, r, s.deadline - clock());
        await wake(owner ? id : "desk");
      }
      return { ok: true };
    },
    true,
  );
}
export async function visitorLive(id, s, b) {
  const op = b.op;
  // Older widgets send away when hidden. Never remove a resumable chat.
  if (op === "away") return {};
  const r = await get("rooms:" + id);
  if (op === "status" && !enabled(r)) return { online: await isOnline() };
  if (op === "presence" && !enabled(r)) {
    if (s.liveEnded && r) return projection(r);
    // Backfill chats that started before the release, without refreshing them.
    if (
      s.archive &&
      s.turns?.length &&
      !(await db.exists(key("present:" + id)))
    )
      await syncDesk(id, s);
    return {};
  }
  if (op === "status" && enabled(r)) return projection(r);
  if (op === "request") {
    if (enabled(r)) return projection(r);
    requireOk(await isOnline(), 409);
    const room = {
      owner: id,
      name: s.name,
      room: random(),
      items: [],
      state: "waiting",
      saved: s.archive,
      deadline: clock() + 300,
    };
    await remove("present", id);
    await write(
      id,
      room,
      event("request"),
      message("visitor", text(b.text, 1000, 1)),
    );
    return projection(room);
  }
  requireOk(r && (op === "presence" || b.room === r.room), 404);
  if (
    op === "say" &&
    !r.items.some((i) => i.by === "visitor" && i.nonce === b.nonce)
  ) {
    requireOk(r.state === "active" && hex(b.nonce), 409);
    r.deadline = clock() + 300;
    if (r.receipts?.visitor) r.receipts.visitor.typing = 0;
    await write(
      id,
      r,
      message("visitor", text(b.text, 1000, 1), { nonce: b.nonce }),
    );
  } else if (op === "leave" && enabled(r)) {
    const waiting = r.state === "waiting";
    r.state = "closed";
    if (!waiting) s.liveEnded = true;
    await write(id, r, event(waiting ? "cancelled" : "left"));
  } else if (enabled(r)) {
    if (!(await isOnline())) {
      r.state = "unavailable";
      await write(id, r, event("disconnected"));
      await syncDesk(id, s);
    }
  }
  return projection(r);
}
export async function desk(b) {
  if (b.op === "socket") return ticket("desk");
  if (b.op === "signal") return signal("desk", b);
  let joined = "";
  if (b.op === "offline") await db.del(key("online"));
  else if (b.op === "online") await db.set(key("online"), 1, { ex: 22 });
  else await db.expire(key("online"), 22);
  if (["online", "offline"].includes(b.op)) await wake("availability");
  if (b.op === "join") {
    requireOk(hex(b.ref));
    await exclusive(
      b.ref,
      async () => {
        const s = await get("session:" + b.ref);
        requireOk(
          current(s) &&
            s.archive &&
            s.turns?.length &&
            (await get("present:" + b.ref)) &&
            !(await busy(b.ref)),
          409,
        );
        const room = {
          owner: b.ref,
          room: random(),
          name: s.name,
          items: [],
          state: "active",
          saved: true,
          deadline: s.deadline,
        };
        await db.set(key("online"), 1, { ex: 22 });
        await remove("present", b.ref);
        await write(b.ref, room, event("joined", { requested: false }));
        joined = room.room;
        await wake("availability");
      },
      true,
    );
  }
  if (["accept", "say", "end"].includes(b.op)) {
    const found = (await list("rooms", 80)).find((r) => r.room === b.room);
    requireOk(found, 404);
    await exclusive(
      found.owner,
      async () => {
        const r = await get("rooms:" + found.owner);
        const activeSession = await get("session:" + found.owner);
        requireOk(
          current(activeSession) && enabled(r) && r.room === found.room,
          409,
        );
        r.deadline = activeSession.deadline;
        if (b.op === "accept") {
          requireOk(r.state === "waiting", 409);
          await db.set(key("online"), 1, { ex: 22 });
          r.state = "active";
          await write(found.owner, r, event("joined", { requested: true }));
        } else if (b.op === "end") {
          const active = r.state === "active";
          r.state = active ? "closed" : "declined";
          if (active) {
            activeSession.liveEnded = true;
            await put(
              "session:" + found.owner,
              activeSession,
              Math.max(1, activeSession.deadline - clock()),
            );
          }
          await write(
            found.owner,
            r,
            event(active ? "live_ended" : "declined"),
          );
          if (!active) await syncDesk(found.owner, activeSession);
        } else if (
          !r.items.some((i) => i.by === "rezan" && i.nonce === b.nonce)
        ) {
          requireOk(r.state === "active" && hex(b.nonce), 409);
          if (r.receipts?.rezan) r.receipts.rezan.typing = 0;
          await write(
            found.owner,
            r,
            message("rezan", text(b.text, 1000, 1), { nonce: b.nonce }),
          );
        }
      },
      true,
    );
  }
  const [rooms, available, recent, online] = await Promise.all([
    list("rooms", 80),
    list("present", 80),
    list("recent", 15),
    isOnline(),
  ]);
  const now = clock();
  const live = rooms.filter(
    (r) => enabled(r) && (!r.deadline || r.deadline > now),
  );
  const taken = new Set(live.map((r) => r.owner));
  return {
    online,
    now,
    rooms: live.map((r) => ({
      ...projection(r),
      deadline: r.deadline,
      ref: r.saved ? r.owner : undefined,
    })),
    available: available.filter(
      (x) => !taken.has(x.ref) && (!x.deadline || x.deadline > now),
    ),
    recent,
    joined,
  };
}
