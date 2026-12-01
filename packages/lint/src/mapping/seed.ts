import type {
  Confidence,
  FixKind,
  GroupId,
  GuideAnchor,
  MappingEntry,
  RuleId,
  SiteOutcome,
  TargetPackage,
} from '../mapping.ts';

/** One remaining Effect export from bundle C08, mapped as a manual entry. */
export interface EffectRow {
  readonly member: string;
  readonly type: boolean;
  readonly core: boolean;
  readonly replacement: string;
  readonly line: number;
}

interface Spec {
  readonly replacement: string;
  readonly target?: TargetPackage;
  readonly introduces?: readonly string[];
  readonly fix: FixKind;
  readonly rule: RuleId;
  readonly anchor: GuideAnchor;
  readonly type?: boolean;
  readonly owns?: boolean;
  readonly source: string;
}

/** Functions that also accept data-first calls (verified against the installed declarations, V-06). */
export const DUAL_KEYS: ReadonlySet<string> = new Set([
  ...[
    'map',
    'tap',
    'as',
    'asVoid',
    'andThen',
    'mapError',
    'catchTag',
    'catchTags',
    'catch',
    'catchAll',
    'orElseSucceed',
    'retry',
    'timeout',
    'timeoutOrElse',
    'provideService',
    'filterOrFail',
    'ignore',
    'orDie',
    'flip',
    'ensuring',
  ].map((member) => `Effect.${member}`),
  'Layer.provide',
  'Layer.provideMerge',
  'Layer.merge',
]);

/** Members whose callbacks return values owned by the parent combinator. */
const OWNS_CALLBACKS: ReadonlySet<string> = new Set([
  'Effect.catchTag',
  'Effect.catchTags',
  'Effect.catch',
  'Effect.catchAll',
  'Effect.timeoutOrElse',
  'Effect.andThen',
  'Effect.flatMap',
  'Effect.catchCause',
]);

/** Phase-3 facts of a migration row: group, outcome, confidence and the DV, SP and decision ids it touches. */
interface Meta {
  readonly group: GroupId;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly deviations?: readonly string[];
  readonly semantics?: readonly string[];
  readonly decisions?: readonly string[];
  readonly testOnly?: readonly string[];
}

const CORE: Meta = { group: 'MG-01', outcome: 'exact', confidence: 'high' };

/** Defaults per owning rule; per-key facts below win. */
const RULE_META: Readonly<Partial<Record<RuleId, Meta>>> = {
  'migrate-gen': {
    ...CORE,
    outcome: 'inferred',
    deviations: ['DV-12', 'DV-13'],
    semantics: ['SP-08'],
  },
  'migrate-pipe': { ...CORE, deviations: ['DV-13'] },
  'migrate-combinators': CORE,
  'migrate-error-handling': {
    ...CORE,
    outcome: 'inferred',
    deviations: ['DV-02'],
    semantics: ['SP-08'],
  },
  'migrate-tagged-error': { ...CORE, deviations: ['DV-19'] },
  'migrate-promise-interop': {
    ...CORE,
    outcome: 'inferred',
    confidence: 'medium',
    decisions: ['DL-29'],
    deviations: ['DV-14'],
    semantics: ['SP-09'],
  },
  'migrate-time': { ...CORE, deviations: ['DV-20'], semantics: ['SP-06'] },
  'migrate-concurrency': {
    ...CORE,
    outcome: 'defaulted',
    confidence: 'medium',
    deviations: ['DV-05', 'DV-06'],
    semantics: ['SP-03'],
    decisions: ['D-05'],
  },
  'migrate-schedule': {
    group: 'MG-13',
    outcome: 'defaulted',
    confidence: 'high',
    deviations: ['DV-15', 'DV-17'],
    semantics: ['SP-05'],
    decisions: ['D-12', 'D-52'],
  },
  'migrate-cache': {
    group: 'MG-11',
    outcome: 'inferred',
    confidence: 'medium',
    deviations: ['DV-29'],
    decisions: ['D-49'],
  },
  'migrate-services': {
    group: 'MG-07',
    outcome: 'inferred',
    confidence: 'medium',
    deviations: ['DV-18', 'DV-19'],
    decisions: ['D-40', 'DL-32'],
  },
  'migrate-run': {
    ...CORE,
    deviations: ['DV-01', 'DV-03'],
    decisions: ['DL-27'],
    testOnly: ['expectOk'],
  },
  'migrate-resources': {
    ...CORE,
    outcome: 'inferred',
    deviations: ['DV-21'],
    decisions: ['DL-03'],
  },
  'migrate-logging': {
    group: 'MG-16',
    outcome: 'defaulted',
    confidence: 'medium',
    deviations: ['DV-24'],
    decisions: ['D-41'],
  },
};

/** Per-key facts that differ from the rule default. */
const KEY_META: Readonly<Record<string, Partial<Meta>>> = {
  'Effect.forEach': {
    outcome: 'defaulted',
    semantics: ['SP-01'],
    deviations: ['DV-10'],
    decisions: ['D-61'],
  },
  'Effect.all': {
    outcome: 'defaulted',
    semantics: ['SP-01'],
    deviations: ['DV-10'],
    decisions: ['D-61'],
  },
  'Effect.race': {
    outcome: 'defaulted',
    semantics: ['SP-02'],
    deviations: ['DV-11'],
    decisions: ['D-04', 'DL-59'],
  },
  'Effect.raceAll': {
    outcome: 'defaulted',
    semantics: ['SP-02'],
    deviations: ['DV-11'],
    decisions: ['D-04', 'DL-59'],
  },
  'Effect.raceFirst': { decisions: ['DL-59'] },
  'Effect.raceAllFirst': { decisions: ['DL-59'] },
  'Effect.timeout': {
    outcome: 'defaulted',
    semantics: ['SP-04'],
    decisions: ['D-03'],
    deviations: [],
  },
  'Effect.timeoutOrElse': {
    outcome: 'defaulted',
    semantics: ['SP-04'],
    decisions: ['D-03'],
    deviations: [],
  },
  'Effect.runPromise': { deviations: ['DV-01', 'DV-03'], testOnly: ['expectOk'] },
  'Effect.runPromiseExit': { deviations: ['DV-01', 'DV-02', 'DV-03'], testOnly: ['expectOk'] },
  'Effect.runSync': { deviations: ['DV-01'], testOnly: [] },
  'Effect.runSyncExit': { deviations: ['DV-01'], testOnly: [] },
  'Effect.runFork': { deviations: ['DV-01'], testOnly: [] },
  'Exit.isSuccess': { deviations: ['DV-02'], testOnly: [] },
  'Exit.isFailure': { deviations: ['DV-02'], testOnly: [] },
  'ManagedRuntime.make': { decisions: ['D-40', 'D-08', 'DL-32'], testOnly: [] },
  TestClock: { group: 'MG-19', decisions: ['D-53'], deviations: ['DV-20', 'DV-32'] },
  'Effect.sleep': { deviations: ['DV-20'], semantics: [] },
  'Clock.currentTimeMillis': { deviations: ['DV-20'], semantics: [] },
  'Clock.Clock': { deviations: ['DV-20'], semantics: [] },
  'Effect.retry': { decisions: ['D-12', 'D-52'] },
  'Effect.repeat': { outcome: 'inferred', confidence: 'medium' },
  'Schedule.fixed': { outcome: 'inferred', confidence: 'medium' },
  'Effect.fork': { group: 'MG-01', confidence: 'medium' },
  'Effect.forkChild': { group: 'MG-01', confidence: 'medium' },
  Fiber: { group: 'MG-01', confidence: 'medium' },
  'Effect.fail': { semantics: ['SP-08'] },
  'Effect.die': { semantics: ['SP-08'] },
  'Effect.flip': { outcome: 'inferred' },
  'Effect.andThen': { outcome: 'inferred' },
  'Effect.flatMap': { outcome: 'inferred' },
  'Effect.filterOrFail': { outcome: 'inferred' },
  'Data.TaggedClass': { outcome: 'defaulted', confidence: 'medium', semantics: ['SP-07'] },
  'Data.Class': { outcome: 'defaulted', confidence: 'medium', semantics: ['SP-07'] },
  'Context.Tag': { outcome: 'inferred', confidence: 'medium' },
  'Context.GenericTag': { outcome: 'inferred', confidence: 'medium' },
  'Context.Reference': { outcome: 'inferred', confidence: 'medium' },
  'Logger.make': { semantics: [] },
  'Run.provide': { testOnly: [] },
  'Imports.add': { outcome: 'exact', confidence: 'high' },
  'Imports.remove': { outcome: 'exact', confidence: 'high' },
};

function metaOf(key: string, rule: Spec['rule']): Meta {
  const base: Meta = RULE_META[rule] ?? { group: 'IL', outcome: 'fallback', confidence: 'low' };
  return { ...base, ...KEY_META[key] };
}

/** The list-valued provenance fields of a row, empty when the metadata names none. */
function provenanceOf(
  meta: Meta,
): Pick<MappingEntry, 'deviations' | 'semantics' | 'decisions' | 'testOnlyIntroduces'> {
  return {
    deviations: meta.deviations ?? [],
    semantics: meta.semantics ?? [],
    decisions: meta.decisions ?? [],
    testOnlyIntroduces: meta.testOnly ?? [],
  };
}

export function build(
  module: string,
  member: string,
  spec: Spec,
  isType: boolean = spec.type === true,
): MappingEntry {
  const key = member === '' ? module : `${module}.${member}`;
  const meta = metaOf(key, spec.rule);
  return {
    key,
    module,
    member,
    kind: isType ? 'type' : 'value',
    replacement: spec.replacement,
    target: spec.target ?? '@better-effect/core',
    introduces: spec.introduces ?? [],
    fix: spec.fix,
    rule: spec.rule,
    anchor: spec.anchor,
    dual: DUAL_KEYS.has(key),
    ownsCallbackReturns: spec.owns === true || OWNS_CALLBACKS.has(key),
    group: meta.group,
    outcome: meta.outcome,
    confidence: meta.confidence,
    ...provenanceOf(meta),
    source: spec.source,
  };
}

function many(module: string, members: readonly string[], spec: Spec): readonly MappingEntry[] {
  return members.map((member) => build(module, member, spec));
}

const E = 'Effect';

/** Hand-written seed of the mapping table (the rows with a dedicated migration rule). */
export const SEED_ENTRIES: readonly MappingEntry[] = [
  ...many(E, ['gen'], {
    replacement: 'op<Spec>()(async (ctx) => …)',
    introduces: ['op', 'use'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    source: 'C08:2502',
  }),
  ...many(E, ['fn', 'fnUntraced'], {
    replacement: '(args) => op<Spec>()(…)',
    introduces: ['op'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    source: 'C08:2677-2678',
  }),
  build(E, 'Effect', {
    replacement: 'Op',
    introduces: ['Op'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    type: true,
    source: 'C08:2468',
  }),
  build(E, 'Success', {
    replacement: 'ValueOf',
    introduces: ['ValueOf'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    type: true,
    source: 'C08:2472',
  }),
  build(E, 'Error', {
    replacement: 'ErrorOf',
    introduces: ['ErrorOf'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    type: true,
    source: 'C08:2473',
  }),
  build(E, 'Services', {
    replacement: 'Deps',
    introduces: ['Deps'],
    fix: 'auto',
    rule: 'migrate-gen',
    anchor: 'generators',
    type: true,
    source: 'C08:2474',
  }),
  ...many(E, ['succeed', 'sync'], {
    replacement: 'a plain value or statement; standalone use becomes op()(async () => v)',
    introduces: ['op'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2489-2493',
  }),
  ...many(E, ['fail'], {
    replacement: 'return fail(e) in a body; a failing op when standalone',
    introduces: ['op', 'fail'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2504',
  }),
  ...many(E, ['die'], {
    replacement: 'throw',
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2508',
  }),
  build(E, 'map', {
    replacement: 'map(op, f)',
    introduces: ['map'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2525',
  }),
  build(E, 'tap', {
    replacement: 'tap(op, f)',
    introduces: ['tap'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2521',
  }),
  ...many(E, ['as', 'asVoid'], {
    replacement: 'map(op, () => v)',
    introduces: ['map'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2526-2528',
  }),
  build(E, 'andThen', {
    replacement: 'a sequence of statements in one op body',
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2520',
  }),
  build(E, 'flatMap', {
    replacement: 'a sequence of statements in one op body',
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2518',
  }),
  build(E, 'provideService', {
    replacement: 'provide(op, { key: impl })',
    introduces: ['provide'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'services-wire',
    source: 'C08:2603',
  }),
  build(E, 'filterOrFail', {
    replacement: 'an if statement that returns fail(e) inside the body',
    introduces: ['fail'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'combinators',
    source: 'C08:2581',
  }),
  build(E, 'ignore', {
    replacement: 'orElse(op, () => undefined)',
    introduces: ['orElse'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'error-handling',
    source: 'C08:2560',
  }),
  build(E, 'orDie', {
    replacement: 'orElse(op, (e) => { throw e })',
    introduces: ['orElse'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'error-handling',
    source: 'C08:2548',
  }),
  build(E, 'flip', {
    replacement: 'asResult(op) and swap the branches',
    introduces: ['asResult', 'flip'],
    fix: 'auto',
    rule: 'migrate-combinators',
    anchor: 'flip',
    source: 'C08:2529',
  }),
  build(E, 'tryPromise', {
    replacement:
      "airlock({ classify, retry: false })((signal) => call) written inline; the old mapper becomes classify, and `retry: false` keeps Effect's no-retry behaviour (DL-54)",
    introduces: ['airlock', 'UnknownFailure'],
    fix: 'auto',
    rule: 'migrate-promise-interop',
    anchor: 'promise-interop',
    source: 'C08:2487-2509',
  }),
  ...many(E, ['try', 'promise'], {
    replacement:
      'airlock({ classify, retry: false })((signal) => call) written inline; the old mapper becomes classify and `retry: false` keeps the no-retry behaviour (DL-54)',
    introduces: ['airlock'],
    fix: 'auto',
    rule: 'migrate-promise-interop',
    anchor: 'promise-interop',
    source: 'C08:2487-2509',
  }).map((entry) =>
    entry.member === 'try'
      ? { ...entry, introduces: [...entry.introduces, 'UnknownFailure'] }
      : entry,
  ),
  build(E, 'callback', {
    replacement:
      'airlock({ classify, retry: false })((signal) => new Promise(…)) written inline; `retry: false` keeps the no-retry behaviour (DL-54)',
    introduces: ['airlock'],
    fix: 'auto',
    rule: 'migrate-promise-interop',
    anchor: 'promise-interop',
    source: 'C08:2496',
  }),
  ...many(E, ['catchTag', 'catchTags'], {
    replacement: 'recover(op, { Tag: handler })',
    introduces: ['recover'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'recover',
    source: 'C08:2533-2534',
  }),
  ...many(E, ['catch', 'orElseSucceed'], {
    replacement: 'orElse(op, handler)',
    introduces: ['orElse'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'error-handling',
    source: 'C08:2532-2564',
  }),
  ...many(E, ['catchAll'], {
    replacement: 'orElse(op, handler)',
    introduces: ['orElse'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'error-handling',
    source: 'docs/architecture/arc42/G1.md',
  }),
  build(E, 'mapError', {
    replacement: 'mapError(op, f)',
    introduces: ['mapError'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'error-handling',
    source: 'C08:2546',
  }),
  ...many(E, ['result'], {
    replacement: 'asResult(op)',
    introduces: ['asResult'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'error-handling',
    source: 'C08:2522',
  }),
  ...many(E, ['either'], {
    replacement: 'asResult(op)',
    introduces: ['asResult'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'error-handling',
    source: 'docs/architecture/conversion/C08-effect-core-01.md',
  }),
  ...many(E, ['exit', 'catchCause', 'failCause'], {
    replacement: 'settle(op) and branch on the outcome kind',
    introduces: ['settle'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'compensation-settle',
    source: 'C08:2506-2539',
  }),
  ...many('Cause', ['squash', 'hasInterruptsOnly'], {
    replacement: 'settle(op) and check the outcome kind',
    introduces: ['settle'],
    fix: 'auto',
    rule: 'migrate-error-handling',
    anchor: 'compensation-settle',
    source: 'C08:927-930',
  }),
  ...many(E, ['forEach', 'all'], {
    replacement: 'all(xs.map(f), { concurrency })',
    introduces: ['all'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'concurrency',
    source: 'C08:2478-2484',
  }),
  ...many(E, ['race', 'raceAll'], {
    replacement: 'any([...]): the first success wins (race stays for first-to-settle)',
    introduces: ['any'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'concurrency',
    source: 'C08:2572-2574',
  }),
  build(E, 'timeoutOrElse', {
    replacement: 'core timeout(op, ms, { orElse }); waits for the aborted op to stop',
    introduces: ['timeout'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'timeout',
    source: 'C08:2568',
  }),
  build(E, 'timeout', {
    replacement: 'core timeout(op, ms); waits for the aborted op to stop',
    introduces: ['timeout'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'timeout',
    source: 'C08:2566',
  }),
  ...many(E, ['fork', 'forkChild'], {
    replacement: 'scope(async (s) => { s.spawn(…) })',
    introduces: ['scope'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'concurrency',
    source: 'C08:2657',
  }),
  build('Fiber', '', {
    replacement: 'tasks returned by s.spawn inside scope',
    introduces: ['scope'],
    fix: 'auto',
    rule: 'migrate-concurrency',
    anchor: 'concurrency',
    source: 'C09:209',
  }),
  build(E, 'sleep', {
    replacement: 'ctx.sleep(ms)',
    introduces: ['sleep'],
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    source: 'C08:2570',
  }),
  build('Clock', 'currentTimeMillis', {
    replacement: 'ctx.now()',
    introduces: ['now'],
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    source: 'C08:1504',
  }),
  build('Clock', 'Clock', {
    replacement: 'run(op, deps, { clock }) with a Clock value',
    introduces: ['Clock'],
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    type: true,
    source: 'C08:1501',
  }),
  build('TestClock', '', {
    replacement: 'fakeClock passed to run(op, deps, { clock })',
    target: '@better-effect/test',
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    source: 'docs/architecture/arc42/G1.md',
  }),
  ...many('Duration', ['millis', 'seconds', 'minutes'], {
    replacement: 'a number of milliseconds',
    target: 'platform',
    introduces: ['parseDurationMs'],
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    source: 'C08:2337-2349',
  }),
  ...many('Duration', ['zero', 'toMillis'], {
    replacement: 'a number of milliseconds',
    target: 'platform',
    fix: 'auto',
    rule: 'migrate-time',
    anchor: 'time',
    source: 'C08:2337-2349',
  }),
  build(E, 'retry', {
    replacement: 'retry(op, { times, delay | policy, retryOnError })',
    target: '@better-effect/schedule',
    introduces: ['retry'],
    fix: 'auto',
    rule: 'migrate-schedule',
    anchor: 'retry',
    source: 'C08:2557',
  }),
  ...many('Schedule', ['spaced', 'recurs'], {
    replacement: 'the delay or times option of retry',
    target: '@better-effect/schedule',
    introduces: ['retry'],
    fix: 'auto',
    rule: 'migrate-schedule',
    anchor: 'retry',
    source: 'C11:843-851',
  }),
  build('Schedule', 'exponential', {
    replacement: 'exponential({ base }) as the policy option of retry',
    target: '@better-effect/schedule',
    introduces: ['retry', 'exponential'],
    fix: 'auto',
    rule: 'migrate-schedule',
    anchor: 'retry',
    source: 'C11:843-851',
  }),
  build(E, 'repeat', {
    replacement: 'repeat(op, options)',
    target: '@better-effect/schedule',
    introduces: ['repeat'],
    fix: 'auto',
    rule: 'migrate-schedule',
    anchor: 'retry',
    source: 'C08:2632',
  }),
  build('Schedule', 'fixed', {
    replacement: 'repeat(op, { every })',
    target: '@better-effect/schedule',
    introduces: ['repeat'],
    fix: 'auto',
    rule: 'migrate-schedule',
    anchor: 'retry',
    source: 'C11:845',
  }),
  ...many('Cache', ['make', 'makeWith', 'get'], {
    replacement: 'memo(factory, { key, ttl }) and the memoised function',
    target: '@better-effect/cache',
    introduces: ['memo'],
    fix: 'auto',
    rule: 'migrate-cache',
    anchor: 'cache-memo',
    source: 'C08:867-869',
  }),
  build('Cache', 'invalidate', {
    replacement: '`memoised.invalidate(key)`',
    target: '@better-effect/cache',
    introduces: ['memo'],
    fix: 'auto',
    rule: 'migrate-cache',
    anchor: 'cache-memo',
    source: 'C08:874',
  }),
  build('Cache', 'invalidateAll', {
    replacement: '`memoised.clear()`',
    target: '@better-effect/cache',
    introduces: ['memo'],
    fix: 'auto',
    rule: 'migrate-cache',
    anchor: 'cache-memo',
    source: 'C08:877',
  }),
  ...many('Exit', ['isSuccess', 'isFailure'], {
    replacement: "result.kind === 'ok' or the outcome kind",
    fix: 'auto',
    rule: 'migrate-run',
    anchor: 'running',
    source: 'C09:142-143',
  }),
  build('Data', 'TaggedError', {
    replacement: 'class extends NamedError("Tag")',
    introduces: ['NamedError'],
    fix: 'auto',
    rule: 'migrate-tagged-error',
    anchor: 'tagged-errors',
    source: 'C08:2000',
  }),
  build('Data', 'Error', {
    replacement: 'class extends NamedError("Tag")',
    introduces: ['NamedError'],
    fix: 'auto',
    rule: 'migrate-tagged-error',
    anchor: 'tagged-errors',
    source: 'C08:1999',
  }),
  ...many('Data', ['TaggedClass', 'Class'], {
    replacement: 'a plain TypeScript class or object type',
    target: 'platform',
    fix: 'auto',
    rule: 'migrate-tagged-error',
    anchor: 'tagged-errors',
    source: 'C08:1994-1995',
  }),
  build('Context', 'Service', {
    replacement: 'an interface plus a key in the deps type',
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'services-wire',
    source: 'C08:1857',
  }),
  ...many('Context', ['Reference'], {
    replacement: 'an interface plus a key in the deps type',
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'services-wire',
    source: 'C08:1860-1886',
  }),
  ...many('Context', ['GenericTag'], {
    replacement: 'an interface plus a key in the deps type',
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'services-wire',
    source: 'docs/architecture/conversion/C08-effect-core-01.md',
  }),
  ...many('Context', ['Tag'], {
    replacement: 'an interface plus a key in the deps type',
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'services-wire',
    source: 'docs/architecture/arc42/G3.md',
  }),
  ...many('Layer', ['succeed', 'sync', 'effect', 'mergeAll', 'provide', 'provideMerge', 'merge'], {
    replacement: 'an entry in the wire factory map',
    target: '@better-effect/wire',
    introduces: ['wire'],
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'services-wire',
    source: 'C09:1912-1925',
  }),
  build('ManagedRuntime', 'make', {
    replacement: 'wire(factories) built once; ops run with run(op, deps) over its deps',
    target: '@better-effect/wire',
    introduces: ['wire', 'run'],
    fix: 'auto',
    rule: 'migrate-services',
    anchor: 'runtime-lazy',
    source: 'C10:76-87',
  }),
  build(E, 'runPromise', {
    replacement: 'run(op, deps) plus a hoisted check that throws unless the outcome kind is ok',
    introduces: ['run'],
    fix: 'auto',
    rule: 'migrate-run',
    anchor: 'running',
    source: 'C08:2669',
  }),
  build(E, 'runPromiseExit', {
    replacement: 'run(op, deps), whose outcome is already a flat kind value',
    introduces: ['run'],
    fix: 'auto',
    rule: 'migrate-run',
    anchor: 'running',
    source: 'C08:2671',
  }),
  ...many(E, ['runSync', 'runSyncExit', 'runFork'], {
    replacement: 'no synchronous runner exists; await run',
    fix: 'auto',
    rule: 'migrate-run',
    anchor: 'running',
    source: 'C08:2665-2675',
  }),
  ...many(E, ['acquireUseRelease', 'acquireRelease', 'ensuring', 'addFinalizer', 'scoped'], {
    replacement: 'resource(acquire, release) with await using, or try/finally',
    introduces: ['resource'],
    fix: 'auto',
    rule: 'migrate-resources',
    anchor: 'resources',
    source: 'C08:2606-2612',
  }),
  ...many(E, ['log', 'logInfo', 'logWarning', 'logError', 'logDebug'], {
    replacement: 'a call on an injected log port',
    fix: 'auto',
    rule: 'migrate-logging',
    anchor: 'logging',
    source: 'C08:2682-2687',
  }),
  ...many('Logger', ['make', 'layer'], {
    replacement: 'an injected log port',
    introduces: ['consoleLogger', 'MigratedLogger'],
    fix: 'auto',
    rule: 'migrate-logging',
    anchor: 'logging',
    source: 'C09:2102-2116',
  }),
  build('Function', 'pipe', {
    replacement: 'nested data-first calls',
    target: 'platform',
    fix: 'auto',
    rule: 'migrate-pipe',
    anchor: 'pipe',
    source: 'C09:670,2192',
  }),
];
