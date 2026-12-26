---
'@better-effect/cli': patch
---

The bench of `better-effect upgrade` measures the bundle of a Cloudflare Worker with `wrangler deploy --dry-run` and names its min and gzip sizes in `report.md`, next to the rslib sizes. The rslib build of the bench now accepts a project without an rslib config that imports a `cloudflare:` module.
