import type { CatalogueRow } from '../../../catalogue.ts';
import { plan } from '../factory.ts';

export const OP_AND_IMPORT_ROWS: readonly CatalogueRow[] = Object.freeze([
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
]);
