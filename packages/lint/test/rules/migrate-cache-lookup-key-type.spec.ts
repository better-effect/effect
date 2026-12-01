/*
# T-1414: a lookup that is a function reference gets a typed key parameter

Why: `Cache.makeWith(fetchItem, ...)` and `lookup: fetchItem` became `memo((k) => fetchItem(k), { key: (k) => k, ... })`. The parameter `k` had no type and nothing to infer it from, so tsc reported implicit `unknown` parameters and a `key` that returns `unknown`. The referenced function is named at the construction, so its first parameter type can be read from it with `Parameters<typeof lookup>[0]`. A reference `typeof` cannot name is a fallback, never an untyped parameter.

Feature: migrate-cache writes the key parameter type of a referenced lookup

  Background:
    Given a file that imports `Cache` from 'effect'

  # valid
  Scenario: a lookup that is an identifier types the key from it
    Given `Cache.make({ lookup: fetchItem, capacity: 10 })` and `Cache.makeWith(fetchItem, { capacity: 10 })`
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ... })`

  # valid
  Scenario: a lookup that is a chain of property reads types the key from that path
    Given `lookup: api.fetchItem` and `lookup: services.items.load`
    When migrate-cache runs with --fix
    Then the parameter is `Parameters<typeof api.fetchItem>[0]` (resp. `services.items.load`)

  # valid
  Scenario: a lookup written as a function keeps its own parameter
    Given `lookup: (key: string) => fetchItem(key)` and `lookup: (key) => fetchItem(key)`
    When migrate-cache runs with --fix
    Then the lookup text is kept and no `Parameters<...>` is written

  # invalid
  Scenario: a reference `typeof` cannot name is a fallback
    Given `lookup: this.load`, `lookup: loads[index]`, a lookup named `k` (the key parameter would shadow it)
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing

  # exceptional
  Scenario: a lookup that is a call stays a fallback
    Given `lookup: makeLookup()`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const HEADER = "import { Cache } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const typed = (path: string, rest = 'capacity: 10'): string =>
  `memo((k: Parameters<typeof ${path}>[0]) => ${path}(k), { key: (k) => k, ${rest} })`;

const converted = (name: string, code: string, output: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  code: withHeader(code),
  errors: [report('autoMemo')],
  output: withHeader(output),
});

const fallback = (name: string, code: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  code: withHeader(code),
  errors: [report('fallbackCacheShape')],
  output: null,
});

const invalid: InvalidCase[] = [
  converted(
    'an identifier lookup of Cache.make types the key',
    'const c = Cache.make({ lookup: fetchItem, capacity: 10 });',
    `const c = ${typed('fetchItem')};`,
  ),
  converted(
    'an identifier lookup of Cache.makeWith types the key',
    'const c = Cache.makeWith(fetchItem, { capacity: 10 });',
    `const c = ${typed('fetchItem')};`,
  ),
  converted(
    'a member lookup types the key from the member path',
    'const c = Cache.make({ lookup: api.fetchItem, capacity: 10 });',
    `const c = ${typed('api.fetchItem')};`,
  ),
  converted(
    'a deep member lookup types the key from the whole path',
    'const c = Cache.makeWith(services.items.load, { capacity: 4 });',
    `const c = ${typed('services.items.load', 'capacity: 4')};`,
  ),
  converted(
    'an arrow lookup with a typed parameter is kept as written',
    'const c = Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 });',
    'const c = memo((key: string) => fetchItem(key), { key: (key) => key, capacity: 10 });',
  ),
  converted(
    'an arrow lookup with an untyped parameter is kept as written',
    'const c = Cache.makeWith((key) => fetchItem(key), { capacity: 10 });',
    'const c = memo((key) => fetchItem(key), { key: (key) => key, capacity: 10 });',
  ),
  fallback(
    'a lookup read from this is a fallback',
    'class Loader { c = Cache.make({ lookup: this.load, capacity: 10 }); }',
  ),
  fallback(
    'a computed member lookup is a fallback',
    'const c = Cache.make({ lookup: loads[index], capacity: 10 });',
  ),
  fallback(
    'a lookup named like the key parameter is a fallback',
    'const c = Cache.makeWith(k, { capacity: 10 });',
  ),
  fallback(
    'a lookup whose path starts at the key parameter name is a fallback',
    'const c = Cache.make({ lookup: k.load, capacity: 10 });',
  ),
  fallback(
    'a lookup that is a call stays a fallback',
    'const c = Cache.make({ lookup: makeLookup(), capacity: 10 });',
  ),
];

runRuleCases(
  'migrate-cache types the key of a referenced lookup (T-1414)',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
