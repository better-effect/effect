import type { MessageTable } from './catalogue-constants.ts';

export const MESSAGE_CONTRACTS_A: MessageTable = {
  'kernel-boundary': {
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
  'no-raw-throw': {
    rawThrow: [
      'a `throw` statement is banned: `panic` is the one place that throws, so every throw is easy to find',
      'return the failure with `fail` in an op',
    ],
  },
  'no-settled-as-catch': {
    settledAsCatch: [
      '`Promise.allSettled` with one item is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
      'put the call in an `airlock` in `src/airlocks/`, start the op that it returns with `run`, and read the `kind` of the result',
    ],
    settledCallInOp: [
      '`Promise.allSettled` with one item in an op body is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
      'put the call in an `airlock` in `src/airlocks/`, await `use(settle(load))` with `load` as the op that it returns, and read the `kind` of the result',
    ],
    settledInAirlock: [
      '`Promise.allSettled` with one item in an `airlock` callback hides the error: `classify` never sees it, and no retry starts',
      'await the call itself in the callback of the `airlock`, and map its error in the `classify` option',
    ],
    settledUse: [
      '`Promise.allSettled` around one `use` call is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
      'wrap the op in `settle`, as in `await use(settle(load))`, and read the `kind` of the result',
    ],
    settledRun: [
      '`Promise.allSettled` around one `run` call hides its result: `run` already resolves to a result for a failure, an abort and a defect',
      'await the `run` call itself and read the `kind` of its result',
    ],
    settledSyncCall: [
      '`Promise.allSettled` around a `new Promise` that only resolves with a synchronous call is a hidden `catch`',
      'call `settleSync` with a function that makes the call, as in `settleSync(() => JSON.parse(text))`, and read the `kind` of the result',
    ],
  },
  'no-weakmap-side-table': {
    sideTable: [
      'a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)',
      "put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first",
    ],
    disableWithoutDecision: [
      'this directive turns `no-weakmap-side-table` off without an owner decision id',
      'add after `--` the `DL-<n>` decision that needs the value to stay invisible',
    ],
  },
  'no-conflicting-dep-names': {
    conflictingDepName: [
      'The dep `{{name}}` is declared with different types in one package: {{places}}, so one `wire` map cannot serve all of them and a reader cannot trust the name',
      'rename one of the deps in its `deps` object so each name has one type',
    ],
  },
  'core-mcwa-only': {
    nonMcwaGlobal: [
      '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it',
      'replace `{{name}}` with the listed web API',
    ],
    nonMcwaImport: [
      '`{{source}}` is a Node module, which core must not import',
      'replace `{{source}}` with a web API',
    ],
  },
  'check-signal-in-loops': {
    loopIgnoresSignal: [
      'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
      'Add `signal.throwIfAborted()` in the loop body',
    ],
    throwIfAborted: [
      'Check the run signal at the start of each pass',
      'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
    ],
  },
  'max-wrapper-depth': {
    wrapperTooDeep: [
      'Wrappers are nested {{depth}} deep, more than the limit of {{max}}',
      'name the inner step as a `const`, then wrap that `const`',
    ],
    extractInner: [
      'The inner wrappers can be a constant of their own',
      'move them into `const {{name}}` and wrap that constant',
    ],
  },
  'name-your-ops': {
    unnamedOp: [
      'An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is',
      "name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span",
    ],
    nameFromBinding: [
      'The constant that holds the op already has a good name',
      'use `{{name}}` as the name of the op',
    ],
  },
  'no-ambient-clock': {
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
  'no-ambient-deps': {
    ambientDep: [
      'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency',
      "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`",
    ],
  },
  'no-catch-all-in-op': {
    catchAllToFailure: [
      'A bare `catch` turns every error, including defects, into a typed failure',
      'use `recover` and list the error names you handle; let defects pass through',
    ],
    narrowByName: ['This catch handles every error', 'add a check on `name` and rethrow the rest'],
  },
  'no-detached-work': {
    detachedWork: [
      'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
      'Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink',
    ],
  },
  'no-dynamic-span-name': {
    dynamicSpanName: [
      'A span name is built at run time, so cardinality explodes in the tracing backend',
      'use a literal name and put ids in `attributes`',
    ],
  },
  'no-empty': {
    found: [
      'A block is empty; an empty `catch` swallows the error and the outcome is lost',
      'Handle the error: convert it with `recover`, keyed by error `name`',
    ],
  },
  'no-escaping-lease-value': {
    escapingLeaseValue: [
      '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
      'Keep every use of `lease.value` inside the lease block',
    ],
  },
  'no-floating-spawn': {
    escapingScope: [
      '`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it',
      'Spawn only inside the `scope` callback and keep `s` local',
    ],
  },
  'no-generic-error': {
    genericError: [
      'A bare `new Error(...)` in app code has no name to recover by and no typed fields',
      "Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt",
    ],
    platformErrorSubclass: [
      '`class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively',
      "Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`",
    ],
  },
  'no-comments': {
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
      'This doc comment of a public export does not have its allowed shape, which is one summary sentence, optional @deprecated or @internal, and one @see link, with the summary and the link optional next to `@mirrors <target>`: {{problem}}',
      'Write one summary sentence and `@see <https link to the doc page>`, which a block with `@mirrors <target>` does not need; move examples and other prose to the doc page',
    ],
    mirrorsShape: [
      'The @mirrors tag of this doc comment is not one `@mirrors <target>` with no text after the target: {{problem}}',
      'Write `@mirrors <target>` once with no text after the target, as in `@mirrors @standard-schema/spec`; a block with this tag needs no summary and no `@see`',
    ],
  },
  'no-wildcard-module-syntax': {
    wildcardImport: [
      "`{{kind}} ... from '{{source}}'` takes a whole module under one name, so a reader cannot see which names this file uses",
      "Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`",
    ],
    wildcardReExport: [
      "`{{kind}} from '{{source}}'` re-exports a whole module, so a reader cannot see which names this file exports",
      "Replace the wildcard with the names you mean, as in `export { name } from '{{source}}'`",
    ],
  },
  'see-link-resolves': {
    seeLinkMalformed: [
      'This @see link is not a page URL of the docs site: {{link}}',
      'Write `@see {{origin}}/api/<package>/<export>` with https, that origin, no query, no fragment and no trailing slash',
    ],
    seeLinkDead: [
      'This @see link points to a doc page that does not exist: {{link}}',
      'Create the page with `pnpm nx run tools:doc-pages -- --package <folder>`',
    ],
  },
  'no-handle-in-op-body': {
    handleInOpBody: [
      '`memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache',
      'Create it once in a `wire` factory',
    ],
  },
  'no-ignored-outcome': {
    ignoredOutcome: [
      'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost',
      'check `kind` of the result before you use the value',
    ],
    assertOk: [
      'A test drops the result of `run` or `settle`',
      'wrap the awaited call in `assertOk(...)`',
    ],
  },
  'no-instanceof-failure': {
    instanceofFailure: [
      '`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy',
      "compare `e.name === 'Name'`",
    ],
  },
  'no-leaked-secret': {
    leakedSecret: [
      '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret',
      'call `reveal` only at the last step, at the boundary that needs the raw value',
    ],
    revealOutsideBoundary: [
      '`reveal(...)` is called in a file that is not listed in `allowRevealIn`',
      'move the `reveal(...)` call into a file listed in `allowRevealIn`',
    ],
  },
  'no-leaky-failure-body': {
    leakyFailureBody: [
      'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`',
      'write a mapper that picks only the public fields of `{{tag}}`',
    ],
  },
  'no-manual-release': {
    manualRelease: [
      '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
      'Declare it with `await using` and let the scope release it',
    ],
    removeManualRelease: [
      'The block that declares the binding already releases it',
      'Delete the manual `release()` call',
    ],
  },
  'no-nonexhaustive-switch': {
    nonExhaustiveSwitch: [
      "A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently",
      'add `default: return x satisfies never;`',
    ],
  },
  'no-orphan-promise': {
    orphanPromise: [
      'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)',
      'Put `await` in front of it',
    ],
  },
  'no-platform-duplicate': {
    platformDuplicate: [
      '`{{name}}` from `{{module}}` duplicates a function the platform already has',
      'use `{{platform}}`',
    ],
  },
  'no-promise-all-in-op': {
    promiseCombinator: [
      '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures',
      'Use `await use(all([...]))`',
    ],
    useCombinator: [
      'Run the ops through the core combinator instead of the `Promise` one',
      'Replace the call with `use(<combinator>([...]))` of the matching core combinator',
    ],
  },
  'no-zod-classic-in-mini': {
    classicImportBesideMini: [
      'This file imports `{{source}}` next to `zod/mini`, so classic zod and the mini form are both bundled',
      'use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-no-zod-classic-in-mini`',
    ],
    classicMethodOnMini: [
      '`.{{method}}()` is a method of classic zod, and a `zod/mini` schema does not have it',
      'write the function form `{{form}}`; see `#rule-no-zod-classic-in-mini`',
    ],
  },
  'prefer-zod-mini': {
    classicImport: [
      'This file imports classic zod from `{{source}}` in a project that uses `zod/mini`',
      'use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-prefer-zod-mini`',
    ],
  },
};
