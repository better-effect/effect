# Stubs

- The RED commit is the backbone of the change: the whole API surface with its final types, the stubs and the failing tests. It passes the type check. The logic comes in GREEN.
- A stub: `return notImplemented();`, as the only statement of a block body. The stub-shape check of red scope reports each other body of a new or changed function as logic, also an arrow with an expression body: write `() => { return notImplemented(); }`, not `() => notImplemented()`.
- A stub with parameters: a constant with the final type, set to `notImplemented`.
- A tool can call a stub when it loads, before a test runs. For example, oxlint calls `createOnce` of each registered lint rule when it loads the plugin. Such a stub must not throw at load. A lint rule that no preset or plugin registers at RED is not loaded: its `createOnce` is a plain stub, `createOnce() { return notImplemented(); }`. A `createOnce` that returns visitors is logic for the stub-shape check. When the plan registers the rule at RED, report a plan gap: the registration moves to GREEN.
- The commit hook lints each spec. A spec import that does not resolve fails it, also when the plan says "no stub". Add the stub in a file that the test-scope check allows. When it refuses the file, report a plan gap.
- A changed signature of a function that has callers: a stub constant with the new type. The callers fail the type check at RED. The plan names each caller that fails, and GREEN fixes them. Do not make a change of only the declaration: `noUnusedParameters` refuses it.
- A hook can fail at RED because a source line is missing, and that line is data or logic, not a stub. For example, a table has no entry for a new key, and the code that loads the table throws. RED does not add the line. Report a plan gap: the plan moves that line into a step before RED, and its case gets `[regression]`, because it passes already.
- The import: `import { notImplemented } from '@better-effect/kernel'`.
- A project that imports the kernel declares it in its package manifest, as a runtime dependency when `src` imports it. When that line is missing, the plan lists the manifest and the lockfile in its `red-files` block.
