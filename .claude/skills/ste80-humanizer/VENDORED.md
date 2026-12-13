# Vendored skill: STE80 Humanizer

- Source: https://github.com/Dodaios/ste80-humanizer
- Commit: `dc94757522792c4af70371a81a01465a6079ec28` (version 4.1.0)
- Licence: MIT. `LICENSE` and `THIRD_PARTY_NOTICES.md` come with it.
- Owner decision: DL-323 (#2083). Issue: #2086.

## What we copied

`SKILL.md`, `references/`, `LICENSE` and `THIRD_PARTY_NOTICES.md`.

## What we left out

- `scripts/`: the checker is Python, and this repository does not use Python.
- `evals/`, `tests/`, `agents/`, the plugin manifests and the assets.

## What we changed

`SKILL.md` no longer tells the reader to run the Python checker. Step 5 of "How to work" lost its optional checker sentence. The "Checker" section now says that the checker is not vendored. Then oxfmt formatted the Markdown files, because the format check covers `.claude/`.

## How to update

Copy the same files from a newer upstream commit. Then repeat the edits above, run oxfmt on the folder, and update the commit in this file.
