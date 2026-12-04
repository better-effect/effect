/** One source text that makes a migrate rule report one message id (the shortest such case of the rule's own spec, T-1293). */
export interface SiteCase {
  readonly rule: string;
  readonly messageId: string;
  readonly code: string;
  readonly options?: readonly unknown[];
  readonly filename?: string;
}

/** Every migrate rule message id with a source that reports it. */
export const SITE_CASES: readonly SiteCase[] = [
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
  {
    rule: 'migrate-logging',
    messageId: 'autoLog',
    code: "import { Effect, Logger } from 'effect';\nconst note = Effect.log('hello');",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-logging',
    messageId: 'autoLogChild',
    code: "import { Effect, Logger } from 'effect';\nconst deps = Effect.annotateLogs(body, { k: 'v' });",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-logging',
    messageId: 'autoLogger',
    code: "import { Effect, Logger } from 'effect';\nconst logLayer = Logger.layer([collectLogs(lines)]);",
  },
  {
    rule: 'migrate-logging',
    messageId: 'fallbackLogAnnotation',
    code: "import { Effect, Logger } from 'effect';\nconst a = Effect.withLogSpan(body, 'span');\nconst b = Effect.annotateLogs(body, attrs);",
  },
  {
    rule: 'migrate-logging',
    messageId: 'fallbackLogger',
    code: "import { Effect, Logger } from 'effect';\nconst l = Logger.layer([Logger.make(({ logLevel, message }) => console.log(logLevel.label, String(message)))]);",
  },
  {
    rule: 'migrate-pipe',
    messageId: 'autoPipe',
    code: "import * as Effect from 'effect/Effect';\nx.pipe(Effect.map(f));",
  },
  {
    rule: 'migrate-pipe',
    messageId: 'manualPipeArg',
    code: "import { Effect, Layer, Schedule, pipe } from 'effect';\nx.pipe(Effect.map(f), myOperator);",
  },
  {
    rule: 'migrate-pipe',
    messageId: 'manualPipeShape',
    code: "import { Effect, Layer, Schedule, pipe } from 'effect';\nx?.pipe(Effect.map(f));",
  },
  {
    rule: 'migrate-promise-interop',
    messageId: 'autoAirlock',
    code: "import { Effect } from 'effect';\nEffect.promise(() => send(r));",
  },
  {
    rule: 'migrate-promise-interop',
    messageId: 'autoCallback',
    code: "import { Effect } from 'effect';\nEffect.callback<number>((resume) => {\n  job.on('crash', (d) => resume(Effect.die(d)));\n  job.on('done', (n) => resume(Effect.succeed(n)));\n});",
  },
  {
    rule: 'migrate-promise-interop',
    messageId: 'fallbackCatchEffect',
    code: "import { Effect } from 'effect';\nEffect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });",
  },
  {
    rule: 'migrate-promise-interop',
    messageId: 'fallbackFinalizer',
    code: "import { Effect } from 'effect';\nEffect.callback((resume) => { start(resume); return cleanupEffect; });",
  },
  {
    rule: 'migrate-promise-interop',
    messageId: 'fallbackResumeEffect',
    code: "import { Effect } from 'effect';\nEffect.callback((resume) => { cb(() => resume(next)); });",
  },
  {
    rule: 'migrate-resources',
    messageId: 'autoEnsuring',
    code: "import { Effect, Exit } from 'effect';\nEffect.ensuring(x, cleanup);",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-resources',
    messageId: 'autoFinalizer',
    code: "import { Effect, Exit } from 'effect';\nconst job = Effect.scoped(op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {\n  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));\n  await use(Effect.addFinalizer(() => Effect.sync(() => audit(conn))));\n  return await use(query(conn));\n}));",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-resources',
    messageId: 'autoResource',
    code: "import { Effect, Exit } from 'effect';\nEffect.acquireUseRelease(open, use, (f) => Effect.sync(() => f.close()));",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-resources',
    messageId: 'autoScoped',
    code: "import { Effect, Exit } from 'effect';\nexport const main = Effect.scoped(job);",
  },
  {
    rule: 'migrate-resources',
    messageId: 'fallbackRelease',
    code: "import { Effect, Exit } from 'effect';\nEffect.acquireUseRelease(open, use, closeIt);\nEffect.acquireUseRelease(open, use, makeCloser(cfg));",
  },
  {
    rule: 'migrate-resources',
    messageId: 'fallbackReleaseExit',
    code: "import { Effect, Exit } from 'effect';\nEffect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));",
  },
  {
    rule: 'migrate-run',
    messageId: 'autoRun',
    code: "import { Cause, Effect, Exit } from 'effect';\nexpect(await Effect.runPromise(p)).toBe(1);",
    filename: 'src/sample.test.ts',
  },
  {
    rule: 'migrate-run',
    messageId: 'autoRunExit',
    code: "import { Cause, Effect, Exit } from 'effect';\nasync function go() {\n  const exit = await Effect.runPromiseExit(job);\n  if (Exit.isSuccess(exit)) use(exit.value);\n}",
  },
  {
    rule: 'migrate-run',
    messageId: 'autoRunFactoryDeps',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst flaky = { store: () => impl };\nconst r = await run(p, flaky);",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-run',
    messageId: 'autoRunProvide',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst r = await run(Effect.provide(p, deps), {});",
    filename: 'src/sample.test.ts',
  },
  {
    rule: 'migrate-run',
    messageId: 'autoRunSyncUnwrap',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst parseKey = (k: string): string => k.trim();\nexpect(Effect.runSync(parseKey(k))).toBe('a');",
  },
  {
    rule: 'migrate-run',
    messageId: 'fallbackExitUsage',
    code: "import { Cause, Effect, Exit } from 'effect';\nasync function go() {\n  const exit = await Effect.runPromiseExit(main);\n  Exit.match(exit, { onSuccess: ok, onFailure: bad });\n}",
  },
  {
    rule: 'migrate-run',
    messageId: 'fallbackFlipTag',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.runPromise(Effect.flip(write)).then(log);",
    filename: 'src/sample.test.ts',
  },
  {
    rule: 'migrate-run',
    messageId: 'fallbackRunFork',
    code: "import { Cause, Effect, Exit } from 'effect';\nEffect.runFork(background);",
  },
  {
    rule: 'migrate-run',
    messageId: 'fallbackRunSync',
    code: "import { Cause, Effect, Exit } from 'effect';\nexport function load(x: string) {\n  const a = Effect.runSync(build(x));\n  const b = Effect.runSyncExit(build(x));\n  return [a, b];\n}",
  },
  {
    rule: 'migrate-run',
    messageId: 'pendingInner',
    code: "import { Cause, Effect, Exit } from 'effect';\nconst v = Effect.runSync(Effect.gen(function* () { return 1; }));",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'autoRepeat',
    code: "import { Duration, Effect, Schedule } from 'effect';\nEffect.repeat(x, Schedule.recurs(4));",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'autoRetry',
    code: "import { Duration, Effect, Schedule } from 'effect';\nEffect.retry(x, { times: 3 });",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'autoRetryIdempotent',
    code: "import { Duration, Effect, Schedule } from 'effect';\nimport { timeout } from '@better-effect/core';\nEffect.retry(timeout(x, 500), { times: 3 });",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'fallbackDuration',
    code: "import { Duration, Effect, Schedule } from 'effect';\nEffect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'fallbackSchedule',
    code: "import { Duration, Effect, Schedule } from 'effect';\nconst every = Schedule.fixed('1 second');",
  },
  {
    rule: 'migrate-schedule',
    messageId: 'suggestRetryOnValue',
    code: "import { Duration, Effect, Schedule } from 'effect';\nconst attempt = op<{ errors: Retryable }>()(async ({ fail }) => {\n  const last = await send();\n  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));\n  return last;\n});\nexport const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });",
    options: [{ modernize: true }],
  },
  {
    rule: 'migrate-services',
    messageId: 'autoLayerEntry',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nconst storeLayer = Layer.succeed(Store)(impl);",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoLayerMerge',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport const all = Layer.mergeAll(storeDeps, logLayer);",
    options: [{ plainDepsImports: ['storeDeps:SQSClient'] }],
  },
  {
    rule: 'migrate-services',
    messageId: 'autoLayerType',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport function makeStoreLayer(f: Fetch): Layer.Layer<Store> {\n  return Layer.succeed(Store)({ load: (id) => f(id) });\n}",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoLayerReturnType',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport const configLayer = (env: Env): Layer.Layer<Config, BadConfig> => Layer.effect(Config, build(env));",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoLayerParamType',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport const use = (adapters: Layer.Layer<Adapters, E>) => adapters;",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoManagedRuntime',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport const makeRuntime = () => ManagedRuntime.make(makeStoreLayer(fetchItem));",
    options: [{ plainDepsImports: ['makeStoreLayer:Store'] }],
  },
  {
    rule: 'migrate-services',
    messageId: 'autoServiceDeps',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nimport { Store } from './store.ts';\nexport const load = (id: string): Op<Item, NotFound, Store> => impl(id);",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoServiceFactory',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nclass Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Effect.Effect<Out> }>()('k') {\n  static readonly alb = Layer.effect(this, Effect.gen(function* () {\n    const config = yield* RouterConfig;\n    return { send: (r: Req) => sendThroughAlb(config, r) };\n  }));\n}",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoServiceImport',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nimport { RouterConfig, text } from './config.ts';\nexport const read = (c: RouterConfig) => text(c);",
    options: [{ serviceImports: ['RouterConfig'] }],
  },
  {
    rule: 'migrate-services',
    messageId: 'autoServiceInterface',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nconst Db = Context.GenericTag<DbShape>('Db');",
  },
  {
    rule: 'migrate-services',
    messageId: 'autoStaticLayerUse',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nimport { Delivery } from './delivery.ts';\nexport const live = Delivery.alb;",
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'] }],
  },
  {
    rule: 'migrate-services',
    messageId: 'fallbackLayer',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nexport function services(): Layer.Layer<RouterServices, ConfigInvalid> { return build(); }\nconst l = Layer.scoped(Svc, acquire);",
  },
  {
    rule: 'migrate-services',
    messageId: 'fallbackServiceMember',
    code: "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\nclass Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {\n  static readonly zero = 0;\n}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoDataClass',
    code: 'class Point extends Data.Class<{ x: number }> {}',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoDataError',
    code: 'class Plain extends Data.Error {}',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoTaggedClass',
    code: "export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoTaggedError',
    code: "class A extends Data.TaggedError('B') {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoErrorTagRead',
    code: "class Gone extends NamedError('Gone') {}\nconst is = (e: Gone) => e._tag === 'Gone';",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackAnonymous',
    code: 'register(class extends Data.Error {});',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackDataFields',
    code: "class A extends Data.TaggedClass('A')<Fields> {}\nclass B extends Data.Class<One & Two> {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackSchemaError',
    code: "class P extends Schema.TaggedError<P>()('P', {}) {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'noteErrorWire',
    code: "class Gone extends NamedError('Gone') {}\nconst wire = (e: unknown) => (e instanceof Gone ? JSON.stringify(e) : '');",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'noteEquality',
    code: 'class Point extends Data.Class<{ x: number }> {}',
  },
  {
    rule: 'migrate-time',
    messageId: 'autoClockMover',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst clock = fakeClock({ now: NOW_MS });\nconst t = op()(async ({ use }) => {\n  await use(TestClock.adjust(1000));\n  await use(TestClock.adjust('2 seconds'));\n  await use(TestClock.setTime(NOW_MS));\n});",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoDuration',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst t = Duration.seconds(a + b);",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoFakeClock',
    code: "import { TestClock } from 'effect/testing';\nconst clock = TestClock.layer();",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoNow',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nrun(Clock.currentTimeMillis);",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-time',
    messageId: 'autoParseDuration',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst nap = Effect.sleep(`${n} seconds`);",
  },
  {
    rule: 'migrate-time',
    messageId: 'fallbackClock',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nawait use(TestClock.adjust(1000));",
  },
  {
    rule: 'migrate-time',
    messageId: 'pendingInner',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });\nconst v = await Effect.runPromise(Effect.provide(program, fixedClock));",
  },
  // ---- T-1505 migrate-schema (one separate block) ----
  {
    rule: 'migrate-schema',
    messageId: 'autoStruct',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ id: aField });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoString',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoOptionalKey',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ note: Schema.optionalKey(aField) });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoAnnotate',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.annotate({ message: 'Name must be text' });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoMissingKey',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.annotateKey({ messageMissingKey: 'Name is required' });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoNonEmpty',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.check(Schema.isNonEmpty());",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterCheck',
    code: "import { Schema } from 'effect';\nconst isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || `Must be https: ${value}`);",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilter',
    code: "import { Schema } from 'effect';\nconst isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Must be https');",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterThrows',
    code: "import { Schema } from 'effect';\nconst Email = Schema.makeFilter<string>((value) => isEmail(value) || 'Invalid email');",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterCheckThrows',
    code: "import { Schema } from 'effect';\nconst Name = Schema.makeFilter<string>((value) => { if (value === '') { throw new Error('empty'); } return true; });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoSchemaType',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ a: aField });\ntype Domain = typeof Req.Type;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoDecode',
    code: "import { Schema } from 'effect';\nconst decodeReq = Schema.decodeUnknownEffect(Req);",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoSchemaError',
    code: "import { Schema } from 'effect';\nconst toBad = (error: Schema.SchemaError) => error.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoErrorIssues',
    code: "import { Schema } from 'effect';\nconst toBad = (error: Schema.SchemaError) => error.issue;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueFormatter',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueRead',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueFormat',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const describe = (error: Schema.SchemaError) => format(error.issue);",
  },
  // ---- end of the T-1505 block ----
];
