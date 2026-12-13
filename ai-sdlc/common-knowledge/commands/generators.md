# Generators

- The API map: <action>build:api-map</action>. It writes `docs/api-map/*.md`.
- The rules page: <action>build:render-rules-page</action>. It writes `docs/rules/lint-rules.md`.
- The API report: the build target `api-report-write`.
- The doc pages of a package: <action>build:doc-pages</action>. It writes `packages/<folder>/docs/*.md`. The value is the folder name (`cache`), not the path (`packages/cache`).
- To check without writing: <action>build:api-map-check</action> and <action>build:doc-pages-check</action>.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
