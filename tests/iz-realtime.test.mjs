import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import Redis from "ioredis";
import WS from "ws";
import notice from "../iz/data/notice.json" with { type: "json" };
import { redisBridge } from "./helpers/redis-bridge.mjs";

// Loopback-only integration test. No provider credentials, live accounts or model.
const port = Number(process.env.IZ_LOCAL_REDIS_PORT);
test(
  "Redis-backed socket, live takeover and reload",
  { skip: !port, timeout: 30000 },
  async (t) => {
    const marker = crypto.randomBytes(8).toString("hex");
    Object.assign(process.env, {
      VERCEL_ENV: "production",
      IZ_TEST_PREFIX: marker,
      IZ_DATA_KEY: crypto.randomBytes(32).toString("hex"),
      KV_REST_API_TOKEN: "local",
      REDIS_URL: "redis://127.0.0.1:" + port,
    });
    delete process.env.IZ_ANTHROPIC_API_KEY;
    const redis = new Redis(process.env.REDIS_URL, {
      retryStrategy: () => null,
    });
    const bridge = redisBridge(redis);
    bridge.listen(0, "127.0.0.1");
    await once(bridge, "listening");
    t.after(() => {
      redis.disconnect();
      bridge.closeAllConnections();
      bridge.close();
    });
    process.env.KV_REST_API_URL = "http://127.0.0.1:" + bridge.address().port;
    const { dispatch } = await import("../api/iz.js");
    const { default: socket } = await import("../api/iz-socket.js");
    const { get, put, random, clock, tag } =
      await import("../api/_utils/iz/core.mjs");
    const { desk, signal } = await import("../api/_utils/iz/live.mjs");
    const { ticket, redeem } = await import("../api/_utils/iz/realtime.mjs");
    await t.test(
      "studio desk authenticates every private route and binds socket tickets to the login",
      async () => {
        const { createSession, deleteSession } =
          await import("../api/_utils/auth.js");
        const { default: handler } = await import("../api/iz.js");
        const login = await createSession(),
          second = await createSession();
        const headers = {
          host: "www.rezan.dev",
          origin: "https://www.rezan.dev",
          cookie: "admin_session=" + login,
          "x-iz": "1",
          "content-type": "application/json",
        };
        const call = async (op, extra = {}) => {
          let code, body;
          await handler(
            {
              method: "POST",
              headers: { ...headers, ...extra },
              query: { op },
              body: { op: "socket" },
            },
            {
              setHeader() {},
              status(n) {
                code = n;
                return this;
              },
              json(data) {
                body = data;
              },
            },
          );
          return { code, body };
        };
        try {
          for (const op of ["desk", "history", "inbox"]) {
            for (const other of [
              { cookie: "" },
              { origin: "https://other.example" },
              { "x-iz": "" },
              { "content-type": "text/plain" },
            ]) {
              assert.equal((await call(op, other)).code, 401);
            }
          }
          const valid = await call("desk");
          assert.equal(valid.code, 200);
          assert.equal((await redeem(valid.body.token, headers)).id, "desk");
          const foreign = await call("desk");
          await assert.rejects(
            redeem(foreign.body.token, {
              ...headers,
              cookie: "admin_session=" + second,
            }),
            { status: 403 },
          );
          const pending = await call("desk");
          await deleteSession(login);
          await assert.rejects(redeem(pending.body.token, headers), {
            status: 403,
          });
          for (const op of ["desk", "history", "inbox"])
            assert.equal((await call(op)).code, 401);
        } finally {
          await Promise.all([deleteSession(login), deleteSession(second)]);
        }
      },
    );
    const entry = {
      read: true,
      version: notice.version,
      alias: "Ece",
      lang: "tr",
      archive: true,
    };
    const guided = { q: "Projeler", view: "project", context: "iz" };
    await t.test("Studio traffic is isolated across chat, feedback, mail and takeover", async () => {
      const { default: handler } = await import("../api/iz.js");
      const { default: check } = await import("../api/auth/check.js");
      const { createSession, deleteSession } = await import("../api/_utils/auth.js");
      const login = await createSession();
      const host = "www.rezan.dev", origin = "https://" + host;
      const admin = "admin_session=" + login;
      const code = random(), session = random();
      const browser = "__Host-iz=" + code + "." + tag("cookie:" + code);
      async function call(cookie, op, body, traffic) {
        const res = {
          headers: {},
          setHeader(k, v) { this.headers[k] = v; },
          status(n) { this.code = n; return this; },
          json(value) { this.value = value; },
        };
        await (op ? handler : check)({
          method: op ? "POST" : "GET", query: { op, traffic }, body,
          headers: { host, origin, cookie, "content-type": "application/json", "x-iz": "1" },
        }, res);
        return res;
      }
      try {
        assert.equal((await call("")).headers["Set-Cookie"], undefined);
        const mark = (await call(admin)).headers["Set-Cookie"][0].split(";")[0];
        const studio = admin + "; " + mark;
        const marked = browser + "; " + mark;
        const run = async (cookie, op, body, traffic) => {
          const res = await call(cookie, op, body, traffic);
          assert.equal(res.code, 200, op + " " + JSON.stringify(res.value?.detail));
          return res.value;
        };
        // Even identical visitor/session IDs remain independent in concurrent requests.
        const open = async (cookie, alias) => {
          await run(cookie, "entry", { ...entry, session, alias }, "tests");
          return run(cookie, "ask", { ...guided, session });
        };
        const [, answer] = await Promise.all([open(browser, "Ece"), open(marked, "Deneme")]);
        await run(marked, "vote", { session, turn: answer.turn, vote: 1 });
        await run(marked, "letter", { session, topic: "note", nonce: random(), acknowledged: true, body: "Deneme mesajı" });
        const read = (op, body, tests = false) => run(studio, op, body, tests ? "tests" : undefined);
        assert.equal((await call(mark, "history", {}, "tests")).code, 401);
        assert.equal((await read("inbox", {})).total, 0);
        assert.equal((await read("inbox", {}, true)).unread, 1);
        assert.equal((await read("desk", { op: "poll" })).available[0].name, "Ece");
        const sandbox = await read("desk", { op: "online" }, true);
        assert.equal(sandbox.available[0].name, "Deneme");
        assert.equal((await read("desk", { op: "poll" })).online, false);
        const ws = await read("desk", { op: "socket" }, true);
        assert.equal((await redeem(ws.token, { host, origin, cookie: studio })).tests, true);
        await run(marked, "finish", { session });
        await run(marked, "survey", { session, rating: 5, outcome: "yes" });
        const real = await read("history", {});
        const tests = await read("history", {}, true);
        assert.deepEqual(real.rooms.map(x => x.name), ["Ece"]);
        assert.deepEqual(tests.rooms.map(x => x.name), ["Deneme"]);
        assert.deepEqual([real.stats.rated, real.stats.up, real.stats.ended], [0, 0, 0]);
        assert.deepEqual([tests.stats.average, tests.stats.up, tests.stats.ended], [5, 1, 1]);
        await run(browser, "finish", { session });
      } finally {
        await deleteSession(login);
      }
    });
    await t.test("A new cookie does not reset the limits of a network address", async () => {
      const { default: handler } = await import("../api/iz.js");
      const { default: login } = await import("../api/auth/login.js");
      const host = "www.rezan.dev";
      const response = () => ({
        setHeader() {},
        status(n) { this.code = n; return this; },
        json(value) { this.value = value; },
      });
      // Every call is a new visitor who writes one message.
      async function letter(ip) {
        const code = random(), session = random();
        const cookie = "__Host-iz=" + code + "." + tag("cookie:" + code);
        const send = async (op, body) => {
          const res = response();
          await handler({
            method: "POST", query: { op }, body: { session, ...body },
            headers: {
              host, origin: "https://" + host, cookie, "x-iz": "1",
              "content-type": "application/json", "x-vercel-forwarded-for": ip,
            },
          }, res);
          return res.code;
        };
        assert.equal(await send("entry", { ...entry, archive: false }), 200);
        return send("letter", { topic: "note", nonce: random(), acknowledged: true, body: "Deneme mesajı" });
      }
      for (let n = 0; n < 20; n++) assert.equal(await letter("203.0.113.7"), 200);
      assert.equal(await letter("203.0.113.7"), 429);
      assert.equal(await letter("203.0.113.8"), 200);

      process.env.ADMIN_PASSWORD = "correct";
      t.after(() => delete process.env.ADMIN_PASSWORD);
      const attempt = async (password, ip) => {
        const res = response();
        await login({ method: "POST", body: { password }, headers: { "x-vercel-forwarded-for": ip } }, res);
        return res.code;
      };
      assert.equal(await attempt("correct", "203.0.113.7"), 200);
      for (let n = 0; n < 9; n++) assert.equal(await attempt("wrong", "203.0.113.7"), 401);
      assert.equal(await attempt("correct", "203.0.113.7"), 429);
      assert.equal(await attempt("correct", "203.0.113.8"), 200);
    });
    async function startChat(archive = true) {
      const ref = random(),
        browser = random();
      const doOp = (op, b = {}) => dispatch(op, b, ref, browser);
      await doOp("entry", { ...entry, archive });
      await doOp("ask", guided);
      return { ref, doOp };
    }
    await t.test(
      "chat language is negotiated before generation and restored across reloads",
      async (t) => {
        const { version } = await import("../api/_utils/iz/ai.mjs");
        const { doOp } = await startChat();
        const previous = globalThis.fetch;
        const prompts = [];
        let switchLanguage = false;
        // No real model credentials or requests. The mock only accepts the local
        // Redis bridge and the provider request we intercept here.
        process.env.IZ_ANTHROPIC_API_KEY = "test-only";
        t.after(() => {
          delete process.env.IZ_ANTHROPIC_API_KEY;
        });
        t.mock.method(globalThis, "fetch", async (url, init) => {
          if (String(url).startsWith(process.env.KV_REST_API_URL))
            return previous(url, init);
          assert.equal(String(url), "https://api.anthropic.com/v1/messages");
          const request = JSON.parse(init.body);
          prompts.push(request);
          return Response.json({
            usage: { input_tokens: 10, output_tokens: 12 },
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  scope: "relevant",
                  switchLanguage,
                  evidence: [],
                  resolution: "conversation",
                  action: "none",
                  meeting: "none",
                  text: "👋",
                }),
              },
            ],
          });
        });
        await doOp("language", { lang: "en" });
        await doOp("permission", { allow: true, version });
        const ask = (q, extra = {}) =>
          doOp("ask", { q, cloud: version, ...extra });
        assert.equal((await ask("Merhaba, ne yapıyorsun?")).lang, "tr");
        assert.match(prompts[0].system[0].text, /Respond in Turkish/);
        assert.equal((await ask("ok", { lang: "en" })).lang, "tr");
        assert.equal(
          (await ask("What kinds of products has he built?")).lang,
          "en",
        );
        assert.match(prompts[2].system[0].text, /Respond in English/);
        assert.equal(prompts[2].messages.length, 5);
        assert.equal((await doOp("ask", guided)).lang, "en");
        assert.equal(
          (
            await ask("by", {
              extracted: "Türkçe konuşabilir misiniz?",
              attachment: true,
            })
          ).lang,
          "en",
        );
        assert.equal(
          (await ask("Görsel hakkında ne düşünüyorsun?", { generated: true }))
            .lang,
          "en",
        );
        const restored = await doOp("resume");
        assert.equal(restored.lang, "en");
        assert.equal(restored.languageChosen, true);
        assert.equal(prompts.length, 5);
        assert.equal((await ask("Rezan İngilizce konuşuyor mu?")).lang, "tr");
        assert.ok(
          prompts
            .at(-1)
            .output_config.format.schema.required.includes("switchLanguage"),
        );
        switchLanguage = true;
        const mixed = await ask("Deneyimini İngilizce özetler misin?");
        assert.equal(mixed.lang, "en");
        assert.equal((await doOp("resume")).lang, "en");
        assert.equal((await ask("ok")).lang, "en");
        assert.equal((await ask("What does he do?")).lang, "en");
        assert.ok(
          !prompts
            .at(-1)
            .output_config.format.schema.required.includes("switchLanguage"),
        );
        assert.equal((await ask("Describe his role in Turkish.")).lang, "tr");
        assert.equal(prompts.length, 10);
        await doOp("language", { lang: "tr" });
        assert.equal((await doOp("resume")).lang, "tr");
        await assert.rejects(doOp("language", { lang: "de" }), { status: 422 });
        await doOp("finish");
      },
    );
    await t.test(
      "a voice check is scoped to the transcribed turn and only its text and source reach history",
      async (t) => {
        const { version } = await import("../api/_utils/iz/ai.mjs");
        const { history } = await import("../api/_utils/iz/records.mjs");
        const { ref, doOp } = await startChat();
        const previous = globalThis.fetch;
        const prompts = [];
        let resolution = "voice_check";
        process.env.IZ_ANTHROPIC_API_KEY = "test-only";
        t.after(() => {
          delete process.env.IZ_ANTHROPIC_API_KEY;
        });
        t.mock.method(globalThis, "fetch", async (url, init) => {
          if (String(url).startsWith(process.env.KV_REST_API_URL))
            return previous(url, init);
          assert.equal(String(url), "https://api.anthropic.com/v1/messages");
          prompts.push(JSON.parse(init.body));
          return Response.json({
            usage: { input_tokens: 10, output_tokens: 12 },
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  scope: "relevant",
                  evidence: [],
                  resolution,
                  action: "none",
                  meeting: "none",
                  switchLanguage: false,
                  text: "Simulated answer",
                }),
              },
            ],
          });
        });
        const ask = (q, extra = {}) =>
          doOp("ask", { q, cloud: version, ...extra });
        const voice = { voice: true };
        await assert.rejects(ask("Hello", voice), { status: 428 });
        await doOp("permission", { version, allow: true });
        await assert.rejects(ask("test@example.org", voice), { status: 422 });
        const q = "Mikrofonu deniyorum, sesim ulaşıyor mu?";
        const check = await ask(q, voice);
        assert.match(check.text, /seni dinliyorum/);
        assert.equal(check.kind, "chat");
        assert.equal(prompts.length, 1);
        const options = () =>
          prompts.at(-1).output_config.format.schema.properties.resolution.enum;
        assert.ok(options().includes("voice_check"));
        assert.match(
          prompts[0].system[0].text,
          /transcribed on the visitor's device/,
        );
        assert.equal(JSON.parse(prompts[0].messages.at(-1).content).message, q);
        resolution = "voice_unclear";
        assert.match((await ask("Firh, kerm", voice)).text, /tam anlayamadım/);
        resolution = "voice_check";
        assert.match(
          (await ask("Does my microphone work?", voice)).text,
          /listening/,
        );
        resolution = "conversation";
        const typed = await ask("What is his background?");
        assert.equal(typed.text, "Simulated answer");
        assert.ok(!options().includes("voice_check"));
        const file = await ask("See the file", {
          ...voice,
          attachment: true,
          extracted: "sample",
        });
        assert.ok(!options().includes("voice_unclear"));
        assert.equal(file.text, "Simulated answer");
        const detail = await history({ ref });
        const clips = detail.items.filter((m) => m.voice);
        assert.equal(clips.length, 3);
        assert.equal(clips[0].text, q);
        assert.ok(
          clips.every((m) => m.by === "visitor" && !m.audio && !m.mime),
        );
        assert.deepEqual(Object.keys(clips[0]).sort(), [
          "at",
          "by",
          "id",
          "text",
          "voice",
        ]);
        await doOp("finish");
      },
    );
    await t.test(
      "standalone language controls need no AI permission and survive reload",
      async () => {
        const { doOp } = await startChat();
        const english = await doOp("ask", { q: "İngilizce konuş" });
        assert.equal(english.engine, "navigation");
        assert.equal(english.lang, "en");
        assert.match(english.text, /continue in English/);
        const restored = await doOp("resume");
        assert.equal(restored.lang, "en");
        assert.equal(restored.ai, false);
        assert.equal(restored.turns.at(-1).result.text, english.text);
        assert.equal((await doOp("ask", guided)).lang, "en");
        for (const extra of [
          { attachment: true },
          { photo: "invalid" },
          { extracted: "gizli" },
          { generated: true },
        ])
          await assert.rejects(doOp("ask", { q: "Türkçe konuş", ...extra }), {
            status: 428,
          });
        assert.equal((await doOp("resume")).lang, "en");
        const turkish = await doOp("ask", { q: "Please switch to Turkish." });
        assert.equal(turkish.lang, "tr");
        assert.match(turkish.text, /Türkçe devam/);
        assert.equal((await doOp("resume")).lang, "tr");
        await doOp("finish");
      },
    );
    const listed = async (ref) =>
      (await desk({ op: "poll" })).available.find((x) => x.ref === ref);
    await t.test(
      "a background chat stays in one list and can be joined until the visitor deadline",
      async () => {
        const { ref, doOp } = await startChat();
        const first = await listed(ref);
        assert(first.deadline - clock() > 295);
        await doOp("live", { op: "away" });
        assert.equal((await listed(ref)).deadline, first.deadline);
        await doOp("live", { op: "presence" });
        await doOp("live", { op: "away" });
        const { joined, rooms, available } = await desk({ op: "join", ref });
        assert(!available.some((x) => x.ref === ref));
        assert.equal(
          rooms.find((x) => x.room === joined).deadline,
          first.deadline,
        );
        await assert.rejects(desk({ op: "join", ref }), { status: 409 });
        const { exclusive } = await import("../api/_utils/iz/core.mjs");
        // An immediate reply can overlap the operator's typing signal.
        let sent;
        await exclusive(ref, async () => {
          sent = desk({
            op: "say",
            room: joined,
            text: "Merhaba",
            nonce: random(),
          });
          await new Promise((done) => setTimeout(done, 45));
        });
        await sent;
        const back = await doOp("resume");
        assert.equal(back.live.items.at(-1).text, "Merhaba");
        assert.equal((await get("session:" + ref)).deadline, first.deadline);
        await desk({ op: "end", room: joined });
        await doOp("live", { op: "presence" });
        assert.equal(await listed(ref), undefined);
        await assert.rejects(doOp("resume"), { status: 410 });
        await doOp("finish");
      },
    );
    await t.test(
      "an explicit request replaces its bot listing and cancelling restores it once",
      async () => {
        const { ref, doOp } = await startChat();
        await desk({ op: "online" });
        const r = await doOp("live", {
          op: "request",
          text: "Görüşebilir miyiz?",
        });
        assert.equal(await listed(ref), undefined);
        assert.equal(
          (await desk({ op: "poll" })).rooms.filter((x) => x.room === r.room)
            .length,
          1,
        );
        await doOp("live", { op: "leave", room: r.room });
        assert(await listed(ref));
        await doOp("finish");
        assert.equal(await listed(ref), undefined);
      },
    );
    await t.test(
      "temporary, erased and expired chats cannot be claimed after switching tabs",
      async () => {
        for (const reason of ["temporary", "erase", "expired"]) {
          const { ref, doOp } = await startChat(reason !== "temporary");
          if (reason === "erase") await doOp("erase-history");
          await doOp("live", { op: "away" });
          await doOp("live", { op: "presence" });
          if (reason === "expired") {
            const data = await get("session:" + ref);
            await put("session:" + ref, { ...data, deadline: clock() }, 300);
            await assert.rejects(doOp("activity"), { status: 410 });
          } else assert.equal(await listed(ref), undefined);
          await assert.rejects(desk({ op: "join", ref }), { status: 409 });
          await doOp("finish");
        }
      },
    );
    await t.test(
      "delayed activity refreshes the index only up to the last interaction plus five minutes",
      async () => {
        const { ref, doOp } = await startChat();
        const data = await get("session:" + ref);
        await put("session:" + ref, { ...data, deadline: clock() + 20 }, 300);
        const before = clock();
        await doOp("activity", { elapsedMs: 13000 });
        const active = await listed(ref);
        assert(
          active.deadline >= before + 287 && active.deadline <= clock() + 287,
        );
        await doOp("live", { op: "away" });
        assert.equal((await listed(ref)).deadline, active.deadline);
        await doOp("finish");
      },
    );
    const id = random(),
      code = random(),
      visitor = tag("visitor:" + code);
    const run = (op, b = {}) => dispatch(op, b, id, visitor);
    await run("entry", entry);
    const first = await run("ask", {
      q: "Projeler",
      view: "project",
      context: "iz",
    });
    await t.test(
      "a reload preserves a guided turn and never extends the deadline",
      async () => {
        const s = await get("session:" + id);
        await put("session:" + id, { ...s, deadline: clock() + 34 }, 300);
        const snapshot = await run("resume");
        assert(snapshot.remaining <= 34 && snapshot.remaining >= 30);
        assert.equal(snapshot.turns[0].result.text, first.text);
        assert((await get("session:" + id)).deadline <= clock() + 34);
      },
    );
    const host = "www.rezan.dev",
      origin = "https://" + host,
      cookie = "__Host-iz=" + code + "." + tag("cookie:" + code);
    await t.test(
      "short-lived tickets require the same browser and cannot be replayed",
      async () => {
        const headers = { host, origin, cookie };
        const tok = await run("socket");
        assert.equal((await redeem(tok.token, headers)).id, id);
        await assert.rejects(redeem(tok.token, headers), { status: 403 });
        await assert.rejects(
          redeem((await run("socket")).token, { host, origin }),
          { status: 403 },
        );
        await assert.rejects(redeem((await ticket("desk")).token, headers), {
          status: 403,
        });
      },
    );
    socket.listen(0, "127.0.0.1");
    await once(socket, "listening");
    const client = new WS("ws://127.0.0.1:" + socket.address().port, {
      origin,
      headers: { host, cookie },
    });
    t.after(() => {
      client.terminate();
      socket.close();
    });
    await once(client, "open");
    const next = () =>
      once(client, "message", { signal: AbortSignal.timeout(3000) }).then(
        ([raw]) => JSON.parse(raw.toString()),
      );
    const ready = next();
    client.send(JSON.stringify(await run("socket")));
    assert.equal((await ready).event, "ready");
    await t.test("test sockets receive only test notifications", async (t) => {
      const { withTraffic } = await import("../api/_utils/iz/core.mjs");
      const { wake } = await import("../api/_utils/iz/realtime.mjs");
      const sandbox = new WS("ws://127.0.0.1:" + socket.address().port, {
        origin, headers: { host, cookie },
      });
      t.after(() => sandbox.terminate());
      await once(sandbox, "open");
      const ack = once(sandbox, "message");
      sandbox.send(JSON.stringify(await withTraffic(true, () => ticket(id, visitor))));
      assert.equal(JSON.parse((await ack)[0]).event, "ready");
      const unexpected = [];
      const collect = data => unexpected.push(JSON.parse(data));
      client.on("message", collect);
      const testChange = once(sandbox, "message", { signal: AbortSignal.timeout(3000) });
      await withTraffic(true, () => wake("availability"));
      assert.equal(JSON.parse((await testChange)[0]).event, "change");
      client.off("message", collect);
      assert.deepEqual(unexpected, []);
      sandbox.on("message", collect);
      const realChange = next();
      await wake(id);
      assert.equal((await realChange).event, "change");
      assert.deepEqual(unexpected, []);
    });
    await run("live", { op: "presence" });
    const change = next();
    const { joined } = await desk({ op: "join", ref: id });
    assert.deepEqual(await change, { event: "change" });
    await t.test(
      "active handover survives reload, duplicates and cursor updates",
      async () => {
        const a = { op: "say", nonce: random(), room: joined, text: "Deneme" };
        await run("live", a);
        await run("live", a);
        const { live } = await run("resume");
        assert.equal(live.items.filter((x) => x.text === "Deneme").length, 1);
        assert.equal(live.state, "active");
        await signal("desk", {
          room: joined,
          read: live.items.at(-1).id,
          typing: true,
        });
        await signal("desk", { room: joined, read: 999, typing: false });
        const check = (await run("resume")).live.receipts.rezan;
        assert.equal(check.read, live.items.at(-1).id);
        assert.equal(check.delivered, check.read);
        assert.equal(check.typing, 0);
        await assert.rejects(signal(random(), { room: joined, typing: true }), {
          status: 404,
        });
      },
    );
    await t.test(
      "temporary, expired and ended chats cannot resume",
      async () => {
        const temp = random();
        await dispatch("entry", { ...entry, archive: false }, temp, visitor);
        await assert.rejects(dispatch("resume", {}, temp, visitor), {
          status: 410,
        });
        await put(
          "session:" + id,
          { ...(await get("session:" + id)), deadline: clock() - 1 },
          300,
        );
        await assert.rejects(run("resume"), { status: 410 });
        await run("finish");
        await assert.rejects(run("resume"), { status: 410 });
      },
    );
  },
);
