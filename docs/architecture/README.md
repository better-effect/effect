> Synced from Google Drive (master) at H13, 2026-12-04 (D1 up to DL-222; G0 and effect-deviations at 2026-12-04; the other docs at H12/H13); do not edit here — edit on Drive.

# better-effect architecture docs (mirror of Google Drive)

Google Drive folder "Better-effect" (`1mVZMbXs9ysj9YtgQJUI6BVf723kv61T5`) is the master. Start at "G0 Index" (`1potqmB_egmw5I0GSb2ziFsalNhMd3xvDx06O4tcQZ84`) and the newest handoff (H13, `1j2gvLYnMB54JqE4h-_oMiilc2wzFJl4MAjiGkkpsJvg`). This folder holds the Markdown sources the Drive docs are built from, one file per doc (the Drive copies are split into an index doc plus parts of at most 30 kB, DL-64). State: decisions D1 up to DL-222 (D1 sections 2f to 2j, parts 4 to 6, synced 2026-12-04; G0 and effect-deviations synced 2026-12-04; the other docs are still at H12/H13); Memory part 4 holds the voice decisions of 1 Dec.

| Folder | Content |
|---|---|
| `arc42/` | G0 (Drive index), G1, G2, G3, G4 glossary, G6, G8, R1, R4, D1 decision log (DL-01..222), CHANGES, VOICE-DECISIONS, effect-deviations (+ part 2, DV-47..50), runtime-compat-matrix |
| `plans/` | lint and tooling plan, migration (fully automatic) + supplement SP-34..41, recipes plan |
| `decisions/` | R5 decision list (md + json) |
| `specs/` | api-spec-all (h12), behaviour-spec-all and behaviour-ledger-all (h9, the version on Drive), out-of-scope.json, `api-sources/` (`.d.ts`, examples, type tests) |
| `conversion/` | C01..C40, the conversion bundles of Drive (every export of every Effect package and what it becomes); C08..C12 carry the sync footer line. The per-module pages generated from them are in `docs/migration/exports/` |

Do not edit these files in the repo. A change goes into the Drive doc (or its generator), then the next sync overwrites this folder. Handoffs are not synced.
