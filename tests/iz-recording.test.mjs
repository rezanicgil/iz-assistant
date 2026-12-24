import test from "node:test";
import assert from "node:assert/strict";
import {
  recordingWav,
  spokenLanguage,
  voiceQuestion,
} from "../iz/src/recording.mjs";
import { review, voiceInput } from "../api/_utils/iz/ai.mjs";
import { text } from "../api/_utils/iz/core.mjs";

test("the conversation breaks close speech ties without locking out the other language", () => {
  assert.equal(spokenLanguage(1, 1.4), "en");
  assert.equal(spokenLanguage(1, 1.4, "tr"), "tr");
  assert.equal(spokenLanguage(1.4, 1, "en"), "en");
  assert.equal(spokenLanguage(1, 6, "tr"), "en");
  assert.equal(spokenLanguage(6, 1, "en"), "tr");
});

test("voice metadata requires a real message and cannot be inherited by files or generated actions", () => {
  const clip = { q: "Example", voice: true };
  assert.equal(voiceInput(clip), true);
  for (const patch of [
    { q: " " },
    { voice: "true" },
    { view: "project" },
    { generated: true },
    { photo: "image" },
    { extracted: "text" },
    { attachment: true },
  ])
    assert.equal(voiceInput({ ...clip, ...patch }), false);
});

test("Local speech becomes the visitor’s question, with the same limits as typing", () => {
  const words = "Could we talk about the role next week?";
  assert.equal(voiceQuestion("", words), words);
  assert.equal(voiceQuestion("  Hiring  ", words), "Hiring\n" + words);
  assert.throws(() => voiceQuestion("caption", "  "), /silent/);
  assert.throws(() => text(voiceQuestion("x".repeat(990), words)), {
    status: 422,
  });
  const intent = {
    scope: "relevant",
    resolution: "conversation",
    meeting: "requested",
    action: "contact",
    evidence: [],
    text: "Discuss the role",
  };
  assert.equal(
    review(intent, "en", [], voiceQuestion("", words), false).kind,
    "interview",
  );
  assert.notEqual(review(intent, "en", [], "", true).kind, "interview");
});

test("Silent frames and an isolated click do not create a playable voice draft", () => {
  const silence = new Float32Array(24000);
  assert.throws(() => recordingWav(silence, 24000), /silent/);
  silence[12000] = 1;
  assert.throws(() => recordingWav(silence, 24000), /silent/);
});

test("Short quiet clips get bounded amplification and a seekable mono PCM header", async () => {
  for (const amplitude of [0.008, 0.6, 1]) {
    const input = Float32Array.from(
      { length: 24000 },
      (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / 24000),
    );
    const wav = recordingWav(input, 24000);
    assert.equal(wav.type, "audio/wav");
    const bytes = Buffer.from(await wav.arrayBuffer());
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
    assert.equal(bytes.readUInt16LE(22), 1);
    assert.equal(bytes.readUInt32LE(24), 24000);
    assert.equal(bytes.readUInt32LE(40), 48000);
    assert.equal(bytes.length, 48044);
    const peak = Math.max(
      ...new Int16Array(bytes.buffer, bytes.byteOffset + 44, 24000),
    );
    assert.ok(
      Math.abs(
        peak / 32767 - Math.max(amplitude, Math.min(0.8, amplitude * 16)),
      ) < 0.001,
    );
  }
});
