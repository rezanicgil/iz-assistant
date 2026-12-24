import { useEffect } from "preact/hooks";
export function useViewport(host: HTMLElement, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const panel = host.shadowRoot?.querySelector<HTMLElement>(".window");
    if (!panel) return;
    const mq = matchMedia(
      "(max-width:700px), (max-height:460px) and (orientation:landscape)",
    );
    const original = document.documentElement.style.overflow;
    const background = Array.from(document.body.children).filter(
      (n): n is HTMLElement =>
        n instanceof HTMLElement &&
        n !== host &&
        !n.inert &&
        ["MAIN", "HEADER", "FOOTER", "NAV", "SECTION", "DIV", "ASIDE"].includes(
          n.tagName,
        ),
    );
    const resize = () => {
      const vv = window.visualViewport;
      host.style.setProperty(
        "--visual-height",
        (vv?.height || innerHeight) + "px",
      );
      host.style.setProperty("--visual-top", (vv?.offsetTop || 0) + "px");
      document.documentElement.style.overflow = mq.matches
        ? "hidden"
        : original;
      background.forEach((node) => (node.inert = mq.matches));
      panel.setAttribute("aria-modal", String(mq.matches));
    };
    const contain = (e: KeyboardEvent) => {
      if (!mq.matches || e.key !== "Tab" || panel.querySelector("dialog[open]"))
        return;
      const all = [
        ...panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled),a[href],input:not(:disabled),textarea,summary,[tabindex="0"]',
        ),
      ].filter((x) => x.getClientRects().length);
      const active = host.shadowRoot?.activeElement;
      if (e.shiftKey && (active === all[0] || active === panel)) {
        e.preventDefault();
        all.at(-1)?.focus();
      }
      if (!e.shiftKey && active === all.at(-1)) {
        e.preventDefault();
        all[0]?.focus();
      }
    };
    panel.addEventListener("keydown", contain);
    resize();
    panel.focus({ preventScroll: true });
    visualViewport?.addEventListener("resize", resize);
    visualViewport?.addEventListener("scroll", resize);
    mq.addEventListener("change", resize);
    return () => {
      panel.removeEventListener("keydown", contain);
      visualViewport?.removeEventListener("resize", resize);
      visualViewport?.removeEventListener("scroll", resize);
      mq.removeEventListener("change", resize);
      document.documentElement.style.overflow = original;
      background.forEach((node) => (node.inert = false));
    };
  }, [host, open]);
}
