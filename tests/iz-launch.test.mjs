import { randomBytes } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import iz from "../api/iz.js";
import { ask, cards } from "../api/_utils/iz/ai.mjs";

test("Each context card uses a public portfolio record, without calling a model", async () => {
  for (const c of cards.filter((c) => c.art)) {
    for (const lang of ["tr", "en"]) {
      const result = await ask(
        { view: "project", context: c.id },
        {},
        "",
        lang,
      );
      assert.ok(result.text);
      assert.equal(result.text, c.summary[Number(lang === "en")]);
      assert.deepEqual(result.ids, [c.id]);
    }
  }
  await assert.rejects(
    ask({ view: "project", context: "unknown" }, {}, "", "en"),
    { status: 422 },
  );
});
test("Visitor and operator API restrictions are enforced before any database operation", async () => {
  process.env.VERCEL_ENV = "production";
  process.env.IZ_DATA_KEY = randomBytes(32).toString("hex");
  for (const [op, method, host, expect] of [
    ["history", "POST", "www.rezan.dev", 401],
    ["desk", "POST", "www.rezan.dev", 401],
    ["inbox", "GET", "www.rezan.dev", 401],
    ["catalog", "GET", "localhost", 404],
    ["ask", "POST", "www.rezan.dev", 403],
    ["activity", "GET", "www.rezan.dev", 405],
  ]) {
    let code,
      headers = {};
    const res = {
      status(n) {
        code = n;
        return this;
      },
      setHeader(k, v) {
        headers[k] = v;
      },
      json() {},
    };
    await iz({ method, headers: { host }, query: { op } }, res);
    assert.equal(code, expect, op);
    assert.match(headers["Cache-Control"], /no-store/);
  }
});
