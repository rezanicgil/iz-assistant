// Opens the local server in a real browser. A visitor asks İz, then the desk takes
// over the chat and answers. Usage: start the server, then node dev/smoke.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.BASE || "http://localhost:3000";
mkdirSync("screenshots", { recursive: true });
const browser = await chromium.launch();
const errors = [];
async function open(path, viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(path + ": " + error.message));
  await page.goto(base + path);
  return page;
}
try {
  const visitor = await open("/", { width: 1000, height: 820 });
  await visitor.getByRole("button", { name: "Ask İz" }).click();
  await visitor.getByLabel("What should I call you?").fill("Ece");
  await visitor.getByLabel("I have read the privacy notice.").check();
  await visitor.getByRole("button", { name: "I agree · Start saved chat" }).click();
  await visitor.getByRole("button", { name: "Meet Rezan" }).click();
  await visitor.getByText("Rezan is a full-stack software engineer").waitFor();
  await visitor.screenshot({ path: "screenshots/visitor.png" });

  const desk = await open("/desk", { width: 1100, height: 820 });
  await desk.getByRole("button", { name: /^Ece/ }).click();
  await desk.getByRole("button", { name: "Sohbeti devral" }).click();
  await desk.getByLabel("Yanıt").fill("Hi Ece, this is Rezan.");
  await desk.getByRole("button", { name: "Gönder" }).click();

  await visitor.getByText("Rezan joined the chat").waitFor();
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  await visitor.getByText(today).first().waitFor();
  await visitor.getByText("Hi Ece, this is Rezan.").waitFor();
  await visitor.screenshot({ path: "screenshots/takeover.png" });
  await desk.screenshot({ path: "screenshots/desk.png" });
  assert.deepEqual(errors, []);
  console.log("A visitor asked İz, the desk took over and the reply arrived.");
} catch (error) {
  let n = 0;
  for (const context of browser.contexts())
    for (const page of context.pages())
      await page.screenshot({ path: `screenshots/failed-${++n}.png` });
  throw error;
} finally {
  await browser.close();
}
