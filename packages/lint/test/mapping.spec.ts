/*
Feature: Migration mapping table
  As a migration rule author
  I want one table that says what replaces every Effect API
  So that the rules, the migrate report and the guide all read the same facts

  Scenario: every API used by PR #55 is mapped
    Given the list of Effect APIs used by the stripe-webhook-router
    When I look each one up by module and member
    Then every lookup finds an entry

  Scenario: keys are unique and spelled module.member
    Given the mapping table
    Then no two entries share a key
    And every key equals the module, a dot and the member

  Scenario: entries are well formed
    Given the mapping table
    Then every entry names a valid rule and a valid fix kind
    And every entry with fix "auto" has a non-empty replacement

  Scenario: every upstream module has a fate
    Given the module headings of conversion bundles C08 to C12 (149 modules)
    Then every heading has a fate in MODULE_FATES
    And every fate names a module that appears in a heading

  Scenario: introduced names are importable
    Given the names an entry introduces
    Then each is a known name, a generated name, or one of the context members use, fail, deps, signal, now, sleep, random

  Scenario: known names match the public surface
    Given the declared public surface of the core package
    Then every known core name is exported by it
    And known schedule, cache and wire names stay within retry, exponential, repeat, memo, wire, lazy

  Scenario: guide links and lookups
    When I build a guide URL for an anchor
    Then it is the guide base URL, a hash and the anchor
    And looking up an unknown member gives nothing

  Scenario: only real data-first functions are dual
    Given the allow-list of data-first capable functions
    Then every dual entry is on that list
    And every list member that is mapped is marked dual

  Scenario: no prototype lookups
    When I look up Effect with the member "__proto__"
    Then nothing is returned

  [phase3] Scenario: every entry has a group id from the migration-automatic group list
    Given the 103 group ids of migration-automatic section 2 plus IL
    Then every entry group is one of them
    And an entry owned by a rule that is not migrate-imports names a real group, not IL

  [phase3] Scenario: every entry owned by a migrate rule is auto
    Given the mapping table
    Then every entry except the generic C08 rows has fix auto
    And a copy of an entry with fix suggest or manual is rejected by the same check
    And the generic C08 rows stay manual, outcome fallback, owned by migrate-imports

  Scenario: provenance lines point at the cited row
    Given the conversion bundles C08 to C12 and the source of every MAPPING entry and every module fate
    When I read each cited line, range or list (the bundle prefix carries over to later numbers)
    Then every cited item of a MAPPING entry mentions the member name (the module name for a module-level entry)
    And every cited line of a module fate starts with "Module disposition:"
    And the nearest preceding "# packages/effect/<Module> →" heading names that module
    And a source made only of explicit non-bundle origin tokens (pr55, core.md §<section>, a docs/ path) is accepted
    And any C0x item next to such a token must still mention the member
    And a failure lists the first 20 offenders with their source

  [phase3] Scenario: retired names are gone
    Then runOrThrow and fromPromise appear in no replacement, introduces list or KNOWN_NAMES
    And airlock, any, expectOk, expectFailure and fakeDeps are known names

  [phase3] Scenario: race and raceAll name any
    Then Effect.race and Effect.raceAll replacements name any, carry SP-02 and DV-11

  [phase3] Scenario: forEach, all, timeout and timeoutOrElse
    Then Effect.forEach and Effect.all carry SP-01 and DV-10
    And Effect.timeoutOrElse and Effect.timeout introduce timeout, no generated helper, and carry SP-04 and D-03

  [phase3] Scenario: promise interop introduces airlock
    Then Effect.tryPromise, try, promise and callback introduce airlock and carry DL-29, DV-14, SP-09

  [phase3] Scenario: run entries
    Then Effect.runPromise and runPromiseExit introduce run and carry DV-01 and DV-03
    And expectOk is introduced only in test files (testOnlyIntroduces), never in other files

  [phase3] Scenario: ManagedRuntime.make
    Then it introduces wire and run, not lazy (DL-32)

  [phase3] Scenario: retry and exponential
    Then Effect.retry carries SP-05 and DV-15
    And the Schedule.exponential replacement uses the options form

  [phase3] Scenario: logging and resources are separate rules
    Then Effect.log, logInfo, logWarning, logError, logDebug and Logger.make, Logger.layer are owned by migrate-logging
    And acquireUseRelease, acquireRelease, ensuring, addFinalizer and scoped are owned by migrate-resources

  [phase3] Scenario: generated names
    Then UnknownFailure, flip, parseDurationMs, consoleLogger and MigratedLogger map to exactly one generated module each
    And no generated name is also a known name
    And a list with a duplicate name is detected as invalid
    And an unknown name has no generated module

  [h7-content] Scenario: no stale token in any replacement text (SP-16, DL-58)
    Given every MAPPING replacement and every MODULE_FATES target
    Then none contains a ".ok" property access, an "_tag" access or the word "adapter"
    And none still carries the open question Q-C08-03

  [h7-content] Scenario: the stale-token check itself (invalid and exceptional input)
    Given a text with "r.ok", one with "e._tag", one with "an adapter", one with "Q-C08-03" and an empty text
    Then the check flags the first four and accepts the empty text and a text with "r.kind === 'ok'"

  [h7-content] Scenario: raceFirst and raceAllFirst are decided (DL-59)
    Then both rows are core rows that show race, say first to settle like Promise.race and name Effect's race as any
    And both carry DL-59, and so do Effect.race and Effect.raceAll

  [h7-content] Scenario: result checks read the kind (SP-16)
    Then Effect.isSuccess, Effect.isFailure, Effect.fromResult, Effect.partition, Effect.validate, Exit.isSuccess and Exit.isFailure all mention a "kind" check

  [h7-content] Scenario: error discriminants read name (SP-16)
    Then Effect.catchReason, catchReasons, unwrapReason, tapError, tapErrorTag and TagsWithReason read "name"
    And the Filter and Result module fates say "x.name" and "r.kind === 'ok'"

  [h7-content] Scenario: sequential zips and airlock without retry (DL-59, DL-54)
    Then Effect.zip and Effect.zipWith show "concurrency: 1"
    And Effect.tryPromise shows "retryOnError: false" and DL-54

  [T-1179] Scenario: every promise lifter shows retryOnError false
    Then Effect.tryPromise, try, promise and callback all show "retryOnError: false" in their replacement

  [h7-content] Scenario: entry points and detached work live in recipes
    Then the Runtime module fate names the process-main recipe airlocks/main.ts
    And Effect.forkDetach names recipes for waitUntil

  [T-1191] Scenario: every generated name is introduced by a row
    Given the generated names UnknownFailure, flip, parseDurationMs, consoleLogger and MigratedLogger
    Then each is listed in the introduces of at least one mapping row

  [T-1191] Scenario: the rows whose fixer emits a generated helper list it
    Then Logger.make and Logger.layer introduce consoleLogger and MigratedLogger
    And Effect.flip introduces flip and keeps asResult
    And Effect.tryPromise and Effect.try introduce UnknownFailure and keep airlock
    And Duration.millis, Duration.seconds and Duration.minutes introduce parseDurationMs

  [T-1191] Scenario: a row that emits no generated helper introduces none (invalid input)
    Then Effect.runPromise, Effect.timeout, Effect.promise and Duration.zero introduce no generated name

  [T-1191] Scenario: the site-key table does not carry a second list of generated names (exceptional)
    Then the lint package no longer exports GENERATES, so no name is counted twice

Unit tests are generated from this BDD description.
*/
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  GENERATED_NAMES,
  GUIDE_URL_BASE,
  KNOWN_NAMES,
  MAPPING,
  MODULE_FATES,
  generatedModuleOf,
  guideUrl,
  lookup,
} from '../src/mapping.ts';
import type { GeneratedModuleId, MappingEntry, RuleId } from '../src/mapping.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');
const ARCH = resolve(REPO_ROOT, 'docs/architecture');
const BUNDLES = [
  'C08-effect-core-01.md',
  'C09-effect-core-02.md',
  'C10-effect-core-03.md',
  'C11-effect-core-04.md',
  'C12-effect-core-05.md',
];
const EXPECTED_MODULE_COUNT = 149;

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

const RULE_IDS: ReadonlySet<RuleId> = new Set<RuleId>([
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
  'migrate-schema',
]);
const GROUP_IDS: ReadonlySet<string> = new Set([
  ...Array.from({ length: 31 }, (_, i) => `MG-${String(i + 1).padStart(2, '0')}`),
  ...[
    2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25, 26, 27, 28, 33, 34, 35, 38, 40,
    41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52, 53, 54, 55, 56, 57, 58, 59, 60,
  ].map((n) => `OQ:D-${String(n).padStart(2, '0')}`),
  ...Array.from({ length: 23 }, (_, i) => `OS-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 4 }, (_, i) => `TL-${String(i + 1).padStart(2, '0')}`),
]);
const IMPORT_LEVEL = 'IL';
const RETIRED_NAMES: readonly string[] = ['runOrThrow', 'fromPromise'];
const WAVE_A_CORE_NAMES: readonly string[] = [
  'DEFAULT_RELEASE_DEADLINE_MS',
  'NamedError',
  'TimeoutLimitError',
  'airlock',
  'all',
  'allSettled',
  'any',
  'asResult',
  'err',
  'map',
  'mapError',
  'ok',
  'op',
  'orElse',
  'provide',
  'race',
  'recover',
  'resource',
  'run',
  'settle',
  'shield',
  'tap',
  'timeout',
];
// Known but not yet exported by core (not part of this build): `scope` (T-1108) and `idempotent` (T-1112; core exports only the type).
const WAVE_B_CORE_NAMES: readonly string[] = ['idempotent', 'scope'];
const EXPECTED_GENERATED: Readonly<Record<string, GeneratedModuleId>> = {
  UnknownFailure: 'airlocks/unknown.ts',
  flip: 'src/migrated/flip.ts',
  parseDurationMs: 'src/migrated/duration.ts',
  consoleLogger: 'src/migrated/log.ts',
  MigratedLogger: 'src/migrated/log.ts',
};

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
const OTHER_PACKAGE_NAMES: ReadonlySet<string> = new Set([
  'retry',
  'exponential',
  'repeat',
  'memo',
  'wire',
  'WireErrors',
  'lazy',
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

function isGenericRow(entry: MappingEntry): boolean {
  return entry.rule === 'migrate-imports' && entry.source.startsWith('C08:');
}

/** Returns the keys of migrate-rule entries that are not auto (generic C08 rows excluded). */
function nonAutoMigrateKeys(entries: readonly MappingEntry[]): readonly string[] {
  return entries
    .filter((entry) => !isGenericRow(entry) && entry.fix !== 'auto')
    .map((entry) => entry.key);
}

function duplicates(names: readonly string[]): readonly string[] {
  return names.filter((name, index) => names.indexOf(name) !== index);
}

function entryOf(module: string, member: string): MappingEntry {
  const entry = lookup(module, member);
  if (entry === undefined) {
    throw new Error(`no entry for ${module}.${member}`);
  }
  return entry;
}

function mentionsName(entry: MappingEntry, name: string): boolean {
  const word = new RegExp(`\\b${name}\\b`);
  return word.test(entry.replacement) || entry.introduces.includes(name);
}

function readText(...segments: readonly string[]): string {
  return readFileSync(resolve(ARCH, ...segments), 'utf8');
}

function bundleModules(): ReadonlySet<string> {
  const modules = new Set<string>();
  for (const file of BUNDLES) {
    for (const line of readText('conversion', file).split('\n')) {
      const match = /^# packages\/effect\/(\S+) → better-effect/.exec(line);
      if (match?.[1] !== undefined) {
        modules.add(match[1]);
      }
    }
  }
  return modules;
}

function coreNames(): ReadonlySet<string> {
  const names = new Set<string>();
  for (const line of readText('specs', 'api-sources', 'core.d.ts').split('\n')) {
    const match = /^export (?:declare (?:function|const|class)|type|interface) (\w+)/.exec(line);
    if (match?.[1] !== undefined) {
      names.add(match[1]);
    }
  }
  return names;
}

describe('mapping table', () => {
  it('[mapping] covers every PR #55 Effect API', () => {
    expect(PR55_APIS.length).toBeGreaterThan(50);
    for (const api of PR55_APIS) {
      const dot = api.indexOf('.');
      const entry = lookup(api.slice(0, dot), api.slice(dot + 1));
      expect(entry, api).toBeDefined();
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

  it('[mapping] every MODULE_FATES module appears as a bundle heading, and every heading has a fate', () => {
    const headings = bundleModules();
    expect(headings.size).toBe(EXPECTED_MODULE_COUNT);
    const fates = new Set(MODULE_FATES.map((fate) => fate.module));
    expect(fates.size).toBe(MODULE_FATES.length);
    for (const module of headings) {
      expect(fates.has(module), `no fate for ${module}`).toBe(true);
    }
    for (const module of fates) {
      expect(headings.has(module), `unknown module ${module}`).toBe(true);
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

  it('[mapping] KNOWN_NAMES matches the public surface', () => {
    expect(KNOWN_NAMES.length).toBeGreaterThan(0);
    const core = new Set([...coreNames(), ...WAVE_A_CORE_NAMES, ...WAVE_B_CORE_NAMES]);
    for (const entry of KNOWN_NAMES) {
      if (entry.from === '@better-effect/core') {
        expect(core.has(entry.name), `core does not export ${entry.name}`).toBe(true);
      } else if (entry.from !== '@better-effect/test') {
        expect(OTHER_PACKAGE_NAMES.has(entry.name), `${entry.from} ${entry.name}`).toBe(true);
      }
    }
  });

  it('[mapping] guideUrl builds GUIDE_URL_BASE#anchor; lookup returns undefined for unknown members', () => {
    expect(guideUrl('imports')).toBe(`${GUIDE_URL_BASE}#imports`);
    expect(guideUrl('rule-migrate-gen')).toBe(`${GUIDE_URL_BASE}#rule-migrate-gen`);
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

describe('mapping table [phase3]', () => {
  it('[mapping-phase3] every entry has a group id from the migration-automatic list', () => {
    expect(GROUP_IDS.size).toBe(103);
    for (const entry of MAPPING) {
      expect(GROUP_IDS.has(entry.group) || entry.group === IMPORT_LEVEL, entry.key).toBe(true);
      if (entry.rule !== 'migrate-imports') {
        expect(entry.group, `${entry.key} needs a real group`).not.toBe(IMPORT_LEVEL);
      }
    }
  });

  it('[mapping-phase3] every entry owned by a migrate rule is auto', () => {
    expect(nonAutoMigrateKeys(MAPPING)).toEqual([]);
  });

  it('[mapping-phase3] the table property rejects a migrate entry with suggest or manual', () => {
    const base = entryOf('Effect', 'gen');
    expect(nonAutoMigrateKeys([{ ...base, fix: 'suggest' }])).toEqual(['Effect.gen']);
    expect(nonAutoMigrateKeys([{ ...base, fix: 'manual' }])).toEqual(['Effect.gen']);
    expect(nonAutoMigrateKeys([base])).toEqual([]);
  });

  it('[mapping-phase3] the generic C08 rows stay manual with outcome fallback', () => {
    const generic = MAPPING.filter(isGenericRow);
    expect(generic.length).toBeGreaterThan(100);
    for (const entry of generic) {
      expect(entry.fix, entry.key).toBe('manual');
      expect(entry.outcome, entry.key).toBe('fallback');
    }
  });

  it('[mapping-phase3] runOrThrow and fromPromise are retired everywhere', () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    for (const retired of RETIRED_NAMES) {
      expect(
        KNOWN_NAMES.some((known) => known.name === retired),
        `KNOWN_NAMES has ${retired}`,
      ).toBe(false);
      for (const entry of MAPPING) {
        expect(mentionsName(entry, retired), `${entry.key} mentions ${retired}`).toBe(false);
      }
    }
  });

  it('[mapping-phase3] airlock, any, expectOk, expectFailure and fakeDeps are known names', () => {
    const known = new Set(KNOWN_NAMES.map((entry) => entry.name));
    for (const name of ['airlock', 'any', 'expectOk', 'expectFailure', 'fakeDeps']) {
      expect(known.has(name), name).toBe(true);
    }
  });

  it('[mapping-phase3] race and raceAll name any and carry SP-02 and DV-11', () => {
    for (const member of ['race', 'raceAll']) {
      const entry = entryOf('Effect', member);
      expect(entry.replacement, member).toMatch(/\bany\b/);
      expect(entry.semantics, member).toContain('SP-02');
      expect(entry.deviations, member).toContain('DV-11');
    }
  });

  it('[mapping-phase3] forEach and all carry SP-01 and DV-10', () => {
    for (const member of ['forEach', 'all']) {
      const entry = entryOf('Effect', member);
      expect(entry.semantics, member).toContain('SP-01');
      expect(entry.deviations, member).toContain('DV-10');
    }
  });

  it('[mapping-phase3] timeoutOrElse and timeout introduce core timeout and carry SP-04 and D-03', () => {
    for (const member of ['timeoutOrElse', 'timeout']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('timeout');
      expect(entry.target, member).toBe('@better-effect/core');
      expect(entry.semantics, member).toContain('SP-04');
      expect(entry.decisions, member).toContain('D-03');
      expect(entry.replacement, member).not.toMatch(/timeoutAfterCleanup/);
    }
  });

  it('[mapping-phase3] tryPromise, try, promise and callback introduce airlock and carry DL-29, DV-14, SP-09', () => {
    for (const member of ['tryPromise', 'try', 'promise', 'callback']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('airlock');
      expect(entry.decisions, member).toContain('DL-29');
      expect(entry.deviations, member).toContain('DV-14');
      expect(entry.semantics, member).toContain('SP-09');
    }
  });

  it('[mapping-phase3] runPromise and runPromiseExit introduce run, expectOk only in tests', () => {
    for (const member of ['runPromise', 'runPromiseExit']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('run');
      expect(entry.introduces, member).not.toContain('expectOk');
      expect(entry.testOnlyIntroduces, member).toContain('expectOk');
      expect(entry.deviations, member).toContain('DV-01');
      expect(entry.deviations, member).toContain('DV-03');
    }
  });

  it('[mapping-phase3] ManagedRuntime.make introduces wire and run, not lazy', () => {
    const entry = entryOf('ManagedRuntime', 'make');
    expect(entry.introduces).toContain('wire');
    expect(entry.introduces).toContain('run');
    expect(entry.introduces).not.toContain('lazy');
    expect(entry.decisions).toContain('DL-32');
  });

  it('[mapping-phase3] retry carries SP-05 and DV-15; exponential uses the options form', () => {
    const retry = entryOf('Effect', 'retry');
    expect(retry.semantics).toContain('SP-05');
    expect(retry.deviations).toContain('DV-15');
    expect(entryOf('Schedule', 'exponential').replacement).toMatch(/exponential\(\{/);
  });

  it('[mapping-phase3] logging and resources are owned by separate rules', () => {
    for (const member of ['log', 'logInfo', 'logWarning', 'logError', 'logDebug']) {
      expect(entryOf('Effect', member).rule, member).toBe('migrate-logging');
    }
    for (const member of ['make', 'layer']) {
      expect(entryOf('Logger', member).rule, member).toBe('migrate-logging');
    }
    for (const member of [
      'acquireUseRelease',
      'acquireRelease',
      'ensuring',
      'addFinalizer',
      'scoped',
    ]) {
      expect(entryOf('Effect', member).rule, member).toBe('migrate-resources');
    }
  });

  it('[mapping-phase3] every generated name maps to exactly one generated module', () => {
    const names = GENERATED_NAMES.map((entry) => entry.name);
    expect([...names].sort()).toEqual(Object.keys(EXPECTED_GENERATED).sort());
    expect(duplicates(names)).toEqual([]);
    for (const [name, module] of Object.entries(EXPECTED_GENERATED)) {
      expect(generatedModuleOf(name), name).toBe(module);
    }
  });

  it('[mapping-phase3] no generated name clashes with a known name', () => {
    const known = new Set(KNOWN_NAMES.map((entry) => entry.name));
    expect(GENERATED_NAMES.length).toBeGreaterThan(0);
    for (const entry of GENERATED_NAMES) {
      expect(known.has(entry.name), entry.name).toBe(false);
    }
  });

  it('[mapping-phase3] a duplicate name is detected and an unknown name has no module', () => {
    expect(duplicates(['a', 'b', 'a'])).toEqual(['a']);
    expect(generatedModuleOf('noSuchGeneratedName')).toBeUndefined();
  });
});

describe('[mapping T-1191] generated helpers are introduced by their rows', () => {
  it('[mapping-introduces-generated] every generated name is introduced by at least one row', () => {
    expect(GENERATED_NAMES.length).toBeGreaterThan(0);
    for (const generated of GENERATED_NAMES) {
      const owners = MAPPING.filter((entry) => entry.introduces.includes(generated.name));
      expect(owners.length, generated.name).toBeGreaterThan(0);
    }
  });

  it('[mapping-introduces-generated] the rows whose fixer emits a generated helper list it', () => {
    for (const member of ['make', 'layer']) {
      const { introduces } = entryOf('Logger', member);
      expect(introduces, member).toContain('consoleLogger');
      expect(introduces, member).toContain('MigratedLogger');
    }
    expect(entryOf('Effect', 'flip').introduces).toEqual(['asResult', 'flip']);
    for (const member of ['tryPromise', 'try']) {
      const { introduces } = entryOf('Effect', member);
      expect(introduces, member).toContain('UnknownFailure');
      expect(introduces, member).toContain('airlock');
    }
    for (const member of ['millis', 'seconds', 'minutes']) {
      expect(entryOf('Duration', member).introduces, member).toContain('parseDurationMs');
    }
  });

  it('[mapping-introduces-generated] a row that emits no generated helper introduces none', () => {
    const generated = new Set(GENERATED_NAMES.map((entry) => entry.name));
    for (const [module, member] of [
      ['Effect', 'runPromise'],
      ['Effect', 'timeout'],
      ['Effect', 'promise'],
      ['Duration', 'zero'],
    ] as const) {
      const hits = entryOf(module, member).introduces.filter((name) => generated.has(name));
      expect(hits, `${module}.${member}`).toEqual([]);
    }
  });

  it('[mapping-introduces-generated] the lint package no longer exports a second GENERATES list', async () => {
    const entry: Readonly<Record<string, unknown>> = await import('../src/index.ts');
    expect(Object.keys(entry)).not.toContain('GENERATES');
  });
});

interface CitedLine {
  readonly bundle: string;
  readonly from: number;
  readonly to: number;
}

function parseSource(source: string): readonly CitedLine[] {
  const cited: CitedLine[] = [];
  let bundle = '';
  for (const part of source.split(/[,;]/)) {
    const match = /^\s*(?:(C\d+):)?(\d+)(?:-(\d+))?\s*$/.exec(part);
    if (match === null) {
      continue;
    }
    bundle = match[1] ?? bundle;
    const from = Number(match[2]);
    cited.push({
      bundle,
      from,
      to: match[3] === undefined ? from : Number(match[3]),
    });
  }
  return cited;
}

const bundleLines = new Map<string, readonly string[]>();

function linesOf(bundle: string): readonly string[] {
  const cached = bundleLines.get(bundle);
  if (cached !== undefined) {
    return cached;
  }
  const file = BUNDLES.find((name) => name.startsWith(`${bundle}-`));
  const lines = file === undefined ? [] : readText('conversion', file).split('\n');
  bundleLines.set(bundle, lines);
  return lines;
}

function lineAt(bundle: string, line: number): string {
  return linesOf(bundle)[line - 1] ?? '';
}

function headingBefore(bundle: string, line: number): string {
  const lines = linesOf(bundle);
  for (let index = Math.min(line, lines.length) - 1; index >= 0; index -= 1) {
    const match = /^# packages\/effect\/(\S+) →/.exec(lines[index] ?? '');
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }
  return '';
}

const ORIGIN_TOKEN = /^(?:pr55|core\.md §\S+|docs\/\S+)$/;

function onlyOriginTokens(source: string): boolean {
  const parts = source.split(/[,;]/).map((part) => part.trim());
  return parts.length > 0 && parts.every((part) => ORIGIN_TOKEN.test(part));
}

function citesName(item: CitedLine | undefined, name: string): boolean {
  let found = false;
  if (item !== undefined) {
    for (let line = item.from; line <= item.to; line += 1) {
      found = found || lineAt(item.bundle, line).includes(name);
    }
  }
  return found;
}

function mappingOffenders(): readonly string[] {
  const offenders: string[] = [];
  for (const entry of MAPPING) {
    const name = entry.member === '' ? entry.module : entry.member;
    const cited = parseSource(entry.source);
    if (cited.length === 0 && onlyOriginTokens(entry.source)) {
      continue;
    }
    const items = cited.length === 0 ? [undefined] : cited;
    for (const item of items) {
      if (!citesName(item, name)) {
        offenders.push(`${entry.key} (${name}) ${entry.source}`);
      }
    }
  }
  return offenders;
}

function fateOffenders(): readonly string[] {
  const offenders: string[] = [];
  for (const fate of MODULE_FATES) {
    const cited = parseSource(fate.source);
    const items = cited.length === 0 ? [undefined] : cited;
    for (const item of items) {
      const ok =
        item !== undefined &&
        lineAt(item.bundle, item.from).startsWith('Module disposition:') &&
        headingBefore(item.bundle, item.from) === fate.module;
      if (!ok) {
        offenders.push(`${fate.module} ${fate.source}`);
      }
    }
  }
  return offenders;
}

describe('mapping provenance', () => {
  it('points every MAPPING source at a line that mentions the member', () => {
    const offenders = mappingOffenders();
    expect(offenders.slice(0, 20), `${String(offenders.length)} offenders`).toEqual([]);
  });

  it('points every module fate at its Module disposition line', () => {
    const offenders = fateOffenders();
    expect(offenders.slice(0, 20), `${String(offenders.length)} offenders`).toEqual([]);
  });
});

const STALE_TOKENS: readonly RegExp[] = [/\.ok\b/, /_tag/, /adapter/i, /Q-C08-03/];

function staleTokens(text: string): readonly string[] {
  return STALE_TOKENS.filter((token) => token.test(text)).map((token) => token.source);
}

describe('mapping H7 content', () => {
  it('[h7-content] no stale token in any replacement text', () => {
    const offenders = [
      ...MAPPING.filter((entry) => staleTokens(entry.replacement).length > 0).map(
        (entry) => entry.key,
      ),
      ...MODULE_FATES.filter((fate) => staleTokens(fate.target).length > 0).map(
        (fate) => fate.module,
      ),
    ];
    expect(offenders).toEqual([]);
  });

  it('[h7-content] the stale-token check flags stale text and accepts current text', () => {
    expect(staleTokens('if (!r.ok) return')).toHaveLength(1);
    expect(staleTokens('warn(e._tag)')).toHaveLength(1);
    expect(staleTokens('waitUntil in adapters')).toHaveLength(1);
    expect(staleTokens('Q-C08-03: open')).toHaveLength(1);
    expect(staleTokens('')).toEqual([]);
    expect(staleTokens("if (r.kind === 'ok') return")).toEqual([]);
  });

  it('[h7-content] raceFirst and raceAllFirst are decided by DL-59', () => {
    for (const member of ['raceFirst', 'raceAllFirst']) {
      const entry = entryOf('Effect', member);
      expect(entry.target, member).toBe('@better-effect/core');
      expect(entry.replacement, member).toContain('race([a, b, c])');
      expect(entry.replacement, member).toContain('Promise.race');
      expect(entry.replacement, member).toMatch(/`race` \(first success\) is `any`/);
      expect(entry.decisions, member).toContain('DL-59');
    }
    for (const member of ['race', 'raceAll']) {
      expect(entryOf('Effect', member).decisions, member).toContain('DL-59');
    }
  });

  it('[h7-content] result checks read the kind', () => {
    const keys = [
      ['Effect', 'isSuccess'],
      ['Effect', 'isFailure'],
      ['Effect', 'fromResult'],
      ['Effect', 'partition'],
      ['Effect', 'validate'],
      ['Exit', 'isSuccess'],
      ['Exit', 'isFailure'],
    ] as const;
    for (const [module, member] of keys) {
      expect(entryOf(module, member).replacement, `${module}.${member}`).toMatch(
        /kind (===|!==) 'ok'/,
      );
    }
  });

  it('[h7-content] error discriminants read name', () => {
    const members = [
      'catchReason',
      'catchReasons',
      'unwrapReason',
      'tapError',
      'tapErrorTag',
      'TagsWithReason',
    ];
    for (const member of members) {
      expect(entryOf('Effect', member).replacement, member).toMatch(/\bname\b/);
    }
    expect(MODULE_FATES.find((fate) => fate.module === 'Filter')?.target).toContain('`x.name`');
    expect(MODULE_FATES.find((fate) => fate.module === 'Result')?.target).toContain(
      "`if (r.kind === 'ok')`",
    );
  });

  it('[h7-content] sequential zips and airlock without retry', () => {
    expect(entryOf('Effect', 'zip').replacement).toContain('concurrency: 1');
    expect(entryOf('Effect', 'zipWith').replacement).toContain('concurrency: 1');
    const tryPromise = entryOf('Effect', 'tryPromise');
    expect(tryPromise.replacement).toContain('retryOnError: false');
    expect(tryPromise.replacement).toContain('DL-54');
  });

  it('[T-1179] every promise lifter that becomes an inline airlock shows retryOnError: false', () => {
    for (const member of ['tryPromise', 'try', 'promise', 'callback']) {
      expect(entryOf('Effect', member).replacement, member).toContain('retryOnError: false');
    }
  });

  it('[h7-content] entry points and detached work live in recipes', () => {
    const runtime = MODULE_FATES.find((fate) => fate.module === 'Runtime');
    expect(runtime?.target).toContain('process-main recipe');
    expect(runtime?.target).toContain('airlocks/main.ts');
    expect(entryOf('Effect', 'forkDetach').replacement).toContain('`waitUntil` in recipes');
  });
});
