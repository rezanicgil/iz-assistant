import {
  env,
  pipeline,
  LogitsProcessor,
  LogitsProcessorList,
  type Tensor,
} from "@huggingface/transformers";
import config from "../../public/iz/models/whisper-base/generation_config.json";
import { spokenLanguage } from "./recording.mjs";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/iz/models/";
env.useBrowserCache = true;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = new URL(
    "/iz/build/",
    self.location.origin,
  ).href;
  env.backends.onnx.wasm.numThreads = 1;
}

self.onmessage = async (e) => {
  try {
    const pipelineASR = await pipeline(
      "automatic-speech-recognition",
      "whisper-base",
      { device: "wasm", dtype: "q8", local_files_only: true },
    );
    // Prime the portfolio name without copying prompt tokens into the message.
    // Never use visitor text, history or the page locale as a decoder prompt.
    const { tokenizer, processor, model } = pipelineASR;
    const prompt = [
      config.prev_sot_token_id,
      ...tokenizer.encode(" Rezan.", { add_special_tokens: false }),
      config.decoder_start_token_id,
    ];
    // The runtime defaults to English if no language is set. Compare the two
    // supported languages before forcing transcription in the same pass.
    const tr = config.lang_to_id["<|tr|>"];
    const en = config.lang_to_id["<|en|>"];
    const processors = new LogitsProcessorList();
    const prefix = new LogitsProcessor();
    prefix._call = (ids, scores) => {
      const step = ids[0].length - prompt.length + 1;
      if (step > 3) return scores;
      const logits = scores.data as Float32Array;
      const token =
        step === 1
          ? spokenLanguage(logits[tr], logits[en], e.data.established) === "tr"
            ? tr
            : en
          : step === 2
            ? config.task_to_id.transcribe
            : config.no_timestamps_token_id;
      logits.fill(-Infinity);
      logits[token] = 0;
      return scores;
    };
    processors.push(prefix);
    const { input_features } = await processor(e.data.samples);
    const output = await model.generate({
      inputs: input_features,
      decoder_input_ids: prompt,
      logits_processor: processors,
      max_new_tokens: 168,
    });
    const tokens = (output as unknown as Tensor[])[0].tolist().slice(prompt.length);
    const text = tokenizer.decode(tokens, { skip_special_tokens: true }).trim();
    self.postMessage({ text });
  } catch {
    self.postMessage({ error: "audio" });
  }
};
