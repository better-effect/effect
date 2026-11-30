/*
# Feature: yagni-effect/migrate-run (packages/lint, src/rules/migrate-run.ts)

Task T-757 (phase 3 re-plan; supersedes T-340/T-341/T-342). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; where the shape cannot be converted the rule still emits valid code and reports a fallback line (no suggestion, no manual item). Rule name in configs: `@better-effect/migrate-run`.

Target (C-RUN, `ai-plans/bdd/core/run.feature.md`): `run(op, deps, { signal?, clock? })` never rejects and resolves one of `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }`, `{ kind: 'aborted', reason }`. `runOrThrow`, `OpFailure` and `settle`-based exit wrapping are gone from this rule (DL-27, DV-01, DV-03).

Rewrites:
- Effect's rejecting runner becomes `run` wrapped in `unwrap` from the core (DL-62, DV-36, T-1165): `unwrap(await run(op, deps))`. `unwrap` is for edges only (a try/catch, a `.catch` chain, a framework handler, a query function) where the caller relied on the rejection: it returns the value, rethrows a failure that is an `Error` as it is (a non-Error failure is wrapped in an `Error` that carries it as `cause`), and throws the defect or the abort reason as they are, so `catch` blocks reading `name` and `.rejects.toThrow(/msg/)` matchers keep working (DV-03). The wrapper is written in place, so nothing is hoisted and no outcome variable is introduced.
- When the promise is not awaited at the call (`.catch(...)` chain, a returned promise, an arrow body such as a query function), the call becomes `run(op, deps).then(unwrap)`.
- Inside an op body the failure is read with `use`, never with `unwrap` (the rule leaves a call whose operand still has pending inner use unchanged, `autoRun` without a fix).
- The deps argument is filled with `{}`. Options `{ signal }` move to the third argument; an options identifier is copied as is.
- Inside `expect(...)` (tests) the subject is not an edge, so the call becomes `run(p, {}).then(expectOk)`: `expectOk` returns the value or throws an AssertionError carrying the failure message and the original error as `cause` (C-TEST expect, PT-12).
- `Effect.flip` directly inside a runner (tests) becomes `expectFailure(await run(op, {}), 'Tag')`; the tag comes from a following `toBeInstanceOf(Class)` or `_tag` assertion on the same variable. When no tag can be found (T-1316: the failure comes from a service method, so the type does not name it) the awaited call still becomes a plain failure read, `await run(op, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)))`: the failure itself when the result is a failure, and the rejection the flipped promise would have raised otherwise (a defect, an abort). Only a flip that is not awaited at the call reports `fallbackFlipTag`, code unchanged. (T-1173) The flipped variable is a failure, which carries `name` and no `_tag`: every later `_tag` read of that variable (dot, optional or string-key spelling) is rewritten to `name`; other values are not touched. (T-1363) The same holds for the `_tag` key of an expectation on that variable: the top-level key of the object given to `expect(error).toMatchObject(..)`, `.toEqual(..)`, `.toStrictEqual(..)` (also inside `expect.objectContaining(..)`) and the property name of `expect(error).toHaveProperty('_tag', ..)` become `name`; keys of nested objects and expectations on other values stay.
- `runPromiseExit` becomes `run`; its exit usage is rewritten by recognised patterns: `Exit.isFailure(e)` gives `e.kind !== 'ok'`, `Exit.isSuccess(e)` gives `e.kind === 'ok'`, `Cause.squash(e.cause)` gives `e.kind === 'aborted' ? e.reason : e.kind === 'defect' ? e.defect : e.error` (the three non-ok kinds each read their own member: `reason` for aborted, `defect` for defect, `error` for failure). Other exit usage keeps working as a value (the value is now a result read by `kind`) and gets the fallback report `fallbackExitUsage`.
- Synchronous runners: a call whose operand was already turned into a plain function in the same file (migrate-gen produced a function without `op(`) is unwrapped to the plain call; otherwise, when the enclosing function is already async, `unwrap(await run(...))` in place; otherwise report `fallbackRunSync` (code unchanged, R-01). A `runSync` whose operand is still an `Effect.gen` waits for migrate-gen (`pendingInner`).
- `runFork` has no counterpart yet (D-05 open): report `fallbackRunFork`, code unchanged.
- Position: the wrapper replaces the call (or `await call`) where it stands, so conditional operands, short-circuits and try blocks keep their evaluation order; an existing variable named `r` is never touched.
- Arguments (pipes, provided layers) are not touched here: migrate-pipe, migrate-combinators and migrate-services act first (inner-first). Imports are not edited here (D-YE-06). Examples keep the written argument text.

Message ids and texts (agent-facing: what is wrong, then Fix):
- `autoRun`: "Effect's runner rejects on failure, `run` never rejects. Fix: write `unwrap(await run(op, deps))` where the caller relied on the rejection, or switch on the result kind."
- `autoRunProvide`: "`run` takes the deps as its second argument. Fix: write `run(op, deps)` instead of providing them with `Effect.provide`."
- `autoRunExit`: "The exit value of Effect is a cause tree, `run` returns a flat result read by `kind`. Fix: use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`)."
- `autoRunSyncUnwrap`: "The operand of the synchronous runner is already a plain function. Fix: call it directly."
- `fallbackExitUsage`: "This use of the exit value has no automatic rewrite. Fix: switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead."
- `fallbackFlipTag`: "The flipped failure is not awaited where it is run, so no failure read can be written. Fix: write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`."
- `fallbackRunSync`: "An op is async and cannot be run synchronously. Fix: make the caller async and write `unwrap(await run(op, {}))`, or, when the operand is a plain function, call it directly; see `#running`." The text names both edits because the rule cannot see into an imported operand (T-1316).
- `fallbackRunFork`: "`run` has no background fork. Fix: run inside `scope` with `s.spawn` or await `run(...)`."
- `pendingInner`: "The operand is still an `Effect.gen`. Fix: none needed here; `migrate-gen` converts it first, then run this rule again."
- `autoRunFactoryDeps`: "A factory map is not a deps object. Fix: build it with `wire(map)` and run the op with the built deps."

Guide anchor `#running`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-run` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Exit`, `Cause` imported from effect (test scenarios say "test file" and lint `src/sample.test.ts`)
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @DV-03 @map:Effect.runPromise @pr55:src/cli/ensure-endpoint.ts:121
Scenario: runPromise in app code becomes unwrap of an awaited run
  Given the source below
  When the rule runs with --fix
  Then it reports `autoRun` at 2:13
  And the value is read in place, with no outcome variable
```
```ts
async function main() {
  const v = await Effect.runPromise(p);
  use(v);
}
```
```ts
async function main() {
  const v = unwrap(await run(p, {}));
  use(v);
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: return await of the runner
  Given the call is the argument of `return await`
  When the rule runs with --fix
  Then the function returns `unwrap(await run(p, {}))`
```
```ts
async function load() {
  return await Effect.runPromise(p);
}
```
```ts
async function load() {
  return unwrap(await run(p, {}));
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: a call used as an expression statement inside try stays inside try
  Given the result is not used and the call is inside a try block whose catch reads the tag
  When the rule runs with --fix
  Then the unwrap stays inside the same try block, so the catch still sees the original error (no wrapper object, DV-03) and nothing reports an info diagnostic
```
```ts
async function go() {
  try {
    await Effect.runPromise(x);
  } catch (error) {
    if (error._tag === 'Gone') retire();
  }
}
```
```ts
async function go() {
  try {
    unwrap(await run(x, {}));
  } catch (error) {
    if (error._tag === 'Gone') retire();
  }
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: options with a signal move to the third argument
  Given an options object with `signal`
  When the rule runs with --fix
  Then the deps slot is filled with `{}` and the options become the third argument
```
```ts
async function go(signal: AbortSignal) {
  await Effect.runPromise(p, { signal });
}
```
```ts
async function go(signal: AbortSignal) {
  unwrap(await run(p, {}, { signal }));
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: a non-literal options identifier is copied
  Given the options are an identifier
  When the rule runs with --fix
  Then the identifier is passed as the third argument unchanged
```
```ts
async function go(opts: { signal: AbortSignal }) {
  await Effect.runPromise(p, opts);
}
```
```ts
async function go(opts: { signal: AbortSignal }) {
  unwrap(await run(p, {}, opts));
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: a variable named r in the same block is left alone
  Given `r` is already declared in the same block
  When the rule runs with --fix
  Then the value is unwrapped in place and `r` is neither renamed nor shadowed
```
```ts
async function go() {
  const r = 1;
  const v = await Effect.runPromise(p);
  return r + v;
}
```
```ts
async function go() {
  const r = 1;
  const v = unwrap(await run(p, {}));
  return r + v;
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runPromise
Scenario: the call is an operand of a conditional
  Given the call is the consequent of a conditional expression
  When the rule runs with --fix
  Then the call becomes `unwrap(await run(p, {}))` in the same position, so the other branch still does not run it
```
```ts
async function pick(flag: boolean) {
  return flag ? await Effect.runPromise(p) : 0;
}
```
```ts
async function pick(flag: boolean) {
  return flag ? unwrap(await run(p, {})) : 0;
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @DV-03 @PT-12 @map:Effect.runPromise @pr55:test/endpoint.test.ts:103
Scenario: rejects matcher in a test file
  Given the test file `src/sample.test.ts` with `await expect(Effect.runPromise(p)).rejects.toThrow(/x/)`
  When the rule runs with --fix
  Then it reports `autoRun` and the call becomes `run(p, {}).then(expectOk)`
  And the assertion text is unchanged, because `expectOk` throws an AssertionError that carries the failure message
```
```ts
await expect(Effect.runPromise(p)).rejects.toThrow(/x/);
```
```ts
await expect(run(p, {}).then(expectOk)).rejects.toThrow(/x/);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @PT-12 @map:Effect.runPromise
Scenario: a value assertion in a test file
  Given the test file `src/sample.test.ts` with `expect(await Effect.runPromise(p)).toBe(1)`
  When the rule runs with --fix
  Then the value is read through `expectOk` in place
```
```ts
expect(await Effect.runPromise(p)).toBe(1);
```
```ts
expect(await run(p, {}).then(expectOk)).toBe(1);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @D-02 @map:Effect.flip @pr55:test/aws-secrets.test.ts:23
Scenario: flip inside a runner in a test becomes expectFailure
  Given the test file `src/sample.test.ts` where the flipped failure is asserted with `toBeInstanceOf`
  When the rule runs with --fix
  Then the run is `run(write, {})` and the failure is read through `expectFailure` with the tag taken from the asserted class
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
expect(error).toBeInstanceOf(SecretWriteFailed);
```
```ts
const error = expectFailure(await run(write, {}), 'SecretWriteFailed');
expect(error).toBeInstanceOf(SecretWriteFailed);
```

```gherkin
@rule:migrate-run @fix:auto @T-1316 @map:Effect.flip @pr55:test/aws-secrets.test.ts:25
Scenario: flip inside a runner whose failure tag cannot be found becomes a plain failure read
  Given the test file `src/sample.test.ts` and no assertion that names the failure class
  When the rule runs with --fix
  Then the awaited call becomes `await run(write, {}).then(...)` that yields the failure when the result kind is `failure` and unwraps any other result
  And no `expectFailure` and no invented tag appear
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
log(error);
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
log(error);
```

```gherkin
@rule:migrate-run @fix:auto @T-1316 @map:Effect.flip
Scenario: a tagless flip keeps its options and a provided deps object
  Given the test file with `await Effect.runPromise(Effect.flip(write), { signal })` and no tag assertion
  When the rule runs with --fix
  Then the options move to the third argument of `run`, as for any other runner call
```
```ts
const error = await Effect.runPromise(Effect.flip(write), { signal });
log(error);
```
```ts
const error = await run(write, {}, { signal }).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
log(error);
```

```gherkin
@rule:migrate-run @fix:none @T-1316 @map:Effect.flip
Scenario: a flip whose promise is not awaited at the call still reports
  Given the test file `src/sample.test.ts` and `Effect.runPromise(Effect.flip(write)).then(log)`
  When the rule runs with --fix
  Then it reports `fallbackFlipTag` and changes nothing (exceptional: there is no awaited value to replace)
```
```ts
Effect.runPromise(Effect.flip(write)).then(log);
```

```gherkin
@rule:migrate-run @fix:auto @T-1173 @map:Effect.flip
Scenario: a `_tag` assertion on the flipped failure reads `name` after the rewrite
  Given the test file `src/sample.test.ts` where the flipped failure is asserted with `expect(error._tag).toBe('SecretWriteFailed')`
  When the rule runs with --fix
  Then the run becomes `expectFailure(await run(write, {}), 'SecretWriteFailed')` as before
  And the assertion reads `error.name`, because the failure of better-effect carries `name` and no `_tag`
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
expect(error._tag).toBe('SecretWriteFailed');
```
```ts
const error = expectFailure(await run(write, {}), 'SecretWriteFailed');
expect(error.name).toBe('SecretWriteFailed');
```

```gherkin
@rule:migrate-run @fix:auto @T-1173 @map:Effect.flip
Scenario: every `_tag` read of a tagless flipped failure reads `name`, in any spelling and nesting
  Given the test file with `await Effect.runPromise(Effect.flip(write))` and later reads `error._tag`, `error?._tag` and `error['_tag']`, one of them inside a nested function
  When the rule runs with --fix
  Then the awaited call becomes the plain failure read as before
  And each of the three reads is rewritten to `name`, with the optional chain kept
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
if (error._tag === 'Gone') retire();
log(error?._tag, () => error['_tag']);
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
if (error.name === 'Gone') retire();
log(error?.name, () => error.name);
```

```gherkin
@rule:migrate-run @fix:auto @T-1173 @map:Effect.flip
Scenario: a `_tag` read of another value is left alone (exceptional)
  Given the test file with a flipped failure `error` and a later `other._tag` read on an unrelated variable
  When the rule runs with --fix
  Then only the `_tag` reads of `error` change; `other._tag` stays as written
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
log(error._tag, other._tag);
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
log(error.name, other._tag);
```

```gherkin
@rule:migrate-run @fix:auto @T-1363 @map:Effect.flip @router:test/aws-secrets.test.ts:32
Scenario: a `_tag` key in an expectation on the flipped failure becomes `name`
  Given the test file with `await Effect.runPromise(Effect.flip(write))` and later `expect(error).toMatchObject({ _tag: 'OperatorCallFailed', message: expect.stringMatching(/^x/) })`
  When the rule runs with --fix
  Then the awaited call becomes the plain failure read as before
  And the key `_tag` of the expectation object becomes `name`, the other keys stay
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
expect(error).toMatchObject({
  _tag: 'OperatorCallFailed',
  message: expect.stringMatching(/^x/),
});
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
expect(error).toMatchObject({
  name: 'OperatorCallFailed',
  message: expect.stringMatching(/^x/),
});
```

```gherkin
@rule:migrate-run @fix:auto @T-1363 @map:Effect.flip
Scenario: other expectation spellings on the flipped failure read `name`
  Given the test file with a flipped failure `error` and later `expect(error).toEqual({ '_tag': 'A' })`, `expect(error).toMatchObject(expect.objectContaining({ _tag: 'B' }))` and `expect(error).toHaveProperty('_tag', 'C')`
  When the rule runs with --fix
  Then each of the three `_tag` spellings becomes `name`
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
expect(error).toEqual({ '_tag': 'A' });
expect(error).toMatchObject(expect.objectContaining({ _tag: 'B' }));
expect(error).toHaveProperty('_tag', 'C');
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
expect(error).toEqual({ name: 'A' });
expect(error).toMatchObject(expect.objectContaining({ name: 'B' }));
expect(error).toHaveProperty('name', 'C');
```

```gherkin
@rule:migrate-run @fix:auto @T-1363 @map:Effect.flip
Scenario: a `_tag` key of data stays (exceptional)
  Given the test file with a flipped failure `error`, an expectation `expect(other).toMatchObject({ _tag: 'D' })` on an unrelated value and `expect(error).toMatchObject({ cause: { _tag: 'E' } })` with the key inside a nested object
  When the rule runs with --fix
  Then both `_tag` keys stay as written
```
```ts
const error = await Effect.runPromise(Effect.flip(write));
expect(other).toMatchObject({ _tag: 'D' });
expect(error).toMatchObject({ cause: { _tag: 'E' } });
```
```ts
const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
expect(other).toMatchObject({ _tag: 'D' });
expect(error).toMatchObject({ cause: { _tag: 'E' } });
```

```gherkin
@rule:migrate-run @fix:none @T-1316 @map:Effect.runSync @pr55:test/endpoint.test.ts:79
Scenario: runSync of an imported operand inside an assertion arrow reports and changes nothing
  Given the test file `src/sample.test.ts` with `expect(() => Effect.runSync(requireKey(k))).toThrow(/x/)` where `requireKey` is imported
  When the rule runs with --fix
  Then it reports `fallbackRunSync` and the text does not change (the arrow is not async and the operand cannot be inspected)
  And the message names both edits: `unwrap(await run(op, {}))` or a direct call of a plain function
```
```ts
expect(() => Effect.runSync(requireKey(k))).toThrow(/x/);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-02 @map:Effect.runPromiseExit @map:Exit.isFailure @map:Cause.squash @pr55:src/cli/ensure-endpoint.ts:121
Scenario: runPromiseExit with recognised exit usage
  Given the source below, modelled on the CLI entry point
  When the rule runs with --fix
  Then it reports `autoRunExit`, the run becomes `run(main, {})`
  And `Exit.isFailure(exit)` becomes `exit.kind !== 'ok'`
  And `Cause.squash(exit.cause)` becomes `exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error`
```
```ts
async function cli() {
  const exit = await Effect.runPromiseExit(main);
  if (Exit.isFailure(exit)) {
    const error = Cause.squash(exit.cause);
    report(error);
  }
}
```
```ts
async function cli() {
  const exit = await run(main, {});
  if (exit.kind !== 'ok') {
    const error = exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error;
    report(error);
  }
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-02 @SP-13 @map:Effect.runPromiseExit @map:Cause.squash
Scenario: Cause.squash inside a conditional keeps its three-kind read in parentheses (exceptional)
  Given `Cause.squash(exit.cause)` is the branch of a conditional expression
  When the rule runs with --fix
  Then the run becomes `run(main, {})`
  And the squash becomes the read of the aborted reason, the defect or the failure error, wrapped in parentheses so the surrounding conditional keeps its meaning
  And running the fix again changes nothing
```
```ts
async function cli() {
  const exit = await Effect.runPromiseExit(main);
  const error = flag ? Cause.squash(exit.cause) : undefined;
  report(error);
}
```
```ts
async function cli() {
  const exit = await run(main, {});
  const error = flag ? (exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error) : undefined;
  report(error);
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-02 @map:Exit.isSuccess
Scenario: Exit.isSuccess guarding the value member
  Given `Exit.isSuccess(exit)` guarding `exit.value`
  When the rule runs with --fix
  Then the guard becomes `exit.kind === 'ok'` and `exit.value` is unchanged
```
```ts
async function go() {
  const exit = await Effect.runPromiseExit(job);
  if (Exit.isSuccess(exit)) use(exit.value);
}
```
```ts
async function go() {
  const exit = await run(job, {});
  if (exit.kind === 'ok') use(exit.value);
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-02 @map:Effect.runPromiseExit
Scenario: runPromiseExit with other exit usage keeps valid code and reports a fallback
  Given the exit value is passed to `Exit.match`
  When the rule runs with --fix
  Then the run call becomes `run(main, {})` and the exit usage is left as written
  And it reports `fallbackExitUsage` at the `Exit.match` call (the value is a result read by `kind` now; the line asks for a `kind` switch)
```
```ts
async function go() {
  const exit = await Effect.runPromiseExit(main);
  Exit.match(exit, { onSuccess: ok, onFailure: bad });
}
```
```ts
async function go() {
  const exit = await run(main, {});
  Exit.match(exit, { onSuccess: ok, onFailure: bad });
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runSync @pr55:test/endpoint.test.ts:79
Scenario: runSync of a same-file plain function inside an assertion
  Given `requireTestModeKey` is declared in this file as a plain function (migrate-gen already converted it, no `op(` call)
  When the rule runs with --fix
  Then it reports `autoRunSyncUnwrap` and the runner is removed
```
```ts
const requireTestModeKey = (k: string): string => {
  if (!k.startsWith('sk_test_')) throw new KeyRejected();
  return k;
};
expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);
```
```ts
const requireTestModeKey = (k: string): string => {
  if (!k.startsWith('sk_test_')) throw new KeyRejected();
  return k;
};
expect(() => requireTestModeKey(k)).toThrow(/x/);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runSync
Scenario: runSync of a same-file plain function used as a value
  Given the same plain function used as a value assertion
  When the rule runs with --fix
  Then the call is unwrapped to `parseKey(k)`
```
```ts
const parseKey = (k: string): string => k.trim();
expect(Effect.runSync(parseKey(k))).toBe('a');
```
```ts
const parseKey = (k: string): string => k.trim();
expect(parseKey(k)).toBe('a');
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @map:Effect.runSync
Scenario: runSync of an op inside an already async function
  Given the operand is an op value and the enclosing function is async
  When the rule runs with --fix
  Then the sync runner becomes `unwrap(await run(makeKey, {}))` in place
```
```ts
async function go() {
  const key = Effect.runSync(makeKey);
  use(key);
}
```
```ts
async function go() {
  const key = unwrap(await run(makeKey, {}));
  use(key);
}
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-874 @map:Effect.provide @e2e:sample/test/sample.test.ts:34
Scenario: a provided op handed to run in a test moves the provided deps to the run argument
  Given the test file `src/sample.test.ts` with `run(Effect.provide(p, deps), {})` (the shape left after the runner was converted)
  When the rule runs with --fix
  Then it reports `autoRunProvide` and the call becomes `run(p, deps)`: `run` takes the deps as its second argument, so no `provide` wrapper is needed
```
```ts
const r = await run(Effect.provide(p, deps), {});
```
```ts
const r = await run(p, deps);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @PT-12 @T-874 @map:Effect.provide @map:Effect.runPromise
Scenario: runPromise of a provided op in a test file
  Given the test file `src/sample.test.ts` with `expect(await Effect.runPromise(Effect.provide(p, deps))).toBe(1)`
  When the rule runs with --fix
  Then it reports `autoRun` and the deps become the second argument of `run`
```
```ts
expect(await Effect.runPromise(Effect.provide(p, deps))).toBe(1);
```
```ts
expect(await run(p, deps).then(expectOk)).toBe(1);
```


```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-880 @map:Layer.succeed @e2e:e2e-sample/test/sample.test.ts:34
Scenario: a factory map handed to run as deps is built first
  Given a constant that is an object literal whose members are all arrow functions (a factory map left by migrate-services) and `run(p, flaky)`
  When the rule runs with --fix
  Then it reports `autoRunFactoryDeps` at 3:17, the wiring `const flakyWiring = wire(flaky, { retryFailedBuild: false });` is written in front of the statement that holds the run (T-1334: the run is at module level, so the wiring is made once and not inside the wrapper op), and the deps argument becomes its built deps: `run(op('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {})`
```
```ts
const flaky = { store: () => impl };
const r = await run(p, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-880 @map:Layer.Layer @e2e:e2e-sample/test/sample.test.ts:43
Scenario: a factory map returned by a function of the file with a factory map return type is built before the run
  Given `function makeStoreLayer(): { store: () => Store }`, `const flaky = makeStoreLayer()` and `run(p, flaky)`
  When the rule runs with --fix
  Then it reports `autoRunFactoryDeps` at 4:17 and the deps are built with a hoisted `flakyWiring` as above, the wrapper named `sample_L4` (a plain object of values is never wrapped)
```
```ts
function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }
const flaky = makeStoreLayer();
const r = await run(p, flaky);
```
```ts
function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }
const flaky = makeStoreLayer();
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-876 @map:Effect.provide @map:Effect.runPromise @e2e:e2e-sample/test/sample.test.ts:94
Scenario: a fake clock provided to a runner stays a clock and is not turned into deps
  Given the test file `src/sample.test.ts` with `const clock = fakeClock({ sleep: 'virtual' })` and `expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1)`
  When the rule runs with --fix
  Then it reports `autoRun` and the provide is kept inside the run (`run(Effect.provide(p, clock), {})`) for migrate-time to move into the run options; the clock is not the deps argument
```
```ts
const clock = fakeClock({ sleep: 'virtual' });
expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);
```
```ts
const clock = fakeClock({ sleep: 'virtual' });
expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);
```

```gherkin
@rule:migrate-run @fix:auto @T-1165 @DL-62 @DV-36 @DV-03 @map:Effect.runPromise
Scenario: a catch chain on the promise keeps the rejection through then(unwrap)
  Given `Effect.runPromise(p).catch(handle)`, where the promise is not awaited at the call
  When the rule runs with --fix
  Then it reports `autoRun` and the call becomes `run(p, {}).then(unwrap)`, so `handle` still receives the rejection
```
```ts
Effect.runPromise(p).catch(handle);
```
```ts
run(p, {}).then(unwrap).catch(handle);
```

```gherkin
@rule:migrate-run @fix:auto @T-1165 @DL-62 @DV-36 @map:Effect.runPromise
Scenario: a framework handler or query function that returns the promise
  Given a query function `() => Effect.runPromise(p)` and a handler that returns `Effect.runPromise(p)`
  When the rule runs with --fix
  Then both become `run(p, {}).then(unwrap)`, a promise that rejects like before, which is what the framework expects
```
```ts
const queryFn = () => Effect.runPromise(p);
function handler() {
  return Effect.runPromise(p);
}
```
```ts
const queryFn = () => run(p, {}).then(unwrap);
function handler() {
  return run(p, {}).then(unwrap);
}
```

```gherkin
@rule:migrate-run @fix:auto @T-1165 @DL-62 @DV-36 @map:Effect.runSync
Scenario: runSync in an async function nested in a conditional keeps its position
  Given `Effect.runSync(makeKey)` as the consequent of a conditional inside an async function
  When the rule runs with --fix
  Then the call becomes `unwrap(await run(makeKey, {}))` right there, with no hoisted statement
```
```ts
async function pick(flag: boolean) {
  return flag ? Effect.runSync(makeKey) : 'none';
}
```
```ts
async function pick(flag: boolean) {
  return flag ? unwrap(await run(makeKey, {})) : 'none';
}
```

## Fallback reports (code stays valid)

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01 @map:Effect.runSync
Scenario: runSync whose operand is still a generator waits for migrate-gen
  Given `Effect.runSync(Effect.gen(function* () { ... }))`
  When the rule runs with --fix
  Then it reports `pendingInner` and changes nothing (inner-first: migrate-gen converts the generator, then this rule runs again)
```
```ts
const v = Effect.runSync(Effect.gen(function* () { return 1; }));
```

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01 @map:Effect.runSync @map:Effect.runSyncExit
Scenario: runSync of an unresolvable effect in an exported sync function
  Given an exported synchronous function calling `Effect.runSync(build(x))` and `Effect.runSyncExit(build(x))` where `build` is imported
  When the rule runs with --fix
  Then it reports `fallbackRunSync` for each call and the text does not change (making the function async would change an exported signature, R-01)
```
```ts
export function load(x: string) {
  const a = Effect.runSync(build(x));
  const b = Effect.runSyncExit(build(x));
  return [a, b];
}
```

```gherkin
@rule:migrate-run @fix:none @phase3 @D-05 @map:Effect.runFork
Scenario: runFork
  Given `Effect.runFork(background)`
  When the rule runs with --fix
  Then it reports `fallbackRunFork` and changes nothing (the background case is the open decision D-05)
```
```ts
Effect.runFork(background);
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-run @fix:none @T-880
Scenario: plain values handed to run as deps stay
  Given `const deps = { store: impl }` and `run(p, deps)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const deps = { store: impl };
const r = await run(p, deps);
```

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01
Scenario: already migrated
  Given `unwrap(await run(p, {}))`, or `run(p, {})` with a hand-written kind check
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
async function go() {
  const r = await run(p, {});
  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;
  return r.value;
}
```

```gherkin
@rule:migrate-run @fix:none @T-1165 @DL-62 @DV-36
Scenario: the unwrap form is already migrated
  Given `unwrap(await run(p, {}))` and `run(p, {}).then(unwrap)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
async function go() {
  const a = unwrap(await run(p, {}));
  return run(p, {}).then(unwrap);
}
```

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01
Scenario: a runPromise method of another object
  Given `client.runPromise(x)` where `client` is not the effect namespace
  When the rule runs
  Then there is no report from this rule (managed runtimes belong to migrate-services)
```
```ts
client.runPromise(x);
```

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01
Scenario: a local variable named Effect
  Given `Effect` is declared locally, not imported from effect
  When the rule runs
  Then there is no report
```
```ts
const Effect = { runPromise: (x: number) => Promise.resolve(x) };
Effect.runPromise(1);
```

```gherkin
@rule:migrate-run @fix:none @phase3 @DV-01
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics except the intentional fallback lines, and the text does not change
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `await expect(Effect.runPromise(program)).rejects.toThrow(/x/)` in a test file
  When the rule runs with --fix in <host>
  Then the output is `await expect(run(program, {}).then(expectOk)).rejects.toThrow(/x/)` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

## Gap scenario from the e2e re-run #3 (T-889)

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-889 @map:Effect.provide @map:TestClock.layer @e2e:e2e-sample/test/sample.test.ts:94
Scenario: a test clock layer provided to a runner stays a clock and is not turned into deps
  Given the test file `src/sample.test.ts` with `const clock = TestClock.layer()` (TestClock imported from `effect/testing`, not yet migrated by migrate-time) and `expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1)`
  When the rule runs with --fix
  Then it reports `autoRun` and the provide is kept inside the run (`run(Effect.provide(p, clock), {})`) for migrate-time, exactly like a `fakeClock(...)` binding; the layer is not the deps argument (a clock handed to `run` as deps made the test read the wall clock: `t@<now>` instead of `t@0`)
```
```ts
import { TestClock } from 'effect/testing';
const clock = TestClock.layer();
expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);
```
```ts
import { TestClock } from 'effect/testing';
const clock = TestClock.layer();
expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);
```

```gherkin
@rule:migrate-run @fix:auto @phase3 @DV-01 @T-889 @map:Effect.provide @e2e:e2e-sample/test/sample.test.ts:93
Scenario: a standalone provide of deps outside any runner becomes the core provide
  Given `const logged = Effect.provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } })` (a provided op kept in a variable and run later)
  When the rule runs with --fix
  Then it reports `autoRunProvide` at 2:16 and the call becomes `provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } })` (the `provide` of `@better-effect/core`, same argument order)
  And an `Effect.provide` that is the operand of a runner keeps the runner scenarios above
```
```ts
const logged = Effect.provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });
```
```ts
const logged = provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });
```

## Named ops (SP-15, DL-50, DV-37, T-1053b)

The only op this rule writes is the wrapper of a factory map run (`autoRunFactoryDeps`): `op()(async ({ use }) => use(provide(operand, await use(wiring.deps))))` (the wiring is `wire(map, { retryFailedBuild: false })`, made in front of the run when that is allowed, see the T-1334 section, else inside the wrapper). It is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`: the name is the string argument of `op` and the body stays an arrow. The wrapper is an argument of `run`, so it has no binding of its own and is always named by the fallback site name `<file stem>_L<line>`, the line being that of the `run` call; the const that receives the `run` result is a promise, not the op, so it never lends its name. A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an arrow and is named like any other op. Naming is shared with migrate-combinators (`kit/op-naming.ts`).

```gherkin
@rule:migrate-run @fix:auto @SP-15 @DL-50 @DV-37 @T-1053b @map:Layer.succeed
Scenario: the wrapper op gets the fallback site name of its run call
  Given `src/sample.ts` with `const flaky = { store: () => impl }` on line 2 and `run(p, flaky)` on line 3
  When the rule runs with --fix
  Then the op is named `'sample_L3'` and the body keeps its `return` value
```
```ts
const flaky = { store: () => impl };
const r = await run(p, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @SP-15 @DL-50 @DV-37 @T-1053b @map:Layer.succeed
Scenario: a const that receives the run result does not name the wrapper
  Given `const pending = run(p, flaky)` on line 3 of `src/sample.ts`
  When the rule runs with --fix
  Then the wrapper is named `sample_L3`, not `pending`
```
```ts
const flaky = { store: () => impl };
const pending = run(p, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const pending = run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @SP-15 @DL-50 @DV-37 @T-1053b @map:Layer.succeed
Scenario: a site name the operand already mentions gets the Op suffix
  Given `run(sample_L3, flaky)` on line 3 of `src/sample.ts`, whose operand is an identifier equal to the site name
  When the rule runs with --fix
  Then the wrapper is named `sample_L3Op`, so the operand is not shadowed
```
```ts
const flaky = { store: () => impl };
const r = await run(sample_L3, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const r = await run(op<{ errors: ErrorOf<typeof sample_L3> | WireErrors<typeof flaky> }>('sample_L3Op')(async ({ use }) => use(provide(sample_L3, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @SP-15 @DL-50 @DV-37 @T-1053b @map:Layer.succeed
Scenario: an operand that uses this keeps the arrow and is named
  Given `run(this.build(), flaky)`, whose body would change meaning as a function expression
  When the rule runs with --fix
  Then the wrapper keeps `async ({ use }) =>`
```
```ts
const flaky = { store: () => impl };
const r = await run(this.build(), flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
const r = await run(op('sample_L3')(async ({ use }) => use(provide(this.build(), await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @SP-15 @DL-50 @DV-37 @T-1053b
Scenario: a run whose deps are a plain object is left alone
  Given `const deps = { store: impl }` and `run(p, deps)`
  When the rule runs
  Then it reports nothing and writes no op wrapper
```
```ts
const deps = { store: impl };
const r = await run(p, deps);
```

## Built deps never retry a failed build (T-1181, SP-14, DL-56, DV-34)

The wrapper of a factory map run builds the deps with `wire(map, { retryFailedBuild: false })`. Core `wire` retries a failed build by default (`WIRE_DEFAULTS.retryFailedBuild`), which Effect's runtime does not, so the migrated call states `false` to keep the old behaviour. The option text comes from `kit/wire-options.ts`, shared with migrate-services.

```gherkin
@rule:migrate-run @fix:auto @SP-14 @DL-56 @DV-34
Scenario: the built deps carry retryFailedBuild false
  Given `const flaky = { store: () => impl }` and `run(p, flaky)`
  When the rule runs with --fix
  Then the wiring `const flakyWiring = wire(flaky, { retryFailedBuild: false });` is written before the run and the wrapper reads `flakyWiring.deps`
```

```gherkin
@rule:migrate-run @fix:auto @SP-14 @DL-56 @DV-34
Scenario: run options still move after the empty deps and the option stays on the wire call
  Given `run(p, flaky, { signal })`
  When the rule runs with --fix
  Then the wiring keeps `{ retryFailedBuild: false }`, the wrapper reads `flakyWiring.deps` and `{ signal }` is the third argument after `{}`
```

```gherkin
@rule:migrate-run @SP-14 @DL-56 @DV-34
Scenario: an already migrated run is left alone (the fix is idempotent)
  Given `run(op('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {})`
  When the rule runs
  Then it reports nothing
```
## The wiring of a module-level run is made once, outside the wrapper op (T-1334, router upgrade T-852 run 2)

Router evidence (T-852, read only): `Effect.runPromiseExit(main.pipe(Effect.provide(plainLogger)))` at module level of `src/cli/ensure-endpoint.ts` became `run(op('ensure_endpoint_L122')(async ({ use }) => use(provide(main, await use(wire(plainLogger, ...).deps)))), {})`; `wire` inside the wrapper op is what `no-handle-in-op-body` reports. The call is the whole program of a CLI, so the wiring belongs in front of it.

Rules of the rewrite: when the `run` call sits at module level (no function around it), the factory map is a `const` declared at module level before the statement that holds the run, and no other `run` call of the file hands the same map over, the wiring `const <map>Wiring = wire(<map>, { retryFailedBuild: false });` is written in front of that statement (its comment block stays attached to the statement) and the wrapper reads `<map>Wiring.deps`. In every other case the wiring stays inside the wrapper (a run inside a function or a test wants deps built per run; two runs would write the same name twice; a name that is taken or a map that is declared later cannot be used in front).

```gherkin
@rule:migrate-run @fix:auto @T-1334 @map:Layer.succeed @router:src/cli/ensure-endpoint.ts:143
Scenario: an exported module-level run gets its wiring in front of the export
  Given `const flaky = { store: () => impl }` and `export const r = await run(p, flaky);`
  When the rule runs with --fix
  Then it reports `autoRunFactoryDeps` at 3:24
  And `const flakyWiring = wire(flaky, { retryFailedBuild: false });` is written between the two lines and the run reads `flakyWiring.deps`
```
```ts
const flaky = { store: () => impl };
export const r = await run(p, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = wire(flaky, { retryFailedBuild: false });
export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @T-1334 @map:Layer.succeed
Scenario: a run inside a function keeps the wiring inside the wrapper (valid, per-run deps)
  Given `run(p, flaky)` inside the async function `go`
  When the rule runs with --fix
  Then the wrapper builds `wire(flaky, { retryFailedBuild: false }).deps` and no wiring is written in front
```
```ts
const flaky = { store: () => impl };
async function go() {
  return await run(p, flaky);
}
```
```ts
const flaky = { store: () => impl };
async function go() {
  return await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});
}
```

```gherkin
@rule:migrate-run @fix:auto @T-1334 @map:Layer.succeed
Scenario: a name that is taken keeps the wiring inside the wrapper (exceptional)
  Given a module-level `flakyWiring` that is not a wiring and `run(p, flaky)` at module level
  When the rule runs with --fix
  Then the wrapper builds `wire(flaky, { retryFailedBuild: false }).deps` in place
```
```ts
const flaky = { store: () => impl };
const flakyWiring = 1;
const r = await run(p, flaky);
```
```ts
const flaky = { store: () => impl };
const flakyWiring = 1;
const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @T-1334 @map:Layer.succeed
Scenario: two module-level runs of the same map keep their wirings inside the wrappers (exceptional)
  Given `run(p, flaky)` and `run(q, flaky)` at module level
  When the rule runs with --fix
  Then both wrappers build `wire(flaky, { retryFailedBuild: false }).deps` in place, so no name is written twice
```
```ts
const flaky = { store: () => impl };
const a = await run(p, flaky);
const b = await run(q, flaky);
```
```ts
const flaky = { store: () => impl };
const a = await run(op('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});
const a = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});
```

```gherkin
@rule:migrate-run @fix:auto @T-1334 @map:Layer.succeed
Scenario: a map declared after the run keeps the wiring inside the wrapper (exceptional)
  Given `run(p, later)` on line 2 and `const later = { store: () => impl }` on line 3
  When the rule runs with --fix
  Then the wrapper builds `wire(later, { retryFailedBuild: false }).deps` in place, because a wiring in front would read `later` before it exists
```
```ts
const r = await run(p, later);
const later = { store: () => impl };
```
```ts
const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof later> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(later, { retryFailedBuild: false }).deps)))), {});
const later = { store: () => impl };
```

```gherkin
@rule:migrate-run @T-1334
Scenario: the hoisted output is clean (idempotent)
  Given `const flakyWiring = wire(flaky, { retryFailedBuild: false });` in front of `run(op('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {})`
  When the rule runs
  Then it reports nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1334] an already hoisted factory run is left alone',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][SP-14] an already migrated factory run with retryFailedBuild false is left alone',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const r = await run(op('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] SP-15 a run whose deps are a plain object is left alone',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = await run(p, {});',
        "  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
        '  return r.value;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the unwrap form is already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const a = unwrap(await run(p, {}));',
        '  return run(p, {}).then(unwrap);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a runPromise method of another object',
    code: withHeader('client.runPromise(x);'),
  },
  {
    name: '[migrate-run] a local variable named Effect',
    code: lines(
      'const Effect = { runPromise: (x: number) => Promise.resolve(x) };',
      'Effect.runPromise(1);',
    ),
  },
  {
    name: '[migrate-run] plain values handed to run as deps stay',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1334] an exported module-level run gets its wiring in front of the export',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'export const r = await run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 24)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a run inside a function keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        '  return await run(p, flaky);',
        '}',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 16)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        "  return await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a taken wiring name keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        'const r = await run(p, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] two module-level runs of one map keep their wirings inside the wrappers',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const a = await run(p, flaky);',
        'const b = await run(q, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17), reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const a = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        "const b = await run(op<{ errors: ErrorOf<typeof q> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(q, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a map declared after the run keeps the wiring inside the wrapper',
    code: withHeader(
      lines('const r = await run(p, later);', 'const later = { store: () => impl };'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof later> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(later, { retryFailedBuild: false }).deps)))), {});",
        'const later = { store: () => impl };',
      ),
    ),
  },
  {
    name: '[migrate-run][SP-14] run options move after the empty deps and the wire call keeps retryFailedBuild false',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(p, flaky, { signal });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {}, { signal });",
      ),
    ),
  },
  {
    name: '[migrate-run] a provided op handed to run in a test moves the provided deps to the run argument',
    code: withHeader('const r = await run(Effect.provide(p, deps), {});'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRunProvide')],
    output: withHeader('const r = await run(p, deps);'),
  },
  {
    name: '[migrate-run] runPromise of a provided op in a test file',
    code: withHeader('expect(await Effect.runPromise(Effect.provide(p, deps))).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, deps).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] runPromise in app code becomes unwrap of an awaited run',
    code: withHeader(
      lines('async function main() {', '  const v = await Effect.runPromise(p);', '  use(v);', '}'),
    ),
    errors: [reportAt('autoRun', 3, 13)],
    output: withHeader(
      lines('async function main() {', '  const v = unwrap(await run(p, {}));', '  use(v);', '}'),
    ),
  },
  {
    name: '[migrate-run] return await of the runner',
    code: withHeader(lines('async function load() {', '  return await Effect.runPromise(p);', '}')),
    errors: [report('autoRun')],
    output: withHeader(lines('async function load() {', '  return unwrap(await run(p, {}));', '}')),
  },
  {
    name: '[migrate-run] a call used as an expression statement stays inside try',
    code: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    await Effect.runPromise(x);',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    unwrap(await run(x, {}));',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] options with a signal move to the third argument',
    code: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  await Effect.runPromise(p, { signal });',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  unwrap(await run(p, {}, { signal }));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a non-literal options identifier is copied',
    code: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  await Effect.runPromise(p, opts);',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  unwrap(await run(p, {}, opts));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a variable named r in the same block is left alone',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = await Effect.runPromise(p);',
        '  return r + v;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = unwrap(await run(p, {}));',
        '  return r + v;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the call is an operand of a conditional',
    code: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? await Effect.runPromise(p) : 0;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? unwrap(await run(p, {})) : 0;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] rejects matcher in a test file',
    code: withHeader('await expect(Effect.runPromise(p)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(p, {}).then(expectOk)).rejects.toThrow(/x/);'),
  },
  {
    name: '[migrate-run] a value assertion in a test file',
    code: withHeader('expect(await Effect.runPromise(p)).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, {}).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] flip inside a runner in a test becomes expectFailure',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
  },
  {
    name: '[migrate-run] flip inside a runner whose failure tag cannot be found becomes a plain failure read',
    code: withHeader(
      lines('const error = await Effect.runPromise(Effect.flip(write));', 'log(error);'),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a tagless flip keeps its options and a provided deps object',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write), { signal });',
        'log(error);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}, { signal }).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a flip whose promise is not awaited at the call still reports',
    code: withHeader('Effect.runPromise(Effect.flip(write)).then(log);'),
    filename: 'src/sample.test.ts',
    errors: [report('fallbackFlipTag')],
    output: null,
  },
  {
    name: '[migrate-run] a `_tag` assertion on the flipped failure reads `name` after the rewrite',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error._tag).toBe('SecretWriteFailed');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        "expect(error.name).toBe('SecretWriteFailed');",
      ),
    ),
  },
  {
    name: '[migrate-run] every `_tag` read of a tagless flipped failure reads `name`, in any spelling and nesting',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "if (error._tag === 'Gone') retire();",
        "log(error?._tag, () => error['_tag']);",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "if (error.name === 'Gone') retire();",
        'log(error?.name, () => error.name);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` read of another value is left alone',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'log(error._tag, other._tag);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error.name, other._tag);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key in an expectation on the flipped failure becomes `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toMatchObject({',
        "  _tag: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'expect(error).toMatchObject({',
        "  name: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run] other expectation spellings on the flipped failure read `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error).toEqual({ '_tag': 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ _tag: 'B' }));",
        "expect(error).toHaveProperty('_tag', 'C');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(error).toEqual({ name: 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ name: 'B' }));",
        "expect(error).toHaveProperty('name', 'C');",
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key of data stays',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
  },
  {
    name: '[migrate-run] runSync of an imported operand inside an assertion arrow reports and changes nothing',
    code: withHeader('expect(() => Effect.runSync(requireKey(k))).toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('fallbackRunSync')],
    output: null,
  },
  {
    name: '[migrate-run] runPromiseExit with recognised exit usage',
    code: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  if (Exit.isFailure(exit)) {',
        '    const error = Cause.squash(exit.cause);',
        '    report(error);',
        '  }',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await run(main, {});',
        "  if (exit.kind !== 'ok') {",
        "    const error = exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error;",
        '    report(error);',
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] Cause.squash inside a conditional keeps its three-kind read in parentheses (exceptional)',
    code: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  const error = flag ? Cause.squash(exit.cause) : undefined;',
        '  report(error);',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await run(main, {});',
        "  const error = flag ? (exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error) : undefined;",
        '  report(error);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] Exit.isSuccess guarding the value member',
    code: withHeader(
      lines(
        'async function go() {',
        '  const exit = await Effect.runPromiseExit(job);',
        '  if (Exit.isSuccess(exit)) use(exit.value);',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const exit = await run(job, {});',
        "  if (exit.kind === 'ok') use(exit.value);",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runPromiseExit with other exit usage keeps valid code and reports a fallback',
    code: withHeader(
      lines(
        'async function go() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  Exit.match(exit, { onSuccess: ok, onFailure: bad });',
        '}',
      ),
    ),
    errors: [reportAt('fallbackExitUsage', 4, 3)],
    output: withHeader(
      lines(
        'async function go() {',
        '  const exit = await run(main, {});',
        '  Exit.match(exit, { onSuccess: ok, onFailure: bad });',
        '}',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-run] runSync of a same-file plain function inside an assertion',
    code: withHeader(
      lines(
        'const requireTestModeKey = (k: string): string => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
    errors: [report('autoRunSyncUnwrap')],
    output: withHeader(
      lines(
        'const requireTestModeKey = (k: string): string => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => requireTestModeKey(k)).toThrow(/x/);',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync of a same-file plain function used as a value',
    code: withHeader(
      lines(
        'const parseKey = (k: string): string => k.trim();',
        "expect(Effect.runSync(parseKey(k))).toBe('a');",
      ),
    ),
    errors: [report('autoRunSyncUnwrap')],
    output: withHeader(
      lines('const parseKey = (k: string): string => k.trim();', "expect(parseKey(k)).toBe('a');"),
    ),
  },
  {
    name: '[migrate-run] runSync of an op inside an already async function',
    code: withHeader(
      lines('async function go() {', '  const key = Effect.runSync(makeKey);', '  use(key);', '}'),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const key = unwrap(await run(makeKey, {}));',
        '  use(key);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a catch chain on the promise keeps the rejection through then(unwrap)',
    code: withHeader('Effect.runPromise(p).catch(handle);'),
    errors: [report('autoRun')],
    output: withHeader('run(p, {}).then(unwrap).catch(handle);'),
  },
  {
    name: '[migrate-run] a framework handler or query function that returns the promise',
    code: withHeader(
      lines(
        'const queryFn = () => Effect.runPromise(p);',
        'function handler() {',
        '  return Effect.runPromise(p);',
        '}',
      ),
    ),
    errors: [report('autoRun'), report('autoRun')],
    output: withHeader(
      lines(
        'const queryFn = () => run(p, {}).then(unwrap);',
        'function handler() {',
        '  return run(p, {}).then(unwrap);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync in an async function nested in a conditional keeps its position',
    code: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        "  return flag ? Effect.runSync(makeKey) : 'none';",
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        "  return flag ? unwrap(await run(makeKey, {})) : 'none';",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync whose operand is still a generator waits for migrate-gen',
    code: withHeader('const v = Effect.runSync(Effect.gen(function* () { return 1; }));'),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[migrate-run] runSync of an unresolvable effect in an exported sync function',
    code: withHeader(
      lines(
        'export function load(x: string) {',
        '  const a = Effect.runSync(build(x));',
        '  const b = Effect.runSyncExit(build(x));',
        '  return [a, b];',
        '}',
      ),
    ),
    errors: [report('fallbackRunSync'), report('fallbackRunSync')],
    output: null,
  },
  {
    name: '[migrate-run] runFork',
    code: withHeader('Effect.runFork(background);'),
    errors: [report('fallbackRunFork')],
    output: null,
  },
  {
    name: '[migrate-run] same output in oxlint, ESLint and rslint',
    code: withHeader('await expect(Effect.runPromise(program)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(program, {}).then(expectOk)).rejects.toThrow(/x/);'),
  },
  {
    name: '[migrate-run] a factory map handed to run as deps is built first',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] a factory map returned by a function of the file with a factory map return type is built before the run',
    code: withHeader(
      lines(
        'function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }',
        'const flaky = makeStoreLayer();',
        'const r = await run(p, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }',
        'const flaky = makeStoreLayer();',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 a const that receives the run result does not name the wrapper',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const pending = run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const pending = run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 a site name the operand already mentions gets the Op suffix',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(sample_L3, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof sample_L3> | WireErrors<typeof flaky> }>('sample_L3Op')(async ({ use }) => use(provide(sample_L3, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 an operand that uses this keeps the arrow and is named',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(this.build(), flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op('sample_L3')(async ({ use }) => use(provide(this.build(), await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] a fake clock provided to a runner stays a clock and is not turned into deps',
    code: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);',
      ),
    ),
  },
  {
    name: '[migrate-run] a test clock layer provided to a runner stays a clock and is not turned into deps',
    code: withHeader(
      lines(
        "import { TestClock } from 'effect/testing';",
        'const clock = TestClock.layer();',
        'expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "import { TestClock } from 'effect/testing';",
        'const clock = TestClock.layer();',
        'expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);',
      ),
    ),
  },
  {
    name: '[migrate-run] a standalone provide of deps outside any runner becomes the core provide',
    code: withHeader(
      "const logged = Effect.provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });",
    ),
    errors: [reportAt('autoRunProvide', 2, 16)],
    output: withHeader(
      "const logged = provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });",
    ),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
