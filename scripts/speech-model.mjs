// Downloads the speech model (76 MB) that turns a voice message into text in the
// visitor's browser. İz works without it, except for voice messages.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source =
  "https://huggingface.co/onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c/";
const target = join(
  dirname(fileURLToPath(import.meta.url)),
  "../public/iz/models/whisper-base",
);
const files = {
  "config.json": "f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b",
  "preprocessor_config.json": "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
  "tokenizer.json": "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
  "tokenizer_config.json": "2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573",
  "onnx/encoder_model_quantized.onnx": "5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46",
  "onnx/decoder_model_merged_quantized.onnx": "fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b",
};
for (const [name, expected] of Object.entries(files)) {
  const response = await fetch(source + name);
  if (!response.ok) throw Error(`${name}: ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(body).digest("hex");
  if (actual !== expected) throw Error(`${name} is not the expected file.`);
  await mkdir(dirname(join(target, name)), { recursive: true });
  await writeFile(join(target, name), body);
  console.log(name);
}
