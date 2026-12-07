import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';
import { EFFECT, FILENAME, lines } from '../support/emitted-name-aliases.ts';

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

const BOTH = { hosts: ['eslint', 'oxlint'] } as const;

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
