import { useEffect, useRef, useState } from "preact/hooks";
import { Cooldown, post, localTime, secret, type T } from "./api";
import { UserBubble } from "./MessageMedia";
import type { Outgoing } from "./api";
import { useChannel, useReceipts } from "./channel";
import type { Receipts } from "./channel";
import { MessageCircle, ArrowUp } from "lucide-preact";
export type Room = {
  receipts?: Receipts;
  room: string;
  name?: string;
  state: string;
  items: {
    by: string;
    text: string;
    at: number;
    id?: number;
    mime?: string;
    voice?: boolean;
    event?: string;
    channel?: string;
    until?: number;
    reason?: string;
    flagged?: boolean;
    vote?: number;
    requested?: boolean;
    preview?: Outgoing;
  }[];
};
export function eventText(event: string, name?: string) {
  const who = name || "Ziyaretçi";
  const labels: Record<string, string> = {
    joined: "Rezan sohbete katıldı",
    live_ended: "Rezan canlı görüşmeyi bitirdi",
    left: who + " canlı görüşmeyi bitirdi",
    request: who + " canlı görüşme istedi",
    unavailable: "Canlı görüşme talebinin süresi doldu",
    disconnected: "Canlı görüşme bağlantısı kesildi",
    cancelled: who + " canlı görüşme talebini geri çekti",
    declined: "Rezan canlı görüşme talebini reddetti",
    ended: who + " sohbeti bitirdi",
    idle: "5 dakika yanıt gelmediği için sohbet sona erdi",
  };
  return labels[event];
}
function ownEvent(event: string, t: T) {
  const labels: Record<string, string> = {
    joined: t("Rezan sohbete katıldı", "Rezan joined the chat"),
    live_ended: t("Rezan sohbeti bitirdi", "Rezan ended the chat"),
    request: t("Canlı görüşme istedin", "You requested live chat"),
    unavailable: t("Talebin süresi doldu", "Your request expired"),
    disconnected: t("Canlı bağlantı kesildi", "Live connection lost"),
    declined: t("Rezan talebini reddetti", "Rezan declined your request"),
  };
  return labels[event];
}
const channels: Record<string, string> = {
  chat: "Sohbet",
  live: "Canlı sohbet",
  letter: "İletişim formu",
  survey: "Değerlendirme",
};
function ArchiveEvent({
  item,
  name,
  self,
  t,
}: {
  item: Room["items"][number];
  name?: string;
  self: boolean;
  t: T;
}) {
  const pause = item.event === "pause";
  const stamp = new Date(item.at * 1000);
  const locale = t("tr-TR", "en-GB");
  return (
    <div class={pause ? "audit pause" : "audit"}>
      <time
        title={stamp.toLocaleString(locale)}
        dateTime={stamp.toISOString()}
      >
        {stamp.toLocaleDateString(locale, { day: "numeric", month: "short" })}{" "}
        · {localTime(stamp.getTime())}
      </time>
      {pause ? (
        <>
          <b>
            {item.reason === "rate"
              ? "Hızlı mesaj tekrarı"
              : "Küfür veya hakaret"}{" "}
            · 5 dk yazma engeli
          </b>
          <small>
            {channels[item.channel ?? ""]} · Bitiş{" "}
            {item.until && localTime(item.until * 1000)}
          </small>
          {item.text && <blockquote dir="auto">{item.text}</blockquote>}
        </>
      ) : (
        <span>
          {self ? ownEvent(item.event!, t) : eventText(item.event!, name)}
          {!self && item.event === "joined" && item.requested === false
            ? " · Talep olmadan"
            : ""}
        </span>
      )}
    </div>
  );
}
export function Messages({
  room,
  t,
  self = false,
  download,
}: {
  room: Room;
  t: T;
  self?: boolean;
  download?: (id: number, mime: string) => void;
}) {
  const peer = room.receipts?.[self ? "rezan" : "visitor"];
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [room.room, room.items.length]);
  return (
    <div class="messages" role="log" aria-live="polite">
      {room.items.map((item) =>
        item.event ? (
          <ArchiveEvent
            key={item.id}
            item={item}
            name={room.name}
            self={self}
            t={t}
          />
        ) : self && item.preview ? (
          <UserBubble message={item.preview} t={t} />
        ) : (
          <div key={item.id} class={"bubble " + item.by}>
            <small
              class={
                item.by === "rezan" || item.by === "iz" ? "identity" : undefined
              }
            >
              {(item.by === "rezan" || item.by === "iz") && (
                <img
                  src={
                    item.by === "rezan"
                      ? "/portfolio/assets/rezan-112.webp"
                      : "/iz/iz.svg"
                  }
                  alt=""
                  width="29"
                  height="29"
                />
              )}
              {item.by === "rezan"
                ? "Rezan"
                : item.by === "iz"
                  ? "İz"
                  : self
                    ? t("Sen", "You")
                    : room.name || t("Ziyaretçi", "Visitor")}{" "}
              ·{" "}
              <time dateTime={new Date(item.at * 1000).toISOString()}>
                {localTime(item.at * 1000)}
              </time>
              {!self && item.by === "visitor" && item.voice && (
                <span title="Cihazda oluşturulan metin"> · Sesli mesaj</span>
              )}
            </small>
            {item.flagged && (
              <small class="flag">
                Eski mesaj · Güncel filtreyle eşleşiyor
              </small>
            )}
            {item.text}
            {room.receipts !== undefined &&
              item.id !== undefined &&
              item.id > 0 &&
              item.by === (self ? "visitor" : "rezan") && (
                <small class="receipt">
                  {(peer?.read || 0) >= item.id
                    ? t("Okundu", "Read")
                    : (peer?.delivered || 0) >= item.id
                      ? t("İletildi", "Delivered")
                      : t("Gönderildi", "Sent")}
                </small>
              )}
            {!!item.vote && (
              <small class="vote-mark">
                {item.vote === 1 ? "Yararlı" : "Yetersiz"}
              </small>
            )}
            {item.mime && item.id && download && (
              <button
                class="file"
                onClick={() => download(item.id!, item.mime!)}
              >
                {item.mime} · İndir
              </button>
            )}
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}
export function Live({
  visible,
  initial,
  onActive,
  onLanguage,
  previous,
  draft,
  blocked,
  incoming,
  session,
  visitor,
  t,
  back,
  offer,
  rate,
  ended,
}: {
  visible: boolean;
  initial: Room | null;
  onActive: (active: boolean) => void;
  onLanguage: (data: { lang?: string; languageChosen?: boolean }) => void;
  previous: Room["items"];
  draft: boolean;
  blocked: boolean;
  incoming: () => void;
  session: string;
  visitor: string;
  t: T;
  back: () => void;
  offer: () => void;
  rate: () => void;
  ended: (message: string) => void;
}) {
  const [room, update] = useState<Room>(
      initial ?? {
        room: "",
        items: [],
        state: "checking",
      },
    ),
    [input, type] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const nonce = useRef(secret()),
    running = useRef(""),
    heard = useRef(initial?.items.at(-1)?.id || 0),
    dirty = useRef(false),
    serial = useRef(0);
  const active = room.state === "active",
    waiting = room.state === "waiting",
    start = room.state === "online",
    closed = room.state === "closed";
  useEffect(() => {
    onActive(active);
    return () => onActive(false);
  }, [active, onActive]);
  const watch = room.room ? "poll" : "status";
  const channel = useChannel({
    id: !room.room || waiting || active ? session + watch : "",
    issue: () => post("socket", { session }, AbortSignal.timeout(5500)),
    send: (s) => post("signal", { session, ...s }, AbortSignal.timeout(4500)),
    sync: () => void call(watch),
    slow: 12500,
    fast: room.room ? 2200 : 6000,
  });
  const receipts = useReceipts(room, false, visible, channel);
  async function call(op: string) {
    const writing = op === "say" || op === "request";
    if (writing && blocked) return;
    if (running.current && (!writing || running.current === "write")) {
      if (!writing) dirty.current = true;
      return;
    }
    const step = ++serial.current;
    running.current = writing ? "write" : "read";
    if (writing) lock(true);
    try {
      const res = await post(
        "live",
        {
          op,
          session,
          ...(op === "request" && visitor ? { name: visitor } : {}),
          ...(room.room ? { room: room.room } : {}),
          ...(writing ? { text: input, nonce: nonce.current } : {}),
        },
        AbortSignal.timeout(5000),
      );
      if (step !== serial.current) return;
      if (res.items) {
        const items: Room["items"] = res.items;
        if (
          op !== "request" &&
          items.some((m) => (m.id || 0) > heard.current && m.by === "rezan")
        )
          incoming();
        heard.current = items.at(-1)?.id || 0;
      }
      update(
        op === "status" && !res.room
          ? { ...room, state: res.online ? "online" : "offline" }
          : { room: "", items: [], ...res },
      );
      if (writing) {
        onLanguage(res);
        type("");
        receipts.input("");
        nonce.current = secret();
      }
      fail("");
    } catch (e) {
      if (step !== serial.current) return;
      if (e instanceof Cooldown) {
        if (e.reason === "language") type("");
        fail("");
        return;
      }
      if (String(e).includes("404")) update({ ...room, state: "closed" });
      else
        fail(
          String(e).includes("422")
            ? t(
                "Hassas bilgileri kaldırıp tekrar dene.",
                "Remove sensitive details and try again.",
              )
            : t(
                "Bağlantı kurulamadı. Tekrar deneyebilirsin.",
                "Could not connect. Try again.",
              ),
        );
    } finally {
      if (step === serial.current) {
        running.current = "";
        lock(false);
        if (dirty.current) {
          dirty.current = false;
          setTimeout(() => void call(watch), 70);
        }
      }
    }
  }
  useEffect(() => {
    if (closed && room.items.at(-1)?.event === "live_ended")
      ended(t("Rezan sohbeti bitirdi.", "Rezan ended the chat."));
  }, [closed]);
  useEffect(() => {
    if (room.state === "checking") void call("status");
  }, [room.room, room.state]);
  async function leave(next: () => void) {
    if (room.room && (active || waiting)) {
      lock(true);
      try {
        await post("live", { op: "leave", session, room: room.room });
      } catch (e) {
        if (!String(e).includes("404")) {
          lock(false);
          fail(t("Kapatılamadı. Tekrar dene.", "Couldn’t close. Try again."));
          return;
        }
      }
    }
    next();
  }
  return (
    <div class="conversation">
      <div class="row spaced">
        <h3 class="row">
          <MessageCircle size={18} />
          {t("Rezan ile canlı sohbet", "Chat with Rezan")}
        </h3>
        {!active && (
          <button class="textbtn" disabled={busy} onClick={() => leave(back)}>
            {waiting ? t("Talebi geri çek", "Cancel request") : t("Geri", "Back")}
          </button>
        )}
      </div>
      <small role="status">
        {start
          ? t(
              "Rezan çevrimiçi. Talep gönderdiğinde seçtiğin ad ve burada yazdıkların Rezan’a görünür. Saklama tercihin bu görüşmede de geçerli. Özel bilgi paylaşma.",
              "Rezan is online. He sees your chosen name and messages here when you request a chat. Your archive preference applies here too. No personal details please.",
            )
          : active
            ? t(
                "Şu an Rezan’la yazışıyorsun. İz duraklatıldı.",
                "You’re chatting with Rezan. İz is paused.",
              )
            : waiting
              ? t(
                  "Talebin iletildi. Rezan’ın katılması bekleniyor…",
                  "Request sent. Waiting for Rezan…",
                )
              : room.state === "checking"
                ? t("Durumu kontrol ediyorum…", "Checking availability…")
                : closed
                  ? t("Canlı görüşme sona erdi.", "Live chat ended.")
                  : room.state === "unavailable"
                    ? t(
                        "Rezan şu anda katılamadı. Mesaj bırakabilirsin.",
                        "Rezan couldn’t join. You can leave a note.",
                      )
                    : t(
                        "Rezan şu an çevrimdışı. Ona mesaj bırakabilirsin.",
                        "Rezan is offline right now. Leave a note for him.",
                      )}
      </small>
      {initial && draft && (
        <small>
          {t(
            "Taslağın İz’de kaldı. Rezan’a gönderilmedi.",
            "Your draft stayed with İz. It was not sent to Rezan.",
          )}
        </small>
      )}
      <Messages
        self
        room={initial ? { ...room, items: [...previous, ...room.items] } : room}
        t={t}
      />
      {active && receipts.writing && (
        <small class="typing" role="status">
          {t("Rezan yazıyor…", "Rezan is typing…")}
        </small>
      )}
      {error && <div role="alert">{error}</div>}
      {(start || active) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim() && !busy) call(start ? "request" : "say");
          }}
        >
          <textarea
            rows={2}
            maxLength={900}
            aria-label={t("Canlı mesaj", "Live message")}
            placeholder={
              start
                ? t(
                    "Ne hakkında yazışmak istiyorsun?",
                    "What would you like to discuss?",
                  )
                : t("Rezan’a yaz…", "Write to Rezan…")
            }
            value={input}
            disabled={busy || blocked}
            onInput={(e) => {
              type(e.currentTarget.value);
              receipts.input(e.currentTarget.value);
              nonce.current = secret();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button
            class="send"
            disabled={blocked || !input.trim() || busy}
            aria-label={
              start ? t("Talep gönder", "Request chat") : t("Gönder", "Send")
            }
          >
            <ArrowUp />
          </button>
        </form>
      )}
      {!active && room.state !== "checking" && (
        <button class="primary" onClick={() => leave(offer)} disabled={busy}>
          {t("Mesaj bırak", "Leave a note")}
        </button>
      )}
      {closed && (
        <button class="textbtn centered" onClick={rate}>
          {t("Deneyimini değerlendir", "Rate your experience")}
        </button>
      )}
    </div>
  );
}
