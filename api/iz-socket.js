import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import Redis from "ioredis";
import { topic, redeem, studioSession } from "./_utils/iz/realtime.mjs";
import { signal } from "./_utils/iz/live.mjs";
import { rate, tag, requireOk, withTraffic } from "./_utils/iz/core.mjs";

const server = http.createServer((req, res) => res.writeHead(426).end());
const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: 1024,
  perMessageDeflate: false,
});
let subscriber, ready;
function subscribe() {
  if (ready) return ready;
  const redis = (subscriber = new Redis(
    process.env.REDIS_URL || process.env.KV_URL,
    {
      lazyConnect: true,
      enableReadyCheck: false,
      connectTimeout: 4000,
      retryStrategy: () => null,
    },
  ));
  redis.on("error", () => {});
  redis.on("message", (channel, to) => {
    if (channel !== topic) return;
    const tests = to.startsWith("tests:");
    if (tests) to = to.slice(6);
    for (const ws of sockets.clients)
      if (
        ws.readyState === WebSocket.OPEN &&
        !!ws.identity?.tests === tests &&
        (ws.identity?.id === to || to === "availability")
      )
        ws.send('{"event":"change"}');
  });
  redis.once("end", () => {
    if (subscriber !== redis) return;
    ready = subscriber = null;
    for (const ws of sockets.clients) ws.close(1012);
  });
  return (ready = redis.connect().then(() => redis.subscribe(topic)));
}

server.on("upgrade", (req, socket, head) => {
  const { host, origin } = req.headers;
  if (
    process.env.VERCEL_ENV !== "production" ||
    !["www.rezan.dev", "rezan.dev"].includes(host) ||
    !(
      origin === "https://" + host ||
      /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)
    )
  )
    return socket.destroy();
  sockets.handleUpgrade(req, socket, head, (ws) => {
    let verifying = false,
      busy = false,
      pending,
      count = 0;
    const timeout = setTimeout(() => ws.terminate(), 8000);
    const tick = setInterval(() => {
      if (!count) ws.terminate();
      count = 0;
    }, 35000);
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearTimeout(timeout);
      clearInterval(tick);
      if (!sockets.clients.size && subscriber) {
        const old = subscriber;
        subscriber = ready = null;
        old.disconnect();
      }
    });
    ws.on("message", async (raw, binary) => {
      try {
        requireOk(!binary && ++count < 85, 429);
        const msg = JSON.parse(raw.toString());
        if (!ws.identity) {
          requireOk(!verifying);
          verifying = true;
          await rate(
            "upgrade:" +
              tag(
                req.headers["x-vercel-forwarded-for"] ||
                  req.headers["x-real-ip"] ||
                  "direct",
              ),
            240,
            60,
          );
          const identity = await redeem(msg.token, req.headers);
          if (ws.readyState !== WebSocket.OPEN) return;
          await subscribe();
          if (ws.readyState !== WebSocket.OPEN) return;
          clearTimeout(timeout);
          ws.identity = identity;
          ws.send('{"event":"ready"}');
        } else if (msg.op === "ping") {
          if (ws.identity.id === "desk" && ws.identity.visitor)
            requireOk(
              (await studioSession(req.headers)) === ws.identity.visitor,
              403,
            );
          ws.send('{"event":"pong"}');
        } else if (msg.op === "signal") {
          pending = msg;
          if (busy) return;
          busy = true;
          try {
            while (pending && ws.readyState === WebSocket.OPEN) {
              const next = pending;
              pending = null;
              if (ws.identity.id === "desk" && ws.identity.visitor)
                requireOk(
                  (await studioSession(req.headers)) === ws.identity.visitor,
                  403,
                );
              await withTraffic(ws.identity.tests, () => signal(ws.identity.id, next));
            }
          } catch (error) {
            if (![404, 409].includes(error.status)) throw error;
          } finally {
            busy = false;
          }
        }
      } catch {
        ws.close(1008);
      }
    });
  });
});
export default server;
