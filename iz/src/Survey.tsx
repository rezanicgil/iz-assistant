import { useState } from "preact/hooks";
import {
  Star,
  Check,
  ArrowRight,
  ArrowLeft,
  Trash2,
  ChevronDown,
} from "lucide-preact";
import { Cooldown, post, type T } from "./api";

export function Survey({
  blocked,
  t,
  session,
  close,
  rated,
  reset,
}: {
  blocked: boolean;
  t: T;
  session: string;
  close: () => void;
  rated: (value: boolean) => void;
  reset: () => void;
}) {
  const [page, go] = useState(1),
    [stars, rate] = useState(0),
    [found, pick] = useState(""),
    [tags, tag] = useState<string[]>([]);
  const [note, write] = useState(""),
    [agree, check] = useState(false),
    [err, error] = useState(""),
    [busy, saving] = useState(false);
  async function save(remove = false) {
    if (busy || (blocked && !remove)) return;
    saving(true);
    error("");
    try {
      const r = await post(
        remove ? "forget" : "survey",
        remove
          ? { session }
          : {
              session,
              rating: stars,
              outcome: found,
              tags,
              comment: note.trim(),
              consent: agree,
            },
      );
      if (!r.ok) throw Error();
      go(remove ? 4 : 3);
      rated(!remove);
    } catch (e) {
      if (e instanceof Cooldown) return;
      error(
        String(e).includes("422")
          ? t(
              "Yorumdan kişisel bilgileri ve bağlantıları kaldır.",
              "Remove personal information and links.",
            )
          : t(
              "İşlem doğrulanamadı. Tekrar dene.",
              "Could not confirm the change. Please retry.",
            ),
      );
    } finally {
      saving(false);
    }
  }
  if (page >= 3)
    return (
      <div class="done">
        <span class="success">
          <Check size={30} />
        </span>
        <h2>
          {page === 3
            ? t("Teşekkürler", "Thank you")
            : t("Geri bildirim silindi", "Feedback deleted")}
        </h2>
        <p>
          {page === 3
            ? t("Geri bildirimin kaydedildi.", "Your feedback was saved.")
            : t(
                "Bu görüşmenin puanı, yorumu ve oyları kaldırıldı.",
                "Rating, comment and votes were removed.",
              )}
        </p>
        <button class="primary" disabled={busy} onClick={reset}>
          {t("Kapat", "Close")}
        </button>
        {page === 3 && (
          <button class="textbtn" disabled={busy} onClick={() => save(true)}>
            <Trash2 />
            {t("Geri bildirimimi sil", "Delete my feedback")}
          </button>
        )}
        {err && <div role="alert">{err}</div>}
      </div>
    );
  return (
    <section class="survey">
      <div class="row spaced">
        <small>
          {t("Deneyim", "Experience")} · {page} / 2
        </small>
        <button class="textbtn" disabled={busy} onClick={close}>
          {t("Kapat", "Close")}
        </button>
      </div>
      <div class={"bar step" + page}>
        <i />
        <i />
      </div>
      {page === 1 ? (
        <>
          <h2>{t("Aradığını buldun mu?", "Did you find it?")}</h2>
          <div class="seg">
            {[
              ["yes", t("Evet", "Yes")],
              ["part", t("Kısmen", "Partly")],
              ["no", t("Hayır", "No")],
            ].map(([key, label]) => (
              <button aria-pressed={found === key} onClick={() => pick(key)}>
                {label}
              </button>
            ))}
          </div>
          <h3>{t("Deneyimin nasıldı?", "How was your experience?")}</h3>
          <div class="stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                aria-label={n + t(" yıldız", " stars")}
                aria-pressed={stars === n}
                class={n <= stars ? "lit" : ""}
                onClick={() => rate(n)}
              >
                <Star size={29} fill={n <= stars ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <h3>
            {t("Neler etkiliydi?", "What stood out?")}{" "}
            <small>{t("İsteğe bağlı", "Optional")}</small>
          </h3>
          <div class="chips">
            {[
              ["sources", t("Kaynaklar", "Sources")],
              ["speed", t("Hız", "Speed")],
              ["content", t("Yanıtlar", "Answers")],
              ["ui", t("Tasarım", "Design")],
            ].map(([key, label]) => (
              <button
                aria-pressed={tags.includes(key)}
                onClick={() =>
                  tag(
                    tags.includes(key)
                      ? tags.filter((v) => v !== key)
                      : [...tags, key],
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
          <button
            class="primary"
            disabled={!stars || !found}
            onClick={() => go(2)}
          >
            {t("Devam et", "Continue")} <ArrowRight />
          </button>
          <button class="textbtn centered" onClick={reset}>
            {t("Puan vermeden bitir", "Finish without rating")}
          </button>
        </>
      ) : (
        <>
          <h2>{t("Eklemek istediğin bir şey?", "Anything to add?")}</h2>
          <label>
            {t("Yorum · İsteğe bağlı", "Comment · Optional")}
            <textarea
              maxlength={480}
              value={note}
              placeholder={t(
                "Kişisel bilgi yazma.",
                "Leave out personal details.",
              )}
              onInput={(e) => write(e.currentTarget.value)}
            />
          </label>
          <details open>
            <summary>
              {t("Veri kullanımı", "Data use")} <ChevronDown />
            </summary>
            <p>
              {t(
                "Kayıtlı sohbette Rezan puanı, sonucu, seçtiğin başlıkları ve izin verdiğin yorumu konuşmayla birlikte görür. Kayıtları sonuç ekranında silebilirsin. Kayıtlar en geç 30 gün içinde silinir.",
                "In saved chat, Rezan sees your rating, outcome, tags and approved comment alongside the conversation. Delete on the next screen. Records expire within 30 days.",
              )}
            </p>
          </details>
          <label class="choose">
            <input
              type="checkbox"
              checked={agree}
              onChange={(e) => check(e.currentTarget.checked)}
            />
            {t(
              "Yorumumun da yanıt kalitesini değerlendirmek için saklanmasına izin veriyorum.",
              "Allow my comment to be stored to evaluate answer quality.",
            )}
          </label>
          {note.trim() && !agree && (
            <small>
              {t(
                "Yorumu kaldırarak yalnızca puan gönderebilirsin.",
                "Clear the comment to send only your rating.",
              )}
            </small>
          )}
          {err && <div role="alert">{err}</div>}
          <div class="row">
            <button
              class="square"
              disabled={busy}
              aria-label={t("Geri", "Back")}
              onClick={() => go(1)}
            >
              <ArrowLeft />
            </button>
            <button
              class="primary"
              disabled={busy || blocked || (!!note.trim() && !agree)}
              onClick={() => save()}
            >
              {busy ? "…" : t("Gönder", "Send feedback")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
