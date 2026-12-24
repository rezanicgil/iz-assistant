// Runs İz on this computer: the pages, the API, the socket and a local Redis.
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import Redis from "ioredis";
import { redisBridge } from "../tests/helpers/redis-bridge.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 3000);
const live = "www.rezan.dev";

process.env.REDIS_URL ||= "redis://127.0.0.1:6379";
// Chats are encrypted with this key. Without a fixed one they end with the process.
process.env.IZ_DATA_KEY ||= randomBytes(32).toString("hex");
// The API answers only on the live host, see forLiveHost().
process.env.VERCEL_ENV = "production";

const redis = new Redis(process.env.REDIS_URL, { retryStrategy: () => null });
redis.on("error", (error) => {
  console.error(`Redis is not reachable at ${process.env.REDIS_URL}: ${error.message || error.code}`);
  process.exit(1);
});
const bridge = redisBridge(redis).listen(0, "127.0.0.1");
await once(bridge, "listening");
process.env.KV_REST_API_URL = "http://127.0.0.1:" + bridge.address().port;
process.env.KV_REST_API_TOKEN = "local";

const { default: iz } = await import("../api/iz.js");
const { default: socket } = await import("../api/iz-socket.js");
const { createSession, setSessionCookie } = await import("../api/_utils/auth.js");

// The API checks the host and the origin of every request. Requests that came to
// this server from its own pages are passed on under the live host's name.
const own = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
function forLiveHost(req) {
  const { host, origin } = req.headers;
  if (!own.has(host)) return false;
  if (origin === "http://" + host) req.headers.origin = "https://" + live;
  req.headers.host = live;
  return true;
}

const types = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webp": "image/webp",
};
function file(res, path) {
  if (!existsSync(path) || !statSync(path).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
  createReadStream(path).pipe(res);
}
async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  // The parts of Vercel's response object that the API uses.
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (value) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(value));
  };
  if (!forLiveHost(req)) return res.writeHead(404).end();
  if (url.pathname === "/api/iz") {
    try {
      req.body = await body(req);
    } catch {
      return res.status(400).json({ detail: "invalid" });
    }
    req.query = Object.fromEntries(url.searchParams);
    return iz(req, res);
  }
  if (url.pathname === "/") return file(res, join(root, "dev/index.html"));
  if (url.pathname === "/desk") {
    // The site asks for a password here. This server only listens on this computer.
    setSessionCookie(res, await createSession());
    return file(res, join(root, "dev/desk.html"));
  }
  file(res, join(root, "public", normalize(decodeURIComponent(url.pathname))));
});
server.on("upgrade", (req, connection, head) => {
  if (new URL(req.url, "http://localhost").pathname !== "/api/iz-socket" || !forLiveHost(req))
    return connection.destroy();
  socket.emit("upgrade", req, connection, head);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Visitor: http://localhost:${port}`);
  console.log(`Desk:    http://localhost:${port}/desk`);
  if (!process.env.IZ_ANTHROPIC_API_KEY)
    console.log("IZ_ANTHROPIC_API_KEY is not set. İz answers its menu, but not free questions.");
});
