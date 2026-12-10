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
