import { validateSession } from "../auth.js";
import { db, key, hex, random, requireOk, seal, unseal, tag, testTraffic } from "./core.mjs";

// Only opaque invalidations cross instance boundaries. The HTTPS endpoint
// authorizes every snapshot and message. Socket signals are scoped separately.
export const topic = key("changes");
export async function wake(to) {
  try {
    await db.publish(topic, testTraffic() ? "tests:" + to : to);
  } catch {
    /* heartbeat reconciles missed notifications */
  }
}

export async function ticket(id, visitor) {
  const token = random(),
    name = "socket:" + tag(token);
  await db.set(key(name), seal(name, { id, visitor, tests: testTraffic() }), { ex: 20 });
  return { token };
}
export function visitorFromCookie(cookie = "") {
  const match = cookie.match(
    /(?:^|;\s*)__Host-iz=([0-9a-f]{48})\.([0-9a-f]{48})(?:;|$)/,
  );
  return match && tag("cookie:" + match[1]) === match[2]
    ? tag("visitor:" + match[1])
    : null;
}
export async function studioSession(headers) {
  if (!headers.host || headers.origin !== "https://" + headers.host)
    return null;
  const token = (headers.cookie || "").match(
    /(?:^|;\s*)admin_session=([0-9a-f]{64})(?:;|$)/,
  )?.[1];
  return token && (await validateSession(token))
    ? tag("studio:" + token)
    : null;
}
export async function redeem(token, headers) {
  requireOk(hex(token), 403);
  const name = "socket:" + tag(token);
  const auth = unseal(name, await db.getdel(key(name)));
  requireOk(auth, 403);
  if (auth.id === "desk" && auth.visitor)
    requireOk((await studioSession(headers)) === auth.visitor, 403);
  else if (auth.id === "desk")
    requireOk(/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(headers.origin), 403);
  else
    requireOk(
      hex(auth.id) &&
        headers.origin === "https://" + headers.host &&
        auth.visitor === visitorFromCookie(headers.cookie),
      403,
    );
  return auth;
}
