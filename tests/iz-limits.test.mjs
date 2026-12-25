import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import notice from "../iz/data/notice.json" with { type: "json" };
import { redisBridge } from "./helpers/redis-bridge.mjs";

// The few Redis commands a question needs, kept in memory. Nothing leaves the machine and no model is called.
const rows = new Map();
function memory() {
  const run = {
    GET: k => rows.get(k) ?? null,
    MGET: (...ks) => ks.map(k => rows.get(k) ?? null),
    SET: (k, v, ...rest) => (rest.some(x => /^nx$/i.test(x)) && rows.has(k) ? null : (rows.set(k, v), "OK")),
    DEL: (...ks) => ks.filter(k => rows.delete(k)).length,
    INCR: k => (rows.set(k, String(Number(rows.get(k) ?? 0) + 1)), Number(rows.get(k))),
    EXPIRE: () => 1,
    ZREM: () => 0,
    EVAL: (script, _, k, value) => {
      if (script.includes("'INCR'")) return run.INCR(k);
      if (/'del'/i.test(script)) return rows.get(k) === value ? run.DEL(k) : 0;
      throw Error(script);
    },
  };
  return { call: async (command, ...args) => run[command.toUpperCase()](...args) };
}

const bridge = redisBridge(memory());
before(async () => {
  bridge.listen(0, "127.0.0.1");
  await once(bridge, "listening");
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    IZ_TEST_PREFIX: "limits",
    IZ_DATA_KEY: crypto.randomBytes(32).toString("hex"),
    KV_REST_API_TOKEN: "local",
    KV_REST_API_URL: "http://127.0.0.1:" + bridge.address().port,
  });
  delete process.env.IZ_ANTHROPIC_API_KEY;
});
after(() => {
  bridge.closeAllConnections();
  bridge.close();
});

test("deleting the cookie does not buy more questions", async () => {
  const { default: handler } = await import("../api/iz.js");
  const { random, tag } = await import("../api/_utils/iz/core.mjs");

  async function visitor(ip) {
    const code = random(), session = random();
    const send = async (op, body) => {
      let status;
      await handler({
        method: "POST", query: { op }, body: { session, ...body },
        headers: {
          host: "www.rezan.dev", origin: "https://www.rezan.dev", "x-iz": "1",
          cookie: "__Host-iz=" + code + "." + tag("cookie:" + code),
          "content-type": "application/json", "x-vercel-forwarded-for": ip,
        },
      }, { setHeader() {}, status(n) { status = n; return this; }, json() {} });
      return status;
    };
    assert.equal(await send("entry", { alias: "Deneme", read: true, version: notice.version, archive: false }), 200);
    return () => send("ask", { q: "İngilizce konuş" });
  }

  // Twenty questions, a new cookie, twenty more. 350 is about what a day's budget pays for.
  let answered = 0;
  attack: while (answered < 350) {
    const ask = await visitor("203.0.113.7");
    for (let n = 0; n < 20; n++) {
      const status = await ask();
      if (status === 429) break attack;
      assert.equal(status, 200);
      answered += 1;
    }
  }
  assert.equal(answered, 100);
  assert.equal(await (await visitor("203.0.113.8"))(), 200);
});

test("the game about lies has its own limit and answers only this site", async () => {
  const { default: handler } = await import("../api/iz.js");
  const { key, tag } = await import("../api/_utils/iz/core.mjs");
  const send = async (headers, method = "POST", text = "") => {
    let status;
    await handler({
      method, query: { op: "attempt" }, body: { project: "poppy", lang: "en", text },
      headers: {
        host: "www.rezan.dev", origin: "https://www.rezan.dev", "x-iz": "1",
        "content-type": "application/json", "x-vercel-forwarded-for": "203.0.113.20", ...headers,
      },
    }, { setHeader() {}, status(n) { status = n; return this; }, json() {} });
    return status;
  };
  assert.equal(await send({}, "GET"), 405);
  assert.equal(await send({ origin: "https://example.com" }), 403);
  assert.equal(await send({ "x-iz": undefined }), 403);
  // An empty sentence counts for its address only, so the model stays asleep and the game stays open.
  for (let n = 0; n < 60; n++) assert.equal(await send({}), 422);
  assert.equal(await send({}), 429);
  assert.equal(await send({ "x-vercel-forwarded-for": "203.0.113.21" }), 422);
  assert.equal(rows.get(key("rate:attempt")), undefined);

  // Every limit alone is enough, before the model opens.
  for (const [counter, used] of [["attempt", 600], ["attempt-month", 4000], ["attempt-network-day:" + tag("203.0.113.22"), 120]]) {
    rows.set(key("rate:" + counter), String(used));
    assert.equal(await send({ "x-vercel-forwarded-for": "203.0.113.22" }, "POST", "It won a prize."), 429, counter);
    rows.set(key("rate:" + counter), "0");
  }
});
