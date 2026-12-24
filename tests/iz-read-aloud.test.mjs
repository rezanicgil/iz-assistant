import test from "node:test";
import assert from "node:assert/strict";
import { prepareVoices, readAloud, stopReading } from "../iz/src/readAloud.mjs";

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const spoken = [],
    states = [];
  const synth = Object.assign(new EventTarget(), {
    voices: [],
    getVoices() {
      return this.voices;
    },
    speak(u) {
      spoken.push(u);
      u.onstart();
    },
    cancel() {
      spoken.at(-1)?.onerror();
    },
    publish(...langs) {
      this.voices = langs.map((lang) => ({ lang, localService: true }));
      this.dispatchEvent(new Event("voiceschanged"));
    },
  });
  globalThis.window = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
  };
  t.after(() => {
    stopReading();
    delete globalThis.window;
  });
  return {
    synth,
    spoken,
    states,
    read: (lang) => readAloud("Test", lang, (s) => states.push(s)),
  };
}

test("one click waits for a matching local voice across partial lists", (t) => {
  const { synth, spoken, states, read } = setup(t);
  prepareVoices();
  read("tr");
  synth.publish("en-US");
  t.mock.timers.tick(650);
  assert.deepEqual(states, ["loading"]);
  synth.publish("tr-TR");
  synth.publish("tr-TR", "en-US");
  t.mock.timers.tick(4000);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].voice.lang, "tr-TR");
  spoken[0].onend();
  assert.deepEqual(states, ["loading", "playing", "idle"]);
});

test("a voice appearing silently is found without a second click", (t) => {
  const { synth, spoken, read } = setup(t);
  read("en");
  synth.voices = [{ lang: "EN_GB", localService: true }];
  t.mock.timers.tick(210);
  assert.equal(spoken[0].lang, "EN_GB");
});

test("cancelling or replacing a pending read prevents stale playback", (t) => {
  const { synth, spoken, states, read } = setup(t);
  read("tr");
  stopReading();
  synth.publish("tr-TR");
  assert.deepEqual(states, ["loading", "idle"]);
  synth.publish();
  const cancelFirst = read("en");
  read("tr");
  cancelFirst();
  synth.publish("en-GB", "tr-TR");
  assert.deepEqual(
    spoken.map((u) => u.lang),
    ["tr-TR"],
  );
  stopReading();
  assert.equal(states.at(-1), "idle");
});

test("an empty list is distinct from a missing local voice and never uses a cloud voice", (t) => {
  const { synth, spoken, states, read } = setup(t);
  read("tr");
  t.mock.timers.tick(3100);
  assert.equal(states.at(-1), "unready");
  synth.voices = [{ lang: "tr-TR", localService: false }];
  read("tr");
  t.mock.timers.tick(3100);
  assert.equal(states.at(-1), "missing");
  synth.publish("tr-TR");
  assert.equal(spoken.length, 0);
});
