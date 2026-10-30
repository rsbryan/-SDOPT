/**
 * MapLibre 6 derives its web worker URL from `import.meta.url` and gives up
 * (returning an empty string) whenever that is not an http(s) URL. Bundlers
 * that rewrite module URLs, Turbopack included, therefore leave the map with
 * a worker that never answers: tiles sit in the "loading" state forever with
 * no error raised.
 *
 * Copying the worker and its shared chunk into public/ lets us hand MapLibre
 * an absolute same-origin URL via setWorkerUrl(). The two files must stay
 * siblings because the worker imports the shared chunk relatively.
 */
import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const WORKER_FILES = ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"];
const OUT_DIR = path.join(process.cwd(), "public", "maplibre");

const require = createRequire(import.meta.url);
const distDir = path.dirname(require.resolve("maplibre-gl/dist/maplibre-gl.mjs"));

await mkdir(OUT_DIR, { recursive: true });
for (const file of WORKER_FILES) {
  await copyFile(path.join(distDir, file), path.join(OUT_DIR, file));
}
console.log(`copied ${WORKER_FILES.length} maplibre worker files to public/maplibre`);
