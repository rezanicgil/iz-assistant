import { recordingWav } from "./recording.mjs";
import limits from "../data/limits.json";
function canvas(w: number, h: number) {
  const el = document.createElement("canvas");
  el.width = Math.max(1, Math.round(w));
  el.height = Math.max(1, Math.round(h));
  const context = el.getContext("2d", { alpha: false })!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, el.width, el.height);
  return { el, context };
}
const jpeg = (el: HTMLCanvasElement, quality = 0.78) =>
  el.toDataURL("image/jpeg", quality).split(",")[1];
async function decodeMono(blob: Blob, rate: number) {
  const decoder = new OfflineAudioContext(1, 1, rate);
  const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
  if (audio.duration > 28 || audio.duration < 0.18) throw Error("audio");
  if (audio.numberOfChannels === 1) return audio.getChannelData(0).slice();
  const render = new OfflineAudioContext(1, audio.length, rate);
  const src = render.createBufferSource();
  src.buffer = audio;
  src.connect(render.destination);
  src.start();
  return (await render.startRendering()).getChannelData(0).slice();
}

export async function prepareRecording(blob: Blob) {
  const rate = 24000;
  const samples = await decodeMono(blob, rate);
  return { audio: recordingWav(samples, rate), seconds: samples.length / rate };
}

export async function transcribeVoice(
  blob: Blob,
  signal: AbortSignal,
  established?: string,
) {
  signal.throwIfAborted();
  const samples = await decodeMono(blob, 16000);
  signal.throwIfAborted();
  const worker = new Worker("/iz/build/voice.js?v=3", { type: "module" });
  try {
    return await new Promise<{ text: string }>((resolve, reject) => {
      const abort = () => reject(Error("audio"));
      signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = (e) => {
        signal.removeEventListener("abort", abort);
        e.data.text
          ? resolve({ text: e.data.text })
          : reject(Error(e.data.error || "silent"));
      };
      worker.onerror = () => {
        signal.removeEventListener("abort", abort);
        abort();
      };
      worker.postMessage({ samples, established }, [samples.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
export async function prepare(
  file: Blob,
  kind: string,
  signal?: AbortSignal,
) {
  if (file.size > limits.fileBytes) throw Error("413");
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (kind === "photo" || kind === "image") {
    if (!(
      (header[0] === 255 && header[1] === 216 && header[2] === 255) ||
      (header[0] === 137 &&
        header[1] === 80 &&
        header[2] === 78 &&
        header[3] === 71)
    ))
      throw Error("image");
    const img = await createImageBitmap(file);
    try {
      if (img.width * img.height > 16000000) throw Error("image_pixels");
      const ratio = Math.min(1, 1024 / Math.max(img.width, img.height));
      const { el, context } = canvas(img.width * ratio, img.height * ratio);
      context.drawImage(img, 0, 0, el.width, el.height);
      let photo = jpeg(el);
      if (photo.length > 825000) photo = jpeg(el, 0.55);
      if (!photo || photo.length > 825000) throw Error("image_pixels");
      return { photo };
    } finally {
      img.close();
    }
  }
  if (kind !== "pdf" || String.fromCharCode(...header.slice(0, 5)) !== "%PDF-")
    throw Error("pdf");
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/iz/build/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    maxImageSize: 16000000,
    disableFontFace: true,
    useSystemFonts: true,
    enableXfa: false,
    disableAutoFetch: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    useWasm: false,
  });
  const abort = () => void task.destroy();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 5) throw Error("pdf_pages");
    const pages: string[] = [],
      lines: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(i);
      const dims = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 750 / Math.max(dims.width, dims.height),
      });
      const { el } = canvas(viewport.width, viewport.height);
      await page.render({ viewport, canvas: el }).promise;
      pages.push(jpeg(el, 0.74));
      const content = await page.getTextContent();
      lines.push(content.items.map((x) => ("str" in x ? x.str : "")).join(" "));
      page.cleanup();
    }
    const text = lines
      .join("\n")
      .trim()
      .replace(/[ \t]+/g, " ");
    if (!text) throw Error("empty_extract");
    return {
      text: text.slice(0, limits.preview),
      pages,
      truncated: text.length > limits.preview,
    };
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException")
      throw Error("pdf_encrypted");
    throw e;
  } finally {
    signal?.removeEventListener("abort", abort);
    await task.destroy();
  }
}
