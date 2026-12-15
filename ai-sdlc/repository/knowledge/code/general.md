# General

- TypeScript only, ESM, erasable syntax only (no enums, namespaces or parameter properties). Libraries have zero runtime dependencies. Never Python.
- Strict TypeScript (all flags in `tsconfig.base.json`): no `any`, no non-null `!`, `import type` for type-only imports.
- `AnyOp = Op<unknown, unknown, never>`.
- Every default is a named exported constant (CC-15).
- Never say "adapter" for our own things; say airlock, recipe or recipe package.
- Tests use rstest: one `it('[B-id] …')` per behaviour with a plain-words title, no BDD text. Cover valid, invalid and exceptional paths.
- Commands go through the build tool: <action>build:run-target</action>. Never `npx`; use <action>build:run-package-binary</action> when needed.
- No secrets in code, issues, comments or logs.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
