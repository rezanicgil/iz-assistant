import { useState, useRef } from "preact/hooks";
import { ArrowRight, ArrowLeft, ShieldCheck } from "lucide-preact";
import { post, type T } from "./api";
import { alias } from "./alias";
import notice from "../data/notice.json";

const key = "iz:preferred-name:v1",
  lifetime = 30 * 86400000;
function previous() {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    if (
      data &&
      typeof data.name === "string" &&
      alias(data.name) === "ok" &&
      Number.isFinite(data.until) &&
      data.until > Date.now() &&
      data.until <= Date.now() + lifetime
    )
      return data.name as string;
    if (data) localStorage.removeItem(key);
  } catch {}
  return "";
}
export function Notice({ t, close }: { t: T; close: () => void }) {
  return (
    <section
      class="survey legal"
      aria-label={t("KVKK Aydınlatma Metni", "Privacy notice")}
    >
      <button class="textbtn" onClick={close}>
        <ArrowLeft />
        {t("Geri", "Back")}
      </button>
      <h2>{t("KVKK Aydınlatma Metni", "Privacy notice")}</h2>
      <small>
        {t("rezan.dev", "rezan.dev")} · {notice.version}
      </small>
      {notice.sections.map(([tr, en, paragraph, translation]) => (
        <div>
          <h3>{t(tr, en)}</h3>
          <p>{t(paragraph, translation)}</p>
        </div>
      ))}
      <a href={"mailto:" + notice.contact}>{notice.contact}</a>
      <button class="primary" onClick={close}>
        {t("Geri dön", "Return")}
      </button>
    </section>
  );
}
export function Name({
  t,
  finish,
  current,
  session,
  lang,
  blocked,
  allowed,
}: {
  allowed: boolean;
  blocked: boolean;
  t: T;
  finish: (
    name: string,
    failed: boolean,
    archive: boolean,
    enabled: boolean,
  ) => void;
  current: string;
  session: string;
  lang: string;
}) {
  const [stored, storedAs] = useState(previous),
    [name, change] = useState(current || stored),
    [read, ack] = useState(false),
    [show, details] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const prompt = useRef<HTMLButtonElement>(null);
  const clean = name.normalize("NFC").trim().replace(/\s+/g, " "),
    check = alias(clean);
  function forget() {
    try {
      localStorage.removeItem(key);
      storedAs("");
      change("");

      fail("");
    } catch {
      fail(t("Tarayıcı kaydı silinemedi.", "Could not clear browser storage."));
    }
  }
  async function enter(archive: boolean) {
    if (blocked || busy || !read || check === "invalid") return;
    lock(true);
    fail("");
    try {
      await post("entry", {
        session,
        version: notice.version,
        read,
        lang,
        alias: clean,
        archive,
      });
      if (check === "blocked") {
        lock(false);
        return;
      }
    } catch (err) {
      lock(false);
      if (err instanceof Error && err.message === "428") {
        ack(false);
        fail(
          t(
            "Aydınlatma metni güncellendi. Sayfayı yenileyip güncel metni okuyarak tekrar başlayabilirsin.",
            "The privacy notice has changed. Refresh the page and read the new notice to start.",
          ),
        );
        return;
      }
      if (String(err).includes("422")) {
        fail(
          t(
            "Farklı bir ad dene. Üç uygunsuz denemede 5 dakika ara verilir.",
            "Try a different name. Three inappropriate attempts trigger a 5-minute pause.",
          ),
        );
        return;
      }
      if (String(err).includes("429")) {
        fail(
          t(
            "Çok sık deneme yapıldı. Biraz sonra tekrar dene.",
            "Too many attempts. Please try again shortly.",
          ),
        );
        return;
      }
      fail(
        t(
          "Giriş doğrulanamadı. Bağlantını kontrol edip tekrar dene.",
          "Entry could not be verified. Please check your connection and try again.",
        ),
      );
      return;
    }
    let failed = false;
    try {
      if (clean && archive)
        localStorage.setItem(
          key,
          JSON.stringify({ name: clean, until: Date.now() + lifetime }),
        );
      else if (clean !== stored) localStorage.removeItem(key);
    } catch {
      failed = true;
    }
    finish(clean, failed, archive, allowed);
  }
  if (show)
    return (
      <Notice
        t={t}
        close={() => {
          details(false);
          requestAnimationFrame(() => prompt.current?.focus());
        }}
      />
    );
  return (
    <div class="greeting">
      <div class="orbit">
        <img alt="" class="mascot" src="/iz/iz.svg" />
      </div>
      <h2>
        {stored
          ? t("Tekrar merhaba, ben İz.", "Welcome back, I’m İz.")
          : t("Selam, ben İz.", "Hi, I’m İz.")}
      </h2>
      <p>
        {t(
          "Rezan’ın yapay zeka destekli asistanıyım. Rezan’ın deneyimini, neler yapabileceğini ve ona nasıl ulaşabileceğini anlatabilirim.",
          "I’m Rezan’s AI-powered assistant. I can tell you about Rezan’s experience, how he could help and how to reach him.",
        )}
      </p>
      <form
        class="naming"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <label>
          {t("Sana nasıl hitap edeyim?", "What should I call you?")}
          <input
            type="text"
            autoComplete="off"
            placeholder={t("Adın veya takma adın", "First name or nickname")}
            value={name}
            maxLength={32}
            disabled={busy}
            onFocus={(e) => e.currentTarget.select()}
            onInput={(e) => {
              change(e.currentTarget.value);
            }}
          />
        </label>
        {check !== "ok" && (
          <small role="alert">
            {check === "blocked"
              ? t(
                  "Bu takma ad uygun değil. Başka bir ad seçebilir veya boş bırakabilirsin.",
                  "Please choose another nickname or leave this blank.",
                )
              : t(
                  "Adını yalnızca harflerle yazabilir veya boş bırakabilirsin.",
                  "Use letters for your name or leave this blank.",
                )}
          </small>
        )}
        {stored && (
          <button
            class="textbtn"
            type="button"
            onClick={forget}
            disabled={busy}
          >
            {t("Kayıtlı adımı sil", "Forget my saved name")}
          </button>
        )}
        <button
          class="textbtn legal-link"
          ref={prompt}
          type="button"
          disabled={busy}
          onClick={() => details(true)}
        >
          <ShieldCheck />
          {t("KVKK Aydınlatma Metni", "Privacy notice")} ↗
        </button>
        <label class="choose">
          <input
            required
            type="checkbox"
            disabled={busy}
            checked={read}
            onChange={(e) => ack(e.currentTarget.checked)}
          />
          {t(
            "KVKK Aydınlatma Metni’ni okudum.",
            "I have read the privacy notice.",
          )}
        </label>
        <div class="archive-note">
          <b>{t("Kayıtlı sohbet izni", "Saved chat permission")}</b>
          <small>
            {t(
              "Rezan açık sohbeti okuyup talep olmadan katılabilir. Katıldığında sana haber veririm. Adın, mesajların, eklerden çıkarılan metinler, engellenen yazılar ve olaylar en fazla 30 gün saklanır. Geçici sohbet arşivlenmez.",
              "Rezan can read and join an open chat without a request. I’ll let you know when he joins. Names, messages, extracted text, blocked chat text and events are kept for up to 30 days. Temporary chats are not archived.",
            )}
          </small>
        </div>
        {error && <small role="alert">{error}</small>}
        <button
          type="button"
          class="primary"
          disabled={blocked || busy || check === "invalid" || !read}
          onClick={() => enter(true)}
        >
          {t("Okudum ve onaylıyorum · Başla", "I agree · Start saved chat")}
          <ArrowRight />
        </button>
        <button
          type="button"
          class="primary alt"
          disabled={blocked || busy || check === "invalid" || !read}
          onClick={() => enter(false)}
        >
          {t("Geçici sohbet başlat", "Start temporary chat")}
        </button>
      </form>
    </div>
  );
}
