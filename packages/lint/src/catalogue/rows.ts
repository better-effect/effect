import type { CatalogueRow } from './row-types.ts';
import { plan } from './rows/factory.ts';
import { COMPOSITION_ROWS } from './rows/migrate/composition.ts';
import { RUNNING_ROWS } from './rows/migrate/running.ts';
import { SCHEMA_ROWS } from './rows/migrate/schema.ts';
import { SOURCE_FORM_ROWS } from './rows/migrate/source-forms.ts';
import { NAMING_ROWS } from './rows/naming.ts';
import { STRICT_TYPE_CHECKED_ROWS } from './rows/strict-type-checked/table.ts';

const CODE_AS_STRING_BAN = Object.freeze({
  goal: 'Borrowed: no string is run as code (QG-02)',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  letter: 'RS',
  kind: 'borrowed',
  status: 'built',
  docRow: 'lint-and-tooling-plan §4.2',
} as const);

const OUTCOME_LOSS_BAN = Object.freeze({
  goal: 'Borrowed: no outcome is lost to a statement in finally or an async executor (G1)',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  letter: 'RS',
  kind: 'borrowed',
  status: 'built',
  docRow: 'lint-and-tooling-plan §4.2',
} as const);

const DROPPED_VALUE_BAN = Object.freeze({
  goal: 'Borrowed: no value or cause is dropped in a promise executor or a rethrow (G1)',
  needs: 'syntax',
  fix: 'none',
  letter: 'S',
  kind: 'borrowed',
  status: 'built',
  docRow: 'kernel-types and lint-strictness review of 5 Dec 2026 (epic #1747)',
} as const);

const ENFORCE_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'explicit-return-type',
      requires: [{ flag: 'isolatedDeclarations', value: false }],
      goal: 'Exported functions declare their return type, so op types stay visible',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      letter: 'S',
      status: 'built',
      docRow: 'REPLAN-tooling §3.3',
      messages: {
        missingReturnType: [
          'An exported function has no declared return type',
          'Write the return type after the parameter list of this exported function, as in `function f(): T`',
        ],
        addReturnType: [
          'The return type is inferred only',
          'Add the inferred return type after the parameter list, as in `function f(): T`',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-floating-op',
      goal: 'A dropped result loses its failure (G1)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'R',
      status: 'built',
      messages: {
        floatingCall: [
          'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost',
          'Put `await` in front of it',
        ],
        floatingOp: [
          'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost',
          'Put `await` in front of it; in a callback that returns `void`, run each op with `await use(<op>)` in a `for...of` loop',
        ],
        returnedOp: [
          'This op is returned, not run, so the outer op ends ok with an op that nobody runs',
          'Write `return await use(<op>)`; an op body that hands out an op on purpose disables this rule with a reason',
        ],
        floatingChain: [
          'A promise chain on the result of `use` is dropped, and its `.then`, `.catch` or `.finally` handler can swallow a defect',
          'Await `use(<op>)` on its own and use its value after that; read a typed failure with `settle`, and let a defect reach the caller',
        ],
        awaitUse: ['This op is built but never run', 'Wrap it as `await use(<expr>)`'],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'forward-signal',
      goal: 'Cancellable calls receive the run signal (G3)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'R',
      renamedFrom: 'no-dropped-signal',
      status: 'built',
      messages: {
        missingSignal: [
          'This call can be cancelled but the run signal is not passed, so cancelling will not stop it',
          'Add `{ signal }` to the call options (options go last)',
        ],
        addSignal: [
          'The run signal is not passed',
          'Pass `signal` in the call options, as in `{ signal }`',
        ],
        unlinkedControllerSignal: [
          '`{{controller}}.signal` is not linked to the run signal, so cancelling the op does not stop this work',
          'Replace `{{controller}}.signal` with `AbortSignal.any([{{run}}, {{controller}}.signal])`',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-nonexhaustive-switch',
      renamedFrom: 'no-nonexhaustive-tag-switch',
      docRow: 'lint-and-tooling-plan §3.1 #3',
      goal: 'New failures never fall through a tag switch (G1)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      messages: {
        nonExhaustiveSwitch: [
          "A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently",
          'add `default: return x satisfies never;`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-duplicate-error-name',
      renamedFrom: 'unique-tag',
      docRow: 'lint-and-tooling-plan §3.1 #4',
      goal: 'Failure tags identify one class and never reuse a platform error name (G1, DL-144)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      engine: 'L1+L3',
      letter: 'R',
      messages: {
        duplicateTag: [
          'Two failure classes carry the same `name` string, so they merge in `recover` and on the wire',
          'rename one class; the `name` equals the class name',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-foreign-fail',
      goal: "Only an op's own fail ends that op as a failure (DL-333)",
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      docRow: 'D1 DL-333',
      status: 'built',
      messages: {
        foreignFail: [
          "this `fail(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so it ends the run as a defect",
          "use this op's own `fail` and declare the error in this op's spec",
        ],
        foreignUse: [
          "this `use(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so a failure of its sub-op ends the run as a defect",
          "use this op's own `use` and declare the errors and deps of the sub-op in this op's spec",
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-fail-without-return',
      goal: 'A failure ends the op body (G1)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      status: 'built',
      messages: {
        failNotReturned: [
          '`fail(...)` is not returned, so the code below it still runs and the op may end ok',
          'Write `return fail(...)`',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-throw-in-op',
      goal: 'A throw in an op body is returned with fail, or ended with unreachable; a panic of a declared failure is returned with fail (G1, DL-122)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      renamedFrom: 'no-throw-failure',
      status: 'built',
      docRow: 'lint-and-tooling-plan §3.1 #6',
      messages: {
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
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-nested-run',
      goal: 'Sub-ops are called with use, not run (G2)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      status: 'built',
      messages: {
        nestedRun: [
          '`run(...)` inside an op starts a fresh call that loses the signal, clock and deps',
          'Call the sub-op with `await use(sub)`',
        ],
        useSub: [
          'The deps and options of this `run` call are inherited by `use`',
          'Call the sub-op with `use(sub)`',
        ],
        useSubAddBinding: [
          'The op context does not destructure `use` yet',
          'Call the sub-op with `use(sub)` and add `use` to the destructured context parameter',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-instanceof-failure',
      docRow: 'lint-and-tooling-plan §3.1 #8',
      goal: 'Failures are compared by tag (G1)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'R',
      messages: {
        instanceofFailure: [
          '`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy',
          "compare `e.name === 'Name'`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-name-class-mismatch',
      docRow: 'lint-and-tooling-plan §3.1 #9',
      goal: 'A failure class and its tag agree (G1, QG-02)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      renamedFrom: 'no-tag-class-mismatch',
      status: 'built',
      messages: {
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
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-tag-on-data',
      docRow: 'lint-and-tooling-plan §3.1 #10',
      goal: 'data unions use kind; failures use name',
      severity: 'warn',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'S',
      messages: {
        tagOnData: [
          'A `_tag` union is used for plain data, and errors here are told apart by `name`, not `_tag`',
          'use a `kind` field for data unions',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-ignored-outcome',
      goal: 'Settled outcomes are branched on kind (G6)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        ignoredOutcome: [
          'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost',
          'check `kind` of the result before you use the value',
        ],
        assertOk: [
          'A test drops the result of `run` or `settle`',
          'wrap the awaited call in `assertOk(...)`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-signal-swallow',
      goal: 'Aborts are not swallowed (G3)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      renamedFrom: 'no-swallowed-abort',
      messages: {
        abortSwallowed: [
          'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened',
          'Rethrow the abort in the handler with `if (signal.aborted) throw error;`',
        ],
        rethrowAbort: [
          'Rethrow the abort before the catch block handles the error',
          'Add `if (signal.aborted) throw error;` as the first statement of the catch block',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-promise-all-in-op',
      goal: 'Concurrency inside ops uses typed combinators (G5)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      renamedFrom: 'no-promise-all-of-ops',
      messages: {
        promiseCombinator: [
          '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures',
          'Use `await use(all([...]))`',
        ],
        useCombinator: [
          'Run the ops through the core combinator instead of the `Promise` one',
          'Replace the call with `use(<combinator>([...]))` of the matching core combinator',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-ambient-clock',
      goal: 'Time and randomness come from the op context, and IDs from the `ids` dep (G2)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        ambientClock: [
          '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests',
          'Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context',
        ],
        ambientUUID: [
          '`crypto.randomUUID` inside an op makes an ID that tests cannot predict',
          'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomUUID()`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
        ],
        ambientRandomBytes: [
          '`crypto.getRandomValues` inside an op makes random bytes that tests cannot predict',
          'Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomBytes(length)` for a new `Uint8Array`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`',
        ],
        useNow: [
          'The op context has a clock that tests can control',
          'Use `now()` from the op context',
        ],
        useRandom: [
          'The op context has a random source that tests can seed',
          'Use `random()` from the op context',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-undisposed-handle',
      goal: 'Resources, leases and permits are released (G4)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      renamedFrom: 'require-using',
      status: 'built',
      messages: {
        requireUsing: [
          'A resource, lease or permit is bound with `const`, so it is never released',
          'Use `await using x = ...` for a resource and a lease, and `using x = ...` for a permit',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-suspicious-duration',
      goal: 'Durations are written in milliseconds (QG-14)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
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
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-escaping-lease-value',
      goal: 'Lease values stay inside the lease block (G4)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        escapingLeaseValue: [
          '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
          'Keep every use of `lease.value` inside the lease block',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unannotated-factory',
      goal: 'Wire factories are typed so the chain infers (G2)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        unannotatedFactory: [
          'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain',
          'Add `satisfies Factories<AppDeps>` to the map',
        ],
        addSatisfies: [
          'The map has no type that anchors inference of its factories',
          'Add `satisfies Factories<AppDeps>` after the map',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-result-in-factory',
      goal: 'Factories return the dependency itself (G2)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        resultInFactory: [
          'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself',
          'Use `fail` of the factory context to raise the failure instead of returning a `Result`',
        ],
        opInFactory: [
          'A `wire` factory returns an op, which would be stored as the dependency and never run',
          'Run it with `await use(op)` of the factory context and return its value',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-handle-in-op-body',
      goal: 'Handles are created once, not per run (G7)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        handleInOpBody: [
          '`memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache',
          'Create it once in a `wire` factory',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-retry-if',
      docRow: 'lint-and-tooling-plan §3.1 #21',
      goal: 'Failures are retried through `retryOnError`, values through `retryIf` (QG-12, type-aware)',
      severity: 'error',
      needs: 'types',
      fix: 'fix',
      engine: 'L2',
      letter: 'R',
      messages: {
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
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unfiltered-retry',
      docRow: 'lint-and-tooling-plan §3.1 #22',
      goal: 'Retries skip permanent failures (G1)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        unfilteredRetry: [
          '`retry` without `retryOnError` retries permanent failures such as `NotFound`',
          'Add `retryOnError` with the names of the transient errors',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unbounded-repeat',
      goal: 'Repeats are bounded (G3)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        unboundedRepeat: [
          '`repeat` has no `times` and no `until`, so only the signal can end it',
          'Add `times` to the repeat options',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unbounded-capacity',
      goal: 'Capacities are finite (G5)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      messages: {
        unboundedCapacity: [
          '`Infinity` capacity on a channel, topic or semaphore hides a memory risk',
          'Replace `Infinity` with a number',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-use-in-stream-callback',
      goal: 'Stream callbacks return ops (G3)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      messages: {
        useInStreamCallback: [
          '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
          'return the op instead of calling `use`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-throwing-parse',
      goal: 'Bad input is a typed failure (G1)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        throwingParse: [
          '`v.parse` throws, so bad input becomes a defect',
          'Use `await use(decode(schema)(input))` to get a typed `ParseError`',
        ],
        useDecode: [
          'A typed `ParseError` replaces the thrown library error',
          'Use `await use(decode(schema)(input))`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-leaked-secret',
      goal: 'Secrets are revealed only at the boundary',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        leakedSecret: [
          '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret',
          'call `reveal` only at the last step, at the boundary that needs the raw value',
        ],
        revealOutsideBoundary: [
          '`reveal(...)` is called in a file that is not listed in `allowRevealIn`',
          'move the `reveal(...)` call into a file listed in `allowRevealIn`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unlisted-secret',
      goal: 'Secret paths are listed in the config schema',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'S',
      messages: {
        unlistedSecret: [
          'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it',
          'add the path to `config(..., { secrets })`',
        ],
        addSecretPath: [
          'The path `{{path}}` is missing from the `secrets` option',
          'add it to `secrets`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-dynamic-span-name',
      goal: 'Span names have low cardinality (QG-02)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      messages: {
        dynamicSpanName: [
          'A span name is built at run time, so cardinality explodes in the tracing backend',
          'use a literal name and put ids in `attributes`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unmapped-failure',
      goal: 'Every failure tag has a mapping entry (G1)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'R',
      messages: {
        widenedFailures: [
          '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check',
          'remove the `as any` cast and add the missing tag entry to `failures`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-untyped-failure',
      docRow: 'D1 DL-452',
      goal: 'An op declares its failures as classes, not unknown or any (DL-452)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'S',
      messages: {
        untypedFailure: [
          "The op '{{name}}' declares its failures as `{{declared}}`, so callers cannot handle each failure by name",
          // oxlint-disable-next-line @better-effect/no-repo-paths -- the docs site does not publish this page yet, so the public link points at the file on GitHub
          'Replace `{{declared}}` with a union of failure classes in the op spec, written as `errors: NotFound | Timeout`. Guide: https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-undeclared-use',
      goal: 'A use() of an op with an undeclared failure or dep names what to declare (G1, DL-309)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'R',
      messages: {
        undeclaredError: [
          'use: error not declared: {{name}}',
          "declare it in the `errors` of the op's spec",
        ],
        undeclaredDep: [
          'use: dep not declared: {{name}}',
          "declare it in the `deps` of the op's spec",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-leaky-failure-body',
      goal: 'HTTP failure bodies expose public fields only',
      severity: 'warn',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'S',
      messages: {
        leakyFailureBody: [
          'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`',
          'write a mapper that picks only the public fields of `{{tag}}`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-ambient-deps',
      goal: 'Ops declare every dependency they read (G2)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2 #32',
      messages: {
        ambientDep: [
          'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency',
          "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-orphan-promise',
      goal: 'Started promises have an owner (G3)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'R',
      messages: {
        orphanPromise: [
          'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)',
          'Put `await` in front of it',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'bound-hard-deadlines',
      renamedFrom: 'require-abandon-after',
      goal: 'Hard-deadline edges cannot hang (G3)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        missingAbandonAfter: [
          'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
          'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
        ],
        addAbandonAfter: [
          'Bound the wait of this scope',
          'Add `abandonAfter` with the suggested milliseconds to the scope options',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-manual-release',
      goal: 'Scopes release handles (G4)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        manualRelease: [
          '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
          'Declare it with `await using` and let the scope release it',
        ],
        removeManualRelease: [
          'The block that declares the binding already releases it',
          'Delete the manual `release()` call',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-floating-spawn',
      goal: 'Spawned children have an owner (G5)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        escapingScope: [
          '`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it',
          'Spawn only inside the `scope` callback and keep `s` local',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-detached-work',
      goal: 'Work runs inside a structured scope (G5)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        detachedWork: [
          'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
          'Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'check-signal-in-loops',
      renamedFrom: 'loop-checks-signal',
      goal: 'Long loops can be cancelled (G5)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        loopIgnoresSignal: [
          'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
          'Add `signal.throwIfAborted()` in the loop body',
        ],
        throwIfAborted: [
          'Check the run signal at the start of each pass',
          'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-generic-error',
      docRow: 'lint-and-tooling-plan §3.2 #39',
      goal: 'A created error carries a name to recover by (G1, DL-122)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        genericError: [
          'A bare `new Error(...)` in app code has no name to recover by and no typed fields',
          "Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt",
        ],
        platformErrorSubclass: [
          '`class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively',
          "Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-comments',
      docRow: 'D1 DL-216 and DL-217',
      goal: 'Our own code carries no comments except workaround links, tool directives with a reason and DL-217 doc blocks on public exports (DL-216, DL-217)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'flag',
      messages: {
        comment: [
          'This comment is not a workaround link or a tool directive, and our code carries no other comments',
          'Delete the comment and put what it says into a name, as in `const retryDelay = 100`',
        ],
        workaroundTarget: [
          'This workaround comment is not exactly "workaround: <https URL or #issue>"',
          'Write `// workaround: #<issue>` and nothing else on the line',
        ],
        directiveReason: [
          'This tool directive gives no reason',
          'Add `-- <why the directive applies here>` after it',
        ],
        docNotPublic: [
          'This doc comment is not on an exported declaration of the public entry',
          'Delete the `/** */` block; internal code, members and bodies carry no doc comments (DL-217)',
        ],
        docShape: [
          'This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}',
          'Write one summary sentence and `@see <https link to the doc page>`; move examples and other prose to the doc page',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-wildcard-module-syntax',
      docRow: 'D1 DL-264',
      goal: 'Imports and re-exports name what they take, with no wildcard form (DL-264)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        wildcardImport: [
          "`{{kind}} ... from '{{source}}'` takes a whole module under one name, so a reader cannot see which names this file uses",
          "Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`",
        ],
        wildcardReExport: [
          "`{{kind}} from '{{source}}'` re-exports a whole module, so a reader cannot see which names this file exports",
          "Replace the wildcard with the names you mean, as in `export { name } from '{{source}}'`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'see-link-resolves',
      docRow: 'D1 DL-217',
      goal: 'A @see link of a public export points to a doc page that exists (DL-217)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      messages: {
        seeLinkMalformed: [
          'This @see link is not a page URL of the docs site: {{link}}',
          'Write `@see {{origin}}/api/<package>/<export>` with https, that origin, no query, no fragment and no trailing slash',
        ],
        seeLinkDead: [
          'This @see link points to a doc page that does not exist: {{link}}',
          'Create the page with `pnpm nx run tools:doc-pages -- --package <folder>`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-catch-all-in-op',
      docRow: 'lint-and-tooling-plan §3.2 #40',
      goal: 'Defects stay defects (G6)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        catchAllToFailure: [
          'A bare `catch` turns every error, including defects, into a typed failure',
          'use `recover` and list the error names you handle; let defects pass through',
        ],
        narrowByName: [
          'This catch handles every error',
          'add a check on `name` and rethrow the rest',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-shared-op-state',
      goal: 'Ops are re-runnable (G7)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        sharedOpState: [
          'An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data',
          'keep the state in a `const` inside the op body',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'name-your-ops',
      docRow: 'lint-and-tooling-plan §3.2 #42',
      goal: 'Ops have names in traces (QG-02)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        unnamedOp: [
          'An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is',
          "name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span",
        ],
        nameFromBinding: [
          'The constant that holds the op already has a good name',
          'use `{{name}}` as the name of the op',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-generator-ops',
      goal: 'Op bodies are plain async functions (QG-11)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      status: 'built',
      messages: {
        generatorOp: [
          'An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions',
          'Rewrite it as `async` with `await use(...)`',
        ],
        effectGen: [
          'An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions',
          'Run `better-effect upgrade`; the `migrate-gen` rule converts the generator',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-pipe-chains',
      goal: 'Ops are built with named steps (QG-11)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      status: 'built',
      messages: {
        pipeChain: [
          'A `pipe(...)` or `flow(...)` chain is used to build an op',
          'Write the steps as named `const`s and plain `await` calls',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'max-wrapper-depth',
      goal: 'Wrappers nest at most two deep (QG-11)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        wrapperTooDeep: [
          'Wrappers are nested {{depth}} deep, more than the limit of {{max}}',
          'name the inner step as a `const`, then wrap that `const`',
        ],
        extractInner: [
          'The inner wrappers can be a constant of their own',
          'move them into `const {{name}}` and wrap that constant',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'suggest-extract',
      docRow: 'lint-and-tooling-plan §3.2 #46',
      goal: 'Repeated policies are named (QG-11)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      engine: 'L1+L3',
      letter: 'S',
      messages: {
        repeatedPolicy: [
          'The wrapper combination `{{combination}}` appears {{count}} times',
          'move it into a named policy in `policies.ts` and use that policy',
        ],
        repeatedRawCall: [
          'The library call `{{callee}}` appears {{count}} times outside an airlock',
          'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-platform-duplicate',
      goal: 'Platform functions are used where they exist (QG-11, QG-14)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'R',
      messages: {
        platformDuplicate: [
          '`{{name}}` from `{{module}}` duplicates a function the platform already has',
          'use `{{platform}}`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unsafe-transient',
      renamedFrom: 'airlock-transient-safe',
      docRow: 'lint-and-tooling-plan §3.2 #48',
      goal: 'Retries stay on failures that are safe to repeat (G7)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      status: 'built',
      messages: {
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
    }),
  ),
  Object.freeze(
    plan({
      id: 'transient-flag',
      docRow: 'D1 DL-169',
      goal: 'Every failure an airlock can return decides whether a repeat is safe (DL-169)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      status: 'built',
      messages: {
        transientUndeclared: [
          '`{{name}}` can be returned by an airlock `classify` and does not declare `transient`, so nobody has decided whether the call may be repeated',
          'Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`',
        ],
        transientDeadlock: [
          'The deadlock or serialization failure `{{name}}` has `transient = true`, so each airlock that classifies into it retries it by default, and an airlock that wraps one SQL statement would repeat one statement of a lost transaction',
          "Declare `readonly transient = false` in `{{name}}`, and name it in the `retryOnError` of the airlock that wraps the whole transaction, as in `retryOnError: ['{{name}}']`",
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-raw-library-call',
      renamedFrom: 'no-raw-throwing-call',
      docRow: 'lint-and-tooling-plan §3.2e #64',
      goal: 'Library promises inside ops go through an airlock (G1, G2, DL-122)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      status: 'built',
      messages: {
        rawLibraryCall: [
          'Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed',
          "Wrap it in the library's airlock so errors are typed and the signal is passed: create `airlocks/<lib>.ts` from the recipe in the agent guide",
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-effect-import',
      goal: 'Migration is done when no Effect import remains (QG-03)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'M',
      status: 'built',
      messages: {
        effectImport: [
          'This file still imports Effect (`effect`, `@effect/*`)',
          'Run `better-effect upgrade`',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'explicit-scope-exit',
      goal: 'Scope exits are explicit after migration (DV-05)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      docRow: 'REPLAN-tooling §3.3 (A4)',
      status: 'built',
      messages: {
        missingOnExit: [
          'A `scope(...)` call does not state how it ends its children, so that is a silent default',
          "Pass `scope(fn, { onExit: 'abort' })`, which aborts the children still running, then waits for them",
        ],
        addOnExitAbort: [
          'This scope aborts the children still running when its body returns, then waits for them',
          "State `scope(fn, { onExit: 'abort' })`",
        ],
        addOnExitJoin: [
          'This scope waits for the children still running when its body returns',
          "State `scope(fn, { onExit: 'join' })`",
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-instant-network-retry',
      goal: 'Retries wait before the next attempt (DL-33)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      docRow: 'REPLAN-tooling §3.3 (A4)',
      status: 'built',
      messages: {
        instantNetworkRetry: [
          'A retry of a network call has no delay, so a failing service is hit again at once',
          'Add `delay: <milliseconds>` to the retry options',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-duration-string',
      goal: 'Durations are numbers of milliseconds (CK-05, MR-04)',
      severity: 'error',
      needs: 'syntax',
      letter: 'R',
      docRow: 'REPLAN-tooling §3.3 (CK-05)',
      fix: 'fix',
      status: 'built',
      messages: {
        durationString: [
          'A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds',
          'Write the number of milliseconds, for example `5_000`',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-effect-data-shape',
      goal: 'Plain data replaces Effect data shapes (CK-05, MR-04)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      docRow: 'REPLAN-tooling §3.3 (CK-05)',
      status: 'built',
      messages: {
        effectDataShape: [
          "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
          'Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success and failure, and `{ kind }` for your own variants',
        ],
      },
    }),
  ),
  Object.freeze(
    plan({
      id: 'core-mcwa-only',
      goal: 'Core uses only the WinterTC Minimum Common Web API (C-03, DL-36)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'lint-and-tooling-plan §3.2a #54',
      messages: {
        nonMcwaGlobal: [
          '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it',
          'replace `{{name}}` with the listed web API',
        ],
        nonMcwaImport: [
          '`{{source}}` is a Node module, which core must not import',
          'replace `{{source}}` with a web API',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-top-level-await',
      goal: 'Published packages have no top-level await (C-06, DL-37)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'lint-and-tooling-plan §3.2a #55',
      messages: {
        topLevelAwait: [
          '`await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later',
          'move the `await` into a function that the caller awaits',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-runtime-sniffing',
      goal: 'Our library source detects platform features by presence, never by runtime name or version (PC-011)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'G8-platform-conventions PC-011',
      messages: {
        runtimeSniffing: [
          '`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do',
          "check for the feature itself, as in `typeof Uint8Array.fromBase64 === 'function'`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-magic-option-values',
      goal: 'Tunable numbers passed to our functions are named constants (CC-15, DL-122)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'lint-and-tooling-plan §3.2 #65',
      messages: {
        magicOptionValue: [
          'The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place',
          'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
        ],
        magicTimeout: [
          'The deadline of `timeout` is an inline number, so nobody can find or tune it in one place',
          'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'kernel-boundary',
      goal: 'Raw catch, promise callbacks, hand-made promises, the cancellation graph and host schedulers are used only in `@better-effect/kernel` (DL-191)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'D1 DL-191',
      messages: {
        rawCatch: [
          'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
          'read the outcome with `settle`',
        ],
        rawCatchSync: [
          'a `catch` clause around a synchronous call is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
          'move the call into a file under `airlocks/`, wrap it there in `airlockSync(call, toFailure)`, and rethrow through `panic()`, never with `throw`. Guide: https://better-effect.dev/api/core/airlockSync',
        ],
        promiseCatch: [
          '`.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)',
          'remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option',
        ],
        cancellationController: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'call `cancellation()` from `@better-effect/kernel/internal` and pass its `signal` to the work',
        ],
        cancellationGraph: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'use `ctx.signal` from the op context',
        ],
        cancellationTimeout: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'use `timeout` from `@better-effect/core` to bound the work',
        ],
        hostScheduler: [
          '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
          'use `ctx.sleep` so that the clock can be replaced in tests',
        ],
        hostYield: [
          '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
          'use `yieldNow` from `@better-effect/core`',
        ],
        promiseConstructor: [
          '`{{name}}` makes a raw promise, which only `@better-effect/kernel` may do (DL-191)',
          'take `promise`, `resolve` and `reject` from `Promise.withResolvers()`',
        ],
        promiseThen: [
          '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
          'move the callback into an `async` function that awaits the promise, and call that function in place of the chain',
        ],
        promiseFinally: [
          '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
          'move the callback into the `finally` block of an `async` function that awaits the promise in its `try` block, and call that function in place of the chain',
        ],
        abortListener: [
          '`{{name}}` on an abort signal is raw cancellation code, which only `@better-effect/kernel` may hold (DL-191 reason b)',
          'pass `signal` in the options of the call that waits, so that the call ends on abort',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-raw-throw',
      goal: 'Only the kernel function `panic` throws; every other throw calls it (#2593)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: '#2593',
      messages: {
        rawThrow: [
          'a `throw` statement is banned: `panic` is the one place that throws, so every throw is easy to find',
          'return the failure with `fail` in an op',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unreachable-rethrow',
      goal: 'A result that is not ok is rethrown with its cause, not with `unreachable` (#2697)',
      severity: 'error',
      needs: 'types',
      fix: 'suggestion',
      engine: 'L2',
      letter: 'flag',
      docRow: '#2697',
      messages: {
        unreachableRethrow: [
          '`unreachable(...)` runs here for a result of kind {{kinds}}, so the real cause is replaced by an `UnreachableError`',
          'call `panic(causeOf({{result}}))` to throw the original value',
        ],
        panicWithCause: [
          'The call throws an `UnreachableError` in place of the cause of the result',
          'replace it with `panic(causeOf({{result}}))`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-weakmap-side-table',
      goal: 'Data a module attaches to objects lives under a `Symbol.for` property, not in a module-level side table (DL-226)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'D1 DL-226',
      messages: {
        sideTable: [
          'a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)',
          "put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first",
        ],
        disableWithoutDecision: [
          'this directive turns `no-weakmap-side-table` off without an owner decision id',
          'add after `--` the `DL-<n>` decision that needs the value to stay invisible',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'airlock-at-edges',
      goal: '`airlock` and `airlockSync` are called only in a border folder (`airlocks/**`) or the kernel (DL-196, DL-278)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      docRow: 'D1 DL-196',
      messages: {
        airlockOutsideEdge: [
          '`airlock(...)` or `airlockSync(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
          'move the call into a file under `{{borders}}`, export the function that holds the call from there and import it where it is used',
        ],
        borderConfigUnreadable: [
          '`airlock(...)` or `airlockSync(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
          'make `{{config}}` valid JSON; comments are allowed in it',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-wire-deps',
      goal: 'A wire() result is the op, so a read of .deps is removed (DL-221)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'M',
      docRow: 'D1 DL-221',
      messages: {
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
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'race-semantics',
      goal: 'Every `race` is confirmed as first-to-settle (⚑ LB-01, DV-11)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'M',
      docRow: 'lint-and-tooling-plan §3.2b P2',
      messages: {
        raceSemantics: [
          '`race` here means the first to settle; in code that came from Effect it meant the first to succeed',
          'Use `any` for the first success; keep `race` only where the first to settle is meant',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'unwrap-at-edges',
      goal: '`unwrap` is for edges, never inside an op (⚑ LB-02, DL-62); with `anywhere`, only a border folder or the kernel calls it (DL-196)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #57',
      messages: {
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
        useUse: [
          'This `unwrap` wraps `await run(...)` inside an op',
          'write `await use(sub)` instead',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-renamed-api',
      goal: 'A public name that core has renamed is rewritten to its new name (DL-123)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      messages: {
        renamedApi: ['`{{from}}` is the old name of `{{to}}`', 'Write `{{to}}`'],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-underscore-tag',
      goal: 'The `name` field, not `_tag`, tells errors apart (⚑ LB-02, DL-58)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #58',
      messages: {
        underscoreTag: [
          'A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field',
          "declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`",
        ],
        useName: ['This reads `_tag`', 'read `name` instead'],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-traced-single-op',
      goal: 'A named op is traced once, by its own span (DL-68, DL-232)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2d #61',
      messages: {
        tracedSingleOp: [
          '`withSpan` wraps one named op, which already makes its own span, so the trace shows the same work twice',
          'remove `withSpan`; the op name already gives you a span',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unused-deps',
      goal: 'An op declares only the deps its body reads (G2, G8 EA-07)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #59',
      messages: {
        unusedDep: [
          'The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use',
          'remove the dep from the `deps` of the spec',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-floating-promises',
      goal: 'Borrowed: promises are awaited or handled',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A promise is created and neither awaited nor handled',
      how: 'Put `await` in front of the promise, and start a program with `runMain` from `@better-effect/core`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-misused-promises',
      goal: 'Borrowed: promises are not used where a value is expected',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A promise is passed where a plain value or a synchronous callback is expected',
      how: 'Put `await` on the promise before the call',
    }),
  ),
  Object.freeze(
    plan({
      id: 'await-thenable',
      goal: 'Borrowed: await is applied only to promises (an op is a function)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'An `await` is applied to a value that is not a promise (an op is a function)',
      how: 'Remove the `await`; inside an op write `await use(op)`, at the edge `await run(op, deps)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'return-await',
      goal: 'Borrowed: a promise returned inside try is awaited, so the catch sees its rejection',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A promise is returned without `await` inside `try`, so the `catch` never sees its rejection',
      how: 'Await the promise inside `try`, and return it without `await` elsewhere',
    }),
  ),
  Object.freeze(
    plan({
      id: 'only-throw-error',
      goal: 'Borrowed: only errors are thrown, so recover can match them by name',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A value that is not an `Error` is thrown, so `recover` cannot match it by `name`',
      how: 'Throw `new Error(...)` instead',
    }),
  ),
  Object.freeze(
    plan({
      id: 'prefer-promise-reject-errors',
      goal: 'Borrowed: promises are rejected only with errors',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A promise is rejected with a value that is not an `Error`, so `recover` cannot match it by `name`',
      how: 'Pass an `Error` to `reject`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'use-unknown-in-catch-callback-variable',
      goal: 'Borrowed: a .catch callback takes an unknown error',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'The parameter of a `.catch` callback is typed `any`, so nothing forces a check before it is used',
      how: 'Write the parameter as `(error: unknown)` and narrow it by `name`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'switch-exhaustiveness-check',
      goal: 'Borrowed: a switch over a union names every member',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A `switch` over a union has no case for one member, so a new failure falls through',
      how: 'Add the missing `case`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-implied-eval',
      goal: 'Borrowed: no timer or Function constructor runs a string as code',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A string is passed where a function is expected, so it is run as code',
      how: 'Pass a function, as in `() => work()`, instead of a string',
    }),
  ),
  Object.freeze(
    plan({
      id: 'strict-boolean-expressions',
      goal: 'Borrowed: a condition is a boolean, so an empty string, a zero or a nullable value cannot pick the branch',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'TS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'D1 DL-464',
      what: 'A condition tests a value that is not a boolean, so an empty string, a zero or a nullable value picks the branch by its truthiness',
      how: 'Compare the value explicitly, as in `if (items.length > 0)` in place of `if (items.length)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-namespace',
      goal: 'Borrowed: namespaces are not erasable syntax',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A namespace is declared, but only erasable syntax is allowed',
      how: 'Replace the `namespace` with a module',
    }),
  ),
  Object.freeze(
    plan({
      id: 'consistent-type-imports',
      goal: 'Borrowed: a type-only name comes from import type (DL-166)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A name used only as a type is imported as a value, so the import is not erased',
      how: 'Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-empty',
      goal: 'Borrowed: errors are handled, not dropped (G6)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      renamedFrom: 'no-empty-catch',
      what: 'A block is empty; an empty `catch` swallows the error and the outcome is lost',
      how: 'Handle the error: convert it with `recover`, keyed by error `name`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-eval',
      ...CODE_AS_STRING_BAN,
      what: '`eval` runs a string as code, which the type checker, the debugger and type stripping cannot see',
      how: 'Pass a function instead of a code string; read data with `JSON.parse`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-new-func',
      ...CODE_AS_STRING_BAN,
      what: '`new Function` builds a function from a string of code, which the type checker cannot see',
      how: 'Write the function in the source, as in `(x) => x + 1`, and pass it',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unsafe-type-assertion',
      goal: 'Borrowed: a narrowing as can drop failures from the error type',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'TS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'An `as` assertion narrows a type, so a failure can be dropped from the error type and the compiler does not notice',
      how: 'Use `await use(decode(schema)(input))` to check the value at run time',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unsafe-finally',
      ...OUTCOME_LOSS_BAN,
      what: 'A `return`, `throw`, `break` or `continue` in `finally` replaces the outcome of the `try`, so a failure or an abort is lost',
      how: 'Move the statement out of `finally`, and keep `finally` for cleanup that must always run',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-async-promise-executor',
      ...OUTCOME_LOSS_BAN,
      what: 'The executor of `new Promise` is `async`, so a throw inside it is not a rejection and the promise stays pending',
      how: 'Remove `async` from the executor',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-promise-executor-return',
      ...DROPPED_VALUE_BAN,
      severity: 'error',
      what: 'The executor of `new Promise` returns a value, which is ignored, so the promise is never resolved with it',
      how: 'Call `resolve(value)` inside a block body and return nothing',
    }),
  ),
  Object.freeze(
    plan({
      id: 'preserve-caught-error',
      ...DROPPED_VALUE_BAN,
      severity: 'warn',
      what: 'A `throw` inside `catch` drops the caught error, so the original failure is lost',
      how: 'Pass the caught error as `{ cause: error }` to the new error',
    }),
  ),
  Object.freeze(
    plan({
      id: 'complexity',
      goal: 'Borrowed: a function has few branches (EA-01)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'A function has too many branches to follow',
      how: 'Move a group of branches into a named helper function, as in `const kind = kindOf(input)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'max-depth',
      goal: 'Borrowed: blocks are not nested deeply (EA-01)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'Blocks are nested too deeply to follow',
      how: 'Return early to remove a level of nesting, as in `if (!ready) return;`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'max-lines-per-function',
      goal: 'Borrowed: a function is short enough to read at a glance (EA-04)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'A function is too long to read at a glance',
      how: 'Extract named steps into functions of their own, as in `const parsed = parseInput(input)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'consistent-type-assertions',
      goal: 'Borrowed: no type assertion hides the real shape of a value (DL-301)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'none',
      kind: 'borrowed',
      status: 'built',
      docRow: 'D1 DL-219 and #1748',
      what: 'A type assertion overrides what the compiler knows about a value, so a wrong shape is not caught',
      how: 'Check the shape at run time with a type guard; `as const` stays allowed',
    }),
  ),
]);

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze([
  ...RUNNING_ROWS,
  ...COMPOSITION_ROWS,
  ...SOURCE_FORM_ROWS,
  ...SCHEMA_ROWS,
  ...ENFORCE_ROWS,
  ...NAMING_ROWS,
  ...STRICT_TYPE_CHECKED_ROWS,
]);
