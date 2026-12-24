import { useEffect, useState, useRef } from "preact/hooks";
import { post } from "./api";
import { Messages, type Room } from "../src/Live";
type Thread = {
  name: string;
  room: string;
  at: number;
  count: number;
  rating: number | null;
  pauses: number;
  events: number;
};
type Stats = {
  total: number;
  pauses: number;
  rated: number;
  average: number | null;
};
type Transcript = Room & {
  up: number;
  down: number;
  more: boolean;
  experience: null | {
    rating: number;
    outcome: "yes" | "part" | "no";
    tags: string[];
    comment?: string;
    at: number;
  };
};
const labels: Record<string, string> = {
  sources: "Kaynaklar",
  speed: "Hız",
  content: "Yanıtlar",
  ui: "Tasarım",
};
const filters = [
  ["all", "Tümü"],
  ["paused", "Engel uygulanan"],
  ["rated", "Puanlı"],
];
function Experience({ room }: { room: Transcript }) {
  const score = room.experience;
  if (!score && !room.up && !room.down) return null;
  return (
    <div class="experience">
      <div>
        {score && (
          <>
            <b>★ {score.rating}/5</b>
            <span>
              {
                {
                  yes: "Aradığını buldu",
                  part: "Kısmen buldu",
                  no: "Aradığını bulamadı",
                }[score.outcome]
              }
            </span>
            {score.tags.map((x) => (
              <span class="tag">{labels[x]}</span>
            ))}
            <time title={new Date(score.at * 1000).toLocaleString("tr-TR")}>
              {new Date(score.at * 1000).toLocaleTimeString("tr-TR")}
            </time>
          </>
        )}
        {!!(room.up + room.down) && (
          <small>
            {room.up} yararlı · {room.down} yetersiz
          </small>
        )}
      </div>
      {score?.comment && <p dir="auto">{score.comment}</p>}
    </div>
  );
}
export function History({
  initial,
  available,
  online,
  joining,
  join,
}: {
  initial: string;
  available: { ref: string }[];
  online: boolean;
  joining: boolean;
  join: (ref: string) => void;
}) {
  const [list, show] = useState<Thread[]>([]),
    [stats, setStats] = useState<Stats | null>(null),
    [more, setMore] = useState(false),
    [offset, move] = useState(0),
    [group, filter] = useState("all"),
    [room, open] = useState<Transcript | null>(null),
    [older, setOlder] = useState(false),
    [err, fail] = useState(""),
    [busy, lock] = useState(false);

  const seq = useRef(0);
  const onlineNow = (ref: string) => available.some((x) => x.ref === ref);
  async function refresh(
    start: number,
    ref?: string,
    before?: number,
    choice = group,
    background = false,
  ) {
    const stamp = ++seq.current;
    if (!background) lock(true);
    fail("");
    try {
      const [overview, detail] = await Promise.all([
        post(
          "history",
          { offset: start, group: choice },
          AbortSignal.timeout(5000),
        ),
        ref
          ? post("history", { ref, before }, AbortSignal.timeout(5000))
          : null,
      ]);
      if (stamp !== seq.current) return;
      show(overview.rooms);
      setStats(overview.stats);
      setMore(overview.more);
      move(start);
      filter(choice);
      open(detail);
      setOlder(!!before);
    } catch (error) {
      if (stamp !== seq.current) return;
      if (String(error).includes("404")) open(null);
      fail("Arşive ulaşılamadı veya kaydın süresi doldu.");
    } finally {
      if (stamp === seq.current) lock(false);
    }
  }
  useEffect(() => {
    void refresh(0, initial || undefined);
    return () => {
      seq.current++;
    };
  }, []);
  useEffect(() => {
    if (busy || older) return;
    const timer = setInterval(() => {
      if (!document.hidden)
        void refresh(offset, room?.room, undefined, group, true);
    }, 6500);
    return () => clearInterval(timer);
  }, [offset, group, room?.room, older, busy]);
  return (
    <>
      <div class="stats" aria-label="Son 30 gün">
        <div>
          <small>Kayıtlı sohbet</small>
          <strong>{stats?.total ?? "–"}</strong>
        </div>
        <div>
          <small>Deneyim ortalaması</small>
          <strong>
            {stats?.average?.toLocaleString("tr-TR", {
              maximumFractionDigits: 2,
            }) ?? "–"}{" "}
            <span>/ 5</span>
          </strong>
        </div>
        <div>
          <small>Değerlendirme</small>
          <strong>{stats?.rated ?? "–"}</strong>
        </div>
        <div>
          <small>Yazma engeli</small>
          <strong>{stats?.pauses ?? "–"}</strong>
        </div>
      </div>
      <div class="workspace history">
        <aside>
          <h2>Görüşme arşivi</h2>
          <p>Son 30 gün · İzinli kayıtlar</p>
          <div class="filters">
            {filters.map(([k, label]) => (
              <button
                aria-pressed={group === k}
                disabled={busy}
                onClick={() => refresh(0, undefined, undefined, k)}
              >
                {label}
              </button>
            ))}
          </div>
          <button onClick={() => refresh(offset, room?.room)} disabled={busy}>
            Listeyi yenile
          </button>
          {offset > 0 && (
            <button disabled={busy} onClick={() => refresh(offset - 50)}>
              ← Daha yeni
            </button>
          )}
          {list.map((x) => (
            <button
              key={x.room}
              class={room?.room === x.room ? "chosen" : ""}
              disabled={busy}
              onClick={() => refresh(offset, x.room)}
            >
              <b>
                {onlineNow(x.room) && (
                  <i class="online" title="Devralınabilir" />
                )}
                {x.name || "Misafir"} · {x.room.slice(0, 5)}
              </b>
              <small>
                {new Date(x.at * 1000).toLocaleString("tr-TR")} · {x.count}{" "}
                mesaj
              </small>
              <div class="badges">
                {onlineNow(x.room) && <span class="here">Açık</span>}
                {!!x.pauses && <span class="warning">{x.pauses} engel</span>}
                {!!x.rating && <span>★ {x.rating}/5</span>}
                {!!x.events && <span>{x.events} olay</span>}
              </div>
            </button>
          ))}
          {more && (
            <button disabled={busy} onClick={() => refresh(offset + 50)}>
              Daha eski →
            </button>
          )}
          {err && <p role="alert">{err}</p>}
        </aside>
        {room ? (
          <section>
            <div class="subject">
              <strong>
                {room.name || "Misafir"} · {room.room.slice(0, 5)}
              </strong>
              <small>
                {room.items[0]
                  ? new Date(room.items[0].at * 1000).toLocaleDateString(
                      "tr-TR",
                    )
                  : ""}
              </small>
            </div>
            {onlineNow(room.room) && (
              <div class="join">
                <div>
                  <b>
                    <i class="online" />
                    Devralınabilir
                  </b>
                  <small>
                    Katıldığında ziyaretçiye haber verilir ve İz duraklar.
                  </small>
                </div>
                <button
                  disabled={joining || busy}
                  onClick={() => join(room.room)}
                >
                  {online ? "Sohbeti devral" : "Çevrimiçi ol ve devral"}
                </button>
              </div>
            )}
            <Experience room={room} />
            {room.items.some((item) => item.mime) && (
              <small>
                Dosyaları ziyaretçiler gönderdi. İçeriklerini açmadan önce
                kontrol et. İndirilen kopyalar arşivle birlikte silinmez.
              </small>
            )}
            {older && (
              <button
                disabled={busy}
                onClick={() => refresh(offset, room.room)}
              >
                En son mesaja dön
              </button>
            )}
            {room.more && (
              <button
                onClick={() => refresh(offset, room.room, room.items[0].id)}
              >
                Önceki mesajlar
              </button>
            )}
            <Messages
              key={room.room + (older ? (room.items[0]?.id ?? 0) : "")}
              room={room}
              t={(a) => a}
            />
          </section>
        ) : (
          <div class="blank">
            <h2>
              {busy
                ? "Kayıtlar alınıyor…"
                : list.length
                  ? "Bir konuşma seç"
                  : "Kayıt bulunamadı"}
            </h2>
            <p>
              İzinli sohbetler burada görünür. Mesajlar ve ekler gönderildikten
              30 gün sonra silinir.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
