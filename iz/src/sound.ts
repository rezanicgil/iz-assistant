// Read the current DOM mute state even inside an older polling callback.
export function playSound(audio: HTMLAudioElement | null) {
  if (!audio || audio.muted) return;
  audio.currentTime = 0;
  void audio.play().catch(() => {}); // Browser may block playback before a gesture.
}
