# Stubs

- The backbone is the first commit of RED: the new types, the changed types and the stubs. The whole repository compiles and builds with it, and only the behaviour is missing. The failing tests come in the next commit. The logic comes in GREEN.
- A stub: `return notImplemented();`, as the only statement of a block body. The stub-shape check of red scope reports each other body of a new or changed function as logic, also an arrow with an expression body: write `() => { return notImplemented(); }`, not `() => notImplemented()`.
- A stub with parameters: a constant with the final type, set to `notImplemented`. A function with a parameter and the stub body does not compile: `noUnusedParameters` refuses the parameter. A default value of a parameter is logic: the stub-shape check refuses a wrapper function with a default. Make the parameter optional in the type. The default comes in GREEN.
- A new member of an object literal inside a function with logic: a property set to `notImplemented`, on a line of its own, for example `yield: notImplemented,` in the `bodyCtx` literal of `run`. The stub-shape check skips the lines of that property. A property whose value is a function, or a call of `notImplemented()`, is logic. So is a stub property with a computed key, or on a line with other code, or in a file that declares its own `notImplemented`. Do not stub the function that holds the literal. When the member cannot take this form, report a plan gap.
- The plan can print a stub body that the stub-shape check refuses. When another form of this file passes in the same planned file, with the same signature, use that form and name it in the ready marker. That is no plan gap.
- A tool can call a stub when it loads, before a test runs. For example, oxlint calls `createOnce` of each registered lint rule when it loads the plugin. Such a stub must not throw at load. A lint rule that no preset or plugin registers at RED is not loaded: its `createOnce` is a plain stub, `createOnce() { return notImplemented(); }`. A `createOnce` that returns visitors is logic for the stub-shape check. When the plan registers the rule at RED, report a plan gap: the registration moves to GREEN. A rule spec loads the rule through the compat plugin of the test harness, and that plugin adds `create` to the rule object: a bare `Object.freeze({ meta, createOnce })` throws "Cannot add property create" at load. Wrap the stub rule as its sibling rules do, with `withEslintCreate` of the lint kit: `Object.freeze(withEslintCreate(name, { meta, createOnce() { return notImplemented(); } }))`.
- The commit hook lints every staged file: each spec, and each source file with a stub. A lint error in a staged source file fails it too. When the stub form of this file cannot pass a rule of the hook, report a plan gap with the errors. Do not commit with the hook off. A spec import that does not resolve fails it, also when the plan says "no stub". Add the stub in a file that the test-scope check allows. When it refuses the file, report a plan gap.
- A stub can leave a private helper of the same file unused, and the hook refuses it (`no-unused-vars`). Delete each declaration that the stubs leave unused; GREEN adds it back. A deleted helper is no stub: it does not count in the stubs of the plan. A staged caller of a stubbed function can fail a rule of the hook too, for example `await-thenable` on an `await` of a stubbed op. When the caller is in the `red-files` block, stub it as well. When it is not, report a plan gap.
- A changed type of an existing function takes the old shape and the new shape. The section "Both shapes" below gives the forms. When no type can take both shapes, the plan says so and lists each caller that RED stubs, in the `red-files` block when the default RED scope does not allow its path. To find the callers, ask the director for the `typecheck` and the `lint` target of the project with a `run-target` request: each error in the log names a file and a line. A failing caller that the plan does not name is a plan gap.
- A hook can fail at RED because a source line is missing, and that line is data or logic, not a stub. For example, a table has no entry for a new key, and the code that loads the table throws. RED does not add the line. Report a plan gap: the plan moves that line into a step before RED, and its case gets `[regression]`, because it passes already.
- The import: `import { notImplemented } from '@better-effect/kernel'`. Inside `packages/kernel/src`, import the file: `import { notImplemented } from './not-implemented.ts'`. From a subfolder there, start the path with `../`.
- A project that imports the kernel declares it in its package manifest, as a runtime dependency when `src` imports it. When that line is missing, the plan lists the manifest and the lockfile in its `red-files` block.

## The generated files of the backbone

- When a type changes a public API, the backbone holds the API report and a changeset. You run no generator: the director runs the entries of the key `generators` and puts their output into the commit of your `change` (section "Generators" of `ai-sdlc/repository/knowledge/checks.md`). Do not edit them by hand. Their gates fail at RED when the exports change and the files do not.
- The RED scope check allows generated files. Name them in the RED READY comment.
- The director writes them again when GREEN removes an old shape.

## Both shapes

- A value that the caller gives, such as a parameter: the union of the old type and the new type.
- A value that the function gives, such as its result or the argument of a callback: the intersection of the old type and the new type. A reader of either shape then compiles. With a union, a reader of one shape does not compile.
- The body: when the old body compiles with the changed types, keep it word for word. The callers of the old shape then still work. Otherwise replace the function with a stub constant, as in the sample.
- A function that the commit hook or a gate runs, for example `airlock` of the kernel: never a stub. The hook then stops with `not implemented (RED placeholder)`. Keep the old body. When it does not compile with the changed types, report a plan gap.
- Do not add a branch for the new shape to the old body, such as `if (typeof query !== 'string') return notImplemented();`. The stub-shape check reports each added line in a function with logic.
- GREEN writes the behaviour and removes the old shape. GREEN cannot edit a frozen path, so RED moves each test, helper and fixture to the new shape.
- A frozen test that still uses the old shape at GREEN is a plan gap. The old shape does not stay for it.

Sample: `loadName` took a string. It takes a `UserQuery` after GREEN.

```ts
import { notImplemented } from '@better-effect/kernel';

export interface UserQuery {
  readonly id: string;
}

export const loadName: (query: UserQuery | string) => Promise<string> = notImplemented;
```

GREEN removes `| string` and writes the function.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
