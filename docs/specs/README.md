# Specs

The API specs (`api-sources/`: `.d.ts`, examples and type tests), the behaviour spec and ledger, and `out-of-scope.json`.

This folder is the master (owner decision DL-270, 4 Dec 2026): code lives only in GitHub, and Drive keeps prose. The sync activity never writes here.

- Change a spec with an ordinary PR that closes an issue.
- In the same PR, run `pnpm nx run tools:api-map` and commit `docs/api-map`.
- Clean room (ST-46): our own words and code only.
