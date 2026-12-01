// Copy the pipeline's web-ready data (../data/web) into public/data so Vite serves and bundles it.
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, "../../data/web");
const dst = resolve(here, "../public/data");
if (!existsSync(src)) {
  console.error(`missing ${src}: run the Python pipeline (make all) first`);
  process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log(`synced ${src} -> ${dst}`);
