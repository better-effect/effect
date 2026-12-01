# Feature: yagni-effect/no-top-level-await (packages/lint, src/rules/no-top-level-await.ts)

Task T-982 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #55 `no-top-level-await` (C-06, DL-37; runtime matrix G-11, CK-05; Q-LT-18), severity error, needs syntax, fix none, engine L1, letter I (preset `internal` only, the `src` folder of every package; the `better-effect check` dist scan, step 7, is the authority on the built files). Rule name in configs: `@better-effect/no-top-level-await`. Unit tests are generated from this BDD description.

A published package must not contain top-level await: an ESM module with one cannot be loaded by `require()` on Node 22.12 and later, and several targets of the runtime matrix reject it. The rule reports every `await`, `for await` and `await using` declaration that is not inside any function. Q-LT-18 default: an own rule (not a `no-restricted-syntax` selector), repository only, never in a user preset. No fix: the author moves the work into a function that the caller awaits.

Message id and text ("what is wrong. Fix: how"):
- `topLevelAwait`: "`await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later. Fix: move the work into a function that the caller awaits." Reported on the offending node: an `await` expression (start of the `await` keyword), a `for await` statement (start of `for`), or an `await using` declaration (start of `await`).

Rule contract:
- Judged: `AwaitExpression`, `ForOfStatement` with `await: true`, and a `VariableDeclaration` of kind `await using`, when no function-like ancestor exists: no function declaration, function expression, arrow function, method, getter, setter or class static block between the node and the program. Blocks, `if`, `try`, loops and `export default` at module level do not count as functions.
- One report per offending node, including nested ones (`await foo(await bar())` has two).
- Not judged: anything inside an async function, async arrow, class method or any other function body; a plain `using` declaration (no await); a promise chain (`.then`); dynamic `import()`.
- Syntax only; `@typed` does not apply. No fix, no suggestion, so no idempotency scenario. Same output in oxlint, ESLint 10 and rslint. The parser must understand `await using` (typescript-eslint does; recorded as a host note for the spec).

How to read this file: each scenario is a gherkin block followed by a fenced `ts` block (source). Positions are 1-based line:column of the reported node. Every source is a module (it has an `export` or an `import`).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-top-level-await` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the rule has no options
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: a bare `await` statement at top level is reported
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 2:1 covering "await init()"
  And it offers no fix and no suggestion
```
```ts
declare function init(): Promise<void>;
await init();
export const ready = true;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: an exported value built with `await` is reported
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 2:22 covering "await load()"
```
```ts
declare function load(): Promise<number>;
export const value = await load();
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: `export default await ...` is reported
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 2:16 covering "await build()"
```
```ts
declare function build(): Promise<object>;
export default await build();
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: `for await` at top level is reported on the statement
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 2:1 covering "for await (const x of src) {}"
```
```ts
declare const src: AsyncIterable<number>;
for await (const x of src) {}
export const done = true;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: an `await using` declaration at top level is reported
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 2:1 covering "await using handle"
  And it reports `topLevelAwait` at 2:22 covering "await open()" (the initialiser is an `await` expression of its own)
```
```ts
declare function open(): Promise<AsyncDisposable>;
await using handle = await open();
export const used = handle;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: an `await` inside a top-level block, `if` or `try` is still top level
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 4:3 covering "await a()"
  And it reports `topLevelAwait` at 7:3 covering "await b()"
```
```ts
declare function a(): Promise<void>;
declare function b(): Promise<void>;
if (Math.random() > 1) {
  await a();
}
try {
  await b();
} catch {
  // ignored on purpose
}
export const flag = true;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: nested awaits are reported one by one
  Given the source below
  When the rule runs
  Then it reports `topLevelAwait` at 3:23 covering "await outer("
  And it reports `topLevelAwait` at 3:35 covering "await inner()"
```
```ts
declare function outer(value: number): Promise<number>;
declare function inner(): Promise<number>;
export const nested = await outer(await inner());
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: valid, `await` inside functions of every kind
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function load(): Promise<number>;
declare const src: AsyncIterable<number>;
export async function a(): Promise<number> {
  return await load();
}
export const b = async (): Promise<number> => await load();
export const c = async function (): Promise<number> {
  return await load();
};
export class Loader {
  async run(): Promise<number> {
    return await load();
  }
  static async make(): Promise<number> {
    for await (const x of src) {
      return x;
    }
    return 0;
  }
  get later(): Promise<number> {
    return (async () => await load())();
  }
}
export const o = {
  async method(): Promise<number> {
    await using handle = await open();
    return handle ? 1 : 0;
  },
};
declare function open(): Promise<AsyncDisposable>;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: valid, a promise chain, a dynamic import and a plain `using` at top level
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function load(): Promise<number>;
declare function acquire(): Disposable;
export const pending = load().then((n) => n + 1);
export const lazy = import('./other.ts');
using handle = acquire();
export const held = handle;
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: exceptional, a module without any await and an empty module
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
export {};
```

```gherkin
@rule:no-top-level-await @phase3 @catalogue:55 @fix:none @C-06 @DL-37
Scenario: same diagnostics in every host
  Given a source that differs from the earlier scenarios
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `topLevelAwait` at 1:25 covering "await fetch(" with the same message text
  And positions are identical in all hosts
```
```ts
export const response = await fetch('https://example.test/config');
```
