// The browser may publish its voice list in several batches, or without
// voiceschanged. Keep only one outstanding read, including its startup wait.
let active;

export function stopReading() {
  active?.();
}

export function prepareVoices() {
  try {
    window.speechSynthesis?.getVoices();
  } catch {
    // Some browsers expose the list only after a user gesture.
  }
}

export function readAloud(text, lang, update) {
  stopReading();
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) {
    update("unsupported");
    return;
  }

  const deadline = Date.now() + 3000;
  let timer, utterance;
  function clearWait() {
    clearTimeout(timer);
    synth.removeEventListener?.("voiceschanged", start);
  }
  function finish(status) {
    if (active !== cancel) return;
    active = undefined;
    clearWait();
    update(status);
  }
  function cancel() {
    if (active !== cancel) return;
    finish("idle");
    if (utterance) synth.cancel();
  }
  function start() {
    if (active !== cancel || utterance) return;
    clearTimeout(timer);
    try {
      const voices = synth.getVoices();
      const voice = voices.find(
        (v) => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === lang,
      );
      if (!voice) {
        if (Date.now() >= deadline)
          return finish(voices.length ? "missing" : "unready");
        timer = setTimeout(start, 200);
        return;
      }
      clearWait();
      utterance = new window.SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.onstart = () => {
        if (active === cancel) update("playing");
      };
      utterance.onend = () => finish("idle");
      utterance.onerror = () => finish("error");
      synth.speak(utterance);
    } catch {
      finish("error");
    }
  }
  active = cancel;
  update("loading");
  synth.addEventListener?.("voiceschanged", start);
  start();
  return cancel;
}
