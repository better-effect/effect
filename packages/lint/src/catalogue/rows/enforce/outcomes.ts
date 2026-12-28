import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';

export const OUTCOME_ROWS: readonly CatalogueRow[] = Object.freeze([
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
]);
