import { useRef, useState, useEffect } from "preact/hooks";
import { post } from "./api";
import limits from "../data/limits.json";

const lifetime = limits.idleSeconds * 1000;
const warning = 45;
const syncInterval = 15000;

// The server has its own monotonic deadline. Only real interaction renews it.
// Never transmit a draft, a key pressed or a pointer position.
export function useIdle(session: string, expire: () => void) {
  const [left, show] = useState(0);
  const [started, setStarted] = useState(false);
  const timer = useRef({ deadline: 0, lastSent: 0, dirty: false });
  const close = useRef(expire);
  close.current = expire;
  function begin(remaining = lifetime) {
    const now = Date.now();
    timer.current = {
      deadline: now + Math.min(remaining, lifetime),
      lastSent: now,
      dirty: false,
    };
    show(0);
    setStarted(true);
  }
  function stop() {
    timer.current.deadline = 0;
    show(0);
    setStarted(false);
  }
  function end() {
    if (!timer.current.deadline) return;
    stop();
    close.current();
  }
  function sync(flush = false) {
    const current = timer.current;
    if (
      !current.dirty ||
      !current.deadline ||
      (!flush && Date.now() - current.lastSent < syncInterval)
    )
      return;
    current.dirty = false;
    current.lastSent = Date.now();
    const elapsedMs = Math.max(0, Date.now() + lifetime - current.deadline);
    void post(
      "activity",
      { session, elapsedMs },
      AbortSignal.timeout(4000),
    ).catch(() => {
      if (timer.current === current && current.deadline) current.dirty = true;
    });
  }
  function touch() {
    const current = timer.current;
    if (!current.deadline) return;
    if (Date.now() >= current.deadline) return end();
    current.deadline = Date.now() + lifetime;
    current.dirty = true;
    show(0);
    sync();
  }
  useEffect(() => {
    if (!started) return;
    function check() {
      if (!timer.current.deadline) return;
      const seconds = Math.ceil((timer.current.deadline - Date.now()) / 1000);
      if (seconds <= 0) return end();
      show(seconds <= warning ? seconds : 0);
      sync(document.hidden);
    }
    function expired(event: Event) {
      if ((event as CustomEvent<string>).detail === session) end();
    }
    const id = window.setInterval(check, 1000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("iz:expired", expired);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("iz:expired", expired);
    };
  }, [started, session]);
  return { left, begin, touch, stop };
}
