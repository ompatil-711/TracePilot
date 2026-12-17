import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const vendor = join(dist, "vendor");
const packages = { "@tracepilot/shared": "shared", "@tracepilot/pipeline": "pipeline" };

rmSync(vendor, { recursive: true, force: true });
for (const folder of Object.values(packages)) {
  cpSync(join(root, "..", folder, "dist"), join(vendor, folder), {
    recursive: true,
    filter: (path) => !/\.test\.(js|d\.ts|js\.map)$/.test(path),
  });
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const pattern = /(["'])(@tracepilot\/(?:shared|pipeline))\1/g;
let rewritten = 0;
for (const file of files(dist).filter((path) => /\.(js|d\.ts)$/.test(path))) {
  const text = readFileSync(file, "utf8");
  const next = text.replace(pattern, (_match, quote, name) => {
    let target = relative(dirname(file), join(vendor, packages[name], "index.js"))
      .split(sep)
      .join("/");
    if (!target.startsWith(".")) target = `./${target}`;
    return `${quote}${target}${quote}`;
  });
  if (next !== text) {
    writeFileSync(file, next);
    rewritten += 1;
  }
}

const left = files(dist).filter(
  (path) => /\.(js|d\.ts)$/.test(path) && pattern.test(readFileSync(path, "utf8")),
);
if (left.length > 0) {
  console.error("Imports still point at workspace packages:", left);
  process.exit(1);
}
console.log(`Vendored shared and pipeline into dist/vendor; rewrote ${rewritten} files.`);
