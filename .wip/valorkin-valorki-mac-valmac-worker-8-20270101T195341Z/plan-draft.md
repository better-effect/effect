Epic #239 and #1747.

Base: 1630340f7469e0dcb5f8493596df5b38c479f039

**Blocked on #2025.** The [RED vocabulary failure](https://github.com/better-effect/effect/issues/261#issuecomment-8285789652) is in `packages/kernel/src/types.ts`. DL-346 assigns both renames to that PR. After it merges, refresh the Base, reconcile the saved backbone with its declarations and repeat the entry checks before hand-off. AC 11 and the code below use the resulting type name. Earlier measurements retain their original commits.

The owner decisions are DL-389 (#2414), DL-390 (#2416), DL-391 (#2417) and [DL-608, option A](https://github.com/better-effect/effect/issues/3180#issuecomment-8136520059). #5936 delivered #5356.

## 🎯 What

A `NamedError` serializes to `{ name, ...fields }` plus an optional trace ID. Declared fields always win. Captured causes stay local. Captured stacks require both the `development` import condition and `dev: { stack: true }`. A schema decoder reconstructs the error class.

## 🧠 Why

A service sends `JSON.stringify(error)` after marking `new NotFound({ id: 'u1' })` for tracing. The client calls `decode(failureSchema([NotFound, notFoundFields]))(JSON.parse(text))` or `decodeJSON(failureSchema([NotFound, notFoundFields]))(text)`. It gets a real `NotFound` with `id: 'u1'` that `recover` handles by name. The wire trace ID locates the trace without exposing the server stack. An unknown name gives a typed `ParseError` retaining the parsed input.

- **Shape and mechanism (DL-389):** the kernel keeps a trace-id mark on the error. `toJSON` adds `traceId` when the error is marked. A declared field `traceId` wins. The first mark wins. One small public function sets the mark, so any tracer can use it. `tracing()` ([#945](https://github.com/better-effect/effect/issues/945)) will call it. This issue builds only the mark and `toJSON`.
- **Receiver (DL-390):** an unknown `name`, or a known `name` with bad fields, ends with the typed `ParseError`. The raw object stays readable on it, so its `traceId` can still be read.
- **Dev stack (DL-391):** `dev: { stack: true }` sits in the run context and works only under the `development` condition. No environment check (PC-111), no lint rule.
- **How the marks are stored (DL-226):** `no-weakmap-side-table` runs at error. Its fix is a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`. The trace mark, the dev-stack mark and the parse input are such properties.
- `NamedBase.toJSON` in `packages/kernel/src/named-error.ts` already passes the `[B-Data-coreother02-05]` cases in `packages/kernel/test/named-error.spec.ts`. After #944 and #2413, `HookFields` and `MainContext` can carry `dev`. Passing it to `next` affects only settles inside that op.

## ✅ Acceptance criteria

1. **Given** an unmarked `NamedError` with fields, **when** `toJSON()` runs, **then** the result is exactly `{ name, ...fields }`: no captured `stack` or `cause` and no `traceId`. An own field named `__proto__` is an own key of the result, and the prototype of the result does not change. The existing `[B-Data-coreother02-05]` cases pass unchanged. [NERRWIRE-01, NERRWIRE-11]
2. **Given** an error marked with `markTraceId(error, id)` and a valid W3C trace id (32 lowercase hex characters, not all zeros), **when** `toJSON()` runs, **then** the JSON has `traceId: id`, and `JSON.parse(JSON.stringify(error))` equals it. [NERRWIRE-02, NERRWIRE-07, NERRWIRE-09, NERRWIRE-10, NERRWIRE-11]
3. **Given** a marked error, **when** a second `markTraceId` call gives another id, **then** the first id stays. [NERRWIRE-03]
4. **Given** an error with a declared field named `traceId`, **when** it is marked and serialised, **then** the declared value is in the JSON. [NERRWIRE-04, NERRWIRE-05]
5. **Given** a string that is not 32 lowercase hex characters, or all zeros, or a value that is not a string, **when** `markTraceId` is called with it, **then** it throws `RangeError` and marks nothing. [NERRWIRE-06]
6. **Given** an error that is not extensible (frozen, sealed or `Object.preventExtensions`), **when** `markTraceId` is called with a valid id, **then** it does not throw, marks nothing, and `toJSON()` has no `traceId`. [NERRWIRE-08]
7. **Given** the kernel loaded under the `development` condition and a run with `dev: { stack: true }` that ends with a typed `NamedError` failure (from an op body, from an airlock directly, from a timeout or from an inner `settle`), **when** the error is serialised, **then** the JSON also has the captured `stack` (a string). With no `dev`, or `dev: { stack: false }`, there is no captured `stack`, also when an earlier run with `stack: true` ended with the same error object. An error that was frozen before its first opted-in run has no `stack`. Under the default condition, `dev: { stack: true }` changes nothing and the JSON never has a captured `stack`. [DEVSTK-01 to DEVSTK-10]
8. **Given** the JSON of a `NotFound`, **when** `decode(failureSchema([NotFound, notFoundFields], [Forbidden, forbiddenFields]))(JSON.parse(text))` runs, **then** the op ends `ok` with a real `NotFound` instance (`instanceof NotFound`, `name === 'NotFound'`, the declared fields set). An own `__proto__` key reaches the fields schema as data. [FAILSCH-01, FAILSCH-02, FAILSCH-08, FAILSCH-12]
9. **Given** a parsed value with an unknown `name`, **or** a known `name` whose fields fail their schema, **or** a value that is not an object or has no string `name`, **when** the decode runs, **then** it ends with a typed `ParseError`, never a defect and never a throw, and `parseError.input` is that value. The messages that the helper writes are fixed texts: the received name is in no issue, not in `message`, not in `String(error)` and not in the JSON. **Given** a `ParseError` that an application builds with `new ParseError(...)`, **when** `input` is read, **then** it is `undefined`; and **when** any `ParseError` is serialised, **then** the JSON has no `input` key. [FAILSCH-03 to FAILSCH-07, FAILSCH-09, FAILSCH-10]
10. **Given** existing callers, **when** the kernel, core, schema and kit specs run, **then** every existing spec passes unchanged, except the export-list lines of `packages/core/test/index.spec.ts` and the one line of the kernel child helper `packages/kernel/test/support/node-child.ts`.
11. **Given** the public exports `markTraceId`, `RunOptions.dev`, `failureSchema`, `formatIssues` and their types, **when** `doc-pages --check`, `doc-samples` and `pnpm pack:offline` run, **then** each export has a generated doc page, the pages of `markTraceId`, `RunOptions`, `failureSchema` and `formatIssues` hold a runnable `## Examples` sample, and the packed kernel holds its pages.
12. **Given** the master specs under `docs/specs`, **when** a reader opens them, **then** `core.d.ts` declares `dev` on `RunOptions` (its name for the run context) and `markTraceId`, `schema.d.ts` declares `ParseError.input`, `failureSchema` and its types, and the behaviour row `B-Data-coreother02-05` and the rules S-core-20 and S-schema-31 state the new wire form.
13. **Given** the PR, **when** the full check `pnpm check` runs, **then** every gate passes, including `tools:changed-lint` with `0 findings` and `api-report` of kernel and schema.

## 📦 Public API & types

- `markTraceId(error: NamedError<string>, trace: string): void` in `@better-effect/kernel`, re-exported by core and kit. DL-513 makes `Id` a word, so the name ends in `Id`. The JSON key is `traceId`, the owner's word in DL-389.
- `RunOptions.dev?: { readonly stack?: boolean }`. `dev` and `stack` are the owner's words in DL-391.
- `failureSchema(...cases)` in `@better-effect/schema`, with the types `FailureCase`, `WireErrorClass` and `FailureSchema`. A case is a tuple `[ErrorClass, fieldsSchema]`: a class carries no field schema, and DL-115 says one schema per error class. `WireErrorClass` is `{ readonly prototype: NamedError<string>; new (fields: never): NamedError<string> }`. The airlock already uses `FailureClass`.
- `ParseError.input: unknown`, a read-only getter on the prototype. The value sits in a non-enumerable property keyed by `Symbol.for('@better-effect/schema/parse-input')`. `Object.keys`, `toJSON`, `JSON.stringify` and the message never see it (PC-006, PC-049).
- New messages: `markTraceId: not a W3C trace id` (`RangeError`, thrown with `panic`), and three fixed issue texts of the schema package: `expected an error object with a name`, `the error name is not one of the given error classes`, `the error class did not give an instance of itself`.

## ⚙️ Runtime & behaviour

**Kernel mark.** Validate before checking for an existing mark or a non-extensible error. Use string operations as shown below. An invalid ID always triggers `panic(new RangeError(...))`.

**Wire form.** Use `Object.defineProperty` for each own enumerable, writable field so `__proto__` stays data. Read each field once. Add the mark and opted-in stack only for absent keys. An own `undefined` wins and JSON drops it.

**Dev stack.** The mark is set in `settle` of `packages/kernel/src/outcome.ts`, directly after its `ok` branch. Every typed failure of a run passes there: `run` uses `settle`, and so do scope tasks, the abandonable path of `timeout` and `waitUntil`. The local `failure` helper of `op.ts` is not enough: an airlock and a timeout return `err(...)` without it. `op.ts` does not change.

- **The current run decides.** The property on the error holds a small record `{ included }`. Each settle sets `included` from its own context, so a second run of the same error with `stack: false` or with no `dev` turns the stack off again.
- **Frozen errors.** A frozen error that already holds the record still follows each run, because the record itself stays writable. An error that was frozen before its first opted-in run gets no record and never shows a stack.
- **Shared error.** When two runs at the same time end with the same error object, the run that settles last decides.
- **Recovered failures.** A failure that `recover` handles inside a run ended no run. It has no stack unless the app settles it.
- **Two modules** sit behind a package-private `imports` entry `#dev-stack` (DL-183). The `development` module marks and reads. The default module holds two typed constants that do nothing and never read the context.

**Schema helper.** `failureSchema(...cases)` returns a Standard Schema, so `decode(failureSchema(...))` is the receiver and no second decode path exists. At construction it reads each case once: `assertStandard(fields, 'failureSchema')` and the `name` of the class prototype. Its `validate` is async, because a fields schema may answer with a promise:
1. The input must be a non-null, non-array object with a string `name`. Otherwise one issue: `expected an error object with a name`.
2. Find the case with that name. No match: one issue, `the error name is not one of the given error classes`. The received name is not in it (DL-132, PC-006).
3. Copy the own enumerable properties once, without `name`, each with `Object.defineProperty`, and validate the copy through the fields schema of the case. Its issues pass through unchanged: their text belongs to the validator.
4. Build the error with `Reflect.construct(errorClass, [value])` held as `unknown` and narrowed with `made instanceof errorClass`. If that fails, one issue: `the error class did not give an instance of itself`.

`parseError` in `packages/schema/src/internal.ts` gets an optional second parameter `input`. `decode` passes it, `encode` does not.

**Decided here, so no question is open:** an invalid trace id is a caller bug and throws, like `op('')`. A non-extensible error stays unmarked without a throw, because a tracer must not crash a run. zod stays an optional peer of the schema package, and core gets no schema code.

<details><summary>Design code with the post-#2025 type spelling</summary>

`packages/kernel/src/trace-id.ts`:
```ts
import { isString } from './guards.ts';
import { TRACE_ID_KEY } from './internal/trace-id-key.ts';
import type { NamedError } from './named-error.ts';
import { panic } from './panic.ts';

const TRACE_ID_LENGTH = 32;
const HEX_DIGITS = '0123456789abcdef';

function isTraceId(value: unknown): boolean {
  if (!isString(value) || value.length !== TRACE_ID_LENGTH) return false;
  const digits = Array.from(value);
  return (
    digits.every((digit) => HEX_DIGITS.includes(digit)) && digits.some((digit) => digit !== '0')
  );
}

export function markTraceId(error: NamedError<string>, trace: string): void {
  if (!isTraceId(trace)) {
    return panic(new RangeError('markTraceId: not a W3C trace id'));
  }
  if (Object.hasOwn(error, TRACE_ID_KEY) || !Object.isExtensible(error)) return;
  Object.defineProperty(error, TRACE_ID_KEY, {
    value: trace,
    enumerable: false,
    writable: false,
    configurable: false,
  });
}
```

`packages/kernel/src/internal/dev-stack.ts`:
```ts
import { isRecord } from '../guards.ts';
import type { RunOptions } from '../types.ts';

const DEV_STACK_KEY: unique symbol = Symbol.for('@better-effect/kernel/dev-stack');

export function markDevStack(error: unknown, ctx: RunOptions | undefined): void {
  if (!(error instanceof Error)) return;
  const included = ctx?.dev?.stack === true;
  const held: unknown = Reflect.get(error, DEV_STACK_KEY);
  if (isRecord(held)) {
    Reflect.set(held, 'included', included);
  } else if (included && Object.isExtensible(error)) {
    Object.defineProperty(error, DEV_STACK_KEY, {
      value: { included },
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }
}

export function includesStack(error: object): boolean {
  const held: unknown = Reflect.get(error, DEV_STACK_KEY);
  return isRecord(held) && held['included'] === true;
}
```

`packages/kernel/src/internal/dev-stack-off.ts`:
```ts
import type { RunOptions } from '../types.ts';

export const markDevStack: (error: unknown, ctx: RunOptions | undefined) => void = () => undefined;

export const includesStack: (error: object) => boolean = () => false;
```

`packages/kernel/src/named-error.ts`, the helper and the body of `toJSON`:
```ts
function setWireField(wire: object, key: string, value: unknown): void {
  Object.defineProperty(wire, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

      const wire: { name: string; [field: string]: unknown } = { name };
      for (const key of Object.keys(this)) setWireField(wire, key, Reflect.get(this, key));
      const trace: unknown = Reflect.get(this, TRACE_ID_KEY);
      if (typeof trace === 'string' && !Object.hasOwn(wire, 'traceId')) {
        setWireField(wire, 'traceId', trace);
      }
      const stack = includesStack(this) ? this.stack : undefined;
      if (typeof stack === 'string' && !Object.hasOwn(wire, 'stack')) {
        setWireField(wire, 'stack', stack);
      }
      return wire;
```

`imports` of `packages/kernel/package.json` (`publishConfig.imports` holds the same entry without the source key):
```json
"#dev-stack": {
  "@better-effect/source": {
    "development": "./src/internal/dev-stack.ts",
    "default": "./src/internal/dev-stack-off.ts"
  },
  "development": {
    "types": "./dist/internal/dev-stack.d.ts",
    "default": "./dist/internal/dev-stack.js"
  },
  "default": {
    "types": "./dist/internal/dev-stack-off.d.ts",
    "default": "./dist/internal/dev-stack-off.js"
  }
}
```

`packages/schema/src/failure-schema.ts`, after the three public types:
```ts
interface Receiver {
  readonly name: string;
  readonly errorClass: WireErrorClass;
  readonly fields: StandardSchema;
}

function refused(message: string): { readonly issues: readonly StandardIssue[] } {
  return { issues: [{ message }] };
}

function receiverOf([errorClass, fields]: FailureCase): Receiver {
  assertStandard(fields, 'failureSchema');
  return { name: errorClass.prototype.name, errorClass, fields };
}

function fieldsOf(input: object): object {
  const fields = {};
  for (const key of Object.keys(input)) {
    if (key === 'name') continue;
    Object.defineProperty(fields, key, {
      value: Reflect.get(input, key),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return fields;
}

async function received(
  receivers: readonly Receiver[],
  input: unknown,
): Promise<StandardResult<NamedError<string>>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return refused(NO_ERROR_NAME_MESSAGE);
  }
  const name: unknown = Reflect.get(input, 'name');
  if (typeof name !== 'string') return refused(NO_ERROR_NAME_MESSAGE);
  const receiver = receivers.find((candidate) => candidate.name === name);
  if (receiver === undefined) return refused(UNKNOWN_ERROR_NAME_MESSAGE);
  const { errorClass, fields } = receiver;
  const checked = await fields['~standard'].validate(fieldsOf(input));
  const { issues } = checked;
  if (issues !== undefined) return { issues };
  const made: unknown = Reflect.construct(errorClass, [Reflect.get(checked, 'value')]);
  return made instanceof errorClass ? { value: made } : refused(UNBUILT_ERROR_MESSAGE);
}

export function failureSchema<const Cases extends readonly FailureCase[]>(
  ...cases: Cases
): FailureSchema<InstanceType<Cases[number][0]>>;
export function failureSchema(...cases: readonly FailureCase[]): FailureSchema<NamedError<string>> {
  const receivers = cases.map(receiverOf);
  return {
    '~standard': {
      version: 1,
      vendor: 'better-effect',
      validate: async (input) => received(receivers, input),
    },
  };
}
```

`packages/schema/src/internal.ts`:
```ts
export function parseError(issues: readonly StandardIssue[], input?: unknown): ParseError {
  const copied = toIssues(issues);
  const error = new ParseError({ issues: copied, message: formatIssues(copied) });
  if (input !== undefined) {
    Object.defineProperty(error, PARSE_INPUT_KEY, {
      value: input,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }
  return error;
}
```

</details>

### Hostile input (PC-053)

- The `error` argument of `markTraceId`: read by `hasOwn`, `isExtensible` and `defineProperty`, once each. A proxy whose trap throws makes the call throw: a caller bug, not handled. A non-object throws the `TypeError` of the platform.
- The `trace` argument: a value that is not a string throws `RangeError`. [NERRWIRE-06]
- The cases of `failureSchema`: each tuple, the `name` of each class prototype and the `~standard` check of each schema are read at construction, and a later change of the tuple has no effect. A value without `~standard.validate` throws the `TypeError` of `assertStandard`. A getter or a trap that throws there makes the call throw: a caller bug.
- The fields schema: `validate` is looked up once for each decode. Its result is read once: `issues`, then `value`. A getter that throws, or a promise that rejects, ends as a defect through `validatedBySchema` in `decode`.
- The class: `Reflect.construct` runs its constructor once. A constructor that throws ends as a defect. A constructor that returns another object gives the third fixed issue.
- The raw object: `name` is read once, and each other own property once, so a value that changes between two reads cannot matter. [FAILSCH-14] A getter or trap that throws ends as a defect. [FAILSCH-11] `null`, an array and a number give a `ParseError`. [FAILSCH-05]
- The `dev` object: `dev.stack` is read once for each settled failure, and only under the `development` condition. A getter that throws gives a defect there.
- The captured `stack` is read once in `toJSON`, and only when the record says so.

Input forms: none, the change reads no source code, document or command-line arguments.

Interruptions: an abort while an async fields schema runs. `validatedBySchema` holds `abandonOnAbort: true`, so the run ends `aborted` at once with the abort reason, and a later answer of the schema is dropped. [FAILSCH-13] Trace marking is synchronous and first-write wins [NERRWIRE-03]. Dev marking is synchronous and the last settle updates the record [DEVSTK-08, DEVSTK-09]. These writes have no retry or persistent state.

Near misses: a class whose name differs from the wire name [FAILSCH-03], a declared `traceId` or `stack` field [NERRWIRE-04, DEVSTK-06], another instance of a marked class [NERRWIRE-07]. With duplicate names the first matching case wins by `find`.

## 🔍 Lint

Keep rules and presets unchanged. Before a build, `node/no-unpublished-import` cannot resolve `#dev-stack`. Share the import resolver conditions in `eslint.config.ts` so it finds the source file.

The fixes that the planned code carries:
- An item-level `naming-convention` disable on each of the two `NamedError` overload signatures (DL-123, DL-368, settled before). `changed-lint` accepts both.
- In the specs: `panic` or `throwNow` for a throwing getter, `toBe` with the whole message, zod calls only in the airlock file, the class names `WireNotFound` and `WireForbidden`, and `JSON.parse` results held as `unknown`.

## 📚 Doc blocks and pages

- Document each public export in a touched source file. `changed-lint` accepts a block only when its `@see` names a page that is committed: `tools/scripts/changed-lint-pages.ts` reads `packages/*/docs/*.md` at each run.
- **The link form** is `https://better-effect.dev/api/<package>/<Name>` with the export name, for example `/api/schema/failureSchema`, never the file name of the page.
- **Which package (DL-608).** 37 of the 39 declarations of `packages/kernel/src/types.ts` are re-exported by core and link to `/api/core/<Name>`. `RunnableOp` and `ValueHandlers` are kernel-only and link to `/api/kernel/<Name>`.
- **The kernel pages.** RED regenerates and commits the complete output of `packages/kernel/docs` even when the folder is absent from the saved work. The filter keeps the six names that no other package documents: `INVALID_ABANDON_AFTER_MESSAGE`, `INVALID_ON_EXIT_MESSAGE`, `notImplemented`, `OpResult`, `RunnableOp` and `ValueHandlers` (`[DP-33]` of `tools/scripts/test/doc-pages-current.spec.ts`). **The order matters:** first the pages of core and schema, then the pages of the kernel, because the filter reads which names core documents.
- **The pages ship (DL-217).** The folder alone turns on the page check of `tools/scripts/pack-offline.ts`, so the same commit adds `"docs"` to `files` of `packages/kernel/package.json`.
- **Blocks that main has already** (`ParseError`, `formatIssues`, `op`, `settle`, or one that #2330 or #1524 adds first) stay as they are. No export gets a second block.
- **Recheck these missing blocks after #2025.** `packages/kernel/src/types.ts` (39, RED), and `packages/kernel/src/named-error.ts` (`NamedError` interface and function, `NamedErrorConstructor`, `TimeoutLimitError`, GREEN because only GREEN touches it).

<details><summary>The summary sentence of each block (the text that the measurement used)</summary>

`packages/kernel/src/types.ts`:
- Clock: The time source of a run: the current time, a sleep, and an optional monotonic reading.
- HookFields: The context fields that a `runHook` can change for the op it runs around.
- RunHook: A function that runs around every named op and ends with the outcome of `next`.
- RunOptions: The options of one run, which every op passes on to the ops that it uses.
- Op: A lazy async operation with a typed value, typed failures and typed deps.
- AnyOp: An op of any value, failure and deps type, for use as a type constraint.
- RunnableOp: An op of any value and failure type that needs no known deps, so any caller can start it.
- Work: The promise of a detached op that a run hands to `waitUntil`.
- ValueOf: The type of the value that an op ends with.
- ErrorOf: The type of the declared failures of an op.
- Deps: The type of the deps that an op needs.
- OpSpec: The type parameter of `op` that declares the failures and the deps of the op.
- SpecErrors: The failure type that an `OpSpec` declares.
- SpecDeps: The deps type that an `OpSpec` declares.
- SleepOptions: The options of a `sleep` call: the signal that ends the wait early.
- OpContext: The argument of an op body: its deps, its signal, and the functions to use other ops and to fail.
- RunArgs: The arguments of `run` after the op: the deps are optional when the op needs none.
- Intersect: The intersection of the members of a union type.
- ReturnedValue: The value type of what a callback returns: the value of an op, or the awaited value.
- ReturnedError: The failure type of what a callback returns: the failures of an op, or `never`.
- ReturnedDeps: The deps type of what a callback returns: the deps of an op, or no deps.
- NameOf: The literal `name` type of an error type.
- Handlers: The handlers of `recover`: one optional function for each error name.
- UnknownTags: A compile error for each handler key that is no error name of the op.
- ValueHandlers: The handlers of `recover` with a compile error on each handler that returns an op.
- HandlerReturn: The union of the values that the handlers of `recover` return.
- Recovered: The type of an op after `recover`, without the failures that the handlers take.
- SpawnOptions: The options of `spawn` in a scope: a key for the child and a signal that aborts it.
- Task: A child that a scope started: the promise of its result and a function that aborts it.
- Scope: The argument of a `scope` body: it starts children and aborts them.
- OpCollection: A list or a record of ops, the input of `all` and `allSettled`.
- MemberOf: The union of the ops in a list or a record.
- DepsOfAll: The deps that all ops of a list or a record need together.
- ValuesOf: The values of the ops of a list or a record, in the same shape.
- ResultsOf: The results of the ops of a list or a record, in the same shape.
- AllOptions: The options of `all` and `allSettled`: how many ops run at the same time.
- TimeoutOptions: The options of `timeout`: the op to run when the time limit passes.
- Resource: A value that is released when its `await using` block ends.
- ResourceOptions: The options of `resource`: how long the release may take.

`packages/kernel/src/named-error.ts`:
- NamedError (interface): An `Error` whose `name` is a literal type, with a JSON form of its name and declared fields.
- NamedErrorConstructor: The class that `NamedError` returns: its constructor takes the declared fields of the error.
- NamedError (first function overload; the second signature gets no block): Makes a base class for a typed error with a fixed `name` and declared fields.
- TimeoutLimitError: The failure of `timeout` when the op does not end within the limit.

A block stands above the `eslint-disable-next-line` comment of its declaration.

</details>

## 🚫 Out of scope

- `tracing()` marking failures (#945), reading `traceparent` per request (#426, #509), propagating W3C context (#278).
- The doc blocks of kernel files that this issue does not touch (#2330).
- A `no-dev-stack` lint rule (DL-391). The public `liveOps()` read API (#466).
- `migrate` keeping `_tag` on the wire.
- Bringing the two master `.d.ts` sources up to `main` in other places than the lines named here, and the copies of their declarations inside `docs/specs/api-spec-all.md`. `docs/specs/api-sources` is the master (DL-270).

## 🛠️ How (one PR closes this issue)

The prefixes `NERRWIRE`, `DEVSTK` and `FAILSCH` are free in `packages` and `tools` specs at the Base. RED verifies them with `pnpm --silent test-ids`.

**RED backbone.** Reuse the saved declarations and stubs in the file blocks below. Only the WIP branch was pushed. Take only the feature changes missing from main. Preserve #2025's type, members, omissions, exports, caller updates and pages. Regenerate outputs from current sources. Keep the tests and fixtures in the next RED commit. No caller needs a transition type. Both `dev` and the later `parseError` parameter are optional. No private helper becomes unused.

Keep `WireErrorClass`, `FailureCase = readonly [WireErrorClass, StandardSchema<unknown, unknown>]` and `FailureSchema<E> = StandardSchema<unknown, E>` as in `24c35146f9`. The kernel stub uses `notImplemented`. Schema takes `panic` from core because the kernel is a dev dependency there ([BK-07] in `tools/scripts/test/check-boundaries-kernel.spec.ts`). Neither the frozen bound stub nor the declared field is detected by the stub gates. Check both explicitly in GREEN.

**Entry check.** Before RED tests, verify the backbone and generated files on refreshed main. Require zero findings from `pnpm nx run tools:vocabulary` and `pnpm nx run tools:changed-lint`. Require `pnpm nx run-many -t typecheck,build,api-report -p kernel,core,schema,kit`, `pnpm nx run tools:doc-pages -- --check` and `pnpm pack:offline` to pass. Report any gap.

### packages/kernel/test/named-error-wire.spec.ts (new)
- Who: RED worker; red review checks.
- What: `[NERRWIRE-01] [regression] an unmarked error serialises to name and fields only`; `[NERRWIRE-02] a marked error adds traceId and round-trips through JSON`; `[NERRWIRE-03] a second mark keeps the first trace id`; `[NERRWIRE-04] a declared traceId field wins over the mark`; `[NERRWIRE-05] a declared traceId of undefined still wins and JSON drops it`; `[NERRWIRE-06] an invalid trace id throws RangeError and marks nothing` (empty, short, long, uppercase, non-hex, all zeros, a non-string from JS); `[NERRWIRE-07] marking one error does not mark another error of the same class`; `[NERRWIRE-08] a frozen, a sealed and a non-extensible error are left unmarked without a throw`; `[NERRWIRE-09] the mark never adds stack or cause`; `[NERRWIRE-10] the root entry exports the same markTraceId as trace-id.ts`; `[NERRWIRE-11] an own __proto__ field stays data on the wire, marked and unmarked`.
- Where: Nx project `kernel`. It imports only kernel sources: an import of core or kit would make a project cycle.
- When: RED. `[NERRWIRE-01]` passes at RED. `[NERRWIRE-02]` to `[NERRWIRE-09]` fail on the stub. `[NERRWIRE-10]` also calls the function once with a valid id, so it fails on the stub too. `[NERRWIRE-11]` fails on the plain assignment of today.
- Why: AC 1 to 6.
- How: rstest, no comments. `[NERRWIRE-11]` builds its fields with `JSON.parse` of a text that holds `"__proto__":{"polluted":true}`, and asserts the prototype of the wire object, the own key and the whole JSON text. One `@ts-expect-error` with a reason passes a non-string in `[NERRWIRE-06]`.

### packages/kernel/test/dev-stack.spec.ts (new)
- Who: RED worker; red review checks.
- What: under `--conditions=development`: `[DEVSTK-01] dev stack true: JSON has stack`; `[DEVSTK-02] [regression] no dev: no stack`; `[DEVSTK-03] [regression] dev stack false: no stack`; `[DEVSTK-05] a failure settled inside the run inherits dev from the outer run`; `[DEVSTK-06] [regression] a declared stack field wins`; `[DEVSTK-07] a failure that an airlock returns directly has stack`; `[DEVSTK-08] the same error run with true, then false, then no dev has stack only after the first run`; `[DEVSTK-09] an error frozen after the first run still follows each run, and one frozen before it never has stack`. Under the default condition: `[DEVSTK-04] [regression] default condition and dev stack true: no stack`, one row for each scenario of the probe.
- Where: Nx project `kernel`. It runs the probe in a child through `runNode`, with and without `--conditions=development`.
- When: RED. `[DEVSTK-01]`, `[DEVSTK-05]`, `[DEVSTK-07]`, `[DEVSTK-08]` and `[DEVSTK-09]` fail, the others pass.
- Why: AC 7.
- How: each case asserts an empty `stderr`, the exact output and status 0.

### packages/kernel/test/fixtures/dev-stack-probe.ts (new)
- Who: RED worker (a frozen path).
- What: takes a scenario name as its argument, runs it, and prints a JSON list of booleans: whether the JSON of each failure holds the captured stack. The scenarios: `own`, `none`, `declined`, `nested`, `declared`, `airlock`, `reused`, `frozenAfter`, `frozenBefore`.
- Where: imports `../../src/index.ts`.
- When: RED.
- Why: the import condition is fixed at process start, so the case needs a child process.
- How: one function per scenario. The collapsed section "The probes" holds the measured form of six of them.

### packages/core/test/dev-stack-timeout.spec.ts (new)
- Who: RED worker; red review checks.
- What: `[DEVSTK-10] a timeout failure has stack only in a development run with dev stack true`, and a default row `[DEVSTK-10] [regression] the default condition gives a timeout failure no stack`.
- Where: Nx project `core`: `timeout` is a core export, and the kernel cannot import core. It uses `runNode` of `packages/kernel/test/support/node-child.ts`.
- When: RED. The development row fails, the default row passes.
- Why: AC 7. A timeout returns its failure without the `fail` of an op.
- How: two rows, the same three assertions as in the kernel spec.

### packages/core/test/fixtures/dev-stack-timeout-probe.ts (new)
- Who: RED worker (a frozen path).
- What: runs `timeout(slow, 1)` once with `dev: { stack: true }` and once with no context, and prints the same list of booleans.
- Where: imports `../../src/index.ts`.
- When: RED.
- Why: as the kernel probe.
- How: eight lines, in "The probes".

### packages/kernel/test/support/node-child.ts
- Who: RED worker (a frozen path).
- What: `runNode` spawns `node` with `--conditions=@better-effect/source` before its arguments.
- Where: the `spawnSync` call of `runNode`. Retain the timeout option and default as delivered by #2025.
- When: RED.
- Why: the children load `src/*.ts` with plain `node`. Once `named-error.ts` imports `#dev-stack`, the default condition points at `dist/`, and without a build each child case fails.
- How: one line. No case changes its result.

### packages/core/test/index.spec.ts
- Who: RED worker (a frozen path).
- What: Keep #2025's `'RunOptions'` in the type list. Add `'markTraceId'` after `'mapError'`. `ENTRY_NAME_COUNT` goes from 51 to 52. The first title reads `exactly the 52 runtime names`.
- Where: Nx project `core`. It is the only export-list spec.
- When: RED; it passes with the stub export.
- Why: AC 10.
- How: three lines. The JSON helpers of #5916 stay as they are.

### packages/schema/test/airlocks/failure-fixtures.ts (new)
- Who: RED worker.
- What: exports `NotFoundFields`, `ForbiddenFields` and `TracedNotFoundFields`.
- Where: beside `packages/schema/test/airlocks/zod-fixtures.ts`, the same pattern.
- When: RED.
- Why: `suggest-extract` allows zod calls only in an airlock file (DL-264).
- How: `import { z } from 'zod/mini'`.

### packages/schema/test/failure-schema.spec.ts (new)
- Who: RED worker; red review checks.
- What: `[FAILSCH-01] a NotFound JSON decodes to a real NotFound instance`; `[FAILSCH-02] the second of two cases decodes to its own class`; `[FAILSCH-03] an unknown name ends with ParseError whose input is the raw object and shows the name nowhere`; `[FAILSCH-04] a known name with bad fields ends with ParseError and the field path`; `[FAILSCH-05] null, an array, a number or a missing name ends with ParseError`; `[FAILSCH-06] a name that is not a string ends with ParseError`; `[FAILSCH-07] a traceId in the raw object is readable on ParseError.input`; `[FAILSCH-08] decode of the JSON of a marked error does not drift`; `[FAILSCH-09] no case at all rejects every input with ParseError`; `[FAILSCH-10] ParseError.input and a rejected name are not in JSON.stringify of the ParseError, and input is undefined on an application-built one`; `[FAILSCH-11] a getter that throws on the raw object ends as a defect, not a throw`; `[FAILSCH-12] an own __proto__ key reaches the class as data`; `[FAILSCH-13] an abort during async field validation ends the run aborted`; `[FAILSCH-14] a getter that changes its answer is read once`.
- Where: Nx project `schema`.
- When: RED; every case fails on the stub.
- Why: AC 8 and 9.
- How: each case builds its decoder inside the case or in a function that it calls, never in a module constant: the stub throws when it is called, and a module constant would stop the whole file. `assertOk` and `assertFailure` come from `packages/kernel/test/support/outcomes.ts`, `defectOf`, `reasonOf`, `flushAll` and `throwNow` from `packages/kernel/test/support/ops.ts`, `abortController` from `packages/kernel/test/support/abort-controller.ts`, and `validator` from `packages/schema/test/support/validators.ts`. `[FAILSCH-03]` and `[FAILSCH-10]` use the name `secret-7f3a` with a line break after it, and assert that `secret-7f3a` is not in the issues, `message`, `String(error)` and the JSON. The key order of the JSON is `name`, `message`, `issues`. `[FAILSCH-12]` uses a validator that gives back what it got. No `as`.

### packages/kernel/src/types.ts
- Who: RED worker.
- What: Retain `readonly dev?: { readonly stack?: boolean };` from the saved backbone.
- Where: After `runHook` on #2025's `RunOptions`.
- When: RED after #2025.
- Why: AC 7, 11 and 13.
- How: Keep `detachGrace` in the interface and the `HookFields` exclusion. Keep one block per public declaration, adding only missing blocks from the list above. Link to `https://better-effect.dev/api/core/RunOptions`. Add no compatibility alias.

### packages/kernel/src/internal/trace-id-key.ts (new)
- Who: GREEN worker.
- What: `export const TRACE_ID_KEY: unique symbol = Symbol.for('@better-effect/kernel/trace-id');`
- Where: a file of its own. With the key in `trace-id.ts`, that file and `named-error.ts` would be a type-only import cycle (#2220).
- When: GREEN.
- Why: AC 2.
- How: one line.

### packages/kernel/src/trace-id.ts (new)
- Who: RED retains the saved stub, GREEN replaces it.
- What: RED: `export const markTraceId: (error: NamedError<string>, trace: string) => void = notImplemented;` with a doc block (`@see https://better-effect.dev/api/core/markTraceId`). GREEN: the measured function.
- Where: imports `notImplemented` from `./not-implemented.ts` at RED. `named-error.ts` is not touched at RED, so there is no cycle.
- When: RED, then GREEN.
- Why: AC 2 to 6.
- How: as in "Runtime & behaviour".

### packages/kernel/src/index.ts
- Who: RED worker.
- What: `export { markTraceId } from './trace-id.ts';`.
- Where: before the line `export { op } from './op.ts';`.
- When: RED.
- Why: AC 2 [NERRWIRE-10].
- How: one line (DL-288).

### packages/core/src/index.ts
- Who: RED worker.
- What: `markTraceId` joins the re-export line of `panic`.
- Where: the line `export { panic } from '@better-effect/kernel';`.
- When: RED.
- Why: users import from core.
- How: one name.

### packages/kernel/package.json
- Who: RED retains the packed folder, GREEN adds the import entry.
- What: RED: `"docs"` in `files`, between `"dist"` and `"README.md"`. GREEN: `imports["#dev-stack"]` and the same entry under `publishConfig.imports` without the source key.
- Where: `files` at RED; before `exports`, and in `publishConfig`, at GREEN.
- When: RED, in the commit that adds `packages/kernel/docs`; then GREEN. The path is in the `red-files` block.
- Why: AC 11 (DL-217) and AC 7 (DL-183).
- How: the measured JSON.

### packages/kernel/tsconfig.dts.json
- Who: GREEN worker.
- What: remove the line `"customConditions": []`, so the file inherits `@better-effect/source` of `tsconfig.base.json`.
- Where: `compilerOptions`.
- When: GREEN, with the import entry.
- Why: AC 13. With the empty list the declaration build resolves `#dev-stack` to `dist/internal/dev-stack-off.js`, which has no declaration yet, and stops with TS7016.
- How: one line. The empty list exists so that a package reads the declarations of its workspace dependencies. The kernel has none. The other packages keep it.

### tools/rstest.config.ts
- Who: GREEN worker.
- What: `conditionNames: ['@better-effect/source', 'import', 'default'],` as the first key of `resolve`.
- Where: the object `resolve`, before `alias`.
- When: GREEN, with the import entry.
- Why: AC 13. This config finds the kernel by an alias to its source, so the specs of `tools` load `named-error.ts` and stopped with `Cannot find module '#dev-stack'`.
- How: one line, the same value as in the configs of the packages.

### eslint.config.ts
- Who: GREEN worker.
- What: a constant `MODULE_CONDITIONS` with the five conditions of the import resolver, used by that resolver and by a new `resolverConfig: { conditionNames: MODULE_CONDITIONS }` in `settings.node`.
- Where: after `MODULE_EXTENSIONS`, in `IMPORT_SETTINGS`, and in the `node` setting beside `convertPath`.
- When: GREEN, with the import entry.
- Why: AC 13. See "Lint".
- How: no rule gets an option, a scope or an exception.

### packages/kernel/src/internal/dev-stack.ts (new)
- Who: GREEN worker.
- What: `markDevStack(error, ctx)` and `includesStack(error)`.
- Where: the `development` branch of `#dev-stack`.
- When: GREEN.
- Why: AC 7.
- How: the measured code. No module state.

### packages/kernel/src/internal/dev-stack-off.ts (new)
- Who: GREEN worker.
- What: the two typed constants.
- Where: the default branch of `#dev-stack`.
- When: GREEN.
- Why: AC 7. Typed constants need no unused parameters.
- How: the measured code.

### packages/kernel/src/outcome.ts
- Who: GREEN worker.
- What: `import { markDevStack } from '#dev-stack';` and `markDevStack(result.error, ctx);`.
- Where: in `settle`, between the `ok` branch and `const record = sink.find(result.error);`.
- When: GREEN.
- Why: AC 7. It is the path that every typed failure of a run takes.
- How: two lines and no comment: `[KC-08]` of `packages/kernel/test/comment-sites.spec.ts` allows no comment site in this file. `asResult` does not change.

### packages/kernel/src/named-error.ts
- Who: GREEN worker.
- What: the imports of `TRACE_ID_KEY` and `#dev-stack`, the function `setWireField`, the new body of `NamedBase.toJSON`, four doc blocks, and the two `naming-convention` disables on the overload signatures.
- Where: `NamedBase.toJSON`, and the public declarations.
- When: GREEN, after the stub import of `trace-id.ts` is gone.
- Why: AC 1 to 7 and 13.
- How: the measured code, and the sentences of "Doc blocks and pages".

### packages/schema/src/failure-schema.ts (new)
- Who: RED retains the saved types and stub, GREEN replaces the stub.
- What: `WireErrorClass`, `FailureCase`, `FailureSchema` and `failureSchema`, each with a doc block whose `@see` is `/api/schema/<Name>`. The stub:
  ```ts
  export const failureSchema: <const Cases extends readonly FailureCase[]>(
    ...cases: Cases
  ) => FailureSchema<InstanceType<Cases[number][0]>> = Object.freeze(
    panic.bind(undefined, 'not implemented'),
  );
  ```
- Where: `panic` comes from `@better-effect/core` at RED. GREEN removes the import.
- When: RED, then GREEN.
- Why: AC 8 and 9.
- How: as in "The stub form of the schema package" and "Runtime & behaviour".

### packages/schema/src/index.ts
- Who: RED worker.
- What: exports `failureSchema` and its three types.
- Where: after the line `export { encodeJSON } from './encode-json.ts';`.
- When: RED.
- Why: AC 8.
- How: two export lines.

### packages/schema/src/parse-error.ts
- Who: RED retains the saved field, GREEN replaces it.
- What: RED: `declare readonly input: unknown;` in the body of `ParseError`. GREEN: the getter `get input(): unknown` that returns `Reflect.get(this, PARSE_INPUT_KEY)`, and the exported constant `PARSE_INPUT_KEY` (`packages/schema/src/index.ts` does not export it). The doc blocks stay as they are.
- Where: the class `ParseError`.
- When: RED, then GREEN.
- Why: AC 9.
- How: a `declare` field makes no own key and reads as `undefined`. A member gets no doc block (DL-217).

### packages/schema/src/messages.ts
- Who: GREEN worker.
- What: `NO_ERROR_NAME_MESSAGE`, `UNKNOWN_ERROR_NAME_MESSAGE` and `UNBUILT_ERROR_MESSAGE` with the three fixed texts of "Public API & types".
- Where: at the end of the file. The entry does not export them.
- When: GREEN.
- Why: AC 9 (DL-132, PC-006).
- How: three constants.

### packages/schema/src/internal.ts
- Who: GREEN worker.
- What: `parseError(issues, input?)` defines the non-enumerable property when `input` is not `undefined`.
- Where: the function `parseError`.
- When: GREEN.
- Why: AC 9.
- How: the measured code.

### packages/schema/src/decode.ts
- Who: GREEN worker.
- What: `parseError(result.issues, input)`.
- Where: the body of the op `decode`, after `validatedBySchema`.
- When: GREEN.
- Why: AC 9.
- How: one argument.

### docs/specs/api-sources/core.d.ts
- Who: GREEN worker.
- What: `readonly dev?: { readonly stack?: boolean };` on `RunOptions` after the fields of #5492; the declaration of `markTraceId` after the function `NamedError`; and the wire comment of `NamedError.toJSON` with the text of the behaviour row.
- Where: `export interface RunOptions`, `toJSON` of the interface `NamedError`, and the function `NamedError`.
- When: GREEN.
- Why: AC 12.
- How: this folder is the master (DL-270).

### docs/specs/api-sources/schema.d.ts
- Who: GREEN worker.
- What: `NamedError` joins the import from core, `ParseError` gets `readonly input: unknown`, and `WireErrorClass`, `FailureCase`, `FailureSchema` and `failureSchema` follow `decode`.
- Where: the places named.
- When: GREEN.
- Why: AC 12.
- How: declarations only.

### docs/specs/api-spec-all.md
- Who: GREEN worker.
- What: S-core-20 gets: `traceId` when the error is marked and no field has that name; the captured stack and cause stay out, a declared field with one of these names is in; the captured `stack` is in only in a `development` run with `dev: { stack: true }`. S-schema-31 gets: `failureSchema` checks the fields with the schema of the class and rebuilds the class, and an unknown name gives a `ParseError` with `input`.
- Where: the two entries that start with `**S-core-20**` and `**S-schema-31**`.
- When: GREEN.
- Why: AC 12.
- How: one line each. The "Tested by" lines stay.

### docs/specs/behaviour-ledger-all.jsonl
- Who: GREEN worker.
- What: the row whose own id is `B-Data-coreother02-05` gets the same wire form as S-core-20, and the receiver `failureSchema`. The id and the other fields stay.
- Where: that row only.
- When: GREEN.
- Why: AC 12.
- How: one line.

### docs/specs/behaviour-spec-all.md
- Who: GREEN worker.
- What: the same text in the entry of `B-Data-coreother02-05`. The two "was:" history lines of the id stay.
- Where: that entry only.
- When: GREEN.
- Why: AC 12.
- How: one line.

### packages/schema/README.md
- Who: GREEN worker.
- What: the "Entry points" row gets `failureSchema`, with one short paragraph that points at its page.
- Where: "Entry points".
- When: GREEN.
- Why: AC 11.
- How: no code sample: the page carries the checked one.

### packages/kernel/README.md
- Who: GREEN worker.
- What: one paragraph on the wire shape, the `traceId` mark, and `dev: { stack: true }` working only under the `development` condition, with the rule that the run that settles last decides.
- Where: "Entry points". The raw-sites table stays: no new raw site.
- When: GREEN.
- Why: AC 7.
- How: prose.

### .changeset/wire-form-trace-id.md (new)
- Who: RED worker.
- What: Complete the saved changeset by adding `'@better-effect/kit': minor` alongside kernel, core and schema.
- Where: `.changeset/`.
- When: RED.
- Why: the API reports change (DL-173).
- How: no migration note (DL-180).

#### Generated files, no hand edits
- Who: RED commits them with the backbone. GREEN regenerates what its doc blocks and the getter change.
- What and how, in this order:
  - `pnpm run gen:kit-reexports`: `packages/kit/src/core.ts` and `packages/kit/src/schema.ts`.
  - `pnpm run gen:lint-config`: `.oxlintrc.json`, which holds the public names (gate `[RC-09]`).
  - `pnpm nx run-many -t api-report-write -p kernel,core,schema,kit` updates all four reports, including `packages/kit/etc/kit.api.md`.
  - `pnpm nx run tools:doc-pages -- --package core --package schema`: new pages for `markTraceId`, `failureSchema`, `FailureCase`, `WireErrorClass` and `FailureSchema`, and new summaries on the core pages of the 37 names. In GREEN also the pages of `NamedError`, `NamedErrorConstructor` and `TimeoutLimitError`.
  - After it, `pnpm nx run tools:doc-pages -- --package kernel` must produce all six pages in `packages/kernel/docs`. Verify `packages/kernel/docs/runnable-op.md` and `packages/kernel/docs/value-handlers.md` are tracked before lint.
- Where: the paths that `.gitattributes` marks as generated. When: RED and GREEN. Why: AC 11 and 13.

#### The `## Examples` text of four pages
- Who: GREEN worker. When: GREEN. Why: AC 11.
- What: the page of `markTraceId` (marks a `NotFound`, compares the JSON), of `RunOptions` (a run with `dev: { stack: true }`; the sample runs under the default condition, so it asserts that the JSON has no `stack`, and the text names the `development` condition), of `failureSchema` (a round trip through `JSON.stringify` and `JSON.parse`, then an unknown name that shows `error.input`), and of `formatIssues` (a nested issue with `includeInput: true`).
- Where: the first two in `packages/core/docs`, the other two in `packages/schema/docs`.
- How: the schema samples write their fields schemas by hand as `StandardSchema` objects: a page resolves no zod (TS2307). Check with `pnpm nx run tools:doc-samples`: `0 problems`.

**Size.** Recalculate after #2025 against the 1000-line aim. The earlier estimate was about 200 doc lines, 260 GREEN lines and 350 test lines outside the count.

## 🧩 Readers of the changed files

- Keep #2025's `RunOptions` in `packages/kernel/src/outcome.ts`, `packages/kernel/src/index.ts`, `packages/core/src/index.ts` and `packages/kit/src/core.ts`. Check the `detachGrace` omissions in `packages/kernel/src/types.ts` and `packages/kernel/src/run-main.ts`. Both derived types must still carry `dev`.
- At refresh check #2025's duration spelling in `docs/specs/api-sources/core.d.ts` and `docs/specs/api-spec-all.md` for the retry and release defaults. Keep the helper's existing timeout semantics in `packages/kernel/test/support/node-child.ts`. Its test-only `timeoutMs` at this Base is outside the public surface scanned by `tools/scripts/vocabulary-surface.ts`. Follow #2025's final spelling wherever the all-file selectors apply.

- `packages/core/test/run-hook-edges.spec.ts` inherits the source condition through `NODE_OPTIONS` in `packages/core/project.json`. Use the Nx test target. `packages/core/test/types.spec.ts` reads the text of `packages/kernel/src/types.ts`. The doc sentences preserve its `AnyOp` check.
- `packages/kernel/src/named-error.ts`: `packages/kernel/src/not-implemented.ts`, each `NamedError` subclass, `packages/kernel/test/named-error.spec.ts`, `packages/kernel/test/named-error-overload.spec.ts`, `packages/core/test/named-error-reexport.spec.ts` and `packages/core/test/timeout-error.spec.ts`. They stay green: `toJSON` adds keys only for a mark, and the key order does not change.
- `packages/kernel/src/outcome.ts`: `packages/core/test/outcome.spec.ts`, `packages/core/test/outcome-kinds.spec.ts`, `packages/core/test/outcome-as-result.spec.ts`, the `packages/core/test/timeout*.spec.ts` files and other core specs import it by path. They stay green: the default module does nothing. `packages/tools/repo-checks/test/telemetry-recipe.spec.ts` names the file as the one that exports `settle`: it stays so. `packages/kernel/test/comment-sites.spec.ts` and `packages/kernel/test/raw-sites.spec.ts` count sites in it: no new site.
- `packages/schema/src/parse-error.ts`: `packages/schema/test/parse-error.spec.ts` and `packages/schema/test/decode.spec.ts` stay green: a prototype getter is not in the JSON.
- `packages/kernel/package.json`: `tools/scripts/test/kernel-publish.spec.ts`, and `[PK-161]`, `[PK-162]` and `[PK-164]` of `tools/scripts/test/pack-offline.spec.ts`, which hold the rule that a package with pages ships them.
- `packages/kernel/docs`: `tools/scripts/test/doc-pages-current.spec.ts`. `[DP-15]` checks the pages of every package that has the folder, so the kernel pages must stay current from now on.
- `tools/rstest.config.ts` and `eslint.config.ts`: each spec of the project `tools`, `tools/lint-fixtures/test/hosts/imports.spec.ts`, `tools/lint-fixtures/test/hosts/regressions.spec.ts`, `tools/lint-fixtures/test/node-rules-config.spec.ts`, `packages/tools/repo-checks/test/lint-config/repo-borrowed-rows.spec.ts`, `packages/tools/repo-checks/test/tools-test-groups.spec.ts` and `packages/tools/repo-checks/test/dogfood-config-pins.spec.ts`. The named ones passed with the edits.
- `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` `[RC-09]` compares `.oxlintrc.json` with the generator. It stays green: RED regenerates the file.

## Measurements

The director used scratch patches. For both lint probes use the diff from this Base to `24c35146f9` for `packages/kernel/src/types.ts`, `packages/kernel/src/trace-id.ts`, `packages/kernel/src/index.ts`, `packages/core/src/index.ts`, `packages/schema/src/failure-schema.ts`, `packages/schema/src/index.ts` and `packages/schema/src/parse-error.ts`. Add the two overload comments in Lint. For the second, add the saved kit sources and four new core/schema pages, both resolver changes and two kernel pages using the export title, summary above, API declaration and `## Examples` with `No examples yet.` Only generated pages may ship.

| What | Commit | Result |
|---|---|---|
| `pnpm nx run tools:changed-lint --output-style=static` on seven saved source files at `24c35146f9` plus both `NamedError` naming fixes | `1630340f` | Exit 1. Eight files, seven unresolved page links. |
| Same target with the saved kit exports, new core and schema pages, the two resolver edits and temporary kernel pages for `RunnableOp` and `ValueHandlers` | `1630340f` | Exit 0. Ten files, zero findings. This verifies lint with the links present. Generated output and post-rename code remain unverified. |
| `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false test/lint-config/repo-borrowed-rows.spec.ts` in `packages/tools/repo-checks` with both resolver edits | `1630340f` | 36 passed, zero failed, including the new raw Git environment row. |
| GREEN code, new specs in a short form | `8958ca9e` | named-error-wire 10 of 10, dev-stack 12 of 12, dev-stack-timeout 2 of 2, failure-schema 10 of 11 |
| GREEN code, existing specs | `8958ca9e` | core index 41 of 41, decode 16 of 16, named-error 35 of 35, run-main-exit-codes 12 of 12, raw-sites 68 of 68 |
| GREEN code without the three config edits | `8958ca9e` | `changed-lint`: 2 findings, both `node/no-unpublished-import` on `#dev-stack`. `schema:build`: TS7016. `kernel-publish.spec.ts` did not load |
| The kernel part with the three config edits, `changed-lint` | `227b7f4c` | 0 findings |
| The kernel part with the three config edits, specs | `8958ca9e` | kernel-publish 4, check-boundaries-kernel 13, hosts/imports 8, hosts/regressions 8, node-rules-config 4, tools-test-groups 13, dogfood-config-pins 13: all passed |
| The built kernel (the dist probe below) | `8958ca9e` | 4 of 4. `dist` keeps the import `#dev-stack`. By default it loads the off module and the JSON has no stack. Under `development` it loads the other module and the JSON has the stack |
| RED stubs of kernel and core, `changed-lint` and build | `227b7f4c` | 0 findings, both packages built |
| RED stubs of the schema package, `changed-lint` and `schema:build` | `60da31dd` | 0 findings, build passed |
| The schema stub is called | `227b7f4c` | it throws `not implemented` when it is called, not when it loads |
| The `declare` field | `8958ca9e` | no own key, `undefined`, not in the JSON; parse-error 16 of 16, decode 16 of 16 |
| Doc blocks of `types.ts` and `named-error.ts`, with stand-ins for two kernel pages | `733a826b` | `changed-lint`: 0 findings. Not repeated: the declarations have no block yet and the sentences did not change |

The one failed case of failure-schema was `[FAILSCH-03]`: its test expected the key order `name`, `issues`, `message`. The real order is `name`, `message`, `issues`. The name was not shown and `input` was the raw object. The corrected case was not run again.

**Still to verify** — API reports, generated pages, samples, size, dist scan, test IDs, offline pack, GREEN core/schema builds and standalone cases FAILSCH-02/04/07–10/14, DEVSTK-02/03/06 and NERRWIRE-07/09.

<details><summary>The probes</summary>

`packages/kernel/test/fixtures/dev-stack-probe.ts` (the measured version used `RunContext` in place of `RunOptions`), as measured with `own` `[true]`, `airlock` `[true]`, `nested` `[true]`, `reused` `[true,false,false]`, `frozenAfter` `[true,false,false]`, `frozenBefore` `[false]` under `development`, and only `false` under the default condition:
```ts
import { argv, stdout } from 'node:process';
import { airlock, NamedError, op, run, settle } from '../../src/index.ts';
import type { Op, RunOptions } from '../../src/index.ts';

class ProbeFault extends NamedError('ProbeFault')<{ readonly id: string }> {}

const failing = (error: ProbeFault): Op<never, ProbeFault> =>
  op<{ errors: ProbeFault }>('probe')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(error);
  });

async function wireOf(target: Op<unknown, unknown>, ctx?: RunOptions): Promise<string> {
  const outcome = await run(target, {}, ctx);
  return outcome.kind === 'failure' ? JSON.stringify(outcome.error) : outcome.kind;
}

const on = (): RunOptions => ({ dev: { stack: true } });
const off = (): RunOptions => ({ dev: { stack: false } });

async function reused(freeze: boolean): Promise<readonly string[]> {
  const error = new ProbeFault({ id: 'u1' });
  const first = await wireOf(failing(error), on());
  if (freeze) Object.freeze(error);
  return [first, await wireOf(failing(error), off()), await wireOf(failing(error))];
}

async function nested(): Promise<readonly string[]> {
  const outer = op('outer')(async (ctx) => {
    const inner = await ctx.use(settle(failing(new ProbeFault({ id: 'u1' }))));
    return inner.kind === 'failure' ? JSON.stringify(inner.error) : inner.kind;
  });
  const outcome = await run(outer, {}, on());
  return [outcome.kind === 'ok' ? outcome.value : outcome.kind];
}

const classified = (): Op<never, ProbeFault> =>
  airlock({ classify: () => new ProbeFault({ id: 'u1' }), retryOnError: false })(async () =>
    Promise.reject(new Error('down')),
  );

const SCENARIOS: Readonly<Record<string, () => Promise<readonly string[]>>> = {
  own: async () => [await wireOf(failing(new ProbeFault({ id: 'u1' })), on())],
  airlock: async () => [await wireOf(classified(), on())],
  nested,
  reused: async () => reused(false),
  frozenAfter: async () => reused(true),
  frozenBefore: async () => [
    await wireOf(failing(Object.freeze(new ProbeFault({ id: 'u1' }))), on()),
  ],
};

const wires = (await SCENARIOS[argv[2] ?? '']?.()) ?? [];
stdout.write(JSON.stringify(wires.map((wire) => wire.includes('"stack":"'))));
```

`packages/core/test/fixtures/dev-stack-timeout-probe.ts`, as measured with `[true,false]` under `development` and `[false,false]` under the default condition:
```ts
import { stdout } from 'node:process';
import { op, run, timeout } from '../../src/index.ts';

const slow = op('slow')(async (ctx) => ctx.sleep(60000));
const on = await run(timeout(slow, 1), {}, { dev: { stack: true } });
const off = await run(timeout(slow, 1));
const wires = [on, off].map((outcome) => JSON.stringify(outcome));
stdout.write(JSON.stringify(wires.map((wire) => wire.includes('"stack":"'))));
```

The dist probe, a throwaway spec that the PR does not add. It ran `pnpm exec rslib build` in `packages/kernel`, then `node --input-type=module --eval` there, with and without `--conditions=development`:
```js
console.log(import.meta.resolve('#dev-stack').split('/kernel/').at(-1));

import { NamedError, op, run } from './dist/index.js';
const Fault = class extends NamedError('Fault') {};
const failing = op('probe')(async (ctx) => ctx.fail(new Fault()));
const outcome = await run(failing, {}, { dev: { stack: true } });
console.log(JSON.stringify(outcome.error).includes('"stack"'));
```

</details>

Unconverted files at `1630340f` — `tools:changed-lint` with a blank line on each of 15 existing paths checked 12 files and exited 1. Both findings are `@typescript-eslint/naming-convention` on the two `NamedError` signatures in `packages/kernel/src/named-error.ts`. Its GREEN block covers both. Docs and generated outputs were outside that count.

## Verification

- [ ] The entry check, on refreshed main with the updated backbone and again before GREEN hand-off.
- [ ] `pnpm --silent test-ids` on the RED diff.
- [ ] `pnpm nx run-many -t lint,typecheck,test,build -p kernel,core,schema,kit,tools`, `pnpm nx run-many -t size,dist-scan,api-report -p kernel,core,schema`, `pnpm nx run tools:changed-lint`, `pnpm nx run tools:doc-samples`, and the specs of `kit-reexports`, `doc-pages-current`, `pack-offline` and `repo-scopes`.
- [ ] `pnpm pack:offline` passes, and the packed kernel holds the six pages of `packages/kernel/docs`.
- [ ] The dist probe on the final build. An esbuild bundle of the core entry holds the off module only.
- [ ] No stub of the schema package is left: `packages/schema/src/failure-schema.ts` holds no `not implemented`, and `packages/schema/src/parse-error.ts` holds no `declare` field.
- [ ] `STUBS=error pnpm check` passes.

## 📐 Standards and patterns

- PC-049 (stable JSON: [NERRWIRE-02], [NERRWIRE-11], [FAILSCH-08]), PC-006 (least data), PC-118 (told apart by `name`), PC-045 (real `Error` instances), PC-111 (no `process.env`), PC-055 (nothing on by default), PC-106 (one decode path), PC-053 (see "Hostile input").
- CC-01: bad wire data is a typed failure. DL-132: no input in a message. DL-226: no side tables. DL-217 and DL-608: one block and one page per name, and the package ships its pages. DL-513: `Id` is a word.
- ST-21: one issue, one PR. ST-22: Conventional Commits. ST-46: clean room, nothing copied from upstream. EA-01: the decisions named here come first. PC-121: meaningful names.

## 🔍 Code review

- The riskiest part: the default `#dev-stack` resolution. The built `dist` must load the off module only, or a server stack reaches a client.
- `ParseError.input` and a rejected name must stay out of JSON, message and logs.
- The two stubs of the schema package, which no gate sees.
- Kernel, core and kit import no OpenTelemetry package.

## ⚠️ Caveats

- `a3bac03dfd` and `24c35146f9` on `origin/wip/261` already hold the backbone, kernel manifest, partial changeset, kit exports, API reports and core/schema pages. No remote `issue-261` or PR exists. The saved lint/type/build gate passed. The repository gate still found the two absent kernel pages. The separate vocabulary gate rejected `RunContext` and `detachGraceMs`. Repeat the prior `red-files` list including `packages/kernel/package.json` when the plan is ready. Never restore the old names or overwrite newer generated files.
- A fields schema can retain, strip or reject `traceId`. Rejection produces a `ParseError` with the parsed input. The separate SQL overrides are tracked by #5976.
- The wire shape is a public contract. It has no users yet (DL-180).
- `ParseError.input` keeps the raw object alive as long as the error lives.
- The dev server of a bundler can set the `development` condition. The stack still needs `dev: { stack: true }`.
- A fields schema of the application can put input into its own message. That text passes through unchanged.
- Main did parts of this plan: the doc block of `op` (#5496), and the kernel page filter (#5936).
- Soft order: #466 adds an `imports` entry to another package and needs the same three config edits there. #2330 and #1524 add doc blocks to files of this plan: the later PR keeps the blocks that main has. #4073 moves the page generator, so its command can change.
- Undo: revert the PR.

## 🔗 Dependencies

**Depends on:** #2025 for `RunContext` → `RunOptions` (Q59) and `detachGraceMs` → `detachGrace` (DL-168, still milliseconds). DL-346 keeps the renames together. [#823](https://github.com/better-effect/effect/issues/823#issuecomment-8077228050) and [#738](https://github.com/better-effect/effect/issues/738#issuecomment-7460178023) defer to that PR · **Blocks:** #945 · **Spec and decisions:** DL-389, DL-390, DL-391, DL-513, DL-608, DL-226, DL-217, DL-183, DL-132, DL-115, D-24, DV-45, CC-01.

## 📝 Links

Epic #239 and #1747 · decisions #2414, #2416, #2417, #3180 · related #945, #944, #2413, #466, #278, #2330.
