import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const extensionRoot = new URL("../", import.meta.url);
const outdir = fileURLToPath(new URL("../dist/", import.meta.url));
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL("../src/background/index.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("../dist/background.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome120",
  sourcemap: false,
  minify: false,
});
await build({
  entryPoints: [fileURLToPath(new URL("../src/content/index.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("../dist/content.js", import.meta.url)),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  sourcemap: false,
  minify: false,
});
await build({
  entryPoints: [fileURLToPath(new URL("../src/offscreen/index.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("../dist/offscreen.js", import.meta.url)),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  sourcemap: false,
  minify: false,
});
await build({
  entryPoints: [fileURLToPath(new URL("../src/setup/index.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("../dist/setup.js", import.meta.url)),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  sourcemap: false,
  minify: false,
});
await copyFile(new URL("manifest.json", extensionRoot), new URL("dist/manifest.json", extensionRoot));
await copyFile(new URL("../src/offscreen/offscreen.html", import.meta.url), new URL("dist/offscreen.html", extensionRoot));
await copyFile(new URL("../src/setup/setup.html", import.meta.url), new URL("dist/setup.html", extensionRoot));
