import { render } from "preact";
import { useViewport } from "./useViewport";
import { useState, useEffect, useRef } from "preact/hooks";
import {
  Minus,
  Power,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ArrowUp,
  ArrowUpRight,
  Paperclip,
  Mic,
  Square,
  UserRound,
  Lightbulb,
  X,
  ShieldCheck,
  LoaderCircle,
} from "lucide-preact";
import {
  post,
  type Outgoing,
  site,
  secret,
  type T,
  type Media,
  AiWait,
  Cooldown,
  type View,
  type Card,
  type Turn,
} from "./api";
import { fileError, temporary } from "./fileErrors";
import { useChannel } from "./channel";
import { useIdle } from "./useIdle";
import { playSound } from "./sound";
import { Survey } from "./Survey";
import { Name, Notice } from "./Name";
import { Live, type Room } from "./Live";
import {
  InterviewButton,
  InterviewStep,
  type InterviewState,
  Letter,
  type LetterKind,
  Permission,
} from "./Contact";
import { Answer } from "./Answers";
import {
  DocumentCard,
  VoicePlayer,
  stopVoice,
  UserBubble,
} from "./MessageMedia";
import limits from "../data/limits.json";
import { languageCommand, languageHints } from "./language.mjs";
import { prepareVoices, stopReading } from "./readAloud.mjs";
import { voiceQuestion } from "./recording.mjs";

type Retry = "connect" | "message" | { file: File; kind: string };
type Failure = { text: string; retry?: Retry };

function draftSize(message: string, attachment?: string) {
  const length = Array.from(message.trim()).length;
  const extra = Array.from(attachment?.trim() || "").length;
  const total = length + extra + (extra && length ? 1 : 0);
  const remaining = Math.min(limits.message - length, limits.combined - total);
  return { length, total, remaining, invalid: remaining < 0 };
}

function useCountdown(until: number) {
  const [seconds, count] = useState(0);
  useEffect(() => {
    if (!until) return;
    function tick() {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      count(left);
      if (!left) clearInterval(timer);
    }
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [until]);
  return seconds;
}
function tabSession() {
  try {
    const data = JSON.parse(sessionStorage.getItem("iz.active") || "null");
    if (
      typeof data?.session === "string" &&
      /^[a-f0-9]{48}$/.test(data.session)
    )
      return data.session as string;
  } catch {}
}
function storeSession(session?: string, open = false) {
  try {
    if (session)
      sessionStorage.setItem("iz.active", JSON.stringify({ session, open }));
    else sessionStorage.removeItem("iz.active");
  } catch {}
}
function Iz({ host }: { host: HTMLElement }) {
  const restoring = useRef(tabSession());
  const [en, setEn] = useState(host.lang === "en"),
    lang = en ? "en" : "tr",
    t: T = (a, b) => (en ? b : a);
  const languageChosen = useRef(false);
  const [changingLanguage, changePending] = useState(false);
  function applyLanguage(data: { lang?: string; languageChosen?: boolean }) {
    if (data.lang === "tr" || data.lang === "en") {
      setEn(data.lang === "en");
      languageChosen.current = !!data.languageChosen;
    }
  }
  async function switchLanguage() {
    if (changingLanguage || lock.current) return;
    if (flow === "name" || ending) {
      setEn(!en);
      return;
    }
    changePending(true);
    try {
      applyLanguage(
        await post("language", { session, lang: en ? "tr" : "en" }, AbortSignal.timeout(5000)),
      );
    } catch {
      toast(
        t("Dil değiştirilemedi. Tekrar dene.", "Could not switch language. Please try again."),
      );
    } finally {
      changePending(false);
    }
  }
  const [open, expand] = useState(host.hasAttribute("open")),
    [wide, grow] = useState(false),
    [visitor, greet] = useState(""),
    [flow, go] = useState("name");
  const [cards, load] = useState<Card[]>([]),
    [info, notice] = useState(""),
    [error, setError] = useState<Failure | null>(null),
    [status, setStatus] = useState(""),
    [pending, showPending] = useState<Outgoing | null>(null),
    [dragging, highlight] = useState(false);
  const [turns, set] = useState<Turn[]>([]),
    [input, type] = useState(""),
    [session, resetToken] = useState(() => restoring.current || secret()),
    [context, focus] = useState(host.dataset.project || "");
  // Never persist form fields to web storage or include them in chat turns.
  const [interviewMemo, rememberInterview] = useState<InterviewState>();
  const [recording, rec] = useState(false),
    [ai, setAI] = useState(false),
    [media, attach] = useState<Media | null>(null),
    attachment = !!media,
    [cloud, setCloud] = useState<string | null>(null),
    [archived, storeChat] = useState(false),
    [allowed, permit] = useState(false),
    normal = flow === "home" || flow === "chat",
    [ready, online] = useState(false);
  function fail(text: string, retry?: Retry) {
    setError(text ? { text, retry } : null);
  }
  function retryFailure(action: Retry) {
    if (action === "connect") return void connect();
    if (action === "message")
      return void ask(input, undefined, undefined, true);
    if (!media && !recording && !seconds) void parse(action.file, action.kind);
  }
  const draft = draftSize(input, media?.text);
  const [until, pause] = useState(0),
    seconds = useCountdown(until),
    [aiUntil, delayAi] = useState(0),
    [waitReason, setWaitReason] = useState(""),
    aiWait = useCountdown(aiUntil),
    [pauseReason, setReason] = useState("");
  useEffect(() => {
    const receive = (e: Event) => {
      const { seconds, reason } = (e as CustomEvent<Cooldown>).detail;
      setReason(reason);
      pause(Date.now() + 1000 * seconds);
    };
    window.addEventListener("iz:pause", receive);
    return () => window.removeEventListener("iz:pause", receive);
  }, []);
  const file = useRef<HTMLInputElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    editor = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null),
    timer = useRef(0),
    recorder = useRef<MediaRecorder | null>(null),
    micTimer = useRef(0),
    launch = useRef<HTMLButtonElement>(null);
  const waiting = useRef<(() => void) | null>(null);
  const known = useRef(new Set<string>()),
    lock = useRef(false),
    cancelMic = useRef(false);
  const [muted, mute] = useState(false);
  const chime = useRef<HTMLAudioElement>(null),
    messageSound = useRef<HTMLAudioElement>(null),
    firstStart = useRef(false);
  function openingSound() {
    firstStart.current = false;
    playSound(chime.current);
  }
  function incoming() {
    playSound(messageSound.current);
  }
  function openPopup() {
    if (launch.current && !launch.current.hidden) openingSound();
    expand(true);
  }
  const [joined, join] = useState<Room | null>(null);
  const [withRezan, showRezan] = useState(false);
  const human = flow === "live" && withRezan;
  const confirmEnd = useRef<HTMLDialogElement>(null);
  const [ending, setEnding] = useState("");
  const [timedOut, setTimedOut] = useState(false);
  const [rated, didRate] = useState(false);
  const idle = useIdle(session, () => {
    void post(
      "finish",
      { session, idle: true },
      AbortSignal.timeout(5000),
    ).catch(() => {});
    setTimedOut(true);
    endPopup(
      t(
        "Bir süredir yanıt alamadığım için sohbeti sonlandırdım. Yine beklerim. 👋",
        "I’ve closed the chat after a few quiet minutes. You’re welcome back anytime. 👋",
      ),
    );
  });
  const canJoin =
    archived &&
    open &&
    normal &&
    turns.length > 0 &&
    !status &&
    !seconds &&
    !recording &&
    !attachment;
  const checkPresence = useRef<() => void>(() => {});
  useChannel({
    id: canJoin ? session : "",
    issue: () => post("socket", { session }, AbortSignal.timeout(5500)),
    send: async () => {},
    sync: () => checkPresence.current(),
    slow: 11000,
    fast: 5000,
  });
  useEffect(() => {
    if (archived && !ending) storeSession(session, open);
  }, [archived, session, open, ending]);
  useEffect(() => {
    if (!canJoin) return;
    let disposed = false,
      loading = false;
    async function pulse() {
      if (disposed || loading || document.hidden || lock.current) return;
      loading = true;
      try {
        const room = await post(
          "live",
          { op: "presence", session },
          AbortSignal.timeout(3500),
        );
        if (!disposed && !document.hidden && !lock.current && room.room) {
          stopReading();
          join(room);
          fail("");
          notice("");
          go("live");
          incoming();
        }
      } catch {
        // A missed heartbeat expires on the desk. The next one can recover.
      } finally {
        loading = false;
      }
    }
    void pulse();
    checkPresence.current = pulse;
    return () => {
      disposed = true;
      checkPresence.current = () => {};
    };
  }, [session, canJoin]);
  const current = cards.find((c) => c.id === context);

  const toast = (m: string) => {
    notice(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notice(""), 3200);
  };
  const stop = () => {
    controller.current?.abort();
    cancelMic.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
    stopVoice();
    highlight(false);
    stopReading();
  };
  function close() {
    stop();
    expand(false);
    requestAnimationFrame(() => launch.current?.focus());
  }
  function reset() {
    confirmEnd.current?.close();
    storeSession();
    idle.stop();
    rememberInterview(undefined);
    stop();
    join(null);
    setEnding("");
    setTimedOut(false);
    didRate(false);
    resetToken(secret());
    languageChosen.current = false;
    set([]);
    focus(host.dataset.project || "");
    type("");
    attach(null);
    permit(false);
    storeChat(false);
    waiting.current = null;
    greet("");
    go("name");
    fail("");
    notice("");
  }
  function endPopup(message: string) {
    confirmEnd.current?.close();
    storeSession();
    idle.stop();
    rememberInterview(undefined);
    waiting.current = null;
    fail("");
    notice("");
    set([]);
    permit(false);
    join(null);
    type("");
    attach(null);
    setEnding(message);
    go("survey");
    close();
  }
  const showSurvey = async () => {
    if (lock.current) return;
    stop();
    fail("");
    notice("");
    lock.current = true;
    setStatus(t("Kapatılıyor…", "Closing…"));
    try {
      await post("finish", { session }, AbortSignal.timeout(5000));
      endPopup(t("Sohbet sona erdi.", "Chat ended."));
    } catch {
      toast(
        t(
          "Sohbetin sonu kaydedilemedi. Tekrar dene.",
          "Couldn’t save the end of this chat. Try again.",
        ),
      );
    } finally {
      lock.current = false;
      setStatus("");
    }
  };
  async function connect() {
    try {
      const r = await fetch("/api/iz?op=catalog", {
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw Error();
      const data = await r.json();
      known.current = new Set(data.cards.map((c: Card) => c.id));
      load(data.cards);
      if (data.cooldown) {
        setReason(data.pauseReason);
        pause(Date.now() + 1000 * data.cooldown);
      }
      setAI(data.ai);
      setCloud(data.cloud ?? null);
      if (restoring.current) {
        try {
          const snapshot = await post(
            "resume",
            { session: restoring.current },
            AbortSignal.timeout(6500),
          );
          if (!(snapshot.remaining > 0)) throw Error("410");
          firstStart.current = false;
          greet(snapshot.name);
          storeChat(true);
          permit(!!snapshot.ai);
          applyLanguage(snapshot);
          set(snapshot.turns);
          if (snapshot.interview) rememberInterview(snapshot.interview);
          const last = snapshot.turns.at(-1)?.result;
          if (last?.ids?.length === 1 && known.current.has(last.ids[0]))
            focus(last.ids[0]);
          if (snapshot.live) {
            join(snapshot.live);
            go("live");
          } else go(snapshot.turns.length ? "chat" : "home");
          idle.begin(snapshot.remaining * 1000);
        } catch (error) {
          if (!/410|chat_ended|403|428/.test(String(error))) throw error;
          storeSession();
          if (host.hasAttribute("restoring")) expand(false);
          resetToken(secret());
        }
        restoring.current = undefined;
      }
      online(true);
      fail("");
    } catch {
      online(false);
      fail(
        t(
          "Şu anda bağlanamadım. Tekrar deneyebilir ya da İletişim sayfasına gidebilirsin.",
          "Sources unavailable. Explore the public site.",
        ),
        "connect",
      );
    }
  }
  useEffect(() => {
    prepareVoices();
    connect();
    const start = (e: Event) => {
      const id = (e as CustomEvent).detail;
      expand(true);
      if (typeof id === "string" && known.current.has(id)) focus(id);
    };
    host.addEventListener("iz:open", start);
    return () => {
      stop();
      host.removeEventListener("iz:open", start);
    };
  }, []);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    if (flow !== "chat") el.scrollTop = 0;
    else if (status || error) el.scrollTop = el.scrollHeight;
    else
      el.scrollTop = Math.max(
        0,
        (el.querySelector<HTMLElement>(".turn:last-of-type")?.offsetTop || 0) -
          8,
      );
  }, [turns.length, flow, status, error]);
  async function ask(
    text: string,
    id?: string,
    view?: View,
    submitted = false,
    approved = false,
  ) {
    if (lock.current || changingLanguage || !ready || recording || !normal || seconds > 0) return;
    const item = submitted ? media : null;
    let q =
      text.trim() ||
      (item?.photo
        ? t("Bu görseli yorumlar mısın?", "Can you comment on this image?")
        : "");
    const extracted = item?.text?.trim();
    if (
      (item?.text !== undefined && !extracted) ||
      (!q && !extracted && !item?.audio) ||
      draftSize(q, extracted).invalid
    )
      return;
    const generated = !submitted || (!text.trim() && !!item?.photo);
    const localSwitch = !generated && !item && languageCommand(q);
    const remote = cloud && !view && !localSwitch;
    if (aiWait && !view && !localSwitch) return;
    stopVoice();
    if (!generated && text.trim()) {
      const hint = languageHints(text, languageChosen.current).lang;
      if (hint) setEn(hint === "en");
    }
    if (remote && !allowed && !approved) {
      waiting.current = () => {
        void ask(text, id, view, submitted, true);
      };
      go("permit");
      return;
    }
    const history = !view
      ? turns
          .flatMap((x) => (x.result.memory ? [x.result.memory] : []))
          .slice(-4)
      : [];
    const outgoing: Outgoing = {
      sent: Date.now(),
      q: item ? text.trim() : q,
      picture: item?.picture,
      pdf: item?.pdf,
      audio: item?.audio,
      seconds: item?.seconds,
    };
    notice("");
    showPending(outgoing);
    const ctrl = (controller.current = new AbortController());
    let deadline = window.setTimeout(
      () => ctrl.abort("timeout"),
      item?.audio ? 120000 : 48000,
    );
    lock.current = true;
    setStatus(
      item?.audio
        ? t("Sesini cihazında çözümlüyorum…", "Transcribing on your device…")
        : t("Düşünüyorum…", "Thinking…"),
    );
    fail("");
    go("chat");
    try {
      if (item?.audio) {
        const { transcribeVoice } = await import("./prepare");
        const clip = await transcribeVoice(
          item.audio,
          ctrl.signal,
          languageChosen.current ? lang : undefined,
        );
        if (ctrl.signal.aborted) return;
        q = voiceQuestion(q, clip.text);
        const hint = languageHints(q, languageChosen.current).lang;
        if (hint) setEn(hint === "en");
        if (draftSize(q).invalid) {
          fail(
            t(
              "Bu ses ve yazı birlikte çok uzun. Birini kısaltıp tekrar dene.",
              "This clip and message are too long together. Shorten one and retry.",
            ),
          );
          if (!turns.length) go("home");
          return;
        }
        clearTimeout(deadline);
        deadline = window.setTimeout(() => ctrl.abort("timeout"), 48000);
        setStatus(t("Düşünüyorum…", "Thinking…"));
      }
      const result = await post(
        "ask",
        {
          q,
          extracted,
          expires: item?.expires,
          view,
          history,
          session,
          voice: item?.audio ? true : undefined,
          attachment: !!item && !item.audio,
          photo: item?.photo,
          upload: item?.upload,
          seal: item?.seal,
          cloud: remote ? cloud : undefined,
          generated,
          context:
            view && view !== "project" ? null : id || current?.id || null,
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      applyLanguage(result);
      incoming();
      if (result.kind === "interview") go("interview");
      set((old) => [
        ...old.slice(-29),
        {
          ...outgoing,
          received: Date.now(),
          key: result.turn ?? crypto.randomUUID(),
          vote: 0,
          result,
        },
      ]);
      if (
        result.ids.length === 1 &&
        result.engine !== "fallback" &&
        cards.some((c) => c.id === result.ids[0] && c.art)
      )
        focus(result.ids[0]);
      else if (result.ids.length > 0 || view || result.kind === "contact")
        focus("");
      if (submitted) {
        type("");
        attach(null);
      }
    } catch (e) {
      if (e instanceof Error && e.message === "chat_ended") return;
      if (e instanceof AiWait) {
        setWaitReason(e.reason);
        delayAi(Date.now() + e.seconds * 1000);
        if (!turns.length) go("home");
        if (!submitted && !input) type(text);
        return;
      }
      if (e instanceof Cooldown) {
        if (e.reason === "language") {
          type("");
          attach(null);
        }
        if (!turns.length) go("home");
        return;
      }
      if (e instanceof Error && e.message === "live") {
        toast(t("Rezan sohbete katılıyor…", "Rezan is joining…"));
        return;
      }
      if (!ctrl.signal.aborted || ctrl.signal.reason === "timeout") {
        fail(
          item?.audio && e instanceof Error && e.message === "silent"
            ? t(
                "Sesi net duyamadım. Yeniden kaydedebilir misin?",
                "I couldn’t hear that clearly. Could you record it again?",
              )
            : item?.audio && e instanceof Error && e.message === "audio"
              ? t(
                  "Ses tanıma yüklenemedi. Kaydın duruyor. Bağlantını kontrol edip yeniden deneyebilirsin.",
                  "Speech recognition failed to load. Your clip is here. Check your connection and retry.",
                )
              : String(e).includes("413")
                ? t(
                    "Mesajı veya ek metnini kısaltıp tekrar dene.",
                    "Shorten the message or attachment text and try again.",
                  )
                : String(e).includes("410")
                  ? t(
                      "Ekin süresi doldu. Lütfen dosyayı yeniden seç.",
                      "The attachment expired. Please select it again.",
                    )
                  : String(e).includes("428")
                    ? t(
                        "Oturumun doldu. Yeni bir sohbet başlatmak için sayfayı yenile.",
                        "Session expired. Reload to start a new chat.",
                      )
                    : e instanceof Error && e.message === "private"
                      ? item?.audio
                        ? t(
                            "Kayıtta veya mesajında özel bilgi olabilecek bir bölüm algıladım. İletişim bilgisi paylaşmadan tekrar dener misin?",
                            "The recording or message may include private details. Please try again without contact information.",
                          )
                        : t(
                            "Mesajında veya ekinde özel bilgi olabilecek bir bölüm algıladım. İletişim bilgilerini çıkartıp tekrar dener misin?",
                            "Your message or attachment may include private details. Please try again without contact information.",
                          )
                      : String(e).includes("422") ||
                          (item && String(e).includes("400"))
                        ? t(
                            "Mesajı işleyemedim. Tekrar dener misin? Sorun sürerse sayfayı yenileyebilirsin.",
                            "I couldn’t process this message. Try again or reload if this continues.",
                          )
                        : String(e).includes("409")
                          ? t(
                              "Model değişti. Önce sayfayı yenile.",
                              "The model changed. Reload the page first.",
                            )
                          : String(e).includes("429")
                            ? t(
                                "Çok sayıda istek geldi. Bir dakika sonra tekrar dene.",
                                "Too many requests. Try again in a minute.",
                              )
                            : t(
                                "Yanıt alınamadı. Mesajın taslakta duruyor.",
                                "No answer received. Your draft is still here.",
                              ),
          (temporary(e) ||
            ctrl.signal.reason === "timeout" ||
            (item?.audio && e instanceof Error && e.message === "audio")) &&
            (submitted || !input)
            ? "message"
            : undefined,
        );
        if (!submitted && !input) type(text);
      }
    } finally {
      showPending(null);
      clearTimeout(deadline);
      lock.current = false;
      controller.current = null;
      setStatus("");
    }
  }
  function acceptFiles(files: FileList) {
    if (lock.current || !normal || !ready || seconds || recording) return;
    if (media || files.length !== 1) {
      toast(
        media
          ? t("Önce mevcut eki kaldır.", "Remove the current attachment first.")
          : t("Tek seferde bir dosya seç.", "Choose one file at a time."),
      );
      return;
    }
    const file = files[0];
    const kind = /\.pdf$/i.test(file.name)
      ? "pdf"
      : /\.(png|jpe?g)$/i.test(file.name)
        ? "image"
        : "";
    void parse(file, kind);
  }

  async function parse(blob: File, kind: string) {
    if (lock.current) return;
    notice("");
    if (blob.size > limits.fileBytes || !blob.size || !kind) {
      fail(fileError(t, blob, kind));
      return;
    }
    const ctrl = (controller.current = new AbortController());
    const timeout = window.setTimeout(() => ctrl.abort("timeout"), 47000);
    setStatus(t("Eki cihazda hazırlıyorum…", "Preparing locally…"));
    lock.current = true;
    fail("");
    try {
      const d = await post("read", blob, ctrl.signal, {
        "X-Format": kind === "image" && cloud ? "photo" : kind,
        "X-Iz-Session": session,
      });
      if (ctrl.signal.aborted) return;
      idle.touch();
      const preview = (base64: string) => "data:image/jpeg;base64," + base64;
      const pdf =
        kind === "pdf"
          ? { name: blob.name, pages: d.pages.map(preview), bytes: blob.size }
          : undefined;
      const picture =
        kind === "image" ? preview(d.photo || d.pages[0]) : undefined;
      attach({ ...d, kind, bytes: blob.size, pdf, picture });
      if (!d.truncated && !draftSize(input, d.text).invalid)
        toast(
          t(
            "Ek hazır. Göndermeden önce gözden geçirebilirsin.",
            "Attachment ready for review.",
          ),
        );
      editor.current?.focus();
    } catch (e) {
      if (
        e instanceof Cooldown ||
        (e instanceof Error && e.message === "chat_ended")
      )
        return;
      if (ctrl.signal.aborted && ctrl.signal.reason !== "timeout") return;
      if (temporary(e) || ctrl.signal.reason === "timeout")
        fail(
          t(
            "Dosya şu anda işlenemedi. Bağlantıyı kontrol edip tekrar deneyebilirsin.",
            "The file couldn’t be processed just now. Check your connection and try again.",
          ),
          { file: blob, kind },
        );
      else fail(fileError(t, blob, kind, e instanceof Error ? e.message : ""));
    } finally {
      controller.current = null;
      lock.current = false;
      setStatus("");
      clearTimeout(timeout);
    }
  }
  async function speak() {
    if (recorder.current) {
      if (recorder.current.state === "recording") recorder.current.stop();
      return;
    }
    toast(
      t(
        "İlk sesli soruda ses tanıma için 107 MB’a kadar indirme yapılabilir.",
        "Speech recognition may download up to 107 MB on first use.",
      ),
    );
    let media: MediaStream | undefined;
    try {
      stopVoice();
      stopReading();
      cancelMic.current = false;
      setStatus(t("Mikrofon açılıyor…", "Starting microphone…"));
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ].find((mime) => MediaRecorder.isTypeSupported(mime));
      if (!mimeType) throw Error();
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          autoGainControl: { ideal: true },
          noiseSuppression: { ideal: true },
          echoCancellation: { ideal: true },
        },
      });
      setStatus("");
      if (cancelMic.current) {
        media.getTracks().forEach((s) => s.stop());
        return;
      }
      const r = (recorder.current = new MediaRecorder(media, {
        mimeType,
      }));
      const parts: Blob[] = [];
      let failed = false;
      r.onerror = () => {
        failed = true;
      };
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = async () => {
        clearTimeout(micTimer.current);
        media?.getTracks().forEach((s) => s.stop());
        rec(false);
        recorder.current = null;
        if (cancelMic.current) return;
        setStatus(t("Kayıt hazırlanıyor…", "Preparing recording…"));
        try {
          const raw = new Blob(parts, { type: r.mimeType || mimeType });
          if (failed || !raw.size || raw.size > limits.fileBytes)
            throw Error("audio");
          const { prepareRecording } = await import("./prepare");
          const { audio, seconds } = await prepareRecording(raw);
          if (cancelMic.current) return;
          fail("");
          attach({ kind: "audio", audio, seconds, bytes: audio.size });
        } catch (err) {
          if (!cancelMic.current)
            fail(
              err instanceof Error && err.message === "silent"
                ? t(
                    "Kayıtta ses duyulmuyor. Mikrofonunu kontrol edip tekrar dener misin?",
                    "This recording is silent. Please check your microphone and try again.",
                  )
                : t(
                    "Kaydı okuyamadım. Tekrar dener misin?",
                    "I couldn’t read the recording. Please try again.",
                  ),
            );
        } finally {
          setStatus("");
        }
      };
      r.start();
      rec(true);
      micTimer.current = window.setTimeout(() => {
        if (r.state === "recording") r.stop();
      }, 25000);
    } catch {
      media?.getTracks().forEach((s) => s.stop());
      recorder.current = null;
      setStatus("");
      toast(
        t(
          "Mikrofon kullanılamıyor. Mesajını yazabilirsin.",
          "Microphone unavailable. Type your question instead.",
        ),
      );
    }
  }
  const tool = (label: string, icon: any, run: () => void, off = false) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      class="icon"
      disabled={off}
      onClick={run}
    >
      {icon}
    </button>
  );
  const offer = () => openLetter("letter");
  function openLetter(kind: LetterKind) {
    if (lock.current || recording) return;
    waiting.current = null;
    fail("");
    notice("");
    go(kind);
  }
  function suggest(q: string) {
    if (lock.current || recording) return;
    type(input ? input + " " + q : q);
    requestAnimationFrame(() => editor.current?.focus());
  }
  const home = flow === "home" && !turns.length;
  useViewport(host, open);
  function back() {
    join(null);
    waiting.current = null;
    go(turns.length ? "chat" : "home");
    fail("");
  }
  return (
    <div
      lang={lang}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.currentTarget.querySelector("dialog[open]")
        )
          close();
      }}
    >
      <audio
        hidden
        ref={chime}
        muted={muted}
        preload="none"
        src="/iz/iz-open.wav"
      />
      <audio
        hidden
        ref={messageSound}
        muted={muted}
        preload="none"
        src="/iz/iz-message.wav"
      />
      {!open && ending && (
        <div class={"feedback-prompt" + (!rated && timedOut ? " timeout" : "")}>
          <span role="status">
            {rated ? t("Teşekkürler 😊", "Thank you 😊") : ending}
          </span>
          <button class="textbtn" onClick={() => expand(true)}>
            {rated
              ? t("Geri bildirimim", "My feedback")
              : t("Değerlendir", "Rate chat")}
          </button>
          {tool(t("Kapat", "Dismiss"), <X />, reset)}
        </div>
      )}
      <button
        ref={launch}
        class="launch"
        aria-label={t("İz’e sor", "Ask İz")}
        aria-haspopup="dialog"
        hidden={open}
        aria-expanded={open}
        onClick={() => {
          if (ending) reset();
          openPopup();
          requestAnimationFrame(() => editor.current?.focus());
        }}
      >
        <img src="/iz/iz.svg" alt="" />
        <span>{t("İz’e sor", "Ask İz")}</span>
      </button>
      <section
        role="dialog"
        tabIndex={-1}
        class={"window " + (wide ? "wide" : "")}
        hidden={!open}
        onInputCapture={idle.touch}
        onClickCapture={idle.touch}
        onDragOver={(e) => {
          if (!e.dataTransfer?.types.includes("Files")) return;
          e.preventDefault();
          const canDrop =
            normal && ready && !status && !recording && !seconds && !media;
          e.dataTransfer.dropEffect = canDrop ? "copy" : "none";
          highlight(canDrop);
        }}
        onDragLeave={(e) => {
          if (!(
            e.relatedTarget instanceof Node &&
            e.currentTarget.contains(e.relatedTarget)
          ))
            highlight(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          highlight(false);
          if (e.dataTransfer?.files.length) {
            idle.touch();
            acceptFiles(e.dataTransfer.files);
          }
        }}
        aria-label={t("İz portföy asistanı", "İz portfolio assistant")}
      >
        {dragging && (
          <div class="drop-target">
            <Paperclip size={24} />
            <b>{t("Dosyayı buraya bırak", "Drop your file here")}</b>
            <span>JPG · JPEG · PNG · PDF · 5 MB</span>
          </div>
        )}
        <header class="spaced row">
          <div class="row">
            <img
              class="iz-mark"
              src={human ? "/portfolio/assets/rezan-112.webp" : "/iz/iz.svg"}
              width="37"
              height="37"
              alt={human ? "Rezan" : "İz"}
            />
          </div>
          <div class="row commands">
            {tool(
              muted
                ? t("Sesleri aç", "Enable sounds")
                : t("Sesleri kapat", "Mute sounds"),
              muted ? <VolumeX /> : <Volume2 />,
              () => mute(!muted),
            )}
            <button
              class="textbtn lang"
              disabled={!!status || recording || changingLanguage}
              onClick={switchLanguage}
            >
              {en ? "TR" : "EN"}
            </button>
            {(normal || flow === "live") &&
              tool(
                t("Sohbeti bitir", "End chat"),
                <Power />,
                () => confirmEnd.current?.showModal(),
                !!status,
              )}
            <span class="sizer">
              {tool(
                wide ? t("Daralt", "Shrink") : t("Genişlet", "Expand"),
                wide ? <Minimize2 /> : <Maximize2 />,
                () => grow(!wide),
              )}
            </span>
            {tool(t("Küçült", "Minimize"), <Minus />, close)}
          </div>
        </header>
        <dialog
          class="end-check"
          ref={confirmEnd}
          aria-labelledby="end-question"
        >
          <h3 id="end-question">
            {t("Sohbeti bitirmek istiyor musun?", "End this chat?")}
          </h3>
          <p>
            {t(
              "Devam etmek istersen sohbeti küçültebilirsin.",
              "You can minimize the chat to come back to it.",
            )}
          </p>
          <div class="row spaced">
            <button
              type="button"
              class="textbtn"
              autoFocus
              onClick={() => confirmEnd.current?.close()}
            >
              {t("Vazgeç", "Cancel")}
            </button>
            <button
              type="button"
              class="primary"
              onClick={() => {
                confirmEnd.current?.close();
                void showSurvey();
              }}
            >
              {t("Sohbeti bitir", "End chat")}
            </button>
          </div>
        </dialog>
        {seconds > 0 && (
          <div class="pause-note">
            <div>
              <b role="status">
                {pauseReason === "language"
                  ? t(
                      "Küfür veya hakaret tespit edildi",
                      "Offensive language detected",
                    )
                  : pauseReason === "name"
                    ? t(
                        "Uygunsuz ad denemeleri",
                        "Repeated inappropriate names",
                      )
                    : t(
                        "Çok sık mesaj gönderildi",
                        "Messages sent too quickly",
                      )}
              </b>
              <small>
                {t(
                  "Süre dolunca sohbete devam edebilirsin.",
                  "You can continue when the timer ends.",
                )}
              </small>
            </div>
            <strong role="timer">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </strong>
          </div>
        )}
        {!!idle.left && !status && !seconds && (
          <aside class="idle-reminder">
            <div>
              <span role="status">
                {t("Hala burada mısın?", "Still here?")}
              </span>
              <small>
                {t("Sohbetin kapanmasına ", "Chat closes in ")}
                <time role="timer">{idle.left}</time>
                {t(" sn kaldı.", "s.")}
              </small>
            </div>
            <button class="textbtn" onClick={idle.touch}>
              {t("Sohbete devam et", "Continue chat")}
            </button>
          </aside>
        )}
        <div ref={scroll} class="scroll" aria-busy={!!status}>
          {flow === "notice" ? (
            <Notice t={t} close={back} />
          ) : flow === "name" ? (
            <Name
              t={t}
              allowed={allowed}
              blocked={seconds > 0 || !ready}
              current={visitor}
              session={session}
              lang={lang}
              finish={(value, failed, archive, enabled) => {
                if (firstStart.current) openingSound();
                idle.begin();
                storeChat(archive);
                storeSession(archive ? session : undefined, open);
                permit(enabled);
                if (archived !== archive) attach(null);
                greet(value);
                back();
                if (failed)
                  toast(
                    t(
                      "Tarayıcı kaydı değiştirilemedi. Seçimin bu sohbet için geçerli.",
                      "Browser storage unavailable. Your choice applies to this chat.",
                    ),
                  );
              }}
            />
          ) : flow === "live" ? (
            <Live
              visible={open}
              initial={joined}
              onActive={showRezan}
              onLanguage={applyLanguage}
              draft={!!input.trim()}
              previous={turns.slice(-2).flatMap((turn) => [
                {
                  by: "visitor",
                  text: turn.q,
                  at: turn.sent / 1000,
                  preview:
                    turn.audio || turn.picture || turn.pdf ? turn : undefined,
                },
                { by: "iz", text: turn.result.text, at: turn.received / 1000 },
              ])}
              blocked={seconds > 0}
              incoming={incoming}
              visitor={visitor}
              t={t}
              session={session}
              back={back}
              offer={offer}
              rate={showSurvey}
              ended={(message) => {
                endPopup(message);
                void post(
                  "finish",
                  { session },
                  AbortSignal.timeout(5000),
                ).catch(() => {
                  /* Server expiry also closes a disconnected chat. */
                });
              }}
            />
          ) : flow === "letter" || flow === "job" || flow === "interview" ? (
            <Letter
              key={flow}
              memo={interviewMemo}
              remember={rememberInterview}
              reopen={() => openLetter("interview")}
              blocked={seconds > 0}
              job={flow !== "letter"}
              interview={flow === "interview"}
              visitor={visitor}
              session={session}
              t={t}
              back={back}
            />
          ) : flow === "permit" ? (
            <Permission
              t={t}
              back={back}
              offer={offer}
              confirm={async () => {
                if (lock.current) return;
                lock.current = true;
                try {
                  await post("permission", {
                    session,
                    version: cloud,
                    allow: true,
                  });
                } catch {
                  toast(
                    t(
                      "İzin kaydedilemedi. Tekrar deneyebilirsin.",
                      "Unable to save your choice. Please try again.",
                    ),
                  );
                  return;
                } finally {
                  lock.current = false;
                }
                permit(true);
                const run = waiting.current;
                waiting.current = null;
                run?.();
              }}
            />
          ) : flow === "survey" ? (
            <Survey
              blocked={seconds > 0}
              t={t}
              session={session}
              close={close}
              rated={(value) => {
                didRate(value);
                if (value) close();
              }}
              reset={() => {
                reset();
                close();
              }}
            />
          ) : (
            <>
              {home && (
                <div class="welcome">
                  <div class="intro">
                    <img class="mascot" alt="" src="/iz/iz.svg" />
                    <div>
                      <h2>
                        {visitor
                          ? t("Selam, ", "Hi, ") + visitor + "!"
                          : t("Hoş geldin!", "Welcome!")}{" "}
                        <span aria-hidden="true">👋</span>
                      </h2>
                      <p>
                        {current?.art ? (
                          <button
                            type="button"
                            class="page-topic"
                            disabled={!ready || seconds > 0}
                            onClick={() =>
                              ask(
                                t(
                                  current.name + " hakkında konuşalım",
                                  "Tell me about " + current.name,
                                ),
                                current.id,
                                "project",
                              )
                            }
                          >
                            <span>
                              {current.name} ·{" "}
                              {t("Bu projeyi anlat", "Explore this project")}
                            </span>
                            <ArrowUpRight size={15} />
                          </button>
                        ) : (
                          t("Bugün ne konuşalım?", "What’s on your mind today?")
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    class="path blue"
                    disabled={!ready || seconds > 0}
                    onClick={() =>
                      ask(
                        t("Rezan kimdir?", "Who is Rezan?"),
                        undefined,
                        "intro",
                      )
                    }
                  >
                    <span class="glass">
                      <UserRound />
                    </span>
                    <span>
                      <b>{t("Rezan’ı tanı", "Meet Rezan")}</b>
                      <small>
                        {t(
                          "İlgi alanları ve deneyimi",
                          "Interests and experience",
                        )}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </button>
                  <button
                    class="path mint"
                    disabled={!ready || seconds > 0}
                    onClick={() =>
                      ask(
                        t(
                          "Birlikte ne yapabiliriz?",
                          "What could we build together?",
                        ),
                        undefined,
                        "collaborate",
                      )
                    }
                  >
                    <span class="glass">
                      <Lightbulb />
                    </span>
                    <span>
                      <b>
                        {t("Birlikte ne yapabiliriz?", "What could we build?")}
                      </b>
                      <small>
                        {t(
                          "Rezan’ın katkı sağlayabileceği alanlar",
                          "Where Rezan can contribute",
                        )}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </button>
                  {interviewMemo ? (
                    <InterviewStep
                      memo={interviewMemo}
                      t={t}
                      open={() => openLetter("interview")}
                    />
                  ) : (
                    <InterviewButton
                      t={t}
                      open={openLetter}
                      disabled={!ready || seconds > 0}
                      featured
                    />
                  )}
                  <div class="ideas">
                    <button disabled={!ready || seconds > 0} onClick={offer}>
                      {t(
                        "Proje öner veya mesaj bırak",
                        "Propose a project or leave a note",
                      )}
                      <ArrowUpRight />
                    </button>
                    <button
                      disabled={!ready || seconds > 0}
                      onClick={() =>
                        ask(t("İletişim", "Contact"), undefined, "contact")
                      }
                    >
                      {t("İletişim", "Contact")}
                      <ArrowUpRight />
                    </button>
                  </div>
                </div>
              )}
              {turns.map((turn, i) => (
                <Answer
                  key={turn.key}
                  turn={turn}
                  followup={
                    i > 0 &&
                    turns[i - 1].result.ids.length === 1 &&
                    turns[i - 1].result.ids[0] === turn.result.ids[0]
                  }
                  cards={cards}
                  en={en}
                  t={t}
                  session={session}
                  live={() => {
                    if (!lock.current && !recording) go("live");
                  }}
                  ask={ask}
                  suggest={suggest}
                  openLetter={openLetter}
                  interviewMemo={interviewMemo}
                  latest={i === turns.length - 1 && !status && !error}
                  recentOffer={turns
                    .slice(Math.max(0, i - 2), i)
                    .some((x) =>
                      ["handoff", "unknown", "contact"].includes(x.result.kind),
                    )}
                  notify={toast}
                  onVote={(v) =>
                    set((old) =>
                      old.map((o) =>
                        o.key === turn.key ? { ...o, vote: v } : o,
                      ),
                    )
                  }
                />
              ))}
              {pending && <UserBubble message={pending} t={t} pending />}
              {status && (
                <div class="busy" role="status">
                  <LoaderCircle class="spin" />
                  {status}
                  <button class="textbtn" onClick={stop}>
                    {t("Durdur", "Stop")}
                  </button>
                </div>
              )}
              {error && (
                <div role="alert">
                  {error.text}
                  {error.retry && (
                    <div class="sources">
                      <button
                        class="textbtn"
                        onClick={() => error.retry && retryFailure(error.retry)}
                      >
                        {t("Tekrar dene", "Retry")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {info && (
          <div class="toast" role="status">
            {info}
          </div>
        )}
        {normal && (
          <footer>
            {aiWait > 0 && !seconds && (
              <div class="ai-wait">
                <span role="status">
                  {waitReason === "busy"
                    ? t(
                        "Önceki yanıtı hazırlıyorum.",
                        "I’m finishing the previous reply.",
                      )
                    : waitReason === "queue"
                      ? t(
                          "Şu an biraz yoğunum.",
                          "I’m a little busy right now.",
                        )
                      : t(
                          "Birazdan gönderebilirsin. Taslağın burada.",
                          "Your draft is here. You can send it shortly.",
                        )}
                </span>
                <strong
                  role="timer"
                  aria-label={t("Yeniden gönderim", "Send again")}
                >
                  {Math.floor(aiWait / 60)}:
                  {String(aiWait % 60).padStart(2, "0")}
                </strong>
              </div>
            )}
            {media && !pending && (
              <div class="preview">
                {media.audio && (
                  <VoicePlayer
                    file={media.audio}
                    seconds={media.seconds}
                    t={t}
                  />
                )}
                {media.pdf && <DocumentCard pdf={media.pdf} t={t} />}
                {media.picture && (
                  <div class="row">
                    <img
                      src={media.picture}
                      alt={t("Seçilen görsel", "Selected image")}
                    />
                    <small>{t("Görsel hazır", "Image ready")}</small>
                  </div>
                )}
                {media.text !== undefined && (
                  <details
                    open={!!media.truncated || draft.total > limits.combined}
                  >
                    <summary>
                      {t("Gönderilecek metni incele", "Review text to send")}
                    </summary>
                    <textarea
                      aria-label={t("Ek metni", "Attachment text")}
                      rows={3}
                      value={media.text}
                      onInput={(e) =>
                        attach({ ...media, text: e.currentTarget.value })
                      }
                    />
                  </details>
                )}
              </div>
            )}
            {!pending &&
              ((attachment && !media?.audio) ||
                draft.length >= limits.message * 0.8) && (
                <div class={"input-size" + (draft.invalid ? " over" : "")}>
                  {media?.truncated && (
                    <div>
                      {t(
                        "Önizleme ilk 6.000 karakteri içeriyor. Göndermek istediğin kısmı bırak.",
                        "Preview shows the first 6,000 characters. Keep only the part you want to send.",
                      )}
                    </div>
                  )}
                  {media?.text !== undefined && archived && (
                    <div>
                      {t(
                        "Arşive özgün dosya kaydedilir.",
                        "The original file is archived.",
                      )}
                    </div>
                  )}
                  {!!media?.bytes && (
                    <span>
                      {(media.bytes / 1e6).toLocaleString(lang, {
                        maximumFractionDigits: 2,
                      })}{" "}
                      / {limits.fileBytes / 1e6} MB ·{" "}
                    </span>
                  )}
                  <span>
                    {media?.text !== undefined && draft.length <= limits.message
                      ? t("Toplam", "Total") +
                        " " +
                        draft.total +
                        " / " +
                        limits.combined
                      : t("Mesaj", "Message") +
                        " " +
                        draft.length +
                        " / " +
                        limits.message}
                  </span>
                  {draft.invalid && (
                    <div role="status">
                      {t(
                        "Göndermek için " +
                          -draft.remaining +
                          " karakter kısalt.",
                        "Remove " + -draft.remaining + " characters to send.",
                      )}
                    </div>
                  )}
                </div>
              )}
            {(!ai || current || (attachment && !pending) || recording) && (
              <div class="meta">
                {recording ? (
                  <span class="rec">
                    {t("Dinliyorum · En çok 25 sn", "Listening · 25s limit")}
                  </span>
                ) : current ? (
                  <button onClick={() => focus("")}>
                    {current.name}
                    <X />
                  </button>
                ) : !ai ? (
                  <span>{t("Yapay zeka bağlantısı yok", "AI is offline")}</span>
                ) : null}
                {attachment && !pending && (
                  <button
                    onClick={() => {
                      attach(null);
                    }}
                  >
                    {t("Eki sil", "Clear file")} <X />
                  </button>
                )}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(input, undefined, undefined, true);
              }}
            >
              <input
                hidden
                ref={file}
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                onChange={(e) => {
                  const files = e.currentTarget.files;
                  if (files?.length) acceptFiles(files);
                  e.currentTarget.value = "";
                }}
              />
              {tool(
                t(
                  "Görsel veya PDF ekle · En fazla 5 MB",
                  "Attach image or PDF · Up to 5 MB",
                ),
                <Paperclip />,
                () => file.current?.click(),
                !!status || recording || seconds > 0 || attachment,
              )}
              <textarea
                ref={editor}
                aria-label={t("Mesaj", "Message")}
                placeholder={t("Mesajını yaz…", "Ask İz…")}
                rows={Math.min(
                  5,
                  Math.max(
                    pending ? 1 : input.split("\n").length,
                    pending ? 1 : Math.ceil(input.length / 36),
                    1,
                  ),
                )}
                value={pending ? "" : input}
                disabled={!!status || recording || seconds > 0}
                onInput={(e) => {
                  if (error && error.retry !== "connect") fail("");
                  type(e.currentTarget.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    ask(input, undefined, undefined, true);
                  }
                }}
              />
              {tool(
                recording
                  ? t("Kaydı bitir", "Stop recording")
                  : t("Sesle sor", "Record voice"),
                recording ? <Square fill="currentColor" /> : <Mic />,
                speak,
                !!status || attachment || (seconds > 0 && !recording),
              )}
              <button
                type="submit"
                aria-label={t("Gönder", "Send")}
                class="send"
                disabled={
                  !ready ||
                  changingLanguage ||
                  seconds > 0 ||
                  draft.invalid ||
                  (aiWait > 0 && (!!media || !languageCommand(input))) ||
                  (!input.trim() &&
                    !media?.photo &&
                    !media?.text?.trim() &&
                    !media?.audio) ||
                  (media?.text !== undefined && !media.text.trim()) ||
                  !!status ||
                  recording
                }
              >
                <ArrowUp />
              </button>
            </form>
            <details class="privacy">
              <summary>
                <ShieldCheck />
                {t("Veri kullanımı", "Data use")}
              </summary>
              <p>
                {t(
                  "Ekleri tarayıcın hazırlar. Sohbet tercihlerini ve kimlerin hangi bilgilere erişebileceğini aydınlatma metninde görebilirsin. İz yanılabilir.",
                  "Your browser prepares attachments. Read the privacy notice for details about your choices and who can access your data. İz can make mistakes.",
                )}
                {cloud &&
                  t(
                    " İzin verdiğinde mesaj, son dört yazışmadan kesitler ve seçili görsel ya da ses ve PDF metni Anthropic’e iletilir. Sohbeti temizlemek arşivi, mesaj kutusunu veya sağlayıcı kayıtlarını silmez.",
                    " With permission your message, excerpts of four turns and any selected image or audio and PDF text go to Anthropic. Clearing chat does not erase archives, inbox or provider records.",
                  )}
              </p>
              <button
                class="textbtn"
                disabled={!!status || recording}
                onClick={() => {
                  go("name");
                }}
              >
                {visitor
                  ? t(
                      "Adımı ve tercihlerimi düzenle",
                      "Edit or forget your name",
                    )
                  : t(
                      "Adımı ve tercihlerimi düzenle",
                      "Edit name and preferences",
                    )}
              </button>
              <button
                class="textbtn"
                disabled={!!status || recording}
                onClick={() => go("notice")}
              >
                {t("KVKK Aydınlatma Metni", "Privacy notice")}
              </button>
              {archived && (
                <button
                  class="textbtn"
                  onClick={async () => {
                    try {
                      await post("erase-history", { session });
                      storeChat(false);
                      storeSession();
                      attach(null);
                      toast(
                        t(
                          "Arşiv silindi ve kayıt durduruldu.",
                          "Archive deleted and recording disabled.",
                        ),
                      );
                    } catch {
                      toast(
                        t("Silme doğrulanamadı.", "Deletion not confirmed."),
                      );
                    }
                  }}
                >
                  {t(
                    "30 günlük arşivimi sil ve kaydı durdur",
                    "Delete my archive and stop saving",
                  )}
                </button>
              )}
              {allowed && (
                <button
                  class="textbtn"
                  onClick={async () => {
                    permit(false);
                    try {
                      await post("permission", {
                        session,
                        version: cloud,
                        allow: false,
                      });
                    } catch {
                      toast(
                        t(
                          "İzin cihazda kapandı. Oturumu da bitirebilirsin.",
                          "Disabled here. You can also end this chat.",
                        ),
                      );
                      return;
                    }
                    toast(
                      t(
                        "Yeni mesajdan önce tekrar izin isteyeceğim.",
                        "I’ll ask again before sending.",
                      ),
                    );
                  }}
                >
                  {t("Yapay zeka iznini kapat", "Revoke AI permission")}
                </button>
              )}
              <button
                class="textbtn"
                onClick={async () => {
                  try {
                    await post("forget", { session });
                    await post("finish", { session });
                    reset();
                    toast(
                      t("Sohbet ve oylar temizlendi", "Chat and votes cleared"),
                    );
                  } catch {
                    toast(
                      t("Silme doğrulanamadı", "Could not confirm deletion"),
                    );
                  }
                }}
              >
                {t(
                  "Bu oturumdaki oyları ve sohbeti sil",
                  "Clear this session and votes",
                )}
              </button>
            </details>
          </footer>
        )}
      </section>
    </div>
  );
}

class IzAssistant extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = "/iz/build/chat.css?v=6";
    const el = document.createElement("div");
    el.hidden = true;
    style.onload = () => {
      el.hidden = false;
      root
        .querySelector<HTMLElement>(".window")
        ?.focus({ preventScroll: true });
    };
    style.onerror = () => {
      el.hidden = false;
      el.textContent = "İz bağlantısı kurulamadı. rezan.dev/contact";
    };
    root.append(style, el);
    render(<Iz host={this} />, el);
  }
}
if (!customElements.get("iz-assistant"))
  customElements.define("iz-assistant", IzAssistant);
