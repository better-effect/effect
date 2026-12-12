# General

- TypeScript only, ESM, erasable syntax only (no enums, namespaces or parameter properties). Libraries have zero runtime dependencies. Never Python.
- Strict TypeScript (all flags in `tsconfig.base.json`): no `any`, no non-null `!`, `import type` for type-only imports.
- `AnyOp = Op<unknown, unknown, never>`.
- Every default is a named exported constant (CC-15).
- Never say "adapter" for our own things (DL-51, DL-72); say airlock, recipe or recipe package.
- Tests use rstest: one `it('[B-id] …')` per behaviour with a plain-words title, no BDD text. Cover valid, invalid and exceptional paths.
- Commands go through Nx: `build.run-target`. Never `npx`; use `build.run-package-binary` when needed.
- No secrets in code, issues, comments or logs.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
