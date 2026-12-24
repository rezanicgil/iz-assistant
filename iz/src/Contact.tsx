import { alias } from "./alias";
import { useRef, useState } from "preact/hooks";
import {
  ArrowLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  Mail,
  ShieldCheck,
} from "lucide-preact";
import { Cooldown, post, secret, type T } from "./api";

type Panel = { t: T; back: () => void };
export function Permission({
  t,
  back,
  confirm,
  offer,
}: { confirm: () => void; offer: () => void } & Panel) {
  return (
    <div class="survey panel">
      <button class="textbtn" onClick={back}>
        <ArrowLeft />
        {t("Geri", "Back")}
      </button>
      <h2>{t("Yanıtı nasıl hazırlıyorum?", "How I answer")}</h2>
      <div class="note blue">
        <strong class="row">
          <ShieldCheck size={19} />
          {t("Yapay zeka ile sohbet", "Chat with AI")}
        </strong>
        <p>
          {t(
            "İzin verirsen bu mesajı, son dört yazışmadan kısa bölümleri ve seçtiğin varsa görseli veya ses ve PDF metnini yanıt üretmek için Anthropic’e aktarırım. Veriler yurt dışında işlenebilir.",
            "If you continue, Anthropic receives this message, excerpts from up to four prior exchanges and any attached image or extracted audio or PDF text to generate an answer. Processing may take place abroad.",
          )}
        </p>
      </div>
      <p>
        {t(
          "Özel bilgi, müşteri verisi veya kimlik içeren dosya paylaşma. Yanıtlar hata içerebilir.",
          "Avoid private information, client data and identity documents. Answers may contain mistakes.",
        )}
      </p>
      <p>
        {t(
          "Bu seçim açık sohbet boyunca geçerli. Veri kullanımı menüsünden kapatabilirsin. Profil ve mesaj kutusu yapay zeka kullanmaz.",
          "Your choice lasts for this chat. You can turn it off under data use. Profile and inbox work without AI.",
        )}
      </p>
      <button class="primary" onClick={confirm}>
        {t("Bu sohbet için izin ver ve gönder", "Allow for this chat and send")}
      </button>
      <button class="textbtn centered" onClick={offer}>
        {t("Yapay zeka kullanmadan mesaj bırak", "Leave a note without AI")}
      </button>
    </div>
  );
}

export type LetterKind = "interview" | "job" | "letter";

export function InterviewButton({
  t,
  open,
  featured = false,
  disabled = false,
}: {
  t: T;
  open: (kind: LetterKind) => void;
  featured?: boolean;
  disabled?: boolean;
}) {
  const title = t("İş görüşmesi ayarla", "Schedule an interview");
  return (
    <button
      class={featured ? "path apricot" : "primary"}
      onClick={() => open("interview")}
      disabled={disabled}
      aria-label={title}
    >
      {featured ? (
        <>
          <span class="glass">
            <CalendarDays />
          </span>
          <span>
            <b>{title}</b>
            <small>
              {t(
                "Pozisyonu paylaş, uygun saatlere bak",
                "Share the role and check availability",
              )}
            </small>
          </span>
          <ArrowUpRight />
        </>
      ) : (
        <>
          <CalendarDays />
          {title}
        </>
      )}
    </button>
  );
}

export function ContactOptions({
  memo,
  t,
  open,
}: {
  t: T;
  open: (kind: LetterKind) => void;
  memo?: InterviewState;
}) {
  return (
    <div
      class="contact-options"
      role="group"
      aria-label={t("İletişim seçenekleri", "Contact options")}
    >
      {memo ? (
        <InterviewStep t={t} memo={memo} open={() => open("interview")} />
      ) : (
        <InterviewButton t={t} open={open} />
      )}
      <button class="result" onClick={() => open("job")}>
        <BriefcaseBusiness size={18} />
        <b>{t("Yazılı iş teklifi bırak", "Send a written job offer")}</b>
        <span class="to" aria-hidden="true">
          →
        </span>
      </button>
      <button class="result" onClick={() => open("letter")}>
        <Mail size={18} />
        <b>{t("Rezan’a mesaj bırak", "Leave Rezan a note")}</b>
        <span class="to" aria-hidden="true">
          →
        </span>
      </button>
    </div>
  );
}

export type Receipt = {
  ticket: string;
  invitation?: string;
  stage: "ready" | "details" | "unavailable";
  issue: "role" | "topic" | "contact" | "";
};
export type InterviewState = {
  nonce: string;
  role: string;
  company: string;
  workplace: string;
  name: string;
  reply: string;
  body: string;
  receipt?: Receipt;
};

function missingDetail(issue: Receipt["issue"], t: T) {
  if (issue === "contact")
    return t(
      "Pozisyon ve görüşme konusundan bağlantı ve iletişim bilgilerini çıkar. E-posta için ayrı bir alan var.",
      "Remove links and contact details from the role and topic. Use the separate email field.",
    );
  if (issue === "role")
    return t(
      "Hangi pozisyon veya proje için görüşmek istediğini yaz.",
      "Enter the role or project you would like to discuss.",
    );
  return t(
    "Görüşme konusunu kısaca yaz. Örneğin “Mobil ekip için tanışma” yeterli.",
    "Briefly describe the topic, such as “Mobile team introduction”.",
  );
}
export function InterviewStep({
  memo,
  t,
  open,
}: {
  memo?: InterviewState;
  t: T;
  open: () => void;
}) {
  const stage = memo?.receipt?.stage;
  return (
    <button class="result interview-resume" onClick={open}>
      <CalendarDays size={18} />
      <b>
        {stage === "ready"
          ? t("Görüşme saatini seç", "Choose a meeting time")
          : stage === "details"
            ? t("Görüşme talebini düzenle", "Edit interview request")
            : stage === "unavailable"
              ? t("Görüşme talebini gör", "View interview request")
              : t("Görüşme formunu aç", "Open meeting form")}
      </b>
      <span aria-hidden="true">→</span>
    </button>
  );
}
export function Letter({
  memo,
  remember,
  reopen,
  blocked,
  job,
  interview: initial,
  session,
  t,
  back,
  visitor,
}: {
  blocked: boolean;
  job: boolean;
  interview: boolean;
  memo?: InterviewState;
  remember: (value?: InterviewState) => void;
  reopen: () => void;
  session: string;
  visitor: string;
} & Panel) {
  const restored = initial ? memo : undefined;
  const panel = useRef<HTMLDivElement>(null);
  function scrollTop() {
    requestAnimationFrame(() =>
      panel.current?.parentElement?.scrollTo({ top: 0 }),
    );
  }
  const [interview, choose] = useState(initial);
  const [receipt, setReceipt] = useState(restored?.receipt);
  const [nonce] = useState(() => restored?.nonce ?? secret()),
    [topic, pick] = useState("project"),
    [role, setRole] = useState(restored?.role ?? ""),
    [company, setCompany] = useState(restored?.company ?? ""),
    [workplace, setWorkplace] = useState(restored?.workplace ?? ""),
    [name, setName] = useState(restored?.name ?? visitor),
    [reply, setReply] = useState(restored?.reply ?? ""),
    [body, setBody] = useState(restored?.body ?? ""),
    [agreed, agree] = useState(!!restored?.receipt),
    [status, show] = useState(
      restored?.receipt?.stage === "details"
        ? ""
        : (restored?.receipt?.ticket ?? ""),
    ),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const snapshot = (result?: Receipt) => ({
    nonce,
    role,
    company,
    workplace,
    name,
    reply,
    body,
    receipt: result,
  });
  function leaveForm() {
    if (interview && !receipt) remember(snapshot());
    back();
  }
  async function refresh() {
    if (!receipt || busy) return;
    lock(true);
    try {
      const result = await post("interview-status", {
        session,
        ticket: receipt.ticket,
      });
      setReceipt(result);
      remember(snapshot(result));
      fail("");
    } catch {
      fail(
        t(
          "Takvime ulaşamadım. Tekrar deneyebilirsin.",
          "Couldn't reach the calendar. Please try again.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  async function send() {
    if (busy || (blocked && !status) || alias(name) !== "ok") return;
    lock(true);
    fail("");
    try {
      if (status) {
        await post("withdraw", { session, ticket: status });
        if (interview) {
          remember(undefined);
          setReceipt(undefined);
        }
        show("removed");
      } else {
        const letter = await post("letter", {
          ...(job
            ? {
                topic: interview ? "interview" : "job",
                role,
                company,
                workplace,
              }
            : { topic }),
          name,
          reply,
          body,
          nonce,
          session,
          acknowledged: agreed,
          ticket: interview ? receipt?.ticket : undefined,
        });
        show(letter.ticket);
        if (interview) {
          setReceipt(letter);
          remember(snapshot(letter));
        } else {
          setRole("");
          setCompany("");
          setWorkplace("");
          setName("");
          setReply("");
          setBody("");
        }
      }
      scrollTop();
    } catch (e) {
      if (e instanceof Cooldown) return;
      fail(
        String(e).includes("429")
          ? t(
              "Saatlik mesaj sınırına ulaştın.",
              "Hourly message limit reached.",
            )
          : String(e).includes("422")
            ? t(
                "E-postanı kontrol et ve hassas bilgileri kaldır.",
                "Check your email and remove sensitive details.",
              )
            : t(
                "İşlemi doğrulayamadım. Tekrar deneyebilirsin.",
                "I couldn't confirm this. Please retry.",
              ),
      );
    } finally {
      lock(false);
    }
  }
  const removed = status === "removed";
  if (status)
    return (
      <div ref={panel} class={interview ? "done interview-done" : "done"}>
        <div class="success">
          <Check />
        </div>
        <h2 aria-live="polite">
          {removed
            ? t("Mesajın silindi", "Note deleted")
            : interview
              ? t(
                  "Görüşme talebin Rezan’ın kutusunda",
                  "Your interview request is in Rezan’s inbox",
                )
              : job
                ? t(
                    "İş teklifin Rezan’ın kutusunda",
                    "Your offer is in Rezan’s inbox",
                  )
                : t("Mesajın Rezan’ın kutusunda", "Saved to Rezan’s inbox")}
        </h2>
        {!removed && (
          <>
            {interview && receipt && (
              <>
                {receipt.stage === "ready" && receipt.invitation ? (
                  <>
                    <p>
                      {t(
                        "Son adım, Google Takvim’de 15 dakikalık görüşmen için bir saat seçip onaylamak.",
                        "Choose and confirm a time on Google Calendar to book your 15-minute meeting.",
                      )}
                    </p>
                    <Invite
                      token={receipt.invitation}
                      ticket={receipt.ticket}
                      t={t}
                      session={session}
                    />
                  </>
                ) : receipt.stage === "details" ? (
                  <div class="interview-hint" role="status">
                    <b>{t("Saat seçmeden önce", "Before choosing a time")}</b>
                    <p>{missingDetail(receipt.issue, t)}</p>
                  </div>
                ) : (
                  <>
                    <p>
                      {t(
                        "Takvime şu an erişemiyorum. Talebin kayıtlı, henüz bir saat ayrılmadı.",
                        "Scheduling is temporarily unavailable. Your request is saved but no time is reserved.",
                      )}
                    </p>
                    <button class="primary" disabled={busy} onClick={refresh}>
                      {t(
                        "Takvimi tekrar kontrol et",
                        "Check the calendar again",
                      )}
                    </button>
                  </>
                )}
                <button
                  class={receipt.stage === "details" ? "primary" : "textbtn"}
                  disabled={busy}
                  onClick={() => {
                    show("");
                    fail("");
                    agree(true);
                    scrollTop();
                  }}
                >
                  {t("Görüşme talebini düzenle", "Edit interview request")}
                </button>
              </>
            )}
            {!interview && (
              <p>
                {t("Kayıt numarası", "Reference")} · {status}
              </p>
            )}
            <small>
              {t(
                interview
                  ? "Kutudan silmek Google Takvim’de onaylanmış bir randevuyu iptal etmez."
                  : "Bu ekranı kapatmadan mesajını geri çekebilirsin. Önceden okunmuş olabilir.",
                interview
                  ? "Deleting the request does not cancel a confirmed Google Calendar booking."
                  : "You can withdraw the note before leaving this screen. It may already have been read.",
              )}
            </small>
            <button class="textbtn" disabled={busy} onClick={send}>
              {t("Kutudan sil", "Delete from inbox")}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          class={interview && !removed ? "result return-chat" : "primary"}
          disabled={busy}
          onClick={back}
        >
          {t("Sohbete dön", "Return to chat")}
        </button>
      </div>
    );
  return (
    <div ref={panel} class="survey panel">
      <button class="textbtn" disabled={busy} onClick={leaveForm}>
        <ArrowLeft />
        {t("Geri", "Back")}
      </button>
      <h2>
        {interview
          ? receipt
            ? t("Görüşme talebini düzenle", "Edit interview request")
            : t("İş görüşmesi ayarla", "Schedule an interview")
          : job
            ? t("Yazılı iş teklifi", "Written job offer")
            : t("Rezan’a mesaj bırak", "Leave a note for Rezan")}
      </h2>
      <p>
        {interview
          ? t(
              "Pozisyonu veya projeyi ve görüşme konusunu kısaca yaz. Ardından Google Takvim’den saat seçebilirsin. Form yapay zekaya gönderilmez.",
              "Share the role or project and a short agenda, then choose a time on Google Calendar. This form stays out of AI.",
            )
          : job
            ? t(
                "Teklifin doğrudan Rezan’ın kutusuna gider. Form yapay zekaya gönderilmez.",
                "Your offer goes directly to Rezan’s inbox. This form stays out of AI.",
              )
            : t(
                "Sadece bu formdaki bilgiler kutuya gider. Sohbetin ve eklerin dışarıda kalır.",
                "Only this form goes to the inbox. Chat history and attachments stay separate.",
              )}
      </p>
      {receipt?.stage === "details" && (
        <p class="interview-hint" role="status">
          {missingDetail(receipt.issue, t)}
        </p>
      )}
      {job && !receipt && (
        <button
          class="textbtn"
          disabled={busy}
          onClick={() => {
            if (!interview && memo) {
              reopen();
              return;
            }
            choose(!interview);
            agree(false);
            fail("");
          }}
        >
          {interview
            ? t("Yalnızca yazılı teklif bırak", "Send a written offer instead")
            : t("İş görüşmesi ayarla", "Schedule an interview")}
        </button>
      )}
      <form
        class="letter"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {job ? (
          <>
            <label>
              {interview
                ? t("Pozisyon veya proje", "Role or project")
                : t("Pozisyon", "Position")}
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={role}
                placeholder={t(
                  "Örn. Full Stack Geliştirici",
                  "e.g. Full Stack Developer",
                )}
                onInput={(e) => setRole(e.currentTarget.value)}
              />
            </label>
            <fieldset>
              <legend>
                {t(
                  "Çalışma düzeni · isteğe bağlı",
                  "Work arrangement · optional",
                )}
              </legend>
              <div class="seg">
                {[
                  ["remote", t("Uzaktan", "Remote")],
                  ["hybrid", t("Hibrit", "Hybrid")],
                  ["onsite", t("Ofiste", "On-site")],
                ].map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={workplace === k}
                    onClick={() => setWorkplace(workplace === k ? "" : k)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <div class="seg">
            {[
              ["project", t("Proje", "Project")],
              ["collaboration", t("İş birliği", "Collaboration")],
              ["note", t("Not", "Note")],
            ].map(([k, v]) => (
              <button
                type="button"
                aria-pressed={topic === k}
                onClick={() => pick(k)}
              >
                {v}
              </button>
            ))}
          </div>
        )}
        <label>
          {interview
            ? t("Görüşme konusu", "Interview topic")
            : job
              ? t("Teklifin", "Your offer")
              : t("Mesajın", "Your note")}
          <textarea
            required
            minLength={interview ? 2 : 3}
            maxLength={1400}
            placeholder={
              interview
                ? t(
                    "Örn. Ödeme ekibimizdeki API geliştirme rolünü konuşmak istiyoruz.",
                    "e.g. We’d like to discuss an API engineering role on our payments team.",
                  )
                : job
                  ? t(
                      "Ekibi, sorumlulukları ve varsa ücret aralığını kısaca anlat.",
                      "Briefly describe the team, responsibilities and any salary range.",
                    )
                  : topic === "note"
                    ? t("Ne iletmek istersin?", "What’s on your mind?")
                    : t(
                        "Ne yapmak istiyorsun, nerede desteğe ihtiyacın var?",
                        "What do you want to build and where could Rezan help?",
                      )
            }
            value={body}
            onInput={(e) => setBody(e.currentTarget.value)}
          />
        </label>
        <div class={job ? "job-fields" : undefined}>
          {job && (
            <label>
              {t("Şirket · isteğe bağlı", "Company · optional")}
              <input
                type="text"
                maxLength={100}
                autoComplete="organization"
                value={company}
                onInput={(e) => setCompany(e.currentTarget.value)}
              />
            </label>
          )}
          <label>
            {t("Adın · isteğe bağlı", "Name · optional")}
            <input
              type="text"
              maxLength={60}
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            {alias(name) !== "ok" && (
              <small role="alert">
                {t(
                  "Bu ad uygun değil. Başka bir ad seç veya boş bırak.",
                  "Choose a different name or leave it blank.",
                )}
              </small>
            )}
          </label>
        </div>
        <label>
          {job
            ? t("Dönüş için e-posta adresin", "Your email for a reply")
            : t(
                "Yanıt istersen e-posta adresin",
                "Your email if you’d like a reply",
              )}
          <input
            type="email"
            required={job}
            autoComplete="email"
            maxLength={180}
            value={reply}
            onInput={(e) => setReply(e.currentTarget.value)}
          />
        </label>
        <details class="proof">
          <summary>
            <ShieldCheck size={16} />
            {t("Mesajın nasıl saklanır?", "How is my note stored?")}
          </summary>
          <p>
            {t(
              "Rezan İçgil, talebini incelemek ve varsa adresine yanıt vermek için mesajını sunucuda şifreli olarak en fazla 30 gün saklar. Form yapay zekaya gönderilmez. Hassas bilgi paylaşma.",
              "Rezan İçgil stores your encrypted message for up to 30 days to review and optionally reply. Form data stays out of AI. Do not share sensitive data.",
            )}
          </p>
        </details>
        <label class="choose">
          <input
            type="checkbox"
            required
            checked={agreed}
            onChange={(e) => agree(e.currentTarget.checked)}
          />
          {interview
            ? t(
                "Görüşme talebimin Rezan’ın kutusuna kaydedilmesini istiyorum.",
                "Save this interview request to Rezan’s inbox.",
              )
            : job
              ? t(
                  "İş teklifimin Rezan’ın kutusuna kaydedilmesini istiyorum.",
                  "Save this job offer to Rezan’s inbox.",
                )
              : t(
                  "Mesajımın bu amaçla Rezan’ın kutusuna kaydedilmesini istiyorum.",
                  "I want this note saved to Rezan’s inbox for this purpose.",
                )}
        </label>
        {error && <div role="alert">{error}</div>}
        <button
          type="submit"
          class="primary"
          disabled={
            busy ||
            blocked ||
            !agreed ||
            body.trim().length < (interview ? 2 : 3) ||
            alias(name) !== "ok" ||
            (job && (role.trim().length < 2 || !reply.trim()))
          }
        >
          {interview ? <CalendarDays /> : <Mail />}
          {busy
            ? t("Kaydediliyor…", "Saving…")
            : interview
              ? receipt
                ? t("Güncelle ve saat seç", "Update and choose a time")
                : t("Talebi ilet ve saat seç", "Submit and choose a time")
              : job
                ? t("İş teklifini gönder", "Send job offer")
                : t("Mesajı bırak", "Leave note")}
        </button>
      </form>
    </div>
  );
}

function Invite({
  session,
  t,
  token,
  ticket,
}: {
  session: string;
  t: T;
  token: string;
  ticket: string;
}) {
  const [target, show] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const active = useRef(token);
  async function reveal() {
    if (busy) return;
    lock(true);
    fail("");
    // Create a tab synchronously within the click gesture. If popups are
    // disabled, render an ordinary link once the server authorizes it.
    let tab: Window | null = null;
    try {
      try {
        tab = window.open("about:blank", "_blank");
        if (tab) {
          tab.opener = null;
          tab.document.title = t("Takvim açılıyor…", "Opening calendar…");
        }
      } catch {
        tab = null;
      }
      const open = () =>
        post(
          "booking",
          { session, token: active.current },
          AbortSignal.timeout(10000),
        );
      let result;
      try {
        result = await open();
      } catch (e) {
        if (!(e instanceof Error) || e.message !== "410") throw e;
        const renewed = await post("interview-status", { session, ticket });
        if (!renewed.invitation) throw e;
        active.current = renewed.invitation;
        result = await open();
      }
      if (
        !/^https:\/\/calendar\.app\.google\/[a-zA-Z0-9]{8,60}$/.test(result.url)
      )
        throw Error();
      if (tab && !tab.closed) tab.location.replace(result.url);
      else show(result.url);
    } catch (e) {
      tab?.close();
      if (!(e instanceof Cooldown))
        fail(
          t(
            "Takvim açılamadı. Talebin kayıtlı, tekrar deneyebilirsin.",
            "The calendar could not open. Your request is saved. Please retry.",
          ),
        );
    } finally {
      lock(false);
    }
  }
  return (
    <div class="note mint schedule">
      <strong class="row">
        <CalendarDays size={19} />
        {t("Rezan’la tanış", "Meet Rezan")} · 15 {t("dk", "min")}
      </strong>
      <small>
        {t(
          "Hafta içi 10.00–17.00 · İstanbul",
          "Weekdays 10:00–17:00 · Istanbul",
        )}{" "}
        · Google Meet
      </small>
      {error && <small role="alert">{error}</small>}
      {target ? (
        <a class="row" href={target} rel="noreferrer noopener" target="_blank">
          {t("Google Takvim’de saat seç", "Choose a time on Google Calendar")}
          <ArrowUpRight size={16} />
        </a>
      ) : (
        <button class="primary" disabled={busy} onClick={reveal}>
          {busy
            ? t("Takvim açılıyor…", "Opening calendar…")
            : t(
                "Google Takvim’de saat seç",
                "Choose a time on Google Calendar",
              )}
          <ArrowUpRight size={16} />
        </button>
      )}
    </div>
  );
}
