/*
Feature: Rule catalogue
  As a rule author, a CLI user and an agent reading findings
  I want one data table that holds every rule's metadata, message text and preset membership
  So that lint messages, presets and the guide never drift apart

  Scenario: every registered rule has a built catalogue row
    Given the rules exported by the plugin
    Then each one has a row with status built, found by its id or by the name it was renamed from
    And a rule id without a row is unknown to rowOf and messagesOf fails for it

  Scenario: every built row has a registered rule whose messages equal the row text
    Given the built rows that are not borrowed
    Then each one belongs to a registered rule, by id or by the old name
    And the meta messages of a rule registered under the row id equal messagesOf for that id

  Scenario: messages say what is wrong and how to fix it
    Given every message of every row
    Then what is non-empty and has no trailing full stop
    And fix starts with an imperative verb
    And messagesOf joins them as what, a full stop, Fix, a colon and the fix text
    And no sentence of 40 characters or more is shared with the upstream test tree

  Scenario: preset membership
    Given the generated presets
    Then every member exists as a built row
    And migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules
    And recommended contains no migrate row

  Scenario: renames are recorded
    Given the rename table
    Then no-tag-class-mismatch (the earlier error-extends-tagged was never published), no-throw-in-op (DL-122, from no-throw-failure), migrate-resources-logging, the four voice renames and the five DL-95 renames (T-1523) appear as renamedFrom

  Scenario: the plan ids all have a row
    Given the 54 plan ids, the router rules and the proposed or D1 rules (race-semantics, unwrap-at-edges, no-underscore-tag, no-conflicting-dep-names)
    Then each has a row

  Scenario: formatting a finding
    Given an error with an autofix, a warning without one, and a package check in package.json at line 0
    Then each is one line in the documented field order
    And a severity outside error and warn is a type error

  @DL-49 @PC-115 @D-H7-07
  Scenario: an autofixable finding names the full command
    Given an error with an autofix
    Then its line ends with " | autofix: better-effect check --fix"
    And AUTOFIX_SUFFIX is exactly that text

  @PC-115 @D-H7-07
  Scenario: no catalogue text names the old short command
    Given every what and fix text of every row
    Then none of them says to run `be` followed by a command

  Scenario: backlog rows stay out of presets
    Given the rows with status backlog
    Then they are in no generated preset

  Scenario: message contracts of the backlog rules
    Given a literal table from rule id to message ids and texts, copied from the BDD feature contracts and the committed rule stubs
    Then every listed row has exactly those message ids, each with the listed what and fix
    And no row of kind enforce keeps the placeholder message id found
    And a data placeholder is written {{name}}, as the rule reports it

  Scenario: row attributes follow the plan
    Given a literal table of the rows the re-plan changes or adds
    Then no-instant-network-retry needs syntax-subset, name-your-ops is an error, no-catch-all-in-op offers no fix
    And core-mcwa-only, no-top-level-await, no-runtime-sniffing, race-semantics, unwrap-at-edges, no-underscore-tag and no-conflicting-dep-names have their listed severity, needs, fix and engine; the first six are status built and registered (no-runtime-sniffing since #601, the others since T-990), no-conflicting-dep-names stays backlog

  Scenario: repo-only rows
    Given core-mcwa-only, no-top-level-await and no-runtime-sniffing
    Then they are in the internal preset only, never in recommended, strict or migrate-from-effect

  Scenario: promoted rows (T-1139)
    Given race-semantics, unwrap-at-edges, no-underscore-tag, no-unused-deps and no-conflicting-dep-names
    Then race-semantics is in migrate-from-effect only (letter M, warn)
    And unwrap-at-edges, no-underscore-tag and no-unused-deps are in recommended, strict and migrate-from-effect (letter R); unwrap-at-edges and no-underscore-tag are errors, no-unused-deps is a warning
    And no-conflicting-dep-names is letter R at error with engine L1+L3 and needs types, so it lists recommended, strict, migrate-from-effect and typed, and it stays backlog

  Scenario: borrowed rows
    Given the borrowed rows consistent-type-imports, no-floating-promises, no-misused-promises and no-namespace, and the core borrowed rows no-empty, no-eval and no-new-func
    Then they have the status built (config only) and their kind stays borrowed
    And every built borrowed row has its third-party id in borrowed.recommended or borrowed.typed: a core row under its own id, the others under @typescript-eslint/<id>

  @DL-58 @DL-49
  Scenario: failure rows tell errors apart by name
    Given the rows no-nonexhaustive-switch, no-duplicate-error-name, no-instanceof-failure, no-name-class-mismatch, no-tag-on-data, no-unfiltered-retry, no-empty and no-catch-all-in-op
    Then their message texts say `name` and kind, where they used to say tag
    And the fix of no-instanceof-failure tells the user to compare `e.name === 'Name'`
    And none of these messages contains `_tag`, except those of no-tag-on-data

  @DL-58
  Scenario: the rows that flag the old field still name it, next to the new one
    Given no-tag-on-data and no-underscore-tag
    Then each message that mentions `_tag` also says that errors are told apart by `name`
    And no-tag-on-data tells the user to use a `kind` field for data unions

  @DL-58 @T-1287
  Scenario: the migrate-tagged-error data-class fix does not suggest the flagged field
    Given the row migrate-tagged-error and its autoTaggedClass message
    Then the fix tells the user to write `readonly kind = 'T'` on the plain class
    And the fix does not mention `_tag`, which no-tag-on-data and no-underscore-tag flag

  @DL-58 @T-1172
  Scenario: the migrate-tagged-error row has a message for a rewritten tag read and a note for a serialised failure
    Given the row migrate-tagged-error
    Then it holds autoErrorTagRead, which says errors are told apart by `name` and shows `e.name === 'Name'` and `switch (e.name)`
    And it holds noteErrorWire, which says the new failure has `name` where the old one had `_tag` and tells the user to check the wire format
    And its other message ids stay as they were

  @T-1317
  Scenario: the migrate-cache row has a message for a memo moved out of an op body
    Given the row migrate-cache
    Then it holds autoMemoHoist, which says a cache made inside an op is built again on every run and tells the user to create it once at module level
    And its other message ids stay as they were
    And its fix is still `fix` and its needs stay as they were

  @SP-17 @DL-48 @T-1177
  Scenario: the migrate-schedule row has a message for a retry that got the idempotent mark
    Given the row migrate-schedule
    Then it holds autoRetryIdempotent, which says a retry around a deadline needs the idempotent mark and tells the user to check that the call is safe to repeat or remove the retry
    And its other message ids stay as they were
    And its fix is still `fix` and its needs stay as they were

  @DL-50 @DL-49
  Scenario: name-your-ops shows the named form
    Given the row name-your-ops
    Then the unnamed-op fix shows `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`
    And it mentions `traced('name', x)` only for an extra span
    And the what part says the span, the stack frame and `liveOps` cannot tell which op it is

  @DL-54
  Scenario: no-unsafe-transient names the flag and the statement-level deadlock
    Given the row no-unsafe-transient
    Then the what part says the list names a class without the `transient` flag, or a deadlock or serialization error on an airlock that wraps one SQL statement
    And the fix says to list only classes declared with the `transient` flag, or to list a deadlock on the airlock that wraps the whole transaction, or to remove the entry
    And the message ids stay as they are

  @T-1179 @DL-54 @D-H7-01
  Scenario: migrate-promise-interop writes retry false
    Given the row migrate-promise-interop
    Then the autoAirlock fix says to wrap the call once in an inline `airlock({ classify, retry: false })` that names the failure
    And the message ids stay as they are

  @DL-62 @DL-49
  Scenario: unwrap-at-edges says what to type
    Given the row unwrap-at-edges
    Then the what part says `unwrap` throws inside an op body, so the typed failure is lost
    And the fix shows `await use(sub)` for inside an op and `unwrap(await run(op, deps, { signal }))` for edges

  @T-1167 @SP-13
  Scenario: the run and settle fallbacks name the four kinds and never an Outcome type
    Given the migrate-run row autoRunExit and the migrate-error-handling rows fallbackExitUsage and fallbackCause
    Then autoRunExit says the exit value is a cause tree while `run` returns a flat result read by `kind`, and the fix says to switch on `kind` (`ok`, `failure`, `defect`, `aborted`)
    And fallbackExitUsage tells to switch on the four kinds
    And fallbackCause tells to switch on `kind` of the result and read `error`, `defect`, `reason` or `errors`
    And no what or fix text of any row contains the word Outcome (a text that does is the exceptional case the check must catch)

  @T-1311
  Scenario: migrate-services autoLayerReturnType says why the annotation goes
    Given the migrate-services row autoLayerReturnType
    Then the what part says a `Layer.Layer<X, E>` return type has no factory map counterpart because the error comes from the factory
    And the fix says to drop the annotation and let the type be inferred

  @T-1312
  Scenario: migrate-services autoLayerParamType says why the parameter type changes
    Given the migrate-services row autoLayerParamType
    Then the what part says a `Layer.Layer<...>` parameter type holds a factory map now, which has no error or requirement arguments
    And the fix says to write `Record<string, (deps: never) => unknown>` as the parameter type

  @T-1316
  Scenario: the migrate-run fallbacks name the exact edit
    Given the migrate-run rows fallbackFlipTag and fallbackRunSync
    Then fallbackFlipTag says the flipped failure is not awaited where it is run, and the fix says to write `await run(op, {})` and read `error` when `kind` is `'failure'`
    And fallbackRunSync keeps its what part and the fix names both edits: `unwrap(await run(op, {}))` for an async caller, or a direct call when the operand is a plain function
    And neither fix asks for a hand-written failure tag (a text that does is the exceptional case the check must catch)

  @DL-58 @DL-49
  Scenario: no-underscore-tag says what to type
    Given the row no-underscore-tag
    Then the fix shows `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, `e.name === 'NotFound'` and keying `recover` by `name`

  @G8-EA-07
  Scenario: no-unused-deps is a built row in recommended, strict and migrate-from-effect (T-1139)
    Given the row no-unused-deps
    Then it is a warning of kind enforce that needs syntax-subset, offers a suggestion, runs in L1 and has status built
    And it is in recommended, strict and migrate-from-effect, is registered, and has no placeholder message id found
    And its message says an op spec declares a dep that the body never reads, and the fix says to remove it from the spec or read it from `deps`

  @DL-123
  Scenario: no-renamed-api is a built row in recommended, strict and migrate-from-effect (T-1503)
    Given the row no-renamed-api
    Then it is an error of kind enforce that needs syntax, offers a fix, runs in L1 and has status built
    And it is in recommended, strict and migrate-from-effect and is registered
    And its message id is renamedApi, and the fix says to write the new name

  @Q17 @Q87
  Scenario: no-retry-if is a built type-aware row with a fix (#326)
    Given the row no-retry-if
    Then it is an error of kind enforce that needs types, offers a fix, runs in L2 and has status built
    And it is in recommended, strict, migrate-from-effect and typed and is registered
    And its goal says failures are retried through retryOnError and values through retryIf, and it cites lint-and-tooling-plan §3.1 #21
    And its message ids are retryIfTakesError, retryIfDoesNotFitRetryOnError and retryOnErrorAlreadySet

  @DL-58 @G8-EA-07
  Scenario: the plan ids are counted again
    Given the 54 plan ids and the flagged rows race-semantics, unwrap-at-edges, no-underscore-tag, no-conflicting-dep-names and no-unused-deps
    Then there are 59 plan ids with a row
    And explicit-concurrency has no row (dropped by DL-59)

  @Q22
  Scenario: the dropped no-effect-construct is unknown to the catalogue (owner decision Q22)
    Given the id no-effect-construct
    Then rowOf finds no row and messagesOf fails with a message naming the id

  Scenario: rows cite the plan section and row number
    Given the touched rows
    Then each docRow names the plan section and the row number, for example "lint-and-tooling-plan §3.2c #59"
    And no preset membership changes with the citation

  Scenario: texts only (exceptional)
    Given the touched rows
    Then severity, needs, fix kind and engine of every row other than the promoted rows are as before this change

  Scenario: onExit appears only next to scope (T-1289, DL-55)
    Given the what and fix text of every row
    Then every mention of onExit sits inside a code span that also contains scope(
    And the explicit-scope-exit fixes show the whole call, scope(fn, { onExit: 'abort' }) and scope(fn, { onExit: 'join' })
    And a text with no onExit at all is valid
    And a text with onExit in a span without scope( is the exceptional case the check must catch

Unit tests are generated from this BDD description.
*/
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  AUTOFIX_SUFFIX,
  CATALOGUE,
  formatFinding,
  messagesOf,
  presetMembers,
  rowOf,
} from '../src/catalogue.ts';
import type { CatalogueRow, Finding, PresetName } from '../src/catalogue.ts';
import { borrowed } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';

const KINDS: readonly string[] = ['migrate', 'enforce', 'borrowed'];
const SEVERITIES: readonly string[] = ['error', 'warn'];
const NEEDS: readonly string[] = ['syntax', 'syntax-subset', 'types'];
const FIXES: readonly string[] = ['fix', 'suggestion', 'none'];
const ENGINES: readonly string[] = ['L1', 'L2', 'L1+L3'];
const STATUSES: readonly string[] = ['built', 'backlog'];
const PRESETS: readonly string[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
  'internal',
];

/** Heuristic list of imperative verbs a fix sentence may start with. */
const IMPERATIVE_VERBS: readonly string[] = [
  'add',
  'avoid',
  'await',
  'call',
  'change',
  'check',
  'compare',
  'convert',
  'create',
  'declare',
  'delete',
  'drop',
  'extract',
  'fix',
  'give',
  'handle',
  'import',
  'justify',
  'keep',
  'let',
  'list',
  'make',
  'move',
  'name',
  'pass',
  'put',
  'read',
  'remove',
  'rename',
  'replace',
  'rethrow',
  'return',
  'rewrite',
  'run',
  'spawn',
  'state',
  'switch',
  'throw',
  'update',
  'use',
  'wrap',
  'write',
];

const PLAN_IDS: readonly string[] = [
  'no-floating-op',
  'forward-signal',
  'no-nonexhaustive-switch',
  'no-duplicate-error-name',
  'no-fail-without-return',
  'no-throw-in-op',
  'no-nested-run',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-tag-on-data',
  'no-ignored-outcome',
  'no-signal-swallow',
  'no-promise-all-in-op',
  'no-ambient-clock',
  'require-using',
  'no-suspicious-duration',
  'no-escaping-lease-value',
  'no-unannotated-factory',
  'no-result-in-factory',
  'no-handle-in-op-body',
  'no-retry-if',
  'no-unfiltered-retry',
  'no-unbounded-repeat',
  'no-unbounded-capacity',
  'no-use-in-stream-callback',
  'no-throwing-parse',
  'no-leaked-secret',
  'no-unlisted-secret',
  'no-dynamic-span-name',
  'no-unmapped-failure',
  'no-leaky-failure-body',
  'no-ambient-deps',
  'no-orphan-promise',
  'require-abandon-after',
  'no-manual-release',
  'no-floating-spawn',
  'no-detached-work',
  'loop-checks-signal',
  'no-empty',
  'no-catch-all-in-op',
  'no-shared-op-state',
  'name-your-ops',
  'no-generator-ops',
  'no-pipe-chains',
  'max-wrapper-depth',
  'suggest-extract',
  'no-platform-duplicate',
  'no-unsafe-transient',
  'no-raw-throwing-call',
  'no-effect-import',
  'explicit-scope-exit',
  'no-instant-network-retry',
  'core-mcwa-only',
  'no-top-level-await',
];

const ROUTER_IDS: readonly string[] = [
  'explicit-return-type',
  'no-duration-string',
  'no-effect-data-shape',
];

/** Proposed and D1-only rules of the H7 pass; each has a row, and T-1139 gave them their preset letters. */
const H7_IDS: readonly string[] = [
  'race-semantics',
  'unwrap-at-edges',
  'no-underscore-tag',
  'no-conflicting-dep-names',
  'no-unused-deps',
];

/** Rows whose texts the H7 pass changed. */
const FAILURE_NAME_IDS: readonly string[] = [
  'no-nonexhaustive-switch',
  'no-duplicate-error-name',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-tag-on-data',
  'no-unfiltered-retry',
  'no-empty',
  'no-catch-all-in-op',
];

/** Row id to the plan citation its docRow must carry. */
const DOC_ROWS: Readonly<Record<string, string>> = {
  'no-retry-if': 'lint-and-tooling-plan §3.1 #21',
  'no-throw-in-op': 'lint-and-tooling-plan §3.1 #6',
  'no-nonexhaustive-switch': 'lint-and-tooling-plan §3.1 #3',
  'no-duplicate-error-name': 'lint-and-tooling-plan §3.1 #4',
  'no-instanceof-failure': 'lint-and-tooling-plan §3.1 #8',
  'no-name-class-mismatch': 'lint-and-tooling-plan §3.1 #9',
  'no-tag-on-data': 'lint-and-tooling-plan §3.1 #10',
  'no-unfiltered-retry': 'lint-and-tooling-plan §3.1 #22',
  'consistent-type-imports': 'lint-and-tooling-plan §4.1',
  'no-empty': 'lint-and-tooling-plan §4.1',
  'no-ambient-deps': 'lint-and-tooling-plan §3.2 #32',
  'no-catch-all-in-op': 'lint-and-tooling-plan §3.2 #40',
  'no-generic-error': 'lint-and-tooling-plan §3.2 #39',
  'no-comments': 'D1 DL-216 and DL-217',
  'name-your-ops': 'lint-and-tooling-plan §3.2 #42',
  'suggest-extract': 'lint-and-tooling-plan §3.2 #46',
  'no-raw-throwing-call': 'lint-and-tooling-plan §3.2 #49',
  'no-unsafe-transient': 'lint-and-tooling-plan §3.2 #48',
  'unwrap-at-edges': 'lint-and-tooling-plan §3.2c #57',
  'no-underscore-tag': 'lint-and-tooling-plan §3.2c #58',
  'no-unused-deps': 'lint-and-tooling-plan §3.2c #59',
  'no-runtime-sniffing': 'G8-platform-conventions PC-011',
  'kernel-boundary': 'D1 DL-191',
  'airlock-at-edges': 'D1 DL-196',
};

function textsOf(id: string): readonly string[] {
  return Object.values(rowOf(id)?.messages ?? {}).flatMap((m) => [m.what, m.fix]);
}

function fixOf(id: string, messageId: string): string {
  return rowOf(id)?.messages[messageId]?.fix ?? '';
}

function whatOf(id: string, messageId: string): string {
  return rowOf(id)?.messages[messageId]?.what ?? '';
}

/** Repository-only rules: in the internal preset only (plan BP 18). */
const REPO_ONLY_IDS: readonly string[] = [
  'core-mcwa-only',
  'no-top-level-await',
  'no-runtime-sniffing',
  'kernel-boundary',
  'airlock-at-edges',
];

type MessageTable = Readonly<Record<string, Readonly<Record<string, readonly [string, string]>>>>;

/** Rule id to message id to [what, fix]; copied from the BDD feature contracts and the committed rule stubs. */
const MESSAGE_CONTRACTS: MessageTable = {
  'kernel-boundary': {
    rawThrow: [
      'a `throw` is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
      'return the failure with `fail` in an op, call `unreachable()` for a bug, or move a public argument check behind `unwrap` in `src/airlocks/`',
    ],
    rawCatch: [
      'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
      'read the outcome with `settle`, recover with `recover` or `orElse`, or put the throwing third-party call behind an `airlock` in `src/airlocks/`',
    ],
    promiseCatch: [
      '`.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)',
      'remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option',
    ],
    cancellationGraph: [
      '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
      'use `ctx.signal`, or bound the work with `timeout`',
    ],
    hostScheduler: [
      '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
      'use `ctx.sleep`, `yieldNow` or `timeout`, so that the clock can be replaced in tests',
    ],
  },
  'no-conflicting-dep-names': {
    inconsistentDepName: [
      'The same dependency is read under different names in different ops, so a reader cannot tell it is one thing',
      'Use one name for the dependency in every op',
    ],
  },
  'core-mcwa-only': {
    nonMcwaGlobal: [
      '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it',
      'use the listed web API, or move the code out of core',
    ],
    nonMcwaImport: [
      '`{{source}}` is a Node module, which core must not import',
      'use a web API, or move the code out of core',
    ],
  },
  'loop-checks-signal': {
    loopIgnoresSignal: [
      'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
      'Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop',
    ],
    throwIfAborted: [
      'Check the run signal at the start of each pass',
      'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
    ],
  },
  'max-wrapper-depth': {
    wrapperTooDeep: [
      'Wrappers are nested {{depth}} deep, more than the limit of {{max}}',
      'name the inner step as a constant, then wrap that constant',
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
      'Use `now()`, `await sleep(ms)` or `random()` from the op context',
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
      'Use `s.spawn` inside a scope',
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
      'Handle the error (convert it with `recover`, keyed by error `name`), or rethrow it; a comment inside the block counts as handled',
    ],
  },
  'no-escaping-lease-value': {
    escapingLeaseValue: [
      '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
      'Keep every use inside the lease block',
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
      "Declare a named class, `class X extends NamedError('X')<{ ... }> {}`, and `fail(new X(...))`; platform `TypeError` / `AggregateError` stay allowed, and tests are exempt",
    ],
  },
  'no-comments': {
    comment: [
      'This comment is not a workaround link or a tool directive, and our code carries no other comments',
      'Delete it and say the same in a name, a type or a test title; keep only a "// workaround: <https URL or #issue>" line for a known bug',
    ],
    workaroundTarget: [
      'This workaround comment is not exactly "workaround: <https URL or #issue>"',
      'Write "// workaround: <https URL or #issue>" and nothing else on the line',
    ],
    directiveReason: [
      'This tool directive gives no reason',
      'Add " -- <why the rule or the type error does not apply here>" after it, or remove the directive',
    ],
    docNotPublic: [
      'This doc comment is not on an exported declaration of the public entry',
      'Delete it; internal code, members and bodies carry no doc comments (DL-217)',
    ],
    docShape: [
      'This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}',
      'Write one summary sentence and "@see <https link to the doc page>"; move examples and other prose to the doc page',
    ],
  },
  'no-handle-in-op-body': {
    handleInOpBody: [
      '`memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache',
      'Create it once in a `wire` factory or at module level',
    ],
  },
  'no-ignored-outcome': {
    ignoredOutcome: [
      'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost',
      'check `kind`, pass the result to `unwrap` or another function, or in a test wrap it in `expectOk`',
    ],
    expectOk: [
      'A test drops the result of `run` or `settle`',
      'wrap the awaited call in `expectOk(...)`',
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
      'move the call into one of the boundary modules',
    ],
  },
  'no-leaky-failure-body': {
    leakyFailureBody: [
      'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`',
      'write a mapper that picks the public fields',
    ],
  },
  'no-manual-release': {
    manualRelease: [
      '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
      'Declare it with `using` or `await using` and let the scope release it',
    ],
    removeManualRelease: [
      'The block that declares the binding already releases it',
      'Delete the manual call',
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
      'Await it, or wrap it in an airlock op and give that op to `s.spawn(...)` so the scope waits for it',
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
      'Use `await use(all([...]))` (or `allSettled`, `race`, `any`)',
    ],
    useCombinator: [
      'Run the ops through the core combinator instead of the `Promise` one',
      'Replace the call with `use(<combinator>([...]))` of the matching core combinator',
    ],
  },
  'no-result-in-factory': {
    resultInFactory: [
      'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself',
      'Return the value, or raise a typed failure through the factory context `fail`',
    ],
  },
  'airlock-at-edges': {
    airlockOutsideEdge: [
      '`airlock(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
      'move the call into a file under `{{borders}}`, export the op from there and import it where it is used',
    ],
  },
  'no-runtime-sniffing': {
    runtimeSniffing: [
      '`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do',
      "check for the feature itself, for example `typeof Uint8Array.fromBase64 === 'function'`, or import the entry point that provides it",
    ],
  },
  'no-retry-if': {
    retryIfTakesError: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error',
      'Rename the key to `retryOnError`',
    ],
    retryIfDoesNotFitRetryOnError: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`',
      'Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a boolean or a promise of one',
    ],
    retryOnErrorAlreadySet: [
      '`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set',
      'Move this check into `retryOnError` and remove `retryIf`',
    ],
  },
  'no-shared-op-state': {
    sharedOpState: [
      'An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data',
      'keep the state inside the op body, or put it in a handle created in a `wire` factory',
    ],
  },
  'no-signal-swallow': {
    abortSwallowed: [
      'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened',
      'Rethrow the abort, or move the recovery into `recover` or `orElse`',
    ],
    rethrowAbort: [
      'Rethrow the abort before the catch block handles the error',
      'Add a check of the run signal that rethrows the error as the first statement of the catch block',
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
      'move the work into a function that the caller awaits',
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
      'Write a number, or justify `Infinity` in a comment',
    ],
  },
  'no-unbounded-repeat': {
    unboundedRepeat: [
      '`repeat` has no `times` and no `until`, so only the signal can end it',
      'Add a bound, or run it with a signal',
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
      'remove the cast and add the missing tag entry',
    ],
  },
  'no-use-in-stream-callback': {
    useInStreamCallback: [
      '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
      'return the op instead of calling `use`',
    ],
  },
  'race-semantics': {
    raceSemantics: [
      '`race` here means the first to settle; in code that came from Effect it meant the first to succeed',
      'Use `any` for the first success; keep `race` only where the first to settle is meant',
    ],
  },
  'require-abandon-after': {
    missingAbandonAfter: [
      'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
      'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
    ],
    addAbandonAfter: [
      'Bound the wait of this scope',
      'Add `abandonAfter` with the suggested milliseconds to the scope options',
    ],
  },
  'no-raw-throwing-call': {
    rawThrowingCall: [
      'A third-party call inside an op does not go through an airlock, so its errors arrive untyped',
      "Wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`",
    ],
  },
  'suggest-extract': {
    repeatedPolicy: [
      'The wrapper combination `{{combination}}` appears {{count}} times',
      'move it into a named policy in `policies.ts` and use that policy',
    ],
    repeatedRawCall: [
      'The library call `{{callee}}` appears {{count}} times outside an airlock',
      'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock',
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
    useUse: ['This `unwrap` wraps `await run(...)` inside an op', 'write `await use(sub)` instead'],
  },
  'no-unused-deps': {
    unusedDep: [
      'The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use',
      'remove the dep from the spec, or read it from `deps`',
    ],
  },
  'no-name-class-mismatch': {
    tagMismatch: [
      'The class name and the string given to `NamedError` differ, so logs and `name` disagree',
      'make the two equal',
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
      'Replace the string with the class name',
    ],
    extendTagged: [
      'The class does not extend `NamedError`',
      "Use `NamedError('<ClassName>')<{}>` as the base class",
    ],
  },
  'no-unsafe-transient': {
    transientUnjustified: [
      'The `transient` list names an error class that does not carry the `transient` flag, or a deadlock or serialization error on an airlock that wraps one SQL statement, so a retry could repeat a side effect or one statement of a lost transaction',
      'list only classes declared with the `transient` flag; retry a deadlock by listing it on the airlock that wraps the whole transaction; or remove the entry',
    ],
    transientNotLiteral: [
      '`transient` is not a literal list, so the rule cannot check each error',
      'Write the errors out in an array literal of classes declared with the `transient` flag',
    ],
  },
};

interface Attributes {
  readonly severity?: 'error' | 'warn';
  readonly needs?: string;
  readonly fix?: string;
  readonly engine?: string;
  readonly status?: string;
  readonly presets?: readonly string[];
  readonly goal?: string;
}

/** Rows the re-plan changes or adds (REPLAN-lint-backlog §1.2 and §1.3). */
const ATTRIBUTES: Readonly<Record<string, Attributes>> = {
  'kernel-boundary': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['internal'],
    goal: 'Raw primitives are used only in `@better-effect/kernel` (DL-191)',
  },
  'no-throw-in-op': {
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-instant-network-retry': { needs: 'syntax-subset' },
  'name-your-ops': { severity: 'error' },
  'no-catch-all-in-op': { fix: 'suggestion' },
  'no-generic-error': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'no-comments': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'core-mcwa-only': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['internal'],
  },
  'no-top-level-await': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['internal'],
  },
  'airlock-at-edges': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['internal'],
  },
  'no-runtime-sniffing': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['internal'],
  },
  'race-semantics': {
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['migrate-from-effect'],
  },
  'unwrap-at-edges': {
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-underscore-tag': {
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-conflicting-dep-names': {
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L1+L3',
    status: 'backlog',
    presets: ['recommended', 'strict', 'migrate-from-effect', 'typed'],
  },
  'no-unused-deps': {
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
};

const CK05_IDS: readonly string[] = [
  'no-generator-ops',
  'no-pipe-chains',
  'no-duration-string',
  'no-effect-data-shape',
];

const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['no-name-class-mismatch', 'no-tag-class-mismatch'],
  ['no-duplicate-error-name', 'unique-tag'],
  ['no-nonexhaustive-switch', 'no-nonexhaustive-tag-switch'],
  ['no-unsafe-transient', 'airlock-transient-safe'],
  ['no-conflicting-dep-names', 'consistent-dep-names'],
  ['no-throw-in-op', 'no-throw-failure'],
  ['migrate-resources', 'migrate-resources-logging'],
  ['migrate-logging', 'migrate-resources-logging'],
  ['forward-signal', 'no-dropped-signal'],
  ['require-using', 'no-undisposed-handle'],
  ['no-promise-all-in-op', 'no-promise-all-of-ops'],
  ['no-signal-swallow', 'no-swallowed-abort'],
  ['no-empty', 'no-empty-catch'],
];

const registeredNames: readonly string[] = Object.keys(rules);

/** Row of a registered rule name: by id, or by the name it was renamed from. */
function rowsOfRegistered(name: string): readonly CatalogueRow[] {
  return CATALOGUE.filter((row) => row.id === name || row.renamedFrom === name);
}

function isRegisteredByRow(row: CatalogueRow): boolean {
  return registeredNames.includes(row.id) || registeredNames.includes(row.renamedFrom ?? '');
}

/** `presetMembers` for a preset name given as a plain string (the internal preset is new). */
function membersOf(preset: string): readonly string[] {
  return presetMembers(preset as PresetName);
}

function firstWord(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toLowerCase();
}

function withFix(base: Finding, what: string, fix: string): Finding {
  return { ...base, what, fix };
}

describe('catalogue rows', () => {
  it('[catalogue] holds rows with valid field values and unique ids', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const row of CATALOGUE) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
      expect(KINDS).toContain(row.kind);
      expect(SEVERITIES).toContain(row.severity);
      expect(NEEDS).toContain(row.needs);
      expect(FIXES).toContain(row.fix);
      expect(ENGINES).toContain(row.engine);
      expect(STATUSES).toContain(row.status);
      expect(row.goal.trim()).not.toBe('');
      expect(row.docRow.trim()).not.toBe('');
      for (const preset of row.presets) expect(PRESETS).toContain(preset);
    }
  });

  it('[catalogue] has a row for each of the 54 plan ids, the router rules and the flagged rules', () => {
    expect(PLAN_IDS).toHaveLength(54);
    for (const id of [...PLAN_IDS, ...ROUTER_IDS, ...H7_IDS]) {
      expect(rowOf(id)?.id).toBe(id);
    }
  });

  it('[DL-58] [G8-EA-07] counts 59 plan ids and has no explicit-concurrency row', () => {
    const counted = [...PLAN_IDS, ...H7_IDS];
    expect(counted).toHaveLength(59);
    for (const id of counted) expect(rowOf(id)?.id, id).toBe(id);
    expect(rowOf('explicit-concurrency')).toBeUndefined();
  });

  it('[docRow] every touched row cites the plan section and row number', () => {
    for (const [id, doc] of Object.entries(DOC_ROWS)) expect(rowOf(id)?.docRow, id).toBe(doc);
  });

  it('[catalogue] has a row for every migrate rule', () => {
    const migrateIds = CATALOGUE.filter((row) => row.kind === 'migrate').map((row) => row.id);
    for (const id of [
      'migrate-run',
      'migrate-promise-interop',
      'migrate-concurrency',
      'migrate-schedule',
      'migrate-cache',
      'migrate-services',
      'migrate-error-handling',
      'migrate-combinators',
      'migrate-time',
      'migrate-tagged-error',
      'migrate-gen',
      'migrate-resources',
      'migrate-logging',
      'migrate-schema',
      'migrate-imports',
      'migrate-pipe',
    ]) {
      expect(migrateIds).toContain(id);
    }
  });

  it('[catalogue] looks up nothing for an unknown id (exceptional)', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    expect(rowOf('no-such-rule-anywhere')).toBeUndefined();
    expect(() => messagesOf('no-such-rule-anywhere')).toThrow(/no-such-rule-anywhere/);
  });

  it('[Q22] the dropped no-effect-construct is unknown to rowOf and messagesOf (exceptional)', () => {
    expect(rowOf('no-effect-construct')).toBeUndefined();
    expect(() => messagesOf('no-effect-construct')).toThrow(/no-effect-construct/);
  });
});

describe('catalogue and the registered rules', () => {
  it('[catalogue] every registered rule has a built catalogue row', () => {
    expect(registeredNames.length).toBeGreaterThan(0);
    for (const name of registeredNames) {
      const found = rowsOfRegistered(name);
      expect(found.length).toBeGreaterThan(0);
      for (const row of found) expect(row.status).toBe('built');
    }
  });

  it('[catalogue] every built row that is not borrowed has a registered rule', () => {
    const built = CATALOGUE.filter((row) => row.status === 'built' && row.kind !== 'borrowed');
    expect(built.length).toBeGreaterThan(0);
    for (const row of built) expect(isRegisteredByRow(row)).toBe(true);
  });

  it('[catalogue] every built borrowed row has its third-party id in borrowed.recommended or borrowed.typed', () => {
    const lists: Readonly<Record<string, readonly { readonly id: string }[] | undefined>> = {
      ...borrowed,
    };
    const listed = new Set(
      [...(lists['recommended'] ?? []), ...(lists['typed'] ?? [])].map((rule) => rule.id),
    );
    const builtBorrowed = CATALOGUE.filter(
      (row) => row.kind === 'borrowed' && row.status === 'built',
    );
    expect(builtBorrowed.map((row) => row.id).sort()).toEqual([
      'consistent-type-imports',
      'no-empty',
      'no-eval',
      'no-floating-promises',
      'no-misused-promises',
      'no-namespace',
      'no-new-func',
    ]);
    // The core rules have no plugin prefix (DL-85); the other rules live under @typescript-eslint.
    const CORE_IDS: ReadonlySet<string> = new Set(['no-empty', 'no-eval', 'no-new-func']);
    const thirdPartyId = (id: string): string =>
      CORE_IDS.has(id) ? id : `@typescript-eslint/${id}`;
    for (const row of builtBorrowed) expect(listed.has(thirdPartyId(row.id)), row.id).toBe(true);
  });

  it('[catalogue] meta messages of a registered rule equal messagesOf (drift)', () => {
    let compared = 0;
    for (const name of registeredNames) {
      if (rowOf(name) === undefined) continue;
      const messages = rules[name]?.meta?.messages;
      expect(messages).toEqual(messagesOf(name));
      compared += 1;
    }
    expect(compared).toBeGreaterThan(0);
  });
});

describe('catalogue messages', () => {
  it('[catalogue] every message has a what and an imperative fix', () => {
    let seen = 0;
    for (const row of CATALOGUE) {
      expect(Object.keys(row.messages).length).toBeGreaterThan(0);
      for (const message of Object.values(row.messages)) {
        seen += 1;
        expect(message.what.trim()).not.toBe('');
        expect(message.what.trimEnd().endsWith('.')).toBe(false);
        expect(message.fix.trim()).not.toBe('');
        expect(IMPERATIVE_VERBS).toContain(firstWord(message.fix));
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('[catalogue] messagesOf joins what and fix for every row', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    for (const row of CATALOGUE) {
      const texts = messagesOf(row.id);
      expect(Object.keys(texts).sort()).toEqual(Object.keys(row.messages).sort());
      for (const [messageId, message] of Object.entries(row.messages)) {
        expect(texts[messageId]).toBe(`${message.what}. Fix: ${message.fix}`);
      }
    }
  });

  it('[catalogue] shares no sentence of 40 characters or more with the upstream test tree', async () => {
    const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
    const script = join(root, 'tools', 'scripts', 'clean-room-check.ts');
    const upstreamRoot = join(
      root,
      'ai-plans',
      'upstream',
      'effect-src',
      'packages',
      'effect',
      'test',
    );
    const loaded: unknown = await import(script);
    const api = loaded as {
      readonly collectLines: (root: string, min: number) => ReadonlyMap<string, unknown>;
      readonly normaliseLine: (line: string) => string;
    };
    expect(typeof api.collectLines).toBe('function');
    const sentences: string[] = [];
    for (const row of CATALOGUE) {
      for (const message of Object.values(row.messages)) {
        sentences.push(api.normaliseLine(message.what), api.normaliseLine(message.fix));
      }
    }
    expect(sentences.length).toBeGreaterThan(0);
    const upstream = existsSync(upstreamRoot) ? api.collectLines(upstreamRoot, 40) : new Map();
    for (const sentence of sentences) {
      if (sentence.length >= 40) expect(upstream.has(sentence)).toBe(false);
    }
  });
});

describe('catalogue H7 texts', () => {
  it('[DL-58] failure rows say name and kind, never _tag', () => {
    for (const id of FAILURE_NAME_IDS) {
      expect(textsOf(id).length, id).toBeGreaterThan(0);
      if (id === 'no-tag-on-data') continue;
      for (const text of textsOf(id)) expect(text.includes('_tag'), `${id}: ${text}`).toBe(false);
    }
    expect(whatOf('no-nonexhaustive-switch', 'nonExhaustiveSwitch')).toContain('`name`');
    expect(whatOf('no-duplicate-error-name', 'duplicateTag')).toContain('`name`');
    expect(whatOf('no-name-class-mismatch', 'tagMismatch')).toContain('`name`');
    expect(fixOf('no-empty', 'found')).toContain('`name`');
    expect(fixOf('no-catch-all-in-op', 'catchAllToFailure')).toContain('error names');
  });

  it('[T-1179] the autoAirlock fix of migrate-promise-interop writes retryOnError: false', () => {
    expect(fixOf('migrate-promise-interop', 'autoAirlock')).toContain(
      'inline `airlock({ classify, retryOnError: false })`',
    );
    expect(fixOf('migrate-promise-interop', 'autoCallback')).not.toContain(
      'retryOnError: undefined',
    );
  });

  it('[DL-49] the fix of no-instanceof-failure tells the user what to type', () => {
    expect(fixOf('no-instanceof-failure', 'instanceofFailure')).toBe("compare `e.name === 'Name'`");
  });

  it('[DL-58] rows that flag the old field still name it, next to name', () => {
    for (const [id, messageId] of [
      ['no-tag-on-data', 'tagOnData'],
      ['no-underscore-tag', 'underscoreTag'],
    ] as const) {
      expect(whatOf(id, messageId), id).toContain('_tag');
      expect(whatOf(id, messageId), id).toContain('`name`');
    }
    expect(fixOf('no-tag-on-data', 'tagOnData')).toBe('use a `kind` field for data unions');
  });

  it('[DL-58][T-1287] the migrate-tagged-error data-class fix uses kind, not the flagged _tag', () => {
    const fix = fixOf('migrate-tagged-error', 'autoTaggedClass');
    expect(fix).toContain("`readonly kind = 'T'`");
    expect(fix).not.toContain('_tag');
    expect(fix).not.toContain('as const');
  });

  it('[DL-58][T-1172] migrate-tagged-error has the tag-read message and the wire note, its other ids stay', () => {
    const row = rowOf('migrate-tagged-error');
    expect(Object.keys(row?.messages ?? {}).sort()).toEqual([
      'autoDataClass',
      'autoDataError',
      'autoErrorTagRead',
      'autoTaggedClass',
      'autoTaggedError',
      'fallbackAnonymous',
      'fallbackDataFields',
      'fallbackSchemaError',
      'noteEquality',
      'noteErrorWire',
    ]);
    expect(row?.messages['autoErrorTagRead']).toEqual({
      what: 'A failure is told apart by `name`, not by the old `_tag` field',
      fix: "Compare `e.name === 'Name'` or `switch (e.name)`; see `#tagged-errors`",
    });
    expect(row?.messages['noteErrorWire']).toEqual({
      what: 'This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`',
      fix: 'Check the wire format and write the encoder for the fields it needs by hand; see `#tagged-errors`',
    });
    expect(row?.fix).toBe('fix');
    expect(row?.needs).toBe('syntax-subset');
  });

  it('[T-1317] migrate-cache has the hoist message, its other ids stay', () => {
    const row = rowOf('migrate-cache');
    expect(Object.keys(row?.messages ?? {}).sort()).toEqual([
      'autoCacheGet',
      'autoCacheMember',
      'autoMemo',
      'autoMemoHoist',
      'fallbackCacheMember',
      'fallbackCacheShape',
      'fallbackTtl',
    ]);
    expect(row?.messages['autoMemoHoist']).toEqual({
      what: 'A cache made inside an op is built again on every run',
      fix: 'Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`',
    });
    expect(row?.fix).toBe('fix');
  });

  it('[SP-17][T-1177] migrate-schedule has the idempotent-mark message, its other ids stay', () => {
    const row = rowOf('migrate-schedule');
    expect(Object.keys(row?.messages ?? {}).sort()).toEqual([
      'autoRepeat',
      'autoRetry',
      'autoRetryIdempotent',
      'fallbackDuration',
      'fallbackSchedule',
      'retryOnValue',
      'suggestRetryOnValue',
    ]);
    expect(row?.messages['autoRetryIdempotent']).toEqual({
      what: 'A retry around a deadline needs the `idempotent` mark',
      fix: 'Check that the call is safe to repeat, or remove the retry; see `#retry`',
    });
    expect(row?.messages['autoRetry']).toEqual({
      what: "Effect's schedule options map to explicit `retry` options",
      fix: 'Write `times`, `delay` or `policy`, and `retryOnError`; see `#retry`',
    });
    expect(row?.fix).toBe('fix');
  });

  it('[DL-50] name-your-ops shows the named form op<Spec>(name)', () => {
    const fix = fixOf('name-your-ops', 'unnamedOp');
    expect(fix).toContain("op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) =>");
    expect(fix).toContain("`traced('name', x)` only for an extra span");
    expect(whatOf('name-your-ops', 'unnamedOp')).toContain('`liveOps`');
    expect(fix).not.toContain("op('chargeCard')");
  });

  it('[DL-54] no-unsafe-transient names the flag and the statement-level deadlock', () => {
    const row = rowOf('no-unsafe-transient');
    expect(Object.keys(row?.messages ?? {}).sort()).toEqual([
      'transientNotLiteral',
      'transientUnjustified',
    ]);
    expect(whatOf('no-unsafe-transient', 'transientUnjustified')).toContain('`transient` flag');
    expect(whatOf('no-unsafe-transient', 'transientUnjustified')).toContain('one SQL statement');
    expect(fixOf('no-unsafe-transient', 'transientUnjustified')).toContain('whole transaction');
  });

  it('[DL-62] unwrap-at-edges says what to type inside an op and at an edge', () => {
    const fix = fixOf('unwrap-at-edges', 'unwrapInOp');
    expect(fix).toContain('`await use(sub)`');
    expect(fix).toContain('`unwrap(await run(op, deps, { signal }))`');
    expect(whatOf('unwrap-at-edges', 'unwrapInOp')).toContain('typed failure is lost');
  });

  it('[DL-58] no-underscore-tag shows the class, the comparison and the recover key', () => {
    const fix = fixOf('no-underscore-tag', 'underscoreTag');
    expect(fix).toContain("class NotFound extends NamedError('NotFound')<{ id: string }> {}");
    expect(fix).toContain("`e.name === 'NotFound'`");
    expect(fix).toContain('key `recover` by `name`');
  });

  it('[G8-EA-07][T-1139] no-unused-deps is a built row in recommended, strict and migrate-from-effect with its own messages', () => {
    const row = rowOf('no-unused-deps');
    expect(row?.status).toBe('built');
    expect(row?.kind).toBe('enforce');
    expect(row?.presets).toEqual(['recommended', 'strict', 'migrate-from-effect']);
    expect(Object.keys(row?.messages ?? {})).not.toContain('found');
    for (const preset of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(membersOf(preset)).toContain('no-unused-deps');
    }
    expect(registeredNames).toContain('no-unused-deps');
  });

  it('[DL-123] no-renamed-api is a built row in recommended, strict and migrate-from-effect with the renamedApi message', () => {
    const row = rowOf('no-renamed-api');
    expect(row).toMatchObject({
      status: 'built',
      kind: 'enforce',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      engine: 'L1',
      presets: ['recommended', 'strict', 'migrate-from-effect'],
    });
    expect(Object.keys(row?.messages ?? {})).toEqual(['renamedApi']);
    expect(row?.messages['renamedApi']?.fix).toMatch(/^Write /);
    for (const preset of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(membersOf(preset)).toContain('no-renamed-api');
    }
    expect(registeredNames).toContain('no-renamed-api');
  });

  it('[Q17 Q87] no-retry-if is a built type-aware row in recommended, strict, migrate-from-effect and typed', () => {
    const row = rowOf('no-retry-if');
    expect(row).toMatchObject({
      status: 'built',
      kind: 'enforce',
      severity: 'error',
      needs: 'types',
      fix: 'fix',
      engine: 'L2',
      presets: ['recommended', 'strict', 'migrate-from-effect', 'typed'],
      docRow: 'lint-and-tooling-plan §3.1 #21',
      goal: 'Failures are retried through `retryOnError`, values through `retryIf` (QG-12, type-aware)',
    });
    expect(Object.keys(row?.messages ?? {})).toEqual([
      'retryIfTakesError',
      'retryIfDoesNotFitRetryOnError',
      'retryOnErrorAlreadySet',
    ]);
    for (const preset of ['recommended', 'strict', 'migrate-from-effect', 'typed'] as const) {
      expect(membersOf(preset)).toContain('no-retry-if');
    }
    expect(registeredNames).toContain('no-retry-if');
  });

  it('[texts-only] severity, needs, fix, engine and letter of the other touched rows stay as before (exceptional)', () => {
    const before: Readonly<Record<string, readonly [string, string, string, string]>> = {
      'no-nonexhaustive-switch': ['warn', 'syntax', 'fix', 'L1'],
      'no-duplicate-error-name': ['error', 'syntax', 'none', 'L1+L3'],
      'no-instanceof-failure': ['error', 'syntax-subset', 'fix', 'L1'],
      'no-name-class-mismatch': ['error', 'syntax', 'suggestion', 'L1'],
      'no-tag-on-data': ['warn', 'types', 'none', 'L2'],
      'no-unfiltered-retry': ['warn', 'syntax', 'none', 'L1'],
      'no-catch-all-in-op': ['error', 'syntax-subset', 'suggestion', 'L1'],
      'name-your-ops': ['error', 'syntax', 'suggestion', 'L1'],
      'no-unsafe-transient': ['error', 'syntax-subset', 'none', 'L1'],
      'unwrap-at-edges': ['error', 'syntax-subset', 'suggestion', 'L1'],
      'no-underscore-tag': ['error', 'syntax', 'fix', 'L1'],
    };
    for (const [id, [severity, needs, fix, engine]] of Object.entries(before)) {
      const row = rowOf(id);
      expect([row?.severity, row?.needs, row?.fix, row?.engine], id).toEqual([
        severity,
        needs,
        fix,
        engine,
      ]);
    }
  });
});

describe('catalogue message contracts', () => {
  it('[catalogue] every listed row has exactly the message ids and texts of its feature contract', () => {
    const ids = Object.keys(MESSAGE_CONTRACTS);
    expect(ids.length).toBeGreaterThanOrEqual(46);
    for (const id of ids) {
      const found = rowOf(id);
      expect(found, id).toBeDefined();
      const expected = MESSAGE_CONTRACTS[id] ?? {};
      expect(Object.keys(found?.messages ?? {}).sort(), id).toEqual(Object.keys(expected).sort());
      for (const [messageId, [what, fix]] of Object.entries(expected)) {
        expect(found?.messages[messageId], `${id}.${messageId}`).toEqual({
          what,
          fix,
        });
      }
    }
  });

  it('[catalogue] no enforce row keeps the placeholder message id found (exceptional)', () => {
    const enforce = CATALOGUE.filter((row) => row.kind === 'enforce');
    expect(enforce.length).toBeGreaterThan(0);
    for (const row of enforce) expect(Object.keys(row.messages), row.id).not.toContain('found');
  });

  it('[catalogue] writes data placeholders as {{name}} and every placeholder has a closing brace pair (invalid forms)', () => {
    for (const row of CATALOGUE) {
      for (const message of Object.values(row.messages)) {
        for (const text of [message.what, message.fix]) {
          expect(text.replaceAll(/\{\{\w+\}\}/g, '').includes('{{'), row.id).toBe(false);
        }
      }
    }
    expect(messagesOf('no-platform-duplicate')['platformDuplicate']).toBe(
      '`{{name}}` from `{{module}}` duplicates a function the platform already has. Fix: use `{{platform}}`',
    );
  });
});

describe('no-comments row', () => {
  it('[NC-16] is one built enforce row with the five message ids of the DL-216 rule, in the rules record', () => {
    const found = rowOf('no-comments');
    expect(found?.kind).toBe('enforce');
    expect(Object.keys(found?.messages ?? {})).toEqual([
      'comment',
      'workaroundTarget',
      'directiveReason',
      'docNotPublic',
      'docShape',
    ]);
    expect(CATALOGUE.filter((row) => row.id === 'no-comments')).toHaveLength(1);
    expect(Object.keys(rules)).toContain('no-comments');
  });
});

describe('catalogue row attributes', () => {
  for (const [id, expected] of Object.entries(ATTRIBUTES)) {
    it(`[catalogue] row ${id} has the attributes the plan lists`, () => {
      const found = rowOf(id);
      expect(found, id).toBeDefined();
      const actual: Readonly<Record<string, unknown>> = { ...found };
      for (const [key, value] of Object.entries(expected))
        expect(actual[key], `${id}.${key}`).toEqual(value);
    });
  }

  it('[catalogue] repo-only rows are in the internal preset only', () => {
    for (const id of REPO_ONLY_IDS) {
      const found = rowOf(id);
      expect(found?.presets, id).toEqual(['internal']);
      for (const preset of ['recommended', 'strict', 'migrate-from-effect']) {
        expect(found?.presets, `${id} in ${preset}`).not.toContain(preset);
      }
    }
  });

  it('[T-1139] the promoted H7 rows carry the preset letters of the plan', () => {
    const recommended = ['recommended', 'strict', 'migrate-from-effect'];
    expect(rowOf('race-semantics')?.presets).toEqual(['migrate-from-effect']);
    expect(rowOf('unwrap-at-edges')?.presets).toEqual(recommended);
    expect(rowOf('no-underscore-tag')?.presets).toEqual(recommended);
    expect(rowOf('no-unused-deps')?.presets).toEqual(recommended);
    expect(rowOf('no-conflicting-dep-names')?.presets).toEqual([...recommended, 'typed']);
  });

  it('[catalogue] borrowed rows are built config-only rows and keep their kind', () => {
    for (const id of [
      'consistent-type-imports',
      'no-floating-promises',
      'no-misused-promises',
      'no-namespace',
    ]) {
      expect(rowOf(id)?.kind, id).toBe('borrowed');
      expect(rowOf(id)?.status, id).toBe('built');
    }
  });
});

describe('catalogue presets', () => {
  it('[catalogue] every preset member exists as a built row', () => {
    for (const preset of PRESETS) {
      for (const id of membersOf(preset)) {
        const row = rowOf(id);
        expect(row?.status).toBe('built');
        expect(row?.presets).toContain(preset);
      }
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules', () => {
    const members = presetMembers('migrate-from-effect');
    const builtMigrate = CATALOGUE.filter(
      (row) => row.kind === 'migrate' && row.status === 'built',
    );
    expect(builtMigrate.length).toBeGreaterThan(0);
    for (const row of builtMigrate) expect(members).toContain(row.id);
    for (const id of ['no-effect-import', ...CK05_IDS]) {
      const row = rowOf(id);
      expect(row?.presets).toContain('migrate-from-effect');
      if (row?.status === 'built') expect(members).toContain(id);
    }
  });

  it('[catalogue] recommended contains no migrate row', () => {
    for (const id of presetMembers('recommended')) {
      expect(rowOf(id)?.kind).not.toBe('migrate');
    }
    for (const row of CATALOGUE) {
      if (row.kind === 'migrate') expect(row.presets).not.toContain('recommended');
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] backlog rows have status backlog and are in no generated preset (exceptional)', () => {
    const backlog = CATALOGUE.filter((row) => row.status === 'backlog');
    expect(backlog.length).toBeGreaterThan(0);
    for (const preset of PRESETS) {
      const members = membersOf(preset);
      for (const row of backlog) expect(members).not.toContain(row.id);
    }
  });
});

describe('catalogue renames', () => {
  for (const [id, oldName] of RENAMES) {
    it(`[catalogue] records ${oldName} as renamedFrom of ${id}`, () => {
      expect(rowOf(id)?.renamedFrom).toBe(oldName);
    });
  }
});

describe('formatFinding', () => {
  const base: Finding = {
    severity: 'error',
    rule: '@better-effect/no-floating-op',
    file: 'src/pay.ts',
    line: 12,
    col: 3,
    what: 'result of use(...) is dropped, so its failure is lost',
    fix: 'put await in front of it',
    autofix: true,
  };

  it('[catalogue] formats an error with an autofix suffix', () => {
    expect(formatFinding(base)).toBe(
      'error @better-effect/no-floating-op src/pay.ts:12:3 result of use(...) is dropped, so its failure is lost | fix: put await in front of it | autofix: better-effect check --fix',
    );
  });

  it('[DL-49] an autofixable finding names the full command', () => {
    expect(AUTOFIX_SUFFIX).toBe(' | autofix: better-effect check --fix');
    expect(formatFinding(base).endsWith(' | autofix: better-effect check --fix')).toBe(true);
  });

  it('[PC-115] no catalogue text names the old short command', () => {
    const oldCommand = /(^|[^\w./@-])be (check|upgrade|bench|report|--)/;
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .filter(([, message]) => oldCommand.test(message.what) || oldCommand.test(message.fix))
        .map(([id]) => `${row.id}.${id}`),
    );
    expect(offenders).toEqual([]);
  });

  it('[T-1289] onExit appears only inside a code span that contains scope(', () => {
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .flatMap(([id, message]) => [
          [`${row.id}.${id}.what`, message.what],
          [`${row.id}.${id}.fix`, message.fix],
        ])
        .filter(([, text]) => /\bonExit\b/.test(text ?? ''))
        .filter(([, text]) => {
          const spans = (text ?? '').match(/`[^`]*`/g) ?? [];
          return spans.some((span) => /\bonExit\b/.test(span) && !span.includes('scope('));
        })
        .map(([where]) => where),
    );
    expect(offenders).toEqual([]);
  });

  it('[T-1289] the explicit-scope-exit fixes show the whole scope call', () => {
    expect(fixOf('explicit-scope-exit', 'missingOnExit')).toBe(
      "Pass `scope(fn, { onExit: 'abort' })` (aborts children still running, then waits, like Effect) or `scope(fn, { onExit: 'join' })` (waits for them)",
    );
    expect(fixOf('explicit-scope-exit', 'addOnExitAbort')).toBe(
      "State `scope(fn, { onExit: 'abort' })`",
    );
    expect(fixOf('explicit-scope-exit', 'addOnExitJoin')).toBe(
      "State `scope(fn, { onExit: 'join' })`",
    );
    expect(whatOf('explicit-scope-exit', 'missingOnExit')).toBe(
      'A `scope(...)` call does not state how it ends its children, so that is a silent default',
    );
  });

  it('[T-1289] the span check catches onExit outside a scope( span (exceptional)', () => {
    const spans = "State `onExit: 'abort'`".match(/`[^`]*`/g) ?? [];
    expect(spans.some((span) => /\bonExit\b/.test(span) && !span.includes('scope('))).toBe(true);
  });

  it('[T-1167] migrate-run autoRunExit names the flat result and the four kinds', () => {
    expect(whatOf('migrate-run', 'autoRunExit')).toBe(
      'The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`',
    );
    expect(fixOf('migrate-run', 'autoRunExit')).toBe(
      'Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`',
    );
  });

  it('[T-1316] migrate-run fallbackFlipTag says the flip is not awaited and names the failure read', () => {
    expect(whatOf('migrate-run', 'fallbackFlipTag')).toBe(
      'The flipped failure is not awaited where it is run, so no failure read can be written',
    );
    expect(fixOf('migrate-run', 'fallbackFlipTag')).toBe(
      "Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`",
    );
  });

  it('[T-1316] migrate-run fallbackRunSync names both edits', () => {
    expect(whatOf('migrate-run', 'fallbackRunSync')).toBe(
      'An op is async and cannot be run synchronously',
    );
    expect(fixOf('migrate-run', 'fallbackRunSync')).toBe(
      'Make the caller async and write `unwrap(await run(op, {}))`, or, when the operand is a plain function, call it directly; see `#running`',
    );
  });

  it('[T-1316] no migrate-run fix asks for a hand-written failure tag (exceptional)', () => {
    expect(fixOf('migrate-run', 'fallbackFlipTag')).not.toMatch(/expectFailure|'Tag'/);
    expect("Write `expectFailure(await run(op, {}), 'Tag')` yourself").toMatch(
      /expectFailure|'Tag'/,
    );
  });

  it('[T-1167] migrate-error-handling fallbacks name the kinds and the members of the result', () => {
    expect(fixOf('migrate-error-handling', 'fallbackExitUsage')).toBe(
      'Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`',
    );
    expect(fixOf('migrate-error-handling', 'fallbackCause')).toBe(
      'Switch on `kind` of the result and read `error`, `defect`, `reason` or `errors` yourself; see `#compensation-settle`',
    );
  });

  it('[T-1311] migrate-services autoLayerReturnType says why the annotation goes', () => {
    expect(whatOf('migrate-services', 'autoLayerReturnType')).toBe(
      'A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory',
    );
    expect(fixOf('migrate-services', 'autoLayerReturnType')).toBe(
      'Drop the annotation and let the type be inferred; see `#services-wire`',
    );
  });

  it('[T-1312] migrate-services autoLayerParamType says why the parameter type changes', () => {
    expect(whatOf('migrate-services', 'autoLayerParamType')).toBe(
      'A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments',
    );
    expect(fixOf('migrate-services', 'autoLayerParamType')).toBe(
      'Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`',
    );
  });

  it('[T-1180] migrate-services autoManagedRuntime keeps a failed build memoised and unwraps the run', () => {
    expect(whatOf('migrate-services', 'autoManagedRuntime')).toBe(
      'A managed runtime is a `wire` handle, built lazily on first use',
    );
    expect(fixOf('migrate-services', 'autoManagedRuntime')).toBe(
      'Use `wire(factories, { retryFailedBuild: false })` and `unwrap(await run(op, deps))`; see `#services-wire`',
    );
  });

  it('[T-1167] no catalogue text names an Outcome type', () => {
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .filter(
          ([, message]) => /\bOutcome\b/.test(message.what) || /\bOutcome\b/.test(message.fix),
        )
        .map(([id]) => `${row.id}.${id}`),
    );
    expect(offenders).toEqual([]);
  });

  it('[T-1167] the Outcome check catches the word in a text (exceptional)', () => {
    expect(/\bOutcome\b/.test('returns a flat Outcome')).toBe(true);
    expect(/\bOutcome\b/.test('returns a flat result read by `kind`')).toBe(false);
  });

  it('[catalogue] formats a warning without the autofix suffix', () => {
    const warning: Finding = {
      ...withFix(base, 'a number under 50 is passed as milliseconds', 'write the value in ms'),
      severity: 'warn',
      rule: '@better-effect/no-suspicious-duration',
      autofix: false,
    };
    expect(formatFinding(warning)).toBe(
      'warn @better-effect/no-suspicious-duration src/pay.ts:12:3 a number under 50 is passed as milliseconds | fix: write the value in ms',
    );
  });

  it('[catalogue] formats a package check in package.json at line 0 (valid)', () => {
    const packageFinding: Finding = {
      severity: 'error',
      rule: 'publint',
      file: 'package.json',
      line: 0,
      col: 0,
      what: 'exports "./dev" has no "types" condition',
      fix: 'add "types" first in that export block',
      autofix: false,
    };
    expect(formatFinding(packageFinding)).toBe(
      'error publint package.json:0:0 exports "./dev" has no "types" condition | fix: add "types" first in that export block',
    );
  });

  it('[catalogue] rejects a severity outside the union at compile time', () => {
    const invalid: Finding = {
      ...base,
      // @ts-expect-error severity must be "error" or "warn"
      severity: 'info',
    };
    expect(invalid.severity).toBe('info');
    expect(formatFinding({ ...base, severity: 'warn' }).startsWith('warn ')).toBe(true);
  });
});
