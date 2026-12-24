type Status = "loading" | "playing" | "idle" | "missing" | "unready" | "unsupported" | "error";
export function stopReading(): void;
export function prepareVoices(): void;
export function readAloud(
  text: string,
  lang: string,
  update: (status: Status) => void,
): (() => void) | undefined;
