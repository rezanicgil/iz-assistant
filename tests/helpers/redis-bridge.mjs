import http from "node:http";

// @vercel/kv speaks Upstash's REST protocol. This passes its commands to a
// local Redis, so İz can run without an Upstash account.
export function redisBridge(redis) {
  return http.createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const data = JSON.parse(raw);
      const encode = (x) =>
        Array.isArray(x)
          ? x.map(encode)
          : typeof x === "string" && req.headers["upstash-encoding"] === "base64"
            ? Buffer.from(x).toString("base64")
            : x;
      const one = async (c) => ({ result: encode(await redis.call(...c)) });
      let result = [];
      if (req.url === "/pipeline" || req.url === "/multi-exec") {
        for (const c of data) result.push(await one(c));
      } else result = await one(data);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(result));
    } catch {
      res.writeHead(400).end();
    }
  });
}
