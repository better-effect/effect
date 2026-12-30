import type { MessageTable } from './catalogue-constants.ts';

export const MESSAGE_CONTRACTS_B: MessageTable = {
  'no-manual-cause': {
    manualCause: [
      'This code reads the cause of `{{result}}` by hand, so a new failed `Result` kind can be missed',
      'call `causeOf({{result}})` from `@better-effect/core`',
    ],
  },
  'no-foreign-fail': {
    foreignFail: [
      "this `fail(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so it ends the run as a defect",
      "use this op's own `fail` and declare the error in this op's spec",
    ],
    foreignUse: [
      "this `use(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so a failure of its sub-op ends the run as a defect",
      "use this op's own `use` and declare the errors and deps of the sub-op in this op's spec",
    ],
  },
  'no-result-in-factory': {
    resultInFactory: [
      'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself',
      'Use `fail` of the factory context to raise the failure instead of returning a `Result`',
    ],
    opInFactory: [
      'A `wire` factory returns an op, which would be stored as the dependency and never run',
      'Run it with `await use(op)` of the factory context and return its value',
    ],
  },
  'no-magic-option-values': {
    magicOptionValue: [
      'The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place',
      'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
    ],
    magicTimeout: [
      'The deadline of `timeout` is an inline number, so nobody can find or tune it in one place',
      'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
    ],
  },
  'airlock-at-edges': {
    airlockOutsideEdge: [
      '`airlock(...)` or `airlockSync(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
      'move the call into a file under `{{borders}}`, export the function that holds the call from there and import it where it is used',
    ],
    borderConfigUnreadable: [
      '`airlock(...)` or `airlockSync(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
      'make `{{config}}` valid JSON; comments are allowed in it',
    ],
  },
  'no-runtime-sniffing': {
    runtimeSniffing: [
      '`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do',
      "check for the feature itself, as in `typeof Uint8Array.fromBase64 === 'function'`",
    ],
  },
  'no-retry-if': {
    retryIfTakesError: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error',
      'Rename the key to `retryOnError`',
    ],
    retryIfDoesNotFitRetryOnError: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`',
      'Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a `boolean`',
    ],
    retryOnErrorAlreadySet: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set',
      'Move this check into `retryOnError` and remove `retryIf`',
    ],
  },
  'no-shared-op-state': {
    sharedOpState: [
      'An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data',
      'keep the state in a `const` inside the op body',
    ],
  },
  'no-signal-swallow': {
    abortSwallowed: [
      'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened',
      'Rethrow the abort in the handler with `if (signal.aborted) throw error;`',
    ],
    rethrowAbort: [
      'Rethrow the abort before the catch block handles the error',
      'Add `if (signal.aborted) throw error;` as the first statement of the catch block',
    ],
  },
  'no-suspicious-duration': {
    suspiciousDuration: [
      'A number under 50 is passed as milliseconds, which is almost always seconds',
      'Write the value in ms, for example `30_000`',
    ],
    toMilliseconds: [
      'The number reads as seconds',
      'Replace it with the value in milliseconds, for example `30_000`',
    ],
    markMilliseconds: [
      'The number is meant in milliseconds',
      'Add the unit comment `/* ms */` right after the number',
    ],
  },
  'no-tag-on-data': {
    tagOnData: [
      'A `_tag` union is used for plain data, and errors here are told apart by `name`, not `_tag`',
      'use a `kind` field for data unions',
    ],
  },
  'no-throw-in-op': {
    throwInOp: [
      'A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it',
      'Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`',
    ],
    returnFail: [
      'The failure is thrown, not returned',
      'Return the failure with `return fail(...)`',
    ],
    returnFailAndDeclare: [
      'The failure is thrown, not returned, and its class is not among the errors the op declares',
      'Return it with `return fail(new X(...))` and add the class to the `errors` of the op spec',
    ],
    callUnreachable: [
      'A thrown `Error` marks a branch that cannot happen',
      'Call `return unreachable(...)` to end it as a defect on purpose',
    ],
    panicInOp: [
      'A `panic` of a failure that the op declares ends the run as a defect, so `recover` and `retryOnError` never see it',
      'Return it with `return ctx.fail(new X(...))`',
    ],
  },
  'no-throwing-parse': {
    throwingParse: [
      '`v.parse` throws, so bad input becomes a defect',
      'Use `await use(decode(schema)(input))` to get a typed `ParseError`',
    ],
    useDecode: [
      'A typed `ParseError` replaces the thrown library error',
      'Use `await use(decode(schema)(input))`',
    ],
  },
  'no-top-level-await': {
    topLevelAwait: [
      '`await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later',
      'move the `await` into a function that the caller awaits',
    ],
  },
  'no-unannotated-factory': {
    unannotatedFactory: [
      'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain',
      'Add `satisfies Factories<AppDeps>` to the map',
    ],
    addSatisfies: [
      'The map has no type that anchors inference of its factories',
      'Add `satisfies Factories<AppDeps>` after the map',
    ],
  },
  'no-unbounded-capacity': {
    unboundedCapacity: [
      '`Infinity` capacity on a channel, topic or semaphore hides a memory risk',
      'Replace `Infinity` with a number',
    ],
  },
  'no-unbounded-repeat': {
    unboundedRepeat: [
      '`repeat` has no `times` and no `until`, so only the signal can end it',
      'Add `times` to the repeat options',
    ],
  },
  'no-underscore-tag': {
    underscoreTag: [
      'A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field',
      "declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`",
    ],
    useName: ['This reads `_tag`', 'read `name` instead'],
  },
  'no-unfiltered-retry': {
    unfilteredRetry: [
      '`retry` without `retryOnError` retries permanent failures such as `NotFound`',
      'Add `retryOnError` with the names of the transient errors',
    ],
  },
  'no-unlisted-secret': {
    unlistedSecret: [
      'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it',
      'add the path to `config(..., { secrets })`',
    ],
    addSecretPath: [
      'The path `{{path}}` is missing from the `secrets` option',
      'add it to `secrets`',
    ],
  },
  'no-unmapped-failure': {
    widenedFailures: [
      '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check',
      'remove the `as any` cast and add the missing tag entry to `failures`',
    ],
  },
  'no-untyped-failure': {
    untypedFailure: [
      "The op '{{name}}' declares its failures as `{{declared}}`, so callers cannot handle each failure by name",
      'Replace `{{declared}}` with a union of failure classes in the op spec, written as `errors: NotFound | Timeout`. Guide: https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure',
    ],
  },
  'no-use-in-stream-callback': {
    useInStreamCallback: [
      '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
      'return the op instead of calling `use`',
    ],
  },
  'no-wire-deps': {
    wireDepsRun: [
      'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
      'Replace `run(app.deps)` with `run(app)`',
    ],
    wireDepsUse: [
      'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
      'Replace `use(app.deps)` with `use(app)`',
    ],
    wireDepsRead: [
      'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
      'Replace `app.deps` with `app`',
    ],
  },
  'race-semantics': {
    raceSemantics: [
      '`race` here means the first to settle; in code that came from Effect it meant the first to succeed',
      'Use `any` for the first success; keep `race` only where the first to settle is meant',
    ],
  },
  'no-race-with-sleep': {
    raceWithSleep: [
      '`{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`',
      "Replace `{{race}}` with `{{replacement}}`. Add `TimeoutLimitError` to the op's `errors`",
    ],
    raceWithUnnamedDelay: [
      '`{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`',
      "Replace `{{race}}` with `{{replacement}}`, with the same delay in place of `…`. Add `TimeoutLimitError` to the op's `errors`",
    ],
  },
  'bound-hard-deadlines': {
    missingAbandonAfter: [
      'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
      'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
    ],
    addAbandonAfter: [
      'Bound the wait of this scope',
      'Add `abandonAfter` with the suggested milliseconds to the scope options',
    ],
  },
  'no-raw-library-call': {
    rawLibraryCall: [
      'Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed',
      "Wrap it in the library's airlock so errors are typed and the signal is passed: create `airlocks/<lib>.ts` from the recipe in the agent guide",
    ],
  },
  'suggest-extract': {
    repeatedPolicy: [
      'The wrapper combination `{{combination}}` appears {{count}} times',
      'move it into a named policy in `policies.ts` and use that policy',
    ],
    repeatedRawCall: [
      'The library call `{{callee}}` appears {{count}} times outside an airlock',
      'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted',
    ],
  },
  'no-duplicate-error-name': {
    duplicateTag: [
      'Two failure classes carry the same `name` string, so they merge in `recover` and on the wire',
      'rename one class; the `name` equals the class name',
    ],
  },
  'unwrap-at-edges': {
    unwrapInOp: [
      '`unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost',
      'write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test',
    ],
    unwrapInAirlock: [
      '`unwrap(...)` is called inside the callback of `{{door}}`; it throws the failure, and `{{door}}` takes each throw as an error of the wrapped call, so the typed failure is lost',
      'check `result.kind` outside the callback of `{{door}}`, where the failure keeps its type, and keep only the third-party call inside it',
    ],
    unwrapOutsideEdge: [
      '`unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border',
      'move the call into a file under `{{borders}}` and export that function from there',
    ],
    borderConfigUnreadable: [
      '`unwrap(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
      'make `{{config}}` valid JSON; comments are allowed in it',
    ],
    useUse: ['This `unwrap` wraps `await run(...)` inside an op', 'write `await use(sub)` instead'],
  },
  'no-unused-deps': {
    unusedDep: [
      'The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use',
      'remove the dep from the `deps` of the spec',
    ],
  },
  'no-name-class-mismatch': {
    tagMismatch: [
      'The class name and the string given to `NamedError` differ, so logs and `name` disagree',
      'make the string given to `NamedError` equal to the class name',
    ],
    extendsError: [
      'A failure class extends an error class directly',
      'Use `NamedError(name)` as the base class instead of the error class',
    ],
    notTagged: [
      'This class still extends an Effect tagged error',
      'Rewrite it to `NamedError(name)`',
    ],
    renameTag: [
      'The string given to `NamedError` differs from the class name',
      'Replace the string given to `NamedError` with the class name',
    ],
    extendTagged: [
      'The class does not extend `NamedError`',
      "Use `NamedError('<ClassName>')<{}>` as the base class",
    ],
  },
  'no-unsafe-transient': {
    retryAll: [
      '`retryOnError` accepts every failure, so it also retries failures whose class declares `transient = false`',
      'remove `retryOnError` to retry only the failures `isTransient` accepts',
    ],
    retryNotTransient: [
      '`retryOnError` can retry `{{name}}`, which declares `transient = false`, so a retry could repeat a side effect that is not safe to run twice',
      'name only classes that declare `transient = true`',
    ],
    retryDeadlock: [
      '`retryOnError` retries the deadlock or serialization failure `{{name}}` on an airlock that wraps one SQL statement, so a retry could repeat one statement of a lost transaction',
      'move the retry of `{{name}}` to the airlock that wraps the whole transaction',
    ],
  },
  'transient-flag': {
    transientUndeclared: [
      '`{{name}}` can be returned by an airlock `classify` and does not declare `transient`, so nobody has decided whether the call may be repeated',
      'Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`',
    ],
    transientDeadlock: [
      'The deadlock or serialization failure `{{name}}` has `transient = true`, so each airlock that classifies into it retries it by default, and an airlock that wraps one SQL statement would repeat one statement of a lost transaction',
      "Declare `readonly transient = false` in `{{name}}`, and name it in the `retryOnError` of the airlock that wraps the whole transaction, as in `retryOnError: ['{{name}}']`",
    ],
  },
  'no-mixed-breakers': {
    mixedBreakers: [
      'This package imports the breaker of `{{found}}` and also the breaker of `{{other}}` at {{where}}, so two breakers can trip on the same calls with different rules',
      'remove the import of `{{found}}` and wrap these calls with the breaker of `{{other}}`, so the package keeps one breaker',
    ],
  },
  'no-mixed-rate-limiters': {
    mixedRateLimiters: [
      'This package imports the rate limiter of `{{found}}` and also the rate limiter of `{{other}}` at {{where}}, so the same calls can be limited twice with different rules',
      'remove the import of `{{found}}` and limit these calls with the rate limiter of `{{other}}`, so the package keeps one rate limiter',
    ],
  },
  'no-hand-rolled-cache': {
    handRolledCache: [
      '`{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368)',
      'move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op',
    ],
  },
  'fallible-returns-result': {
    fallibleNotResult: [
      'The exported function `{{fn}}` can fail ({{reason}}), but its return type is not a `Result` or an op, so a caller cannot see the failure in the signature',
      'declare `Result<T, E>` as the return type of `{{fn}}`, return `ok(...)` for a value and `err(...)` for a failure, and keep `panic` for a defect',
    ],
    airlockNotResult: [
      'The function `{{fn}}` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw',
      'declare `Result<T, E>` as the return type of `{{fn}}`',
    ],
    airlockWrapper: [
      'The function `{{fn}}` only passes its parameters on to `{{callee}}`, so it adds a name and no behaviour',
      'call `{{callee}}` directly and delete `{{fn}}`',
    ],
  },
  'no-io-outside-op': {
    ioOutsideOp: [
      'The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`',
      "make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)",
    ],
  },
  'no-generic-airlock': {
    genericAirlock: [
      'The exported function `{{fn}}` runs its parameter `{{callback}}` through an airlock, so the library call stays in the caller and the border checks nothing',
      'wrap the library call itself in the airlock; use `settleSync` / `settle` in a caller that must run any callback',
    ],
  },
  'no-unwrap-as-throw': {
    unwrapAsThrow: [
      '`unwrap` is called on a failed `Result` built in place, which is a throw that `no-raw-throw` cannot see',
      'call `panic(<error>)` with the value itself',
    ],
    callPanic: [
      '`unwrap` wraps a failure that is not an `Error` in `UnwrapError`, and `panic` throws it as it is',
      'replace the call with `panic(<value>)`',
    ],
  },
  'no-ok-flag-union': {
    okFlagUnion: [
      'The type `{{name}}` is a local result type on an `ok` flag, so a failure, a defect and an abort all read as `ok: false`, and plain data is told apart by `kind`, not `ok`',
      'use `Result` from `@better-effect/core`',
    ],
  },
  'no-unchecked-path': {
    uncheckedPath: [
      '`{{call}}` gets its path from `{{source}}`, which a user supplies, so `..` and a link can reach a file outside the intended folder',
      'Call `resolveWithin(root, input)` from `airlocks/fs.ts` on the value and pass the path it returns to `{{call}}`. Guide: https://github.com/better-effect/effect/blob/main/docs/migration/file-system-airlocks.md#resolvewithin',
    ],
  },
};
