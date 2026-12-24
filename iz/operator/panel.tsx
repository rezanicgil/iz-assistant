import { useChannel, useReceipts } from "../src/channel";
import { playSound } from "../src/sound";
import { History } from "./Archive";
import { Inbox } from "./Inbox";
import { render } from "preact";
import { useEffect, useState, useRef } from "preact/hooks";
import { post, secret } from "./api";
import { Messages, eventText, type Room } from "../src/Live";
import {
  ArrowUpRight,
  MessageCircle,
  Power,
  Radio,
  Volume2,
  VolumeX,
} from "lucide-preact";

type Budget = { spent: number; reserved: number; cap: number };
type Metrics = {
  total: number;
  messages: number;
  joined: number;
  requested: number;
  ended: number;
  up: number;
  down: number;
  pauses: number;
  rated: number;
  average: number | null;
  found: number;
  partial: number;
  aiBudget?: Budget & { month?: Budget };
};
const usd = (amount: number) =>
  amount.toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  }) + " $";
function BudgetRow({ label, budget }: { label: string; budget: Budget }) {
  return (
    <div class="metric">
      <b>{label}</b>
      <span>
        {usd(budget.spent)} / {usd(budget.cap)}
      </span>
      {budget.reserved > 0 && (
        <small>Henüz kesinleşmeyen tutar {usd(budget.reserved)}</small>
      )}
    </div>
  );
}
function Overview({ children }: { children: preact.ComponentChildren }) {
  const [data, shown] = useState<Metrics | null>(null);
  const [error, fail] = useState(false);
  useEffect(() => {
    let disposed = false;
    async function refresh() {
      try {
        const result = await post(
          "history",
          { stats_only: true },
          AbortSignal.timeout(5000),
        );
        if (!disposed) {
          shown(result);
          fail(false);
        }
      } catch {
        if (!disposed) fail(true);
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 10000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, []);
  return (
    <div class="overview">
      <div class="intro">{children}</div>
      <h2>Konuşma özeti</h2>
      <small>Son 30 gün · Yalnızca kayıtlı sohbetler</small>
      {error && <small role="alert">Metrikler yenilenemedi.</small>}
      {data && (
        <>
          <div class="stats">
            <div>
              <small>Konuşma</small>
              <strong>{data.total}</strong>
              <small>{data.messages} mesaj</small>
            </div>
            <div>
              <small>Deneyim puanı</small>
              <strong>
                {data.average?.toLocaleString("tr-TR") ?? "–"} <span>/ 5</span>
              </strong>
              <small>{data.rated} değerlendirme</small>
            </div>
            <div>
              <small>Canlıya geçen</small>
              <strong>{data.joined}</strong>
              <small>{data.requested} talep</small>
            </div>
            <div>
              <small>Yazma engeli</small>
              <strong>{data.pauses}</strong>
              <small>5 dakikalık</small>
            </div>
          </div>
          {data.aiBudget && (
            <BudgetRow
              label="Yapay zeka · Son 24 saat"
              budget={data.aiBudget}
            />
          )}
          {data.aiBudget?.month && (
            <BudgetRow
              label="Yapay zeka · Bu ay"
              budget={data.aiBudget.month}
            />
          )}
          {data.aiBudget && <small>Harcama ve limitler testleri de kapsar.</small>}
          <div class="metric">
            <b>Yanıt oyları</b>
            <span>
              {data.up} yararlı · {data.down} yetersiz
            </span>
          </div>
          <div class="metric">
            <b>Aradığını buldu mu?</b>
            <span>
              {data.found} evet · {data.partial} kısmen ·{" "}
              {data.rated - data.found - data.partial} hayır
            </span>
          </div>
          <div class="metric">
            <b>Sonlandırılan sohbetler</b>
            <span>{data.ended} oturum</span>
          </div>
          <small>
            Yıldız ortalaması yalnızca puan verilen sohbetleri kapsar. Yanıt
            oyları ayrı sayılır.
          </small>
        </>
      )}
    </div>
  );
}
type Candidate = {
  ref: string;
  name: string;
  turn?: string;
  deadline?: number;
};
type LiveRoom = Room & { deadline?: number; ref?: string };

// Load just the selected saved chat's earlier turns. Keep their archive IDs
// separate from the live sequence used for delivery and read receipts.
function LiveMessages({ room }: { room: LiveRoom }) {
  const [prior, show] = useState<Room["items"]>([]);
  useEffect(() => {
    if (!room.ref) return;
    let disposed = false;
    post("history", { ref: room.ref }, AbortSignal.timeout(6000))
      .then((snapshot: Room) => {
        if (disposed || snapshot.room !== room.ref) return;
        const items = snapshot.items;
        for (let i = items.length - 1; i >= 0; i--) {
          if (
            items[i].event === "request" ||
            (items[i].event === "joined" && items[i].requested === false)
          ) {
            show(
              items
                .slice(0, i)
                .map((item, index) => ({ ...item, id: -index - 1 })),
            );
            break;
          }
        }
      })
      .catch(() => {
        /* An expired archive must never interrupt live delivery. */
      });
    return () => {
      disposed = true;
    };
  }, [room.ref]);
  return (
    <Messages
      t={(a) => a}
      room={
        room.ref && prior.length
          ? { ...room, items: [...prior, ...room.items] }
          : room
      }
    />
  );
}
function remaining(deadline: number) {
  const seconds = Math.max(0, deadline);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function Review({
  entry,
  busy,
  take,
}: {
  entry: Candidate;
  busy: boolean;
  take: () => void;
}) {
  const [conversation, display] = useState<Room>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let disposed = false;
    fail(false);
    post("history", { ref: entry.ref }, AbortSignal.timeout(6000))
      .then((data) => {
        if (!disposed && data.room === entry.ref) display(data);
      })
      .catch(() => {
        if (!disposed) fail(true);
      });
    return () => {
      disposed = true;
    };
  }, [entry.ref, entry.turn, attempt]);
  return (
    <section class="review">
      <div class="subject">
        <strong>
          {entry.name || "Misafir"} · {entry.ref.slice(0, 5)}
        </strong>
        <span class="kind iz">İz ile</span>
      </div>
      {error ? (
        <div role="alert">
          Mesajlar yüklenemedi.{" "}
          <button onClick={() => retry(attempt + 1)}>Tekrar dene</button>
        </div>
      ) : conversation ? (
        <Messages t={(a) => a} room={conversation} />
      ) : (
        <p role="status">Mesajlar yükleniyor…</p>
      )}
      <small>
        Katıldığında İz durur. Ziyaretçi başka bir sekmedeyse mesajlarını
        döndüğünde görür.
      </small>
      <button disabled={busy || !conversation || error} onClick={take}>
        Sohbeti devral <ArrowUpRight size={18} />
      </button>
    </section>
  );
}
function Panel() {
  const [muted, mute] = useState(false);
  const messageSound = useRef<HTMLAudioElement>(null);
  const lengths = useRef<Map<string, number> | null>(null);
  const soundLabel = muted ? "Sesleri aç" : "Sesleri kapat";
  const [tab, show] = useState("live");
  const [unread, count] = useState(0);
  const historyOpen = tab === "history";
  const [valid, verified] = useState(false);
  useEffect(() => {
    if (!valid || tab === "mail") return;
    let disposed = false;
    async function update() {
      try {
        const res = await post(
          "inbox",
          { summary: true },
          AbortSignal.timeout(5000),
        );
        if (!disposed) count(res.unread);
      } catch {
        /* The next refresh retries. */
      }
    }
    void update();
    const id = setInterval(update, 15000);
    return () => {
      disposed = true;
      clearInterval(id);
    };
  }, [tab, valid]);
  const [now, tick] = useState(() => Math.floor(Date.now() / 1000));
  const offset = useRef(0);
  useEffect(() => {
    const update = () => tick(Math.floor(Date.now() / 1000) + offset.current);
    const id = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const [desk, set] = useState<{
      rooms: LiveRoom[];
      online: boolean;
      recent?: { name: string; event: string; at: number }[];
      available: Candidate[];
    }>({
      available: [],
      rooms: [],
      online: false,
    }),
    [error, fail] = useState(""),
    [selection, pick] = useState(""),
    [draft, type] = useState(""),
    [busy, lock] = useState(false);
  const nonce = useRef(secret()),
    inflight = useRef(false),
    rejected = useRef(false),
    generation = useRef(0);
  const open = (x: { deadline?: number }) => !x.deadline || x.deadline > now;
  const rooms = desk.rooms.filter(open);
  const available = desk.available.filter(open);
  const selected = rooms.find((r) => r.room === selection);
  const reviewing = available.find((x) => x.ref === selection);
  const conversations = [
    ...rooms.map((r) => ({
      id: r.room,
      label: r.ref || r.room,
      name: r.name,
      state: r.state,
      deadline: r.deadline,
      text: r.items.filter((i) => !i.event).at(-1)?.text,
    })),
    ...available.map((x) => ({
      id: x.ref,
      label: x.ref,
      name: x.name,
      state: "iz",
      deadline: x.deadline,
      text: "Konuşmayı incele →",
    })),
  ].sort(
    (a, b) =>
      Number(b.state === "waiting") - Number(a.state === "waiting") ||
      (b.deadline || 0) - (a.deadline || 0),
  );
  const n = conversations.length;
  const pending = useRef(false);
  function relay(data: object) {
    return post("desk", data, AbortSignal.timeout(5000));
  }
  const channel = useChannel({
    id: valid ? "studio" : "",
    issue: () => relay({ op: "socket" }),
    send: (s) => relay({ op: "signal", ...s }),
    sync: () => {
      if (inflight.current) pending.current = true;
      else void act("poll");
    },
    fast: 2000,
    slow: 9500,
  });
  const indicators = useReceipts(selected, true, tab === "live", channel);
  async function act(op: string, id?: string) {
    if (rejected.current || (op === "poll" && inflight.current)) return;
    const gen = ++generation.current;
    inflight.current = true;
    if (op !== "poll") lock(true);
    try {
      const res = await post(
        "desk",
        {
          op,
          ...(op === "join" ? { ref: id } : { room: id }),
          ...(op === "say" ? { text: draft, nonce: nonce.current } : {}),
        },
        AbortSignal.timeout(5000),
      );
      if (gen !== generation.current) return;
      verified(true);
      const rooms: Room[] = res.rooms;
      const previous = lengths.current;
      if (
        previous &&
        rooms.some((r) =>
          r.items
            .filter((msg) => (msg.id || 0) > (previous.get(r.room) ?? 0))
            .some((m) => m.by === "visitor"),
        )
      )
        playSound(messageSound.current);
      lengths.current = new Map(
        rooms.map((r) => [r.room, r.items.at(-1)?.id || 0]),
      );
      if (Number.isFinite(res.now)) {
        offset.current = res.now - Math.floor(Date.now() / 1000);
        tick(res.now);
      }
      set(res);
      fail("");
      if (op === "join") {
        show("live");
        pick(res.joined);
      }
      if (op === "say" || op === "join") {
        indicators.input("");
        type("");
        nonce.current = secret();
      }
    } catch (e) {
      if (gen !== generation.current) return;
      if (String(e).includes("403")) {
        rejected.current = true;
        verified(false);
        set({ online: false, rooms: [], available: [] });
      }
      fail(
        String(e).includes("403")
          ? "Oturum geçersiz. Yeniden giriş yap."
          : String(e).includes("422")
            ? "Hassas bilgileri kaldırıp tekrar dene."
            : String(e).includes("409")
              ? "İz yanıt veriyor veya konuşmanın süresi doldu. Listeyi kontrol et."
              : "Bağlantı doğrulanamadı.",
      );
    } finally {
      if (gen === generation.current) {
        inflight.current = false;
        lock(false);
        if (pending.current) {
          pending.current = false;
          void act("poll");
        }
      }
    }
  }
  useEffect(() => {
    if (valid) return;
    void act("poll");
    const timer = setInterval(() => void act("poll"), 2000);
    return () => clearInterval(timer);
  }, [valid]);
  useEffect(() => {
    document.title = (n ? "(" + n + ") " : "") + "İz · Canlı sohbet paneli";
  }, [n]);
  return (
    <>
      <header>
        <div>
          <img src="/iz/iz.svg" alt="" />
          <div>
            <strong>
              İz <span>/</span> Canlı sohbet
            </strong>
            <small>
              rezan.dev
              {valid
                ? channel.connected
                  ? " · Anlık bağlantı"
                  : " · Yedek bağlantı"
                : ""}
            </small>
          </div>
        </div>
        {valid && (
          <button
            class={desk.online ? "on" : ""}
            disabled={busy}
            onClick={() => act(desk.online ? "offline" : "online")}
          >
            <Power size={16} />
            {desk.online ? "Çevrimdışı ol" : "Çevrimiçi ol"}
          </button>
        )}
      </header>
      {valid && (
        <nav>
          <audio
            hidden
            ref={messageSound}
            muted={muted}
            preload="none"
            src="/iz/iz-message.wav"
          />
          <button aria-pressed={tab === "live"} onClick={() => show("live")}>
            Aktif konuşmalar · {n}
          </button>
          <button
            aria-pressed={historyOpen}
            onClick={() => {
              show("history");
            }}
          >
            Arşiv · 30 gün
          </button>
          <button aria-pressed={tab === "mail"} onClick={() => show("mail")}>
            Gelen kutusu {unread > 0 && <span class="unread">{unread}</span>}
          </button>
          <button
            class="mute"
            aria-label={soundLabel}
            title={soundLabel}
            onClick={() => mute(!muted)}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </nav>
      )}
      {error && <p role="alert">{error}</p>}
      {!valid ? (
        <div class="blank">
          <Radio />
          <h2>{error ? "Panel açılamadı" : "Sohbetler yükleniyor…"}</h2>
        </div>
      ) : tab === "mail" ? (
        <Inbox count={count} />
      ) : historyOpen ? (
        <History
          initial=""
          available={available}
          online={desk.online}
          joining={busy}
          join={(ref) => act("join", ref)}
        />
      ) : (
        <div class="workspace conversations">
          <aside>
            <h2>
              Aktif konuşmalar <span>{n}</span>
            </h2>
            {n === 0 && <p class="empty">Şu an aktif konuşma yok.</p>}
            {conversations.map((row) => (
              <button
                key={row.id}
                class={
                  "session " +
                  (row.state === "iz" ? "inspect " : "") +
                  (selection === row.id ? "chosen" : "")
                }
                aria-pressed={selection === row.id}
                disabled={busy}
                onClick={() => {
                  if (selection !== row.id) {
                    pick(row.id);
                    type("");
                    nonce.current = secret();
                  }
                }}
              >
                <span class="session-head">
                  <b>
                    {row.name || "Misafir"} · {row.label.slice(0, 5)}
                  </b>
                  {row.deadline && (
                    <time
                      class={row.deadline - now <= 45 ? "urgent" : ""}
                      title="Hareketsizlik süresinin dolmasına kalan süre"
                    >
                      {remaining(row.deadline - now)}
                    </time>
                  )}
                </span>
                <span class={"kind " + row.state}>
                  {row.state === "waiting"
                    ? "Seni bekliyor"
                    : row.state === "iz"
                      ? "İz ile"
                      : "Seninle"}
                </span>
                <small>{row.text}</small>
              </button>
            ))}
            {!!desk.recent?.length && (
              <div class="recent">
                <h2>Son hareketler</h2>
                {desk.recent.map((x) => (
                  <p>
                    {eventText(x.event, x.name)}{" "}
                    <small>
                      {new Date(x.at * 1000).toLocaleTimeString("tr-TR")}
                    </small>
                  </p>
                ))}
              </div>
            )}
          </aside>
          {reviewing ? (
            <Review
              key={reviewing.ref}
              entry={reviewing}
              busy={busy}
              take={() => act("join", reviewing.ref)}
            />
          ) : !selected ? (
            <Overview>
              <MessageCircle />
              <h2>{n ? "Bir konuşma seç" : "Aktif konuşma yok"}</h2>
              <p>
                {n
                  ? "Mesajları incelemek veya sohbeti devralmak için listeden bir ziyaretçi seç."
                  : "Ziyaretçi İz’e ilk mesajını gönderdiğinde kayıtlı sohbeti burada görünür."}{" "}
                Sekme değişse de son etkinlikten itibaren 5 dakika boyunca
                katılabilirsin.
              </p>
            </Overview>
          ) : (
            <section>
              <div class="subject">
                <strong>
                  {selected.name || "Misafir"} ·{" "}
                  {(selected.ref || selected.room).slice(0, 5)}
                </strong>
                <button
                  disabled={busy}
                  onClick={() => act("end", selected.room)}
                >
                  {selected.state === "waiting" ? "Reddet" : "Görüşmeyi bitir"}
                </button>
              </div>
              <LiveMessages key={selected.room} room={selected} />
              {indicators.writing && (
                <small class="typing" role="status">
                  {selected.name || "Misafir"} yazıyor…
                </small>
              )}
              {selected.state === "waiting" ? (
                <button
                  disabled={busy}
                  onClick={() => act("accept", selected.room)}
                >
                  Sohbeti devral <ArrowUpRight size={18} />
                </button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (draft.trim() && !busy) act("say", selected.room);
                  }}
                >
                  <textarea
                    aria-label="Yanıt"
                    placeholder="Yanıtını yaz…"
                    value={draft}
                    maxLength={900}
                    disabled={busy}
                    onInput={(e) => {
                      type(e.currentTarget.value);
                      indicators.input(e.currentTarget.value);
                      nonce.current = secret();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <button disabled={busy || !draft.trim()}>Gönder</button>
                </form>
              )}
            </section>
          )}
        </div>
      )}
    </>
  );
}
export function mount(element: HTMLElement) {
  render(<Panel />, element);
  return () => render(null, element);
}
