// Wait for a real interaction before loading the conversation, media or session.
if (
  !location.hostname.endsWith(".vercel.app") &&
  !document.querySelector("iz-assistant") &&
  window.top === window
) {
  const host = document.createElement("iz-assistant");
  const lang = () =>
    document.documentElement.lang?.startsWith("tr") ? "tr" : "en";
  const label = () => (lang() === "tr" ? "İz’e sor" : "Ask İz");
  const mark = document.createElement("img");
  mark.src = "/iz/iz.svg";
  mark.alt = "";
  mark.width = 40;
  mark.height = 40;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "iz-start";
  const caption = document.createElement("span");
  caption.textContent = label();
  button.setAttribute("aria-label", label());
  button.setAttribute("aria-haspopup", "dialog");
  button.append(mark, caption);
  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = "/iz/start.css?v=1";
  const holder = document.createElement("div");
  holder.id = "iz-launcher";
  const root = holder.attachShadow({ mode: "open" });
  button.hidden = true;
  styles.onload = () => {
    button.hidden = false;
  };
  root.append(styles, button);
  document.body.append(holder);
  const dock = document.querySelector(".glass-holder");
  const update = () => {
    const low =
      !dock ||
      (dock.classList.contains("reading") &&
        !dock.matches(":focus-within,:hover")) ||
      getComputedStyle(dock).position !== "fixed";
    holder.toggleAttribute("low", low);
    host.toggleAttribute("low", low);
  };
  if (dock) {
    new MutationObserver(update).observe(dock, {
      attributes: true,
      attributeFilter: ["class"],
    });
    for (const name of ["focusin", "focusout", "pointerenter", "pointerleave"])
      dock.addEventListener(name, update);
  }
  window.addEventListener("resize", update, { passive: true });
  update();
  let loading = false;
  async function openAssistant(fromProject = false, restoring = false) {
    if (host.isConnected) {
      host.dispatchEvent(new CustomEvent("iz:open"));
      return;
    }
    if (loading) return;
    loading = true;
    button.setAttribute("aria-busy", "true");
    const sound = new Audio("/iz/iz-open.wav");
    sound.volume = 0.38;
    if (!restoring) sound.play().catch(() => {});
    try {
      const path = location.pathname;
      const id = fromProject
        ? "iz"
        : path.startsWith("/project/")
          ? path.split("/")[2]
          : path.startsWith("/deskminute")
            ? "deskminute"
            : "";
      if (
        [
          "iz",
          "chain-master",
          "adalara",
          "tatilzu",
          "deskminute",
          "event-driven-order-workflow",
          "poppy",
          "rezan",
          "search-engine",
        ].includes(id)
      )
        host.dataset.project = id;
      host.lang = lang();
      host.toggleAttribute("restoring",restoring);
      host.setAttribute("open", "");
      await import("/iz/build/chat.js?v=12");
      document.body.append(host);
      holder.remove();
    } catch {
      button.removeAttribute("aria-busy");
      caption.textContent = lang() === "tr" ? "Tekrar dene" : "Retry";
      button.setAttribute("aria-label", caption.textContent);
      loading = false;
      const link = document.createElement("a");
      link.href = "/contact?lang=" + lang();
      link.textContent = lang() === "tr" ? "İletişim" : "Contact";
      if (!root.querySelector("a")) root.append(link);
    }
  }
  button.addEventListener("click", () => openAssistant());
  // Open the existing widget in place and keep modifier-click navigation intact.
  document.addEventListener(
    "click",
    (event) => {
      if (
        !event.target.closest?.("a[data-open-iz]") ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      void openAssistant(true);
    },
    true,
  );
  if (
    (location.pathname === "/" || location.pathname === "/project/iz") &&
    new URLSearchParams(location.search).get("chat") === "1"
  )
    void openAssistant(location.pathname === "/project/iz");
  else
    try {
      if (JSON.parse(sessionStorage.getItem("iz.active") || "null")?.open)
        void openAssistant(false, true);
    } catch {
      /* Storage may be unavailable. */
    }
}
