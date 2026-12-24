import type { T } from "./api";
import limits from "../data/limits.json";

export function temporary(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof Error &&
      (error.name === "TimeoutError" ||
        /^(408|500|502|503|504)$/.test(error.message)))
  );
}

export function fileError(t: T, file: File, kind: string, code = "") {
  const cap = limits.fileBytes / 1_000_000;
  if (file.size > limits.fileBytes) {
    const excess = file.size - limits.fileBytes;
    if (excess < 10000)
      return t(
        "Bu dosya " +
          cap +
          " MB sınırını " +
          excess.toLocaleString("tr-TR") +
          " bayt aşıyor.",
        "This file exceeds the " +
          cap +
          " MB limit by " +
          excess.toLocaleString("en-US") +
          (excess === 1 ? " byte." : " bytes."),
      );
    const size = (language: string) =>
      (file.size / 1_000_000).toLocaleString(language, {
        maximumFractionDigits: 2,
      });
    return t(
      "Dosya boyutu " +
        size("tr-TR") +
        " MB. En fazla " +
        cap +
        " MB yükleyebilirsin.",
      "This file is " + size("en-US") + " MB. The limit is " + cap + " MB.",
    );
  }
  if (!file.size)
    return t(
      "Dosya boş. İçeriği olan bir dosya seç.",
      "This file is empty. Choose a file with content.",
    );
  if (!kind)
    return t(
      "Bu dosya türü desteklenmiyor. JPG, JPEG, PNG veya PDF seç.",
      "Unsupported file type. Choose a JPG, JPEG, PNG or PDF.",
    );
  switch (code) {
    case "413":
      return t(
        "Dosya sunucunun boyut sınırını aşıyor. En fazla " +
          cap +
          " MB yükleyebilirsin.",
        "This file exceeds the upload size limit of " + cap + " MB.",
      );
    case "415":
      return t(
        "Dosyanın içeriği uzantısıyla uyuşmuyor.",
        "The file’s contents do not match its extension.",
      );
    case "pdf_pages":
      return t(
        "Bu PDF 5 sayfadan uzun. En fazla 5 sayfalık bir PDF yükleyebilirsin.",
        "This PDF exceeds the 5-page limit.",
      );
    case "pdf_encrypted":
      return t(
        "Şifreli PDF’ler desteklenmiyor.",
        "Encrypted PDFs are not supported.",
      );
    case "image_pixels":
      return t(
        "Görselin çözünürlüğü 8 megapikseli aşıyor.",
        "The image exceeds the 8-megapixel limit.",
      );
    case "empty_extract":
      return t(
        "Bu dosyada okunabilir metin bulamadım.",
        "I couldn’t find readable text in this file.",
      );
    case "429":
      return t(
        "Şu anda başka bir dosya işleniyor. Biraz bekleyebilirsin.",
        "File processing is busy. Please wait a moment.",
      );
    case "428":
      return t(
        "Oturum süresi doldu. Sayfayı yenile.",
        "The session has expired. Please reload.",
      );
    default:
      return kind === "pdf"
        ? t(
            "PDF açılamadı. Dosya bozuk veya parola korumalı olabilir.",
            "Couldn’t open the PDF. It may be damaged or password protected.",
          )
        : t(
            "Görsel açılamadı. Geçerli bir JPG, JPEG veya PNG seç.",
            "Couldn’t open the image. Choose a valid JPG, JPEG or PNG.",
          );
  }
}
