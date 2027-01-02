---
'@better-effect/cli': patch
---

When `better-effect check` selects presets, it now counts Effect imports through `npm:` and `jsr:`. It no longer counts compiler output under `out-tsc` or leftover `*.be-probe.ts` files.
