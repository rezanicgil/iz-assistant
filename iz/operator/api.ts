import { trafficQuery } from "../../src/studioTraffic";
export { secret } from "../src/api";
export async function post(
  op: "desk" | "history" | "inbox",
  body: object,
  signal: AbortSignal,
) {
  const response = await fetch("/api/iz?op=" + op + trafficQuery(), {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "X-Iz": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (response.status === 401)
    window.dispatchEvent(new Event("iz:admin-expired"));
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
