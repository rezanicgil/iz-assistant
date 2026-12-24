export type Card = {
  id: string;
  name: string;
  art: string;
  stack: string;
  title: string[];
  summary: string[];
  detail: string[];
  demo: string;
  repo: string;
};
export type View = "project" | "catalogue" | "contact" | "intro" | "collaborate";
export type DocumentPreview = { name: string; pages: string[]; bytes: number };
export type Outgoing = {
  sent: number;
  q: string;
  picture?: string;
  pdf?: DocumentPreview;
  audio?: Blob;
  seconds?: number;
};
export type Media = {
  pdf?: DocumentPreview;
  picture?: string;
  audio?: Blob;
  seconds?: number;
  kind: string;
  upload?: string;
  photo?: string;
  seal?: string;
  expires?: number;
  truncated?: boolean;
  bytes?: number;
  text?: string;
};
export type Reply = {
  lang?: string;
  languageChosen?: boolean;
  limited?: boolean;
  turn?: string;
  invitation?: string;
  online?: boolean;
  meter?: {
    ms: number;
    usd: number;
    cache_read: number;
    cache_write: number;
    input: number;
    output: number;
  };
  kind: string;
  engine: string;
  memory?: string;
  text: string;
  ids: string[];
};
export function localTime(ms: number) {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}
export type Turn = Outgoing & {
  received: number;
  key: string;
  result: Reply;
  vote: number;
};
export type T = (tr: string, en: string) => string;
export const site = "https://www.rezan.dev";
export const source = (c: Card, en: boolean) =>
  c.art ? site + "/project/" + c.id + "?lang=" + (en ? "en" : "tr") : "";
export const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export const cover = (c: Card) => "/iz/img/cover-" + c.art + "-560.webp";
export const photo = (c: Card) =>
  ["adalara", "tatilzu", "deskminute"].includes(c.art)
    ? "/iz/img/demo-" + c.art + ".webp"
    : cover(c);
export class AiWait extends Error {
  constructor(
    public seconds: number,
    public reason: string,
  ) {
    super("ai_wait");
  }
}
export class Cooldown extends Error {
  constructor(
    public seconds: number,
    public reason: string,
  ) {
    super("429");
  }
}

export async function post(
  path: string,
  body: object,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
) {
  if (path === "read" && body instanceof Blob) {
    const { prepare } = await import("./prepare");
    return prepare(body, headers["X-Format"], signal);
  }
  const resp = await fetch("/api/iz?op=" + path, {
    method: "POST",
    headers: {
      "X-Iz": "1",
      "Content-Type":
        body instanceof Blob ? "application/octet-stream" : "application/json",
      ...headers,
    },
    body: body instanceof Blob ? body : JSON.stringify(body),
    keepalive: path === "activity",
    signal: signal || AbortSignal.timeout(48000),
  });
  if (resp.status === 410 && resp.headers.get("X-Iz-Ended") === "1") {
    const session =
      body instanceof Blob
        ? headers["X-Iz-Session"]
        : (body as { session?: string }).session;
    window.dispatchEvent(new CustomEvent("iz:expired", { detail: session }));
    throw Error("chat_ended");
  }
  if (resp.status === 422 && path === "read") {
    const result = await resp.json().catch(() => null);
    if (
      ["pdf_encrypted", "pdf_pages", "image_pixels", "empty_extract"].includes(
        result?.detail,
      )
    )
      throw Error(result.detail);
    throw Error("422");
  }
  if (resp.status === 422 && path === "ask") {
    const result = await resp.json().catch(() => null);
    throw Error(result?.detail === "private" ? "private" : "422");
  }
  if (resp.status === 429 && path === "ask") {
    const reason = resp.headers.get("X-Iz-AI-Wait");
    const wait = Number(resp.headers.get("Retry-After"));
    if (reason && wait > 0 && wait <= 300) throw new AiWait(wait, reason);
  }
  const cooldown = Number(resp.headers.get("X-Iz-Cooldown"));
  if (resp.status === 429 && cooldown > 0 && cooldown <= 300) {
    const detail = new Cooldown(
      cooldown,
      resp.headers.get("X-Iz-Reason") ?? "",
    );
    window.dispatchEvent(new CustomEvent("iz:pause", { detail }));
    throw detail;
  }
  if (
    resp.status === 409 &&
    path === "ask" &&
    (await resp.json()).detail === "live"
  )
    throw Error("live");
  if (!resp.ok) throw Error(String(resp.status));
  if (path !== "ask") return resp.json();
  const reader = resp.body!.pipeThrough(new TextDecoderStream()).getReader();
  let data = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    data += chunk.value;
  }
  const result = JSON.parse(data.trim().split("\n").at(-1)!);
  if (!result.kind || !Array.isArray(result.ids)) throw Error("incomplete");
  return result as Reply;
}
