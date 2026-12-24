import { mount } from "../iz/operator/panel";

// The desk's styles start at :host, so it needs a shadow root as in the studio.
const root = document.getElementById("desk")!.attachShadow({ mode: "open" });
const styles = document.createElement("link");
styles.rel = "stylesheet";
styles.href = "/iz/build/desk.css";
const main = document.createElement("main");
root.append(styles, main);
mount(main);
