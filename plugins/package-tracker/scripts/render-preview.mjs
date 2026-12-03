// Render the REAL Packages page to a standalone HTML file from a saved board.json:
//   node scripts/render-preview.mjs <board.json> <out.html> [--open-folds]
// The page is mounted exactly as the tests mount it (real ui.tsx, real CSS); folds can be opened
// so a static preview shows every section.
import { readFileSync, writeFileSync } from "node:fs";
import { openPage } from "../test/page-harness.mjs";

const [boardFile, out, ...flags] = process.argv.slice(2);
const board = JSON.parse(readFileSync(boardFile, "utf8"));
const answer = { state: "ready", board, refreshing: false, lastError: null, settings: { extraAccounts: [] } };
const page = await openPage(async () => answer);
if (flags.includes("--open-folds")) {
  for (const label of ["Probably arrived", "Delivered"]) {
    const btn = page.q(".pt-fold-head").find((b) => b.textContent.includes(label));
    if (btn) { await page.window.__harness.act(async () => { btn.click(); }); await page.settle(); }
  }
}
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Packages</title>
<style>html,body{margin:0;height:100%;background:#fbf8f6} .pt-shell{max-width:1040px;margin:0 auto;height:100%}</style></head>
<body><div class="pt-shell">${page.html()}</div></body></html>`;
writeFileSync(out, html);
await page.close();
console.log(`wrote ${out}`);
