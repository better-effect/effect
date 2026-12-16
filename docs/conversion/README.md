# Conversion bundles

C01..C40 and P01..P06 say, for every export and docs page of Effect 4.2.0, what it becomes in better-effect: the disposition, the replacement, the reason and the decisions behind it.

This folder is the master (owner decision DL-267, 4 Dec 2026). The bundles are no longer on Google Drive, and the sync activity never writes here.

- Change a bundle with an ordinary PR that closes an issue, like any other file.
- In the same PR, run `pnpm nx run tools:export-migration` and `pnpm nx run tools:api-map`, and commit `docs/migration/exports` and `docs/api-map`.
- Clean room (ST-46): describe Effect's behaviour in our own words; never paste Effect code or doc text.
