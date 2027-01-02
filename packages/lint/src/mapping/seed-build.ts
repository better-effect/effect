import type {
  Confidence,
  FixKind,
  GroupID,
  GuideAnchor,
  MappingEntry,
  RuleID,
  SiteOutcome,
  TargetPackage,
} from './entry-types.ts';
import { deepFreeze } from '../catalogue/freeze.ts';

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
  readonly rule: RuleID;
  readonly anchor: GuideAnchor;
  readonly type?: boolean;
  readonly owns?: boolean;
  readonly source: string;
}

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

interface Meta {
  readonly group: GroupID;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly deviations?: readonly string[];
  readonly semantics?: readonly string[];
  readonly decisions?: readonly string[];
  readonly testOnly?: readonly string[];
}

const CORE: Meta = Object.freeze({ group: 'MG-01', outcome: 'exact', confidence: 'high' });

function ruleMetaTable(): Readonly<Partial<Record<RuleID, Meta>>> {
  return {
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
    'migrate-option': { ...CORE, outcome: 'inferred', semantics: ['SP-07'] },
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
      testOnly: ['assertOk'],
    },
    'migrate-resources': {
      ...CORE,
      outcome: 'inferred',
      deviations: ['DV-21'],
      decisions: ['DL-03'],
    },
    'migrate-schema': {
      group: 'MG-09',
      outcome: 'inferred',
      confidence: 'medium',
      decisions: ['DL-104', 'DL-106', 'D-32'],
    },
    'migrate-logging': {
      group: 'MG-16',
      outcome: 'defaulted',
      confidence: 'medium',
      deviations: ['DV-24'],
      decisions: ['D-41'],
    },
  };
}

const RULE_META: Readonly<Partial<Record<RuleID, Meta>>> = Object.freeze(
  deepFreeze(ruleMetaTable()),
);

function keyMetaTable(): Readonly<Record<string, Partial<Meta>>> {
  const random: Partial<Meta> = { deviations: [], semantics: ['SP-26'] };
  const latch: Partial<Meta> = {
    group: 'MG-04',
    outcome: 'inferred',
    decisions: ['DL-56', 'DL-589'],
    deviations: [],
    semantics: [],
  };
  const observable: Partial<Meta> = {
    group: 'MG-03',
    outcome: 'inferred',
    decisions: ['DL-56', 'DL-109'],
    deviations: ['DV-44'],
    semantics: ['SP-27'],
  };
  return {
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
    'Latch.makeUnsafe': latch,
    'Latch.make': latch,
    'Latch.open': latch,
    'Latch.openUnsafe': latch,
    'Latch.release': latch,
    'Latch.await': latch,
    'Latch.close': latch,
    'Latch.closeUnsafe': latch,
    'Latch.isOpen': latch,
    'Effect.makeLatch': latch,
    'Effect.unsafeMakeLatch': latch,
    'SubscriptionRef.make': observable,
    'SubscriptionRef.changes': observable,
    'SubscriptionRef.get': observable,
    'SubscriptionRef.getUnsafe': observable,
    'SubscriptionRef.set': observable,
    'SubscriptionRef.update': observable,
    'SubscriptionRef.getAndSet': observable,
    'SubscriptionRef.getAndUpdate': observable,
    'SubscriptionRef.setAndGet': observable,
    'SubscriptionRef.updateAndGet': observable,
    'Effect.fn': { deviations: ['DV-12', 'DV-13', 'DV-37'] },
    'Effect.runPromise': { deviations: ['DV-01', 'DV-03', 'DV-36'], testOnly: ['assertOk'] },
    'Effect.runPromiseExit': { deviations: ['DV-01', 'DV-02', 'DV-03'], testOnly: ['assertOk'] },
    'Effect.runSync': { deviations: ['DV-01'], testOnly: [] },
    'Effect.runSyncExit': { deviations: ['DV-01'], testOnly: [] },
    'Effect.runFork': { deviations: ['DV-01'], testOnly: [] },
    'Exit.isSuccess': { deviations: ['DV-02'], testOnly: [] },
    'Exit.isFailure': { deviations: ['DV-02'], testOnly: [] },
    'ManagedRuntime.make': {
      deviations: ['DV-18', 'DV-19', 'DV-34'],
      decisions: ['D-40', 'D-08', 'DL-32'],
      testOnly: [],
    },
    TestClock: { group: 'MG-19', decisions: ['D-53'], deviations: ['DV-20', 'DV-32'] },
    'Effect.sleep': { deviations: ['DV-20'], semantics: [] },
    'Clock.currentTimeMillis': { deviations: ['DV-20'], semantics: [] },
    'Clock.Clock': { deviations: ['DV-20'], semantics: [] },
    'Random.next': random,
    'Random.nextBoolean': random,
    'Random.nextInt': random,
    'Random.nextBetween': random,
    'Random.nextIntBetween': random,
    'Effect.retry': { deviations: ['DV-15', 'DV-17', 'DV-38'], decisions: ['D-12', 'D-52'] },
    'Effect.repeat': { outcome: 'inferred', confidence: 'medium' },
    'Schedule.fixed': { outcome: 'inferred', confidence: 'medium' },
    'Effect.fork': { group: 'MG-01', confidence: 'medium' },
    'Effect.forkChild': { group: 'MG-01', confidence: 'medium' },
    Fiber: { group: 'MG-01', confidence: 'medium' },
    'Effect.fail': { semantics: ['SP-08'] },
    'Effect.die': { semantics: ['SP-08'] },
    'Effect.flip': { outcome: 'inferred' },
    'Effect.uninterruptible': { semantics: ['SP-10'], decisions: ['D-38'] },
    'Effect.andThen': { outcome: 'inferred' },
    'Effect.flatMap': { outcome: 'inferred' },
    'Effect.filterOrFail': { outcome: 'inferred' },
    'Data.TaggedError': { deviations: ['DV-19', 'DV-35'] },
    'Data.TaggedClass': { outcome: 'defaulted', confidence: 'medium', semantics: ['SP-07'] },
    'Data.Class': { outcome: 'defaulted', confidence: 'medium', semantics: ['SP-07'] },
    'Context.Tag': { outcome: 'inferred', confidence: 'medium' },
    'Context.GenericTag': { outcome: 'inferred', confidence: 'medium' },
    'Context.Reference': { outcome: 'inferred', confidence: 'medium' },
    'Logger.make': { semantics: [] },
    'Run.provide': { testOnly: [] },
    'Imports.add': { outcome: 'exact', confidence: 'high' },
    'Imports.remove': { outcome: 'exact', confidence: 'high' },
    'Checks.canThrow': {
      deviations: ['DV-47'],
      semantics: ['SP-35'],
      decisions: ['DL-132', 'D-32'],
    },
  };
}

const KEY_META: Readonly<Record<string, Partial<Meta>>> = Object.freeze(deepFreeze(keyMetaTable()));

function metaOf(key: string, rule: Spec['rule']): Meta {
  const base: Meta = RULE_META[rule] ?? { group: 'IL', outcome: 'fallback', confidence: 'low' };
  return { ...base, ...KEY_META[key] };
}

function provenanceOf(
  meta: Meta,
): Pick<MappingEntry, 'deviations' | 'semantics' | 'decisions' | 'testOnlyIntroduces'> {
  return {
    deviations: Object.freeze([...(meta.deviations ?? [])]),
    semantics: Object.freeze([...(meta.semantics ?? [])]),
    decisions: Object.freeze([...(meta.decisions ?? [])]),
    testOnlyIntroduces: Object.freeze([...(meta.testOnly ?? [])]),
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
  return Object.freeze({
    key,
    module,
    member,
    kind: isType ? 'type' : 'value',
    replacement: spec.replacement,
    target: spec.target ?? '@better-effect/core',
    introduces: Object.freeze([...(spec.introduces ?? [])]),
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
  });
}

export function many(
  module: string,
  members: readonly string[],
  spec: Spec,
): readonly MappingEntry[] {
  return Object.freeze(members.map((member) => build(module, member, spec)));
}

export const E = 'Effect';
