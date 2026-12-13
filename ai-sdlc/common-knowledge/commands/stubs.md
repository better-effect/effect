# Stubs

- A stub: `return notImplemented();`.
- A stub with parameters: a constant with the final type, set to `notImplemented`.
- The import: `import { notImplemented } from '@better-effect/kernel'`.
- A project that imports the kernel declares it in its package manifest, as a runtime dependency when `src` imports it. When that line is missing, the plan lists the manifest and the lockfile in its `red-files` block.
