import { build } from "esbuild";
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
const out = "public/iz/build";
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { chat: "iz/src/app.tsx", voice: "iz/src/voice-worker.ts" },
  bundle: true,
  format: "esm",
  platform: "browser",
  outdir: out,
  splitting: true,
  minify: true,
  target: "es2022",
  jsx: "automatic",
  jsxImportSource: "preact",
  chunkNames: "chunk-[hash]",
  legalComments: "linked",
});
copyFileSync(
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  out + "/pdf.worker.min.mjs",
);
for (const ext of ["mjs", "wasm"])
  copyFileSync(
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify." + ext,
    out + "/ort-wasm-simd-threaded.asyncify." + ext,
  );
const launch = readFileSync("public/iz/start.css", "utf8")
  .split("\n")
  .slice(1)
  .join("\n");
writeFileSync(
  out + "/chat.css",
  readFileSync("public/iz/iz.css", "utf8") +
    "\n" +
    launch +
    "\n" +
    readFileSync("iz/mobile.css", "utf8"),
);
