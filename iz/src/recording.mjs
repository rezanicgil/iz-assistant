// A recorded question is user input, subject to the same size and safety
// checks as typed input. Document extraction stays on a separate path.
export function voiceQuestion(caption, speech) {
  const words = speech.trim();
  if (!words) throw Error("silent");
  return [caption.trim(), words].filter(Boolean).join("\n");
}

// A prior turn is only a tiebreaker. A clear language change wins, and the
// page locale is never a signal. Scores are Whisper's raw language logits.
export function spokenLanguage(tr, en, established) {
  if (
    Math.abs(tr - en) < Math.log(3) &&
    (established === "tr" || established === "en")
  )
    return established;
  return tr > en ? "tr" : "en";
}

// Measure several short frames so an initial click alone can't pass as speech.
// Use a bounded gain for quiet recordings. Never change device output volume.
export function recordingWav(samples, rate) {
  const frame = Math.round(rate * 0.02);
  let audible = 0,
    peak = 0;
  for (let i = 0; i < samples.length; i += frame) {
    let power = 0;
    const end = Math.min(i + frame, samples.length);
    for (let j = i; j < end; j++) {
      const sample = samples[j];
      power += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    if (power / (end - i) >= 0.001 ** 2) audible++;
  }
  if (audible < 4) throw Error("silent");
  const gain = Math.min(16, Math.max(1, 0.8 / peak));
  // Mono 16-bit PCM has a known duration and supports seeking and replay
  // even if MediaRecorder produced a WebM without duration or cue points.
  const bytes = samples.length * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const label = (at, value) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(at + i, value.charCodeAt(i));
  };
  label(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i] * gain));
    view.setInt16(44 + 2 * i, Math.round(value * 32767), true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
