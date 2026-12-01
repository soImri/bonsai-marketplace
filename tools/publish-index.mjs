// Adds the two publish-time fields Bonsai requires of this marketplace to the
// freshly generated marketplace.index.json, before tools/sign.mjs signs it.
//
//   sequence  integer that rises on every publish; Bonsai refuses an index
//             whose sequence is lower than one it already accepted, so an
//             older signed commit cannot be pushed back.
//   yanked    item paths (as the index names them) that Bonsai must stop
//             loading, even where already installed. Maintained by hand in
//             yanked.json at the repository root.
//
// Usage: node tools/publish-index.mjs --sequence <n>
// Every import is a Node builtin; this file must never grow a dependency.
import { readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const at = argv.indexOf("--sequence");
const sequence = at === -1 ? Number.NaN : Number(argv[at + 1]);
if (!Number.isSafeInteger(sequence) || sequence < 1) {
  console.error("✗ --sequence <positive integer> is required");
  process.exit(1);
}

const yanked = JSON.parse(readFileSync("yanked.json", "utf8"));
if (!Array.isArray(yanked) || !yanked.every((p) => typeof p === "string" && p.length > 0)) {
  console.error("✗ yanked.json must be an array of non-empty item paths");
  process.exit(1);
}

const index = JSON.parse(readFileSync("marketplace.index.json", "utf8"));
const known = new Set([
  ...(index.skills ?? []).map((s) => s.path),
  ...(index.plugins ?? []).map((p) => `plugins/${p.path}`),
  ...(index.plugins ?? []).map((p) => p.path),
]);
for (const path of yanked) {
  if (!known.has(path)) console.warn(`! yanked path '${path}' names no current item (kept anyway)`);
}

index.sequence = sequence;
index.yanked = yanked;
writeFileSync("marketplace.index.json", `${JSON.stringify(index, null, 2)}\n`);
console.log(`✓ sequence ${sequence}, ${yanked.length} yanked`);
