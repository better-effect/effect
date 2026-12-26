---
'@better-effect/cli': patch
---

Step 1 of `better-effect check --fix` now removes an `as` assertion on a name or a property read that a declared return type accepts without it, and names each such site that it leaves; with `--agent`, those sites count as findings.
