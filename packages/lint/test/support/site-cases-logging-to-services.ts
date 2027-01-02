import type { SiteCase } from './site-case.ts';

export const LOGGING_TO_SERVICES_CASES: readonly SiteCase[] = [
  {
    rule: 'migrate-logging',
    messageId: 'autoCounter',
    code: "import { Metric } from 'effect';\nconst sent = Metric.counter('sent', { incremental: true });",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-logging',
    messageId: 'manualCounter',
    code: "import { Metric } from 'effect';\nexport const sent = Metric.counter('sent');",
    filename: 'src/sample.ts',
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
    rule: 'migrate-option',
    messageId: 'autoType',
    code: "import { Option } from 'effect';\ndeclare const a: Option.Option<string>;",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoConstruct',
    code: "import { Option } from 'effect';\nconst x: Option.Option<number> = Option.some(1);",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoTest',
    code: "import { Option } from 'effect';\ndeclare const a: unknown;\nexport const r = Option.isSome(a);",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoMatch',
    code: "import { Option } from 'effect';\ndeclare const a: unknown;\nexport const r = Option.match(a, { onNone: () => 0, onSome: (v) => 1 });",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoGetOrElse',
    code: "import { Option } from 'effect';\ndeclare const a: unknown;\nexport const r = Option.getOrElse(a, () => 0);",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoBridge',
    code: "import { Option } from 'effect';\ndeclare const a: unknown;\nexport const r = Option.fromNullishOr(a);",
  },
  {
    rule: 'migrate-option',
    messageId: 'autoExtract',
    code: "import { Option } from 'effect';\ndeclare const a: unknown;\nexport const r = Option.getOrNull(a);",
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
    messageId: 'autoPluginImport',
    code: "import { it } from '@effect/vitest';\nit('adds', () => {});",
    filename: 'src/sample.test.ts',
  },
  {
    rule: 'migrate-run',
    messageId: 'autoPluginTest',
    code: "import { it } from '@effect/vitest';\nit.effect('adds', () => program);",
    filename: 'src/sample.test.ts',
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
    messageId: 'fallbackPredicate',
    code: "import { Effect } from 'effect';\nEffect.retry(x, { times: 2, while: (e) => e.status >= 500 });",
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
];
