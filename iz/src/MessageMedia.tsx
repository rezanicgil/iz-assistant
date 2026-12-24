import { stopReading } from "./readAloud.mjs";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  Pause,
  Play,
  Maximize2,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-preact";
import { localTime, type T, type Outgoing, type DocumentPreview } from "./api";

let current: HTMLAudioElement | undefined;
export function stopVoice() {
  current?.pause();
  current = undefined;
}

const clock = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const shape = new WeakMap<Blob, Promise<{ seconds: number; bars: number[] }>>();
function waveform(file: Blob) {
  const cached = shape.get(file);
  if (cached) return cached;
  const work = (async () => {
    const context = new OfflineAudioContext(1, 1, 16000);
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const bars = Array.from({ length: 36 }, (_, i) => {
      const start = Math.floor((i * samples.length) / 36);
      const end = Math.floor(((i + 1) * samples.length) / 36);
      let power = 0;
      for (let k = start; k < end; k++) power += samples[k] ** 2;
      return Math.sqrt(power / Math.max(1, end - start));
    });
    const peak = Math.max(0.001, ...bars);
    return {
      seconds: decoded.duration,
      bars: bars.map((v) => 3 + Math.round(21 * Math.sqrt(v / peak))),
    };
  })();
  shape.set(file, work);
  return work;
}

export function VoicePlayer({
  file,
  seconds = 0,
  t,
}: {
  file: Blob;
  seconds?: number;
  t: T;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, play] = useState(false),
    [failed, fail] = useState(false);
  const [duration, measure] = useState(seconds),
    [at, seek] = useState(0);
  const [bars, draw] = useState<number[]>(Array(36).fill(4));
  useEffect(() => {
    const audio = ref.current!;
    const url = URL.createObjectURL(file);
    let disposed = false;
    audio.src = url;
    play(false);
    fail(false);
    seek(0);
    measure(seconds);
    // Decode short, locally recorded clips for an accurate WebM duration.
    // For imported files let the media element read metadata before decoding.
    const read = () =>
      void waveform(file)
        .then((data) => {
          if (!disposed) {
            draw(data.bars);
            measure(data.seconds);
          }
        })
        .catch(() => {
          /* Native audio controls remain available without waveform data. */
        });
    const metadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        measure(audio.duration);
        if (audio.duration <= 31) read();
      }
    };
    audio.addEventListener("loadedmetadata", metadata);
    if (seconds > 0) read();
    return () => {
      disposed = true;
      audio.removeEventListener("loadedmetadata", metadata);
      if (current === audio) stopVoice();
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    };
  }, [file, seconds]);
  const fraction = duration > 0 ? Math.min(1, at / duration) : 0;
  const label = playing ? t("Duraklat", "Pause") : t("Oynat", "Play");
  return (
    <div class="voice-player">
      <audio
        ref={ref}
        preload="metadata"
        onPlaying={() => play(true)}
        onPause={() => play(false)}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
        onEnded={(e) => {
          if (current === e.currentTarget) current = undefined;
          play(false);
          seek(0);
        }}
        onError={() => fail(true)}
      />
      <button
        type="button"
        class="voice-toggle"
        aria-label={label}
        title={label}
        onClick={async () => {
          const audio = ref.current!;
          if (!audio.paused) {
            audio.pause();
            return;
          }
          stopVoice();
          stopReading();
          current = audio;
          fail(false);
          try {
            if (audio.ended || audio.currentTime >= audio.duration)
              audio.currentTime = 0;
            await audio.play();
          } catch {
            if (current === audio) fail(true);
          }
        }}
      >
        {playing ? (
          <Pause fill="currentColor" size={16} />
        ) : (
          <Play fill="currentColor" size={16} />
        )}
      </button>
      {failed ? (
        <small role="status">
          {t("Ses oynatılamadı.", "Can’t play audio.")}
        </small>
      ) : (
        <>
          <div class="waveform">
            <svg
              viewBox="0 0 144 28"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {bars.map((v, i) => (
                <rect
                  x={4 * i}
                  y={(28 - v) / 2}
                  width="2.7"
                  height={v}
                  rx="1.35"
                  fill={i / 36 < fraction ? "currentColor" : "#91a9da"}
                />
              ))}
            </svg>
            <input
              type="range"
              min="0"
              max={duration || 1}
              step="0.01"
              value={Math.min(at, duration)}
              disabled={!duration}
              aria-label={t("Oynatma konumu", "Playback position")}
              aria-valuetext={clock(at) + " / " + clock(Math.ceil(duration))}
              onInput={(e) => {
                const value = e.currentTarget.valueAsNumber;
                ref.current!.currentTime = value;
                seek(value);
              }}
            />
          </div>
          <span class="voice-time">
            {clock(Math.ceil(Math.max(0, duration - at)))}
          </span>
        </>
      )}
    </div>
  );
}

function Picture({ url, t }: { url: string; t: T }) {
  const modal = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        class="sent-photo"
        aria-label={t("Görseli büyüt", "Enlarge image")}
        onClick={() => modal.current?.showModal()}
      >
        <img src={url} alt={t("Gönderilen görsel", "Sent image")} />
        <Maximize2 size={16} />
      </button>
      <dialog
        ref={modal}
        class="photo-dialog"
        aria-label={t("Görsel önizleme", "Image preview")}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <img src={url} alt={t("Gönderilen görsel", "Sent image")} />
        <button
          type="button"
          aria-label={t("Görseli kapat", "Close image")}
          onClick={() => modal.current?.close()}
        >
          <X size={20} />
        </button>
      </dialog>
    </>
  );
}

export function DocumentCard({ pdf, t }: { pdf: DocumentPreview; t: T }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, select] = useState(0);
  const total = pdf.pages.length;
  const pick = (n: number) => select(Math.max(0, Math.min(total - 1, n)));
  return (
    <>
      <button
        type="button"
        class="doc-card"
        aria-label={t("PDF’yi önizle", "Preview PDF") + " · " + pdf.name}
        onClick={() => {
          select(0);
          ref.current?.showModal();
        }}
      >
        <img src={pdf.pages[0]} alt="" />
        <span>
          <b dir="auto">{pdf.name}</b>
          <small>
            <strong>PDF</strong> {total}{" "}
            {t("sayfa", total === 1 ? "page" : "pages")} ·{" "}
            {Math.ceil(pdf.bytes / 1000)} KB
          </small>
        </span>
        <Maximize2 size={15} />
      </button>
      <dialog
        ref={ref}
        class="photo-dialog document-dialog"
        aria-label={t("PDF önizleme", "PDF preview")}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") pick(index + 1);
          if (e.key === "ArrowLeft") pick(index - 1);
        }}
      >
        <div class="viewer-head">
          <b dir="auto">{pdf.name}</b>
          <button
            type="button"
            aria-label={t("PDF’yi kapat", "Close PDF")}
            onClick={() => ref.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <img src={pdf.pages[index]} alt={t("Sayfa ", "Page ") + (index + 1)} />
        <div class="viewer-nav">
          <button
            type="button"
            disabled={!index}
            aria-label={t("Önceki sayfa", "Previous page")}
            onClick={() => pick(index - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span aria-live="polite">
            {index + 1} / {total}
          </span>
          <button
            type="button"
            disabled={index + 1 >= total}
            aria-label={t("Sonraki sayfa", "Next page")}
            onClick={() => pick(index + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </dialog>
    </>
  );
}

export function UserBubble({
  message,
  t,
  pending = false,
}: {
  message: Outgoing;
  t: T;
  pending?: boolean;
}) {
  const { audio, seconds, picture, pdf, q, sent } = message;
  return (
    <div
      class={
        "question" +
        (pending ? " pending" : "") +
        (audio || picture || pdf ? " with-media" : "")
      }
    >
      {audio && <VoicePlayer file={audio} seconds={seconds} t={t} />}
      {picture && <Picture url={picture} t={t} />}
      {pdf && <DocumentCard pdf={pdf} t={t} />}
      {q && <span dir="auto">{q}</span>}
      <time dateTime={new Date(sent).toISOString()}>{localTime(sent)}</time>
    </div>
  );
}
