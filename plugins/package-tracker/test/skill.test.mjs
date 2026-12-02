import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";

test("every declared skill has valid frontmatter (an unquoted ': ' drops the skill silently)", () => {
  const manifest = JSON.parse(readFileSync(new URL("../kay-plugin.json", import.meta.url), "utf8"));
  for (const skill of manifest.targets.kay.agent.contributes.skills) {
    const text = readFileSync(new URL(`../${skill.path}`, import.meta.url), "utf8");
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(m, `${skill.path} has frontmatter`);
    const fm = parse(m[1]);
    assert.equal(fm.name, skill.localId);
    assert.equal(typeof fm.description, "string");
    assert.ok(fm.description.length > 40);
  }
});
