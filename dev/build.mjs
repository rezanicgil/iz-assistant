// iz/build.mjs builds the visitor's side. On the site, the desk is part of the
// studio, so it is built separately here.
import { build } from "esbuild";
import "../iz/build.mjs";

await build({
  entryPoints: { desk: "dev/desk.ts" },
  bundle: true,
  format: "esm",
  outdir: "public/iz/build",
  minify: true,
  target: "es2022",
  jsx: "automatic",
  jsxImportSource: "preact",
});
await build({
  entryPoints: { desk: "iz/operator/panel.css" },
  outdir: "public/iz/build",
  minify: true,
});
