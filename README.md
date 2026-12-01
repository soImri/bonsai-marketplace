# Bonsai Marketplace

Skills and apps for [Bonsai](https://bonsai.yaklabs.ai), made by YakLabs. Browse them at
[bonsai.yaklabs.ai/get](https://bonsai.yaklabs.ai/get).

## Get something into Bonsai

Open an item's page on bonsai.yaklabs.ai/get and follow it. You can also paste this into Bonsai:

> Add the YakLabs marketplace (https://github.com/yaklabs-ai/bonsai-marketplace, branch release) as a source.

## How publishing works

- Only YakLabs staff can merge to `main`, and every change needs a review.
- Each merge to `main` runs [`publish.yml`](.github/workflows/publish.yml):
  1. It regenerates `marketplace.index.json` with [`tools/validate.mjs`](tools/validate.mjs).
  2. It stamps the index with a rising `sequence` and the `yanked` list ([`tools/publish-index.mjs`](tools/publish-index.mjs)).
  3. It signs the index with the repository's Ed25519 key ([`tools/sign.mjs`](tools/sign.mjs)).
  4. It pushes the signed snapshot to the `release` branch.
- Bonsai reads only `release`. It refuses anything whose files do not match the signed index.
- `main` carries no generated files. Never commit `marketplace.index.json` or `marketplace.index.sig` there.

## Add a skill or an app

- **Skill:** create `<name>/SKILL.md` at the repository root (start at `metadata.version: 0.1.0`). Add `{ "path": "<name>", "category": "<id>" }` to `skills` in `marketplace.json`.
- **App:** create `plugins/<name>/kay-plugin.json`. Give it a `compatibility.sdk` range that covers every production Bonsai we still support. Add it to `plugins` in `marketplace.json`.
- Check locally with `node tools/validate.mjs --fix && node tools/publish-index.mjs --sequence 1`, then open a pull request. Don't commit the generated index.

## Pull an item

Add its path to [`yanked.json`](yanked.json) and merge. Bonsai stops loading it at its next sync, even where it is already installed. Removing the folder alone is not enough: Bonsai keeps an installed copy of an item that disappears.
