import { useEffect, useRef, useState } from "preact/hooks";

type Signal = {
  room: string;
  typing: boolean;
  read: number;
  delivered: number;
};
type Options = {
  id: string;
  issue: () => Promise<{ token: string }>;
  send: (s: Signal) => Promise<unknown>;
  sync: () => void;
  slow: number;
  fast: number;
  endpoint?: string;
};
export function useChannel(o: Options) {
  const opts = useRef(o);
  opts.current = o;
  const ws = useRef<WebSocket | null>(null);
  const [connected, set] = useState(false);
  useEffect(() => {
    if (!o.id) return;
    let closed = false,
      delay = 800,
      refresh = 0,
      period = 0,
      retry = 0,
      heartbeat = 0,
      watchdog = 0;
    let current: WebSocket | undefined;
    const sync = () => {
      if (!closed) opts.current.sync();
    };
    function reconcile(ms: number) {
      // Failed socket retries must not postpone the next fallback read.
      if (ms === period) return;
      period = ms;
      clearInterval(refresh);
      refresh = window.setInterval(sync, ms);
    }
    function schedule() {
      if (closed) return;
      ws.current = null;
      set(false);
      clearTimeout(watchdog);
      clearInterval(heartbeat);
      reconcile(opts.current.fast);
      clearTimeout(retry);
      retry = window.setTimeout(connect, delay + Math.random() * 400);
      delay = Math.min(delay * 2, 20000);
    }
    async function connect() {
      if (closed) return;
      try {
        const { token } = await opts.current.issue();
        if (closed) return;
        if (!token) throw Error();
        const peer = (current = new WebSocket(
          o.endpoint ||
            (location.protocol === "https:" ? "wss://" : "ws://") +
              location.host +
              "/api/iz-socket",
        ));
        const check = (time: number) => {
          clearTimeout(watchdog);
          watchdog = window.setTimeout(() => peer.close(), time);
        };
        check(8500);
        peer.onopen = () => peer.send(JSON.stringify({ token }));
        peer.onclose = () => {
          if (current === peer) schedule();
        };
        peer.onerror = () => peer.close();
        peer.onmessage = (e) => {
          if (closed || current !== peer) return;
          const { event } = JSON.parse(e.data);
          if (event === "ready") {
            delay = 800;
            ws.current = peer;
            set(true);
            reconcile(opts.current.slow);
            check(27000);
            heartbeat = window.setInterval(() => {
              if (peer.readyState === WebSocket.OPEN)
                peer.send('{"op":"ping"}');
            }, 12000);
            sync();
          } else if (event === "pong") check(27000);
          else if (event === "change") sync();
        };
      } catch {
        schedule();
      }
    }
    function visible() {
      if (!document.hidden) sync();
    }
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", sync);
    reconcile(o.fast);
    void connect();
    return () => {
      closed = true;
      ws.current = null;
      set(false);
      clearTimeout(retry);
      clearInterval(refresh);
      clearInterval(heartbeat);
      clearTimeout(watchdog);
      current?.close();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", sync);
    };
  }, [o.id]);
  function send(s: Signal) {
    if (ws.current?.readyState === WebSocket.OPEN)
      ws.current.send(JSON.stringify({ op: "signal", ...s }));
    else void opts.current.send(s).catch(() => {});
  }
  return { connected, send };
}

export type Cursor = { read: number; delivered: number; typing: number };
export type Receipts = { visitor?: Cursor; rezan?: Cursor };
type Snapshot = {
  room: string;
  state: string;
  items: { by: string; id?: number }[];
  receipts?: Receipts;
};
export function useReceipts(
  room: Snapshot | undefined,
  owner: boolean,
  visible: boolean,
  channel: ReturnType<typeof useChannel>,
) {
  const [focused, focus] = useState(!document.hidden && document.hasFocus());
  const [typing, type] = useState(false);
  const [now, clock] = useState(Date.now());
  const timer = useRef(0);
  const peer = owner ? "visitor" : "rezan";
  const own = owner ? "rezan" : "visitor";
  const last = room?.items.filter((x) => x.by === peer).at(-1)?.id || 0;
  const until = (room?.receipts?.[peer]?.typing || 0) * 1000;
  const seen = visible && focused;
  const sent = useRef(0);
  const typingNow = typing && seen && room?.state === "active";
  useEffect(() => {
    const track = () => focus(!document.hidden && document.hasFocus());
    document.addEventListener("visibilitychange", track);
    window.addEventListener("focus", track);
    window.addEventListener("blur", track);
    return () => {
      document.removeEventListener("visibilitychange", track);
      window.removeEventListener("focus", track);
      window.removeEventListener("blur", track);
    };
  }, []);
  useEffect(() => {
    type(false);
    sent.current = 0;
    return () => clearTimeout(timer.current);
  }, [room?.room]);
  useEffect(() => {
    clock(Date.now());
    const t = window.setTimeout(
      () => clock(Date.now()),
      Math.max(0, until - Date.now() + 20),
    );
    return () => clearTimeout(t);
  }, [until]);
  const read = seen ? last : 0;
  const missing =
    last > (room?.receipts?.[own]?.delivered || 0) ||
    read > (room?.receipts?.[own]?.read || 0);
  function emit(on: boolean) {
    if (!room?.room || !["active", "waiting"].includes(room.state)) return;
    channel.send({ room: room.room, delivered: last, read, typing: on });
    sent.current = on ? Date.now() : 0;
  }
  useEffect(() => {
    if (missing || typingNow || sent.current) emit(typingNow);
  }, [room?.room, last, seen, typingNow, channel.connected, missing]);
  useEffect(() => {
    if (!missing) return;
    const retry = window.setTimeout(() => emit(typingNow), 2400);
    return () => clearTimeout(retry);
  }, [room?.room, last, seen, missing, typingNow]);
  return {
    writing: until > now && room?.state === "active",
    input(value: string) {
      clearTimeout(timer.current);
      if (!value) {
        type(false);
        return;
      }
      if (typingNow && Date.now() - sent.current > 1800) emit(true);
      type(true);
      timer.current = window.setTimeout(() => type(false), 2150);
    },
  };
}
