export function voiceQuestion(caption: string, speech: string): string;
export function spokenLanguage(
  tr: number,
  en: number,
  established?: string,
): "tr" | "en";
export function recordingWav(samples: Float32Array, rate: number): Blob;
