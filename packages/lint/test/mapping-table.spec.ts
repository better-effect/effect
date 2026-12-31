import { describe, expect, it } from '@rstest/core';
import {
  GENERATED_NAMES,
  GUIDE_URL_BASE,
  KNOWN_NAMES,
  MAPPING,
  guideURL,
  lookup,
} from '../src/mapping.ts';
import type { RuleID } from '../src/mapping/entry-types.ts';

const PR55_APIS: readonly string[] = [
  'Data.TaggedError',
  'Context.Service',
  'Layer.effect',
  'Layer.sync',
  'Layer.succeed',
  'Layer.mergeAll',
  'Layer.provideMerge',
  'Effect.try',
  'Effect.tryPromise',
  'Effect.map',
  'Effect.gen',
  'Effect.fn',
  'Effect.mapError',
  'Effect.filterOrFail',
  'Effect.provideService',
  'Effect.callback',
  'Effect.timeoutOrElse',
  'Effect.retry',
  'Effect.catchTag',
  'Effect.catchTags',
  'Effect.forEach',
  'Effect.sync',
  'Effect.log',
  'Effect.catchCause',
  'Effect.failCause',
  'Effect.andThen',
  'Effect.fail',
  'Effect.asVoid',
  'Effect.ignore',
  'Effect.acquireUseRelease',
  'Effect.runPromise',
  'Effect.runPromiseExit',
  'Effect.runSync',
  'Effect.flip',
  'Effect.die',
  'Effect.promise',
  'Effect.succeed',
  'Effect.as',
  'Cache.makeWith',
  'Cache.get',
  'Exit.isSuccess',
  'Exit.isFailure',
  'Duration.millis',
  'Duration.zero',
  'Clock.currentTimeMillis',
  'Clock.Clock',
  'Schedule.spaced',
  'ManagedRuntime.make',
  'Cause.squash',
  'Cause.hasInterruptsOnly',
  'Logger.layer',
  'Logger.make',
  'Function.pipe',
];

const RULE_IDS: ReadonlySet<RuleID> = new Set<RuleID>([
  'migrate-imports',
  'migrate-pipe',
  'migrate-tagged-error',
  'migrate-gen',
  'migrate-promise-interop',
  'migrate-combinators',
  'migrate-error-handling',
  'migrate-time',
  'migrate-concurrency',
  'migrate-schedule',
  'migrate-cache',
  'migrate-services',
  'migrate-run',
  'migrate-resources',
  'migrate-logging',
  'migrate-option',
  'migrate-rational',
  'migrate-schema',
]);

const FIX_KINDS: ReadonlySet<string> = new Set(['auto', 'suggest', 'manual']);
const CONTEXT_MEMBERS: ReadonlySet<string> = new Set([
  'use',
  'fail',
  'deps',
  'signal',
  'now',
  'sleep',
  'random',
]);
const DUAL_ALLOW_LIST: ReadonlySet<string> = new Set([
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
  ].map((m) => `Effect.${m}`),
  'Layer.provide',
  'Layer.provideMerge',
  'Layer.merge',
]);

const RATIONAL_REWRITTEN: readonly string[] = [
  'Rational',
  'makeUnsafe',
  'fromBigInt',
  'sum',
  'subtract',
  'multiply',
  'divideUnsafe',
  'negate',
  'abs',
  'sign',
  'equals',
  'isZero',
  'isLessThan',
  'isLessThanOrEqualTo',
  'isGreaterThan',
  'isGreaterThanOrEqualTo',
  'powUnsafe',
  'nthRootUnsafe',
];

const RATIONAL_MANUAL: readonly string[] = [
  'make',
  'fromNumber',
  'fromString',
  'divide',
  'pow',
  'nthRoot',
  'fromStringUnsafe',
  'fromNumberUnsafe',
  'toNumberUnsafe',
  'format',
  'fromBigDecimal',
  'toBigDecimal',
  'between',
  'clamp',
  'min',
  'max',
  'isInteger',
  'isNegative',
  'isPositive',
  'isRational',
  'sumAll',
  'multiplyAll',
  'Order',
  'Equivalence',
];

describe('mapping table', () => {
  it('[RAT-19] the rewritten Rational members have an automatic row and the other members have none', () => {
    const rows = MAPPING.filter((entry) => entry.module === 'Rational');
    expect([RATIONAL_REWRITTEN.length, RATIONAL_MANUAL.length]).toStrictEqual([18, 24]);
    expect(
      rows.map((entry) => `${entry.member}:${entry.fix}:${entry.rule}`).toSorted(),
    ).toStrictEqual(
      RATIONAL_REWRITTEN.map((member) => `${member}:auto:migrate-rational`).toSorted(),
    );
    expect(rows.filter((entry) => RATIONAL_MANUAL.includes(entry.member))).toStrictEqual([]);
  });

  it('[mapping] covers every PR #55 Effect API', () => {
    expect(PR55_APIS.length).toBeGreaterThan(50);
    for (const api of PR55_APIS) {
      const dot = api.indexOf('.');
      const entry = lookup(api.slice(0, dot), api.slice(dot + 1));
      expect(entry, api).toBeDefined();
    }
  });

  it('[OP-19] Option.Option and its six members have a MAPPING row for migrate-option', () => {
    const members = ['Option', 'some', 'none', 'isSome', 'isNone', 'match', 'getOrElse'];
    expect(members).toHaveLength(7);
    for (const member of members) {
      const entry = lookup('Option', member);
      expect(entry?.rule, `Option.${member}`).toBe('migrate-option');
    }
  });

  it('[OP-33] the five Option bridge and extractor members have an automatic MAPPING row for migrate-option', () => {
    const members = [
      'fromNullishOr',
      'fromUndefinedOr',
      'fromNullOr',
      'getOrUndefined',
      'getOrNull',
    ];
    expect(members).toHaveLength(5);
    for (const member of members) {
      const entry = lookup('Option', member);
      expect(entry?.rule, `Option.${member}`).toBe('migrate-option');
      expect(entry?.fix, `Option.${member}`).toBe('auto');
    }
  });

  it('[mapping] keys are unique and equal module.member', () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const entry of MAPPING) {
      expect(entry.key).toBe(
        entry.member === '' ? entry.module : `${entry.module}.${entry.member}`,
      );
      expect(seen.has(entry.key), `duplicate ${entry.key}`).toBe(false);
      seen.add(entry.key);
    }
  });

  it("[mapping] every entry's rule is a RuleId and fix kind valid; auto entries have a non-empty replacement", () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    for (const entry of MAPPING) {
      expect(RULE_IDS.has(entry.rule), entry.key).toBe(true);
      expect(FIX_KINDS.has(entry.fix), entry.key).toBe(true);
      if (entry.fix === 'auto') {
        expect(entry.replacement.trim().length, entry.key).toBeGreaterThan(0);
      }
    }
  });

  it('[mapping] every introduced name is a known name or a context member', () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    const known = new Set(KNOWN_NAMES.map((entry) => entry.name));
    const generated = new Set(GENERATED_NAMES.map((entry) => entry.name));
    for (const entry of MAPPING) {
      for (const name of entry.introduces) {
        expect(
          known.has(name) || generated.has(name) || CONTEXT_MEMBERS.has(name),
          `${entry.key} introduces ${name}`,
        ).toBe(true);
      }
    }
  });

  it('[mapping] guideUrl builds GUIDE_URL_BASE#anchor; lookup returns undefined for unknown members', () => {
    expect(guideURL('imports')).toBe(`${GUIDE_URL_BASE}#imports`);
    expect(guideURL('rule-migrate-gen')).toBe(`${GUIDE_URL_BASE}#rule-migrate-gen`);
    expect(lookup('Effect', 'noSuchMember')).toBeUndefined();
    expect(lookup('NoSuchModule', 'gen')).toBeUndefined();
  });

  it('[mapping] dual is true only for allow-listed functions', () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    for (const entry of MAPPING) {
      if (entry.dual) {
        expect(DUAL_ALLOW_LIST.has(entry.key), `${entry.key} must not be dual`).toBe(true);
      }
    }
    for (const key of DUAL_ALLOW_LIST) {
      const dot = key.indexOf('.');
      const entry = lookup(key.slice(0, dot), key.slice(dot + 1));
      if (entry !== undefined) {
        expect(entry.dual, key).toBe(true);
      }
    }
    expect(MAPPING.some((entry) => entry.dual)).toBe(true);
  });

  it("[mapping] lookup('Effect', '__proto__') returns undefined", () => {
    expect(lookup('Effect', '__proto__')).toBeUndefined();
    expect(lookup('__proto__', 'gen')).toBeUndefined();
    expect(lookup('Effect', 'constructor')).toBeUndefined();
  });
});
