import { useState, useEffect, useRef } from "preact/hooks";
import { Mail, Copy, BriefcaseBusiness, RefreshCw } from "lucide-preact";
import { post } from "./api";

const topics: Record<string, string> = {
  all: "Tümü",
  interview: "İş görüşmesi",
  job: "İş teklifi",
  project: "Proje",
  collaboration: "İş birliği",
  note: "Not",
};
const places: Record<string, string> = {
  remote: "Uzaktan",
  hybrid: "Hibrit",
  onsite: "Ofiste",
};
type Letter = {
  ticket: string;
  at: number;
  topic: string;
  opened: boolean;
  company: string;
  role: string;
  name: string;
};
type Detail = Letter & { workplace: string; reply: string; body: string };
type Mail = {
  letters: Letter[];
  selected?: Detail | null;
  unread: number;
  total: number;
  more: boolean;
};
const date = (time: number) => new Date(time * 1000).toLocaleString("tr-TR");
export function Inbox({ count }: { count: (n: number) => void }) {
  const [mail, set] = useState<Mail>({
    letters: [],
    unread: 0,
    total: 0,
    more: false,
  });
  const [topic, filter] = useState("all"),
    [start, move] = useState(0),
    [busy, lock] = useState(false);
  const [error, fail] = useState(""),
    [copy, copied] = useState("");
  const sequence = useRef(0);
  const selected = mail.selected;
  async function load(
    choice: string,
    offset: number,
    ticket?: string,
    silent = false,
  ) {
    const seq = ++sequence.current;
    if (!silent) lock(true);
    try {
      const result: Mail = await post(
        "inbox",
        { topic: choice, offset, ticket },
        AbortSignal.timeout(5000),
      );
      if (sequence.current !== seq) return;
      set(result);
      count(result.unread);
      filter(choice);
      move(offset);
      fail(
        ticket && !result.selected
          ? "Bu kayıt geri çekildi veya süresi doldu."
          : "",
      );
      if (!silent) copied("");
    } catch {
      if (sequence.current === seq)
        fail("Gelen kutusu yenilenemedi. Tekrar dene.");
    } finally {
      if (sequence.current === seq) lock(false);
    }
  }
  useEffect(() => {
    void load("all", 0);
    return () => {
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    if (busy) return;
    const id = setInterval(() => {
      if (!document.hidden) void load(topic, start, selected?.ticket, true);
    }, 8000);
    return () => clearInterval(id);
  }, [topic, start, selected?.ticket, busy]);
  return (
    <div class="workspace mail">
      <aside>
        <div class="subject">
          <h2>Gelen kutusu</h2>
          <button
            disabled={busy}
            class="refresh"
            aria-label="Gelen kutusunu yenile"
            onClick={() => load(topic, start, selected?.ticket)}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <p>
          Son 30 gün · {mail.total} kayıt · {mail.unread} yeni
        </p>
        <div class="filters">
          {Object.entries(topics).map(([key, label]) => (
            <button
              key={key}
              disabled={busy}
              aria-pressed={topic === key}
              onClick={() => load(key, 0)}
            >
              {label}
            </button>
          ))}
        </div>
        {!!start && (
          <button disabled={busy} onClick={() => load(topic, start - 30)}>
            ← Daha yeni
          </button>
        )}
        {mail.letters.map((x) => (
          <button
            key={x.ticket}
            class={selected?.ticket === x.ticket ? "chosen" : ""}
            disabled={busy}
            onClick={() => load(topic, start, x.ticket)}
          >
            <small>
              {!x.opened && <span class="new">Yeni · </span>}
              {topics[x.topic]} · {date(x.at)}
            </small>
            <b>{x.role || x.name || "Misafir"}</b>
            {x.role && (
              <small>
                {[x.company, x.name].filter(Boolean).join(" · ") || "Misafir"}
              </small>
            )}
          </button>
        ))}
        {mail.more && (
          <button disabled={busy} onClick={() => load(topic, start + 30)}>
            Daha eski →
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </aside>
      {selected ? (
        <section key={selected.ticket}>
          <div class="subject">
            <b>
              {["job", "interview"].includes(selected.topic) ? (
                <BriefcaseBusiness size={17} />
              ) : (
                <Mail size={17} />
              )}
              {topics[selected.topic]}
            </b>
            <small>{date(selected.at)}</small>
          </div>
          <h2>{selected.role || selected.name || "Misafir"}</h2>
          <dl>
            {selected.company && (
              <>
                <dt>Şirket</dt>
                <dd>{selected.company}</dd>
              </>
            )}
            {selected.workplace && (
              <>
                <dt>Çalışma düzeni</dt>
                <dd>{places[selected.workplace]}</dd>
              </>
            )}
            <dt>Gönderen</dt>
            <dd>{selected.name || "Belirtilmedi"}</dd>
            <dt>Dönüş adresi</dt>
            <dd>
              {selected.reply ? (
                <>
                  <span>{selected.reply}</span>
                  <button
                    class="on"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(selected.reply);
                        copied("Kopyalandı");
                      } catch {
                        copied("Adresi seçip kopyalayabilirsin.");
                      }
                    }}
                  >
                    <Copy size={14} /> Adresi kopyala
                  </button>
                  <small role="status">{copy}</small>
                </>
              ) : (
                "Belirtilmedi"
              )}
            </dd>
          </dl>
          <div class="letter-body" dir="auto">
            {selected.body}
          </div>
          <small>
            Gönderenin kimliği ve iletişim bilgileri doğrulanmadı. Bu mesaj
            yalnızca yerel kutuya geldi.
          </small>
        </section>
      ) : (
        <div class="blank">
          <Mail />
          <h2>
            {busy
              ? "Yükleniyor…"
              : mail.letters.length
                ? "Bir mesaj seç"
                : "Henüz mesaj yok"}
          </h2>
          <p>
            İş teklifleri, proje önerileri, iş birliği talepleri ve notlar
            burada görünür.
          </p>
        </div>
      )}
    </div>
  );
}
