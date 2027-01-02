import type { SiteCase } from './site-case.ts';

export const CACHE_TO_IMPORTS_CASES: readonly SiteCase[] = [
  {
    rule: 'migrate-cache',
    messageId: 'autoBatch',
    code: "import { Effect, Request, RequestResolver } from 'effect';\nconst Users = RequestResolver.makeBatched((requests: User[]) => Effect.forEach(requests, (r) => Request.completeEffect(r, load(r))));",
  },
  {
    rule: 'migrate-cache',
    messageId: 'autoBatchCall',
    code: "import { Effect } from 'effect';\nconst Users = batch(loader);\nEffect.request(key, Users);",
  },
  {
    rule: 'migrate-cache',
    messageId: 'fallbackRequestCall',
    code: "import { Effect } from 'effect';\nEffect.request(key, Users);",
  },
  {
    rule: 'migrate-cache',
    messageId: 'fallbackResolver',
    code: "import { RequestResolver } from 'effect';\nRequestResolver.makeBatched(load);",
  },
  {
    rule: 'migrate-cache',
    messageId: 'autoCacheGet',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nCache.get(cache, 'active');",
  },
  {
    rule: 'migrate-cache',
    messageId: 'autoCacheMember',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nCache.invalidate(c, k);\nCache.invalidateAll(c);",
  },
  {
    rule: 'migrate-cache',
    messageId: 'autoMemoHoist',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nconst program = op()(async ({ use }) => {\n  const cache = await use(Cache.make({ lookup, capacity: 2 }));\n  return await use(cache('a'));\n});",
  },
  {
    rule: 'migrate-cache',
    messageId: 'autoMemo',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nconst c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });",
  },
  {
    rule: 'migrate-cache',
    messageId: 'fallbackCacheMember',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nCache.refresh(c, k);\nCache.set(c, k, v);",
  },
  {
    rule: 'migrate-cache',
    messageId: 'fallbackTtl',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nCache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });",
  },
  {
    rule: 'migrate-combinators',
    messageId: 'autoBody',
    code: "import { Effect } from 'effect';\nconst t = Effect.andThen(a, next);",
  },
  {
    rule: 'migrate-combinators',
    messageId: 'autoCombinator',
    code: "import { Effect } from 'effect';\nEffect.as(x, { ok: true });",
  },
  {
    rule: 'migrate-combinators',
    messageId: 'autoFlip',
    code: "import { Effect } from 'effect';\nconst failures = Effect.flip(write);",
  },
  {
    rule: 'migrate-combinators',
    messageId: 'autoShield',
    code: "import { Effect } from 'effect';\nEffect.uninterruptible(commit);",
  },
  {
    rule: 'migrate-combinators',
    messageId: 'autoOp',
    code: "import { Effect } from 'effect';\nrun(Effect.succeed(1));",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoAll',
    code: "import { Duration, Effect, Fiber } from 'effect';\nEffect.all([a, b]);",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoGate',
    code: "import { op } from '@better-effect/core';\nimport { Latch } from 'effect';\nconst g = Latch.makeUnsafe(true);\ng.openUnsafe();",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoSemaphore',
    code: "import { op } from '@better-effect/core';\nimport { Semaphore } from 'effect';\nconst sem = Semaphore.makeUnsafe(2);\nconst work = op()(async ({ use }) => {\n  await use(sem.withPermits(2)(job));\n});",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoAny',
    code: "import { Duration, Effect, Fiber } from 'effect';\nEffect.raceAll([a, b]);\nEffect.race(a, b);\nEffect.raceAll(xs);",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoScope',
    code: "import { Duration, Effect, Fiber } from 'effect';\nconst server = op()(async ({ use }) => {\n  await use(Effect.forkChild(beat));\n  return await use(serve);\n});",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'autoTimeout',
    code: "import { Duration, Effect, Fiber } from 'effect';\nEffect.timeout(x, '5 seconds');\nEffect.timeout(y, Duration.seconds(2));",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'fallbackConcurrency',
    code: "import { Duration, Effect, Fiber } from 'effect';\nEffect.forEach(xs, f, { concurrency: 'inherit' });\nEffect.all(xs, { mode: 'either' });",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'fallbackFiber',
    code: "import { Duration, Effect, Fiber } from 'effect';\nconst start = op()(async ({ use }) => {\n  return await use(Effect.fork(job));\n});\nconst register = op()(async ({ use }) => {\n  const f = await use(Effect.forkChild(other));\n  registry.set(id, f);\n});",
  },
  {
    rule: 'migrate-concurrency',
    messageId: 'fallbackTimeoutFallback',
    code: "import { Duration, Effect, Fiber } from 'effect';\nEffect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoAsResult',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.result(x);\nEffect.either(y);",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoCatchIf',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.catchIf(x, isTimeout, h);",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoDefectText',
    code: "import { Cause } from 'effect';\nconst text = (error: unknown) => Cause.pretty(Cause.die(error));",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoMapError',
    code: "import * as Fx from 'effect/Effect';\nFx.mapError(x, f);",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoOrElse',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.orElseSucceed(x, () => 0);",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoRecover',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.catchTag(x, TAG, h);",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoRecoverFail',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.catchTag(x, 'A', () => Effect.fail(new B()));",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoSettleBody',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst described = Effect.catchAllCause(x, (cause) => Effect.succeed(describe(Cause.squash(cause))));",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'autoSettleExit',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst probe = op()(async ({ use }) => {\n  const exit = await use(Effect.exit(x));\n  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));\n});",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'fallbackCause',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.catchAllCause(z, (cause) => log(Cause.failures(cause)));\nEffect.sandbox(y);",
  },
  {
    rule: 'migrate-error-handling',
    messageId: 'fallbackExitUsage',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst exit = Effect.exit(x);\nhandOff(exit);",
  },
  {
    rule: 'migrate-gen',
    messageId: 'autoEffectType',
    code: "import { Clock, Duration, Effect } from 'effect';\nfunction send(r: Req): Effect.Effect<Out, never, Dep> { return impl(r); }",
  },
  {
    rule: 'migrate-gen',
    messageId: 'autoGen',
    code: "import { Clock, Duration, Effect } from 'effect';\nconst one = Effect.gen(function* () { return 1; });",
  },
  {
    rule: 'migrate-gen',
    messageId: 'autoSyncFunction',
    code: "import { Clock, Duration, Effect } from 'effect';\nconst requireTestModeKey = Effect.fn('requireTestModeKey')(function* (k: string) {\n  if (!k.startsWith('sk_test_')) return yield* new KeyRejected();\n  return k;\n});\nexpect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);",
  },
  {
    rule: 'migrate-gen',
    messageId: 'autoOpContext',
    code: "import { op } from '@better-effect/core';\nexport const a = op('a')(async ({ use }) => 1);",
  },
  {
    rule: 'migrate-gen',
    messageId: 'fallbackGenShape',
    code: "import { Clock, Duration, Effect } from 'effect';\nEffect.gen({ self: this }, function* () { return 1; });",
  },
  {
    rule: 'migrate-gen',
    messageId: 'fallbackYield',
    code: "import { Clock, Duration, Effect } from 'effect';\nEffect.gen(async function* () { return 1; });",
  },
  {
    rule: 'migrate-gen',
    messageId: 'pendingInner',
    code: "import { Clock, Duration, Effect } from 'effect';\nEffect.gen(function* () { const a = yield* Effect.gen(function* () { return 1; }); });",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-imports',
    messageId: 'autoAddImport',
    code: 'export type T = Op<X>;',
  },
  {
    rule: 'migrate-imports',
    messageId: 'autoRemoveSpecifier',
    code: "import type { Effect } from 'effect';\nexport type Job = Op<number>;",
  },
  {
    rule: 'migrate-imports',
    messageId: 'fallbackImportShape',
    code: "import effect from 'effect';",
  },
  {
    rule: 'migrate-imports',
    messageId: 'fallbackMember',
    code: 'Effect.partition(xs, f);',
  },
  {
    rule: 'migrate-imports',
    messageId: 'fallbackModule',
    code: "import { Stream } from 'effect';",
  },
  {
    rule: 'migrate-imports',
    messageId: 'fallbackReExport',
    code: "export { Effect } from 'effect';",
  },
  {
    rule: 'migrate-imports',
    messageId: 'retiredName',
    code: 'export const x = lazy(input);',
  },
];
