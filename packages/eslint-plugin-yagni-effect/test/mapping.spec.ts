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
    Then each is a known name, or one of the context members use, fail, deps, signal, now, sleep, random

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

Unit tests are generated from this BDD description.
*/
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  GUIDE_URL_BASE,
  KNOWN_NAMES,
  MAPPING,
  MODULE_FATES,
  guideUrl,
  lookup,
} from '../src/mapping.ts';
import type { RuleId } from '../src/mapping.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');
const PHASE2 = resolve(REPO_ROOT, 'docs/architecture/phase2');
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
  'migrate-resources-logging',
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
const OTHER_PACKAGE_NAMES: ReadonlySet<string> = new Set([
  'retry',
  'exponential',
  'repeat',
  'memo',
  'wire',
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

function readText(...segments: readonly string[]): string {
  return readFileSync(resolve(PHASE2, ...segments), 'utf8');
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
  for (const line of readText('core.d.ts').split('\n')) {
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
    for (const entry of MAPPING) {
      for (const name of entry.introduces) {
        expect(
          known.has(name) || CONTEXT_MEMBERS.has(name),
          `${entry.key} introduces ${name}`,
        ).toBe(true);
      }
    }
  });

  it('[mapping] KNOWN_NAMES matches the public surface', () => {
    expect(KNOWN_NAMES.length).toBeGreaterThan(0);
    const core = coreNames();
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
