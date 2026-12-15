# Generators

- The API map: <action>build:api-map</action>. It writes `docs/api-map/*.md`.
- The rules page: <action>build:render-rules-page</action>. It writes `docs/rules/lint-rules.md`.
- The API report: <action>build:api-report-write</action>.
- The re-exports of the kit package: <action>build:kit-reexports</action>. It writes `packages/kit/src/*.ts`.
- The bundle of the frozen-tests gate: <action>build:gate-bundle</action>. It writes `tools/gates/check-pr-frozen.mjs`. Run it after a change to `tools/scripts/check-pr-frozen.ts` or to a file that it imports.
- The doc pages of a package: <action>build:doc-pages</action>. It writes `packages/<folder>/docs/*.md`. The value is the folder name (`cache`), not the path (`packages/cache`).
- The oxlint presets of the lint package: <action>build:lint-presets</action>.
- The repository lint config `.oxlintrc.json`: <action>build:lint-repo-config</action>.
- The lint catalogue: <action>build:lint-catalogue</action>.
- The migration guide and `docs/agent-guide/llms-migration.txt`: <action>build:migration-guide</action>. A plan found these four generators only in `.gitattributes` and the package manifest of the lint package (#3119, 14 Dec).
- A generated path that this list does not name: read its generator with <action>vcs:read-generator-attribute</action>. The value has one of three forms. `nx:<target>` names a target of the build tool: run it with <action>build:run-target</action>, in the project that holds the path, or in `tools` for a path outside `packages/`. `script:<path of the manifest>:<script>` names a script of a package manifest: run it with <action>build:run-manifest-script</action>. `tool:<name>` names a tool that writes the file by itself, for example the lockfile or a snapshot: no generator runs for it (#2025).
- To check without writing: <action>build:api-map-check</action>, <action>build:doc-pages-check</action> and <action>build:render-rules-page-check</action>.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
