# Generators

- The API map: `pnpm nx run tools:api-map`. It writes `docs/api-map/*.md`.
- The rules page: `node tools/scripts/render-rules-page.ts --write`. It writes `docs/rules/lint-rules.md`.
- The API report: the Nx target `api-report-write`.
