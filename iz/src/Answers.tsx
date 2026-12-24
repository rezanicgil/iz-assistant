import { stopVoice, UserBubble } from "./MessageMedia";
import { readAloud } from "./readAloud.mjs";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  ThumbsUp,
  ThumbsDown,
  Copy,
  Check,
  Volume2,
  LoaderCircle,
  Share2,
  ArrowUpRight,
  FileText,
  RotateCcw,
  Square,
  Mail,
} from "lucide-preact";
import {
  type View,
  type Card,
  type T,
  type Turn,
  cover,
  photo,
  source,
  site,
  post,
  localTime,
} from "./api";

import {
  ContactOptions,
  InterviewStep,
  type InterviewState,
  type LetterKind,
} from "./Contact";
function Outbox({ t }: { t: T }) {
  const [n, retry] = useState(1);
  return (
    <div class="outbox">
      <small>{t("Sabit olay kimliği", "Fixed event ID")} · #42</small>
      <h3 aria-live="polite">
        {n} {t("teslimat", "deliveries")} → 1 {t("ödeme", "payment")}
      </h3>
      <button class="textbtn" onClick={() => retry(n + 1)}>
        <RotateCcw />
        {t("Aynı olayı gönder", "Replay the event")}
      </button>
    </div>
  );
}
export function Answer({
  turn,
  followup,
  cards,
  en,
  t,
  session,
  ask,
  openLetter,
  interviewMemo,
  suggest,
  latest,
  recentOffer,
  live,
  notify,
  onVote,
}: {
  turn: Turn;
  followup: boolean;
  cards: Card[];
  en: boolean;
  t: T;
  session: string;
  ask: (q: string, id?: string, view?: View) => void;
  live: () => void;
  openLetter: (kind: LetterKind) => void;
  interviewMemo?: InterviewState;
  suggest: (q: string) => void;
  latest: boolean;
  recentOffer: boolean;
  notify: (msg: string) => void;
  onVote: (v: number) => void;
}) {
  const { result: r } = turn;
  const answer = r.text;
  const [reading, setReading] = useState("idle"),
    [saving, setSaving] = useState(false);
  const playing = reading !== "idle";
  const cancelRead = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelRead.current?.(), []);
  const rows = r.ids.map((k) => cards.find((c) => c.id === k)!).filter(Boolean);
  const c = rows[0],
    one = r.kind === "answer" && !!c,
    rich = one && !followup,
    idx = +en;
  const link = one && c.art ? source(c, en) : "";
  const url =
    c?.demo +
    (c?.id === "deskminute" && en
      ? "/en"
      : c?.id === "adalara"
        ? "?lang=" + (en ? "en" : "tr")
        : "");
  async function vote(v: number) {
    setSaving(true);
    try {
      const value = v === turn.vote ? 0 : v;
      await post("vote", {
        session,
        turn: turn.key,
        topic: c?.id || r.kind,
        vote: value,
      });
      onVote(value);
      notify(
        value
          ? t("Oyun kaydedildi", "Vote saved")
          : t("Oy kaldırıldı", "Vote removed"),
      );
    } catch {
      notify(t("Oy kaydedilemedi", "Vote not saved"));
    } finally {
      setSaving(false);
    }
  }
  async function copy(share = false) {
    try {
      if (share && navigator.share) {
        await navigator.share({ title: c.name, url: link });
        return;
      }
      await navigator.clipboard.writeText(
        share
          ? link
          : [
              answer,
              ...rows.filter((v) => v.art).map((v) => source(v, en)),
            ].join("\n"),
      );
      notify(
        share
          ? t("Proje bağlantısı kopyalandı", "Only the public URL was copied")
          : t("Yanıt kopyalandı", "Answer copied"),
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        notify(
          t(
            "Proje sayfasını açarak paylaşabilirsin.",
            "Open the source link to share it.",
          ),
        );
    }
  }
  function read() {
    if (playing) {
      cancelRead.current?.();
      return;
    }
    stopVoice();
    cancelRead.current = readAloud(
      answer,
      r.lang ?? (en ? "en" : "tr"),
      (state: string) => {
        setReading(state === "playing" || state === "loading" ? state : "idle");
        if (state === "unsupported")
          notify(
            t(
              "Sesli okuma bu tarayıcıda desteklenmiyor.",
              "Read aloud isn't supported in this browser.",
            ),
          );
        else if (state === "missing")
          notify(
            t(
              "Bu dilde cihaz sesi bulunamadı.",
              "No on-device voice found for this language.",
            ),
          );
        else if (state === "unready")
          notify(
            t(
              "Sesler henüz hazır değil. Biraz sonra tekrar dene.",
              "Voices aren’t ready yet. Try again shortly.",
            ),
          );
        else if (state === "error")
          notify(
            t(
              "Sesli okuma başlatılamadı. Tekrar dene.",
              "Couldn't read aloud. Try again.",
            ),
          );
      },
    );
  }
  const action = (
    name: string,
    icon: any,
    run: () => void,
    active?: boolean,
  ) => (
    <button
      aria-label={name}
      title={name}
      aria-pressed={active}
      class="icon"
      onClick={run}
      disabled={saving}
    >
      {icon}
    </button>
  );
  const direct = (href: string, name: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {name}
      <ArrowUpRight />
    </a>
  );
  return (
    <article class="turn" data-engine={r.engine} data-sources={r.ids.join(" ")}>
      <UserBubble message={turn} t={t} />
      <div class="by">
        <img src="/iz/iz.svg" alt="" width="27" />
        İz{" "}
        <time dateTime={new Date(turn.received).toISOString()}>
          {localTime(turn.received)}
        </time>
      </div>
      {r.text && (
        <p lang={r.lang} dir="auto">
          {r.text}
        </p>
      )}
      {r.kind === "intro" && (
        <>
          <div class="samples">
            {[
              ["tatilzu", t("Web ürünü", "Web product")],
              ["adalara", t("Oyun", "Game")],
              ["deskminute", t("Verimlilik", "Productivity")],
            ].map(([id, label]) => (
              <figure>
                <img src={"/iz/img/cover-" + id + "-560.webp"} alt="" />
                <figcaption>{label}</figcaption>
              </figure>
            ))}
          </div>
          <div class="sources">
            {direct("https://www.linkedin.com/in/rezanicgil/", "LinkedIn")}
          </div>
          <button
            class="textbtn"
            onClick={() =>
              ask(
                t("Birlikte ne yapabiliriz?", "What could we build?"),
                undefined,
                "collaborate",
              )
            }
          >
            {t("Birlikte ne yapabiliriz?", "What could we build?")} →
          </button>
        </>
      )}
      {r.kind === "collaborate" && (
        <div class="ideas">
          {[
            [
              t("Web ve backend", "Web and backend"),
              t(
                "Rezan bir web projesinde hangi işleri üstlenebilir?",
                "What can Rezan own on a web project?",
              ),
            ],
            [
              t("Mobil uygulama ve oyun", "Mobile apps and games"),
              t(
                "Rezan’ın mobil uygulama ve oyun deneyimi nasıl?",
                "What experience does Rezan have with mobile apps and games?",
              ),
            ],
            [
              t("Yapay zeka ve otomasyon", "AI and automation"),
              t(
                "Rezan yapay zeka ve otomasyon projelerine nasıl katkı sağlayabilir?",
                "How can Rezan contribute to AI and automation projects?",
              ),
            ],
            [
              t("Trafik ve maliyet", "Traffic and cost"),
              t(
                "Rezan teknoloji seçerken trafik ve işletme maliyetini nasıl değerlendiriyor?",
                "How does Rezan factor traffic and operating costs into technical choices?",
              ),
            ],
          ].map(([label, q]) => (
            <button onClick={() => suggest(q)}>
              {label}
              <ArrowUpRight />
            </button>
          ))}
        </div>
      )}
      {latest && r.kind === "interview" && (
        <InterviewStep
          t={t}
          memo={interviewMemo}
          open={() => openLetter("interview")}
        />
      )}
      {latest && r.kind === "live" && r.online && (
        <button class="result" onClick={live}>
          <span class="dot" />
          <b>{t("Canlı sohbet talep et", "Request live chat")}</b>
          <span class="to" aria-hidden="true">
            →
          </span>
        </button>
      )}
      {latest && r.kind === "contact" && !r.invitation && (
        <ContactOptions t={t} open={openLetter} memo={interviewMemo} />
      )}
      {latest &&
        !r.invitation &&
        ((r.kind === "live" && !r.online) ||
          (!recentOffer && ["handoff", "unknown"].includes(r.kind))) && (
          <button class="primary" onClick={() => openLetter("letter")}>
            <Mail />
            {t("Rezan’a mesaj bırak", "Leave Rezan a note")}
          </button>
        )}
      {rich && c.id === "event-driven-order-workflow" && <Outbox t={t} />}
      {rich && c.art && c.id !== "event-driven-order-workflow" && (
        <a
          class={"feature " + c.art}
          href={url || link}
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src={photo(c)} alt={c.name} />
          <div class="row spaced">
            <div>
              <b>{c.name}</b>
              <small>{c.title[idx]}</small>
            </div>
            <ArrowUpRight />
          </div>
        </a>
      )}
      {one && c.art && (
        <div class="sources">
          {direct(link, t("Projeyi incele", "Explore project"))}
          {!!c.repo && direct(c.repo, "GitHub")}
          {c.demo &&
            direct(
              url,
              c.id === "poppy" ? t("İzle", "Watch") : t("Demo", "Demo"),
            )}
        </div>
      )}
      {!one && r.kind === "list" && (
        <div class="sources">
          {rows.filter((v) => v.art).map((v) => direct(source(v, en), v.name))}
        </div>
      )}
      {!one &&
        r.kind !== "list" &&
        rows.map((v) => (
          <button
            class="result"
            onClick={() => ask(v.name, v.id, v.art ? "project" : undefined)}
          >
            {v.art ? <img src={cover(v)} alt="" /> : <FileText />}
            <span>
              <b>{v.name}</b>
              <small>{v.title[idx]}</small>
            </span>
            <span class="to" aria-hidden="true">
              →
            </span>
          </button>
        ))}
      {latest && !r.invitation && r.kind === "contact" && (
        <div class="sources">
          {direct("https://www.linkedin.com/in/rezanicgil/", "LinkedIn")}
          {direct(
            site + "/contact?lang=" + (en ? "en" : "tr"),
            t("İletişim", "Contact"),
          )}
        </div>
      )}
      {latest && r.engine === "fallback" && (
        <div class="chips">
          {[t("Rezan’ı tanı", "Meet Rezan"), t("İletişim", "Contact")].map(
            (x, i) => (
              <button
                onClick={() =>
                  ask(x, undefined, (["intro", "contact"] as const)[i])
                }
              >
                {x}
              </button>
            ),
          )}
        </div>
      )}
      {!r.limited && (
        <div class="tools">
          {action(
            reading === "loading"
              ? t("Ses hazırlanıyor · Durdur", "Preparing voice · Stop")
              : playing
                ? t("Okumayı durdur", "Stop reading")
                : t("Dinle", "Listen"),
            reading === "loading" ? (
              <LoaderCircle class="spin" />
            ) : playing ? (
              <Square />
            ) : (
              <Volume2 />
            ),
            read,
            playing,
          )}
          {action(t("Kopyala", "Copy"), <Copy />, () => copy())}
          {one &&
            c.art &&
            action(t("Projeyi paylaş", "Share public link"), <Share2 />, () =>
              copy(true),
            )}
          <span />
          {action(
            t("Yararlı", "Helpful"),
            <ThumbsUp />,
            () => vote(1),
            turn.vote === 1,
          )}
          {action(
            t("Yetersiz", "Not helpful"),
            <ThumbsDown />,
            () => vote(-1),
            turn.vote === -1,
          )}
        </div>
      )}
    </article>
  );
}
