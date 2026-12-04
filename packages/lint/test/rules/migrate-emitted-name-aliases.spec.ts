/*
Feature: every better-effect name a fixer writes is aliased when the file declares it (T-1339, follow-up of T-1337)
  As the migration codemod
  I want every call a fixer writes for a better-effect function to use a name the file does not already use
  So that a local `map`, `op`, `wire` or `all` is never shadowed or called by accident

  Background:
    Given the file src/sample.ts
    And the alias of a name `x` is `xOp` (`xOp2`, `xOp3`, ... when that is taken as well)
    And the name a fixer writes is decided once per file by emittedName (T-1337)

  Scenario: the combinator names are aliased (migrate-combinators)
    Given a file that declares `map`, `provide`, `orElse` or `op`
    When Effect.as, Effect.map, Effect.provideService, Effect.ignore or Effect.succeed is fixed
    Then the output calls `mapOp`, `provideOp`, `orElseOp` or `opOp('a')`

  Scenario: the concurrency names are aliased (migrate-concurrency)
    Given a file that declares `all`, `map`, `any` or `timeout`
    When forEach (also with discard), race or timeout is fixed
    Then the output calls `allOp`, `mapOp(allOp(...))`, `anyOp` or `timeoutOp`

  Scenario: the error handling names are aliased (migrate-error-handling)
    Given a file that declares `orElse`, `recover`, `mapError`, `asResult`, `settle` or `op`
    When catchAll, catchTags, mapError, result, catchCause or catchIf is fixed
    Then the output calls the alias of each (`settleOp` and `opOp` inside the body of a catchCause)

  Scenario: the resource names are aliased (migrate-resources)
    Given a file that declares `resource`, `shield`, `settle` or `op`
    When acquireUseRelease, ensuring or an ignoring release is fixed
    Then the output calls `resourceOp`, `shieldOp`, `settleOp(shieldOp(...))` and `opOp<...>`

  Scenario: the logging names are aliased (migrate-logging)
    Given a file that declares `op` or `provide`
    When Effect.log or Effect.annotateLogs is fixed
    Then the output calls `opOp<...>` and `provideOp`

  Scenario: the cache, schedule and tagged error names are aliased
    Given a file that declares `memo`, `retry`, `repeat`, `exponential`, `idempotent` or `NamedError`
    When Cache.make, Effect.retry (also over a deadline), Effect.repeat, Schedule.exponential or Data.TaggedError is fixed
    Then the output calls `memoOp`, `retryOp`, `repeatOp`, `exponentialOp`, `idempotentOp` or `NamedErrorOp`

  Scenario: the run, time, services, gen and promise names are aliased
    Given a file that declares `expectOk`, `expectFailure`, `provide`, `op`, `wire`, `fakeClock`, `unwrap` or `airlock`
    When migrate-run, migrate-time, migrate-services, migrate-gen or migrate-promise-interop fixes it
    Then the output calls the alias of each name the file declares

  Scenario: a name the file does not declare keeps its plain spelling
    Given a file with no `map` declaration
    Then Effect.as is fixed to `map(load, () => 1)`

  Scenario: an existing import of the export under another name is reused
    Given the file imports `map as mapOp` from @better-effect/core and declares `map`
    Then the fixer writes `mapOp` and migrate-imports adds nothing

  Scenario: the alias is already taken, or a parameter has the name (exceptional)
    Given the file declares `all` and `allOp`, or a nested function takes a parameter `all`
    Then the emitted name is `allOp2`, or `allOp`

  Scenario: migrate-imports imports each alias as the name it stands for
    Given unbound `mapOp`, `retryOp`, `memoOp`, `wireOp`, `fakeClockOp` and `expectOkOp`
    Then each is imported as `<name> as <alias>` from the package that exports the name, or merged into an existing declaration

  Scenario: an alias of an unknown or type-only name is not imported (invalid)
    Given an unbound `fooOp`, `ResultOp` or `OpOp`
    Then migrate-imports reports nothing

  Scenario: a recognizer accepts the alias as the name (isEmitted)
    Given `isEmitted(name, base)`
    Then it is true for `base`, `baseOp` and `baseOp2` and false for anything else

  Scenario: the migrated file runs (real codemod)
    Given a file with local `map`, `op` and `wire` bindings and an Effect program that needs all three core names
    When the codemod runs and the migrated file is executed
    Then it prints the result of the program and the values of the three local bindings, and a second run changes nothing

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const EFFECT = "import { Effect } from 'effect';";
const FILENAME = 'src/sample.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const combinatorsInvalid: InvalidCase[] = [
  {
    name: '[T-1339] map: Effect.as',
    code: lines(EFFECT, 'const map = 1;', 'export const a = Effect.as(load, 1);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const map = 1;', 'export const a = mapOp(load, () => 1);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] map: Effect.map renamed',
    code: lines(EFFECT, 'const map = 1;', 'export const a = Effect.map(load, f);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const map = 1;', 'export const a = mapOp(load, f);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] provide: provideService',
    code: lines(
      EFFECT,
      'const provide = 1;',
      'export const a = Effect.provideService(load, Db, impl);',
    ),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const provide = 1;', 'export const a = provideOp(load, { db: impl });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] orElse: ignore',
    code: lines(EFFECT, 'const orElse = 1;', 'export const a = Effect.ignore(load);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const orElse = 1;', 'export const a = orElseOp(load, () => undefined);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] op: succeed',
    code: lines(EFFECT, 'const op = 1;', 'export const a = Effect.succeed(1);'),
    errors: [report('autoOp')],
    output: lines(EFFECT, 'const op = 1;', "export const a = opOp('a')(async () => 1);"),
    filename: FILENAME,
  },
  {
    name: '[T-1339] no clash keeps map',
    code: lines(EFFECT, 'export const a = Effect.as(load, 1);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'export const a = map(load, () => 1);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] import reuse',
    code: lines(
      "import { map as mapOp } from '@better-effect/core';",
      EFFECT,
      'const map = 1;',
      'export const a = Effect.as(load, 1);',
    ),
    errors: [report('autoCombinator')],
    output: lines(
      "import { map as mapOp } from '@better-effect/core';",
      EFFECT,
      'const map = 1;',
      'export const a = mapOp(load, () => 1);',
    ),
    filename: FILENAME,
  },
];

const concurrencyInvalid: InvalidCase[] = [
  {
    name: '[T-1339] all',
    code: lines(EFFECT, 'const all = 1;', 'Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: lines(EFFECT, 'const all = 1;', 'allOp(xs.map(f), { concurrency: 1 });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] all+map discard',
    code: lines(
      EFFECT,
      'const all = 1;',
      'const map = 2;',
      'Effect.forEach(xs, f, { discard: true });',
    ),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'const all = 1;',
      'const map = 2;',
      'mapOp(allOp(xs.map(f), { concurrency: 1 }), () => undefined);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] any',
    code: lines(EFFECT, 'const any = 1;', 'Effect.race(a, b);'),
    errors: [report('autoAny')],
    output: lines(EFFECT, 'const any = 1;', 'anyOp([a, b]);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] timeout',
    code: lines(
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'Effect.timeout(send, Duration.seconds(2));',
    ),
    errors: [report('autoTimeout')],
    output: lines(
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'timeoutOp(send, 2_000);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] alias taken',
    code: lines(EFFECT, 'const all = 1;', 'const allOp = 2;', 'Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'const all = 1;',
      'const allOp = 2;',
      'allOp2(xs.map(f), { concurrency: 1 });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] nested param',
    code: lines(
      EFFECT,
      'export const call = (all: () => void) => all();',
      'Effect.forEach(xs, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'export const call = (all: () => void) => all();',
      'allOp(xs.map(f), { concurrency: 1 });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] import reuse timeout',
    code: lines(
      "import { timeout as timeoutOp } from '@better-effect/core';",
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'Effect.timeout(send, Duration.seconds(2));',
    ),
    errors: [report('autoTimeout')],
    output: lines(
      "import { timeout as timeoutOp } from '@better-effect/core';",
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'timeoutOp(send, 2_000);',
    ),
    filename: FILENAME,
  },
];

const errorHandlingInvalid: InvalidCase[] = [
  {
    name: '[T-1339] orElse',
    code: lines(EFFECT, 'const orElse = 1;', 'Effect.catchAll(load, handle);'),
    errors: [report('autoOrElse')],
    output: lines(EFFECT, 'const orElse = 1;', 'orElseOp(load, handle);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] recover',
    code: lines(
      EFFECT,
      'const recover = 1;',
      'Effect.catchTags(load, { Missing: () => reply(400) });',
    ),
    errors: [report('autoRecover')],
    output: lines(EFFECT, 'const recover = 1;', 'recoverOp(load, { Missing: () => reply(400) });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] mapError',
    code: lines(EFFECT, 'const mapError = 1;', 'Effect.mapError(load, wrap);'),
    errors: [report('autoMapError')],
    output: lines(EFFECT, 'const mapError = 1;', 'mapErrorOp(load, wrap);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] asResult',
    code: lines(EFFECT, 'const asResult = 1;', 'Effect.result(load);'),
    errors: [report('autoAsResult')],
    output: lines(EFFECT, 'const asResult = 1;', 'asResultOp(load);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] settle+op catchCause',
    code: lines(
      "import { Cause, Effect } from 'effect';",
      'const settle = 1;',
      'const op = 2;',
      'export const guarded = Effect.catchCause(load, (cause) => Effect.gen(function* () { yield* cleanup(Cause.squash(cause)); return yield* Effect.fail(new Failed()); }));',
    ),
    errors: [report('autoSettleBody')],
    output: lines(
      "import { Cause, Effect } from 'effect';",
      'const settle = 1;',
      'const op = 2;',
      "export const guarded = opOp('guarded')(async ({ use }) => {",
      '  const o = await use(settleOp(load));',
      "  if (o.kind === 'ok') return o.value;",
      "  return await use(Effect.gen(function* () { yield* cleanup(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error); return yield* Effect.fail(new Failed()); }));",
      '});',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] orElse+op catchIf',
    code: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      'Effect.catchIf(load, isMissing, recoverMissing);',
    ),
    errors: [report('autoCatchIf')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      "orElseOp(load, (e) => opOp<{ errors: ErrorOf<typeof load> | ErrorOf<ReturnType<typeof recoverMissing>> }>('sample_L4')(async ({ use, fail }) => (isMissing(e) ? await use(recoverMissing(e)) : fail(e))));",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] several names one file',
    code: lines(
      EFFECT,
      'const orElse = 1;',
      'const recover = 2;',
      'const mapError = 3;',
      'Effect.catchAll(load, handle);',
      'Effect.catchTags(load, { Missing: () => reply(400) });',
      'Effect.mapError(load, wrap);',
    ),
    errors: [report('autoOrElse'), report('autoRecover'), report('autoMapError')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      'const recover = 2;',
      'const mapError = 3;',
      'orElseOp(load, handle);',
      'recoverOp(load, { Missing: () => reply(400) });',
      'mapErrorOp(load, wrap);',
    ),
    filename: FILENAME,
  },
];

const resourcesInvalid: InvalidCase[] = [
  {
    name: '[T-1339] resource+op acquireUseRelease',
    code: lines(
      EFFECT,
      'const resource = 1;',
      'const op = 2;',
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: lines(
      EFFECT,
      'const resource = 1;',
      'const op = 2;',
      "opOp<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L4')(async ({ use }) => {",
      '  await using f = await use(resourceOp(open, (f2) => { f2.close(); }));',
      '  return await use(read(f.value));',
      '});',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] shield ensuring',
    code: lines(
      EFFECT,
      'const shield = 1;',
      'export const guarded = Effect.ensuring(work, cleanup);',
    ),
    errors: [report('autoEnsuring')],
    output: lines(
      EFFECT,
      'const shield = 1;',
      "export const guarded = op<{ errors: ErrorOf<typeof work>; deps: Deps<typeof work> & Deps<typeof cleanup> }>('guarded')(async ({ use }) => {",
      '  try { return await use(work); } finally { await use(shieldOp(cleanup)); }',
      '});',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] settle+shield release',
    code: lines(
      EFFECT,
      'const settle = 1;',
      'const shield = 2;',
      'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(removeDir(dir)));',
    ),
    errors: [report('autoResource')],
    output: lines(
      EFFECT,
      'const settle = 1;',
      'const shield = 2;',
      "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L4')(async ({ use }) => {",
      '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settleOp(shieldOp(removeDir(dir2)))); }));',
      '  return await use(write(dir.value));',
      '});',
    ),
    filename: FILENAME,
  },
];

const loggingInvalid: InvalidCase[] = [
  {
    name: '[T-1339] op log',
    code: lines(EFFECT, 'const op = 1;', "export const a = Effect.log('hello');"),
    errors: [report('autoLog')],
    output: lines(
      EFFECT,
      'const op = 1;',
      "export const a = opOp<{ deps: { log: MigratedLogger } }>('a')(async ({ deps }) => { deps.log.info('hello'); });",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] provide annotateLogs',
    code: lines(
      EFFECT,
      'const provide = 1;',
      'export const b = Effect.annotateLogs(work, { user: id });',
    ),
    errors: [report('autoLogChild')],
    output: lines(
      EFFECT,
      'const provide = 1;',
      "export const b = op<{ errors: ErrorOf<typeof work>; deps: Deps<typeof work> & { log: MigratedLogger } }>('b')(async ({ use, deps }) => {",
      '  return await use(provideOp(work, { log: deps.log.child({ user: id }) }));',
      '});',
    ),
    filename: FILENAME,
  },
];

const cacheInvalid: InvalidCase[] = [
  {
    name: '[T-1339] memo',
    code: lines(
      "import { Cache, Effect } from 'effect';",
      'const memo = 1;',
      "export const cache = Cache.make({ capacity: 10, timeToLive: '1 minute', lookup: (k: string) => load(k) });",
    ),
    errors: [report('autoMemo')],
    output: lines(
      "import { Cache, Effect } from 'effect';",
      'const memo = 1;',
      'export const cache = memoOp((k: string) => load(k), { key: (k) => k, capacity: 10, ttl: 60_000 });',
    ),
    filename: FILENAME,
  },
];

const scheduleInvalid: InvalidCase[] = [
  {
    name: '[T-1339] retry',
    code: lines(EFFECT, 'const retry = 1;', 'Effect.retry(send, { times: 3 });'),
    errors: [report('autoRetry')],
    output: lines(
      EFFECT,
      'const retry = 1;',
      'retryOp(send, { times: 3, retryOnError: () => true });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] repeat',
    code: lines(EFFECT, 'const repeat = 1;', 'Effect.repeat(poll, { times: 3 });'),
    errors: [report('autoRepeat')],
    output: lines(EFFECT, 'const repeat = 1;', 'repeatOp(poll, { times: 3 });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] exponential',
    code: lines(
      "import { Effect, Schedule } from 'effect';",
      'const exponential = 1;',
      "Effect.retry(send, { schedule: Schedule.exponential('100 millis') });",
    ),
    errors: [report('autoRetry')],
    output: lines(
      "import { Effect, Schedule } from 'effect';",
      'const exponential = 1;',
      'retry(send, { policy: exponentialOp({ base: 100, factor: 2 }), retryOnError: () => true });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] idempotent',
    code: lines(
      "import { timeout } from '@better-effect/core';",
      EFFECT,
      'const idempotent = 1;',
      'Effect.retry(timeout(x, 500), { times: 3 });',
    ),
    errors: [report('autoRetryIdempotent')],
    output: lines(
      "import { timeout } from '@better-effect/core';",
      EFFECT,
      'const idempotent = 1;',
      'retry(idempotentOp(timeout(x, 500)), { times: 3, retryOnError: () => true });',
    ),
    filename: FILENAME,
  },
];

const taggedErrorInvalid: InvalidCase[] = [
  {
    name: '[T-1339] NamedError',
    code: lines(
      "import { Data } from 'effect';",
      'const NamedError = 1;',
      "export class NotFound extends Data.TaggedError('NotFound')<{ id: string }> {}",
    ),
    errors: [report('autoTaggedError')],
    output: lines(
      "import { Data } from 'effect';",
      'const NamedError = 1;',
      "export class NotFound extends NamedErrorOp('NotFound')<{ id: string }> {}",
    ),
    filename: FILENAME,
  },
];

const runInvalid: InvalidCase[] = [
  {
    name: '[T-1339] expectOk',
    code: lines(
      EFFECT,
      'const expectOk = 1;',
      'await expect(Effect.runPromise(p)).rejects.toThrow(/x/);',
    ),
    errors: [report('autoRun')],
    output: lines(
      EFFECT,
      'const expectOk = 1;',
      'await expect(run(p, {}).then(expectOkOp)).rejects.toThrow(/x/);',
    ),
    filename: 'src/sample.test.ts',
  },
  {
    name: '[T-1339] expectFailure',
    code: lines(
      EFFECT,
      'const expectFailure = 1;',
      'const error = await Effect.runPromise(Effect.flip(write));',
      'expect(error).toBeInstanceOf(SecretWriteFailed);',
    ),
    errors: [report('autoRun')],
    output: lines(
      EFFECT,
      'const expectFailure = 1;',
      "const error = expectFailureOp(await run(write, {}), 'SecretWriteFailed');",
      'expect(error).toBeInstanceOf(SecretWriteFailed);',
    ),
    filename: 'src/sample.test.ts',
  },
  {
    name: '[T-1339] provide standalone',
    code: lines(EFFECT, 'const provide = 1;', 'export const withDeps = Effect.provide(p, deps);'),
    errors: [report('autoRunProvide')],
    output: lines(EFFECT, 'const provide = 1;', 'export const withDeps = provideOp(p, deps);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] op provide wire factory',
    code: lines(
      "import { run } from '@better-effect/core';",
      'const op = 1;',
      'const provide = 2;',
      'const wire = 3;',
      'const flaky = { store: () => impl };',
      'const r = await run(p, flaky);',
    ),
    errors: [report('autoRunFactoryDeps')],
    output: lines(
      "import { run } from '@better-effect/core';",
      'const op = 1;',
      'const provide = 2;',
      'const wire = 3;',
      'const flaky = { store: () => impl };',
      'const flakyWiring = wireOp(flaky, { retryFailedBuild: false });',
      "const r = await run(opOp<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L6')(async ({ use }) => use(provideOp(p, await use(flakyWiring.deps)))), {});",
    ),
    filename: FILENAME,
  },
];

const timeInvalid: InvalidCase[] = [
  {
    name: '[T-1339] op now',
    code: lines(
      "import { Clock } from 'effect';",
      'const op = 1;',
      'export const now = Clock.currentTimeMillis;',
    ),
    errors: [report('autoNow')],
    output: lines(
      "import { Clock } from 'effect';",
      'const op = 1;',
      "export const now = opOp('nowOp')(async ({ now }) => now());",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] op sleep',
    code: lines(EFFECT, 'const op = 1;', 'export const nap = Effect.sleep(100);'),
    errors: [report('autoDuration')],
    output: lines(
      EFFECT,
      'const op = 1;',
      "export const nap = opOp('nap')(async ({ sleep }) => { await sleep(100); });",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] fakeClock',
    code: lines(
      "import { Clock, Effect, Layer } from 'effect';",
      'const fakeClock = 1;',
      'const NOW_MS = Date.UTC(2026, 0, 1);',
      'const fixedClock = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.succeed(NOW_MS) });',
    ),
    errors: [report('autoFakeClock')],
    output: lines(
      "import { Clock, Effect, Layer } from 'effect';",
      'const fakeClock = 1;',
      'const NOW_MS = Date.UTC(2026, 0, 1);',
      "const fixedClock = fakeClockOp({ now: NOW_MS, sleep: 'real' });",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] fakeClock TestClock.layer',
    code: lines(
      "import { TestClock } from 'effect';",
      'const fakeClock = 1;',
      'export const clock = TestClock.layer();',
    ),
    errors: [report('autoFakeClock')],
    output: lines(
      "import { TestClock } from 'effect';",
      'const fakeClock = 1;',
      "export const clock = fakeClockOp({ sleep: 'virtual' });",
    ),
    filename: FILENAME,
  },
];

const servicesInvalid: InvalidCase[] = [
  {
    name: '[T-1339] wire op provide unwrap run',
    code: lines(
      "import { ManagedRuntime } from 'effect';",
      'const wire = 1;',
      'const op = 2;',
      'const provide = 3;',
      'const unwrap = 4;',
      'const rt = ManagedRuntime.make(AppLayer);',
      'await rt.runPromise(program);',
    ),
    errors: [report('autoManagedRuntime')],
    output: lines(
      "import { ManagedRuntime } from 'effect';",
      'const wire = 1;',
      'const op = 2;',
      'const provide = 3;',
      'const unwrap = 4;',
      'const rt = wireOp(AppLayer, { retryFailedBuild: false });',
      "unwrapOp(await run(opOp('sample_L7')(async ({ use }) => use(provideOp(program, await use(rt.deps)))), {}));",
    ),
    filename: FILENAME,
  },
];

const genInvalid: InvalidCase[] = [
  {
    name: '[T-1339] op gen',
    code: lines(
      EFFECT,
      'const op = 1;',
      'export const load2 = Effect.gen(function* () {',
      '  const x = yield* load;',
      '  return x;',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      EFFECT,
      'const op = 1;',
      "export const load2 = opOp<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>('load2')(async ({ use }) => {",
      '  const x = await use(load);',
      '  return x;',
      '});',
    ),
    filename: FILENAME,
  },
];

const promiseInteropInvalid: InvalidCase[] = [
  {
    name: '[T-1339] airlock tryPromise',
    code: lines(
      EFFECT,
      'const airlock = 1;',
      'export const p = Effect.tryPromise({ try: () => fetch(u), catch: (e) => new Failed(e) });',
    ),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'fetch' })],
    output: lines(
      EFFECT,
      'const airlock = 1;',
      'export const p = airlockOp({ classify: (e) => new Failed(e), retryOnError: false })(() => fetch(u));',
    ),
    filename: FILENAME,
  },
];

const importsValid: ValidCase[] = [
  {
    name: '[T-1339] an alias that is already imported is not imported again',
    code: lines(
      "import { map as mapOp } from '@better-effect/core';",
      'const map = 1;',
      'export const out = mapOp(a, f);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] unbound names that only look like an alias are left alone',
    code: lines('export const a = [ResultOp, fooOp, OpOp, AnyOpOp, ErrorOfOp];'),
    filename: FILENAME,
  },
];

const importsInvalid: InvalidCase[] = [
  {
    name: '[T-1339] the alias of every package family is imported as the name it stands for',
    code: lines(
      'const map = 1;',
      'const retry = 2;',
      'const memo = 3;',
      'const wire = 4;',
      'const fakeClock = 5;',
      'const expectOk = 6;',
      'export const out = [mapOp(a), allOp(b), retryOp(c), memoOp(d), wireOp(e), fakeClockOp(f), expectOkOp(g), NamedErrorOp(h)];',
    ),
    errors: [
      report('autoAddImport', {
        name: 'map as mapOp',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'all as allOp',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'retry as retryOp',
        source: '@better-effect/schedule',
      }),
      report('autoAddImport', {
        name: 'memo as memoOp',
        source: '@better-effect/cache',
      }),
      report('autoAddImport', {
        name: 'wire as wireOp',
        source: '@better-effect/wire',
      }),
      report('autoAddImport', {
        name: 'fakeClock as fakeClockOp',
        source: '@better-effect/test',
      }),
      report('autoAddImport', {
        name: 'expectOk as expectOkOp',
        source: '@better-effect/test',
      }),
      report('autoAddImport', {
        name: 'NamedError as NamedErrorOp',
        source: '@better-effect/core',
      }),
    ],
    output: lines(
      "import { NamedError as NamedErrorOp, all as allOp, map as mapOp } from '@better-effect/core';",
      "import { retry as retryOp } from '@better-effect/schedule';",
      "import { memo as memoOp } from '@better-effect/cache';",
      "import { wire as wireOp } from '@better-effect/wire';",
      "import { expectOk as expectOkOp, fakeClock as fakeClockOp } from '@better-effect/test';",
      'const map = 1;',
      'const retry = 2;',
      'const memo = 3;',
      'const wire = 4;',
      'const fakeClock = 5;',
      'const expectOk = 6;',
      'export const out = [mapOp(a), allOp(b), retryOp(c), memoOp(d), wireOp(e), fakeClockOp(f), expectOkOp(g), NamedErrorOp(h)];',
    ),
    filename: FILENAME,
  },
];

const BOTH = { hosts: ['eslint', 'oxlint'] } as const;
runRuleCases(
  'migrate-combinators',
  migrateCombinatorsRule,
  { valid: [], invalid: combinatorsInvalid },
  BOTH,
);
runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid: [], invalid: concurrencyInvalid },
  BOTH,
);
runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid: [], invalid: errorHandlingInvalid },
  BOTH,
);
runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid: [], invalid: resourcesInvalid },
  BOTH,
);
runRuleCases('migrate-logging', migrateLoggingRule, { valid: [], invalid: loggingInvalid }, BOTH);
runRuleCases('migrate-cache', migrateCacheRule, { valid: [], invalid: cacheInvalid }, BOTH);
runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid: [], invalid: scheduleInvalid },
  BOTH,
);
runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid: [], invalid: taggedErrorInvalid },
  BOTH,
);
runRuleCases('migrate-run', migrateRunRule, { valid: [], invalid: runInvalid }, BOTH);
runRuleCases('migrate-time', migrateTimeRule, { valid: [], invalid: timeInvalid }, BOTH);
runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid: [], invalid: servicesInvalid },
  BOTH,
);
runRuleCases('migrate-gen', migrateGenRule, { valid: [], invalid: genInvalid }, BOTH);
runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid: [], invalid: promiseInteropInvalid },
  BOTH,
);
runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: importsValid, invalid: importsInvalid },
  BOTH,
);
