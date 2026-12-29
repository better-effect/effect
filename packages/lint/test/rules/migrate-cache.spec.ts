import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { IMPORT_MEMO, LISTED, importedRead, lines, withHeader } from '../support/migrate-cache.ts';

const valid: ValidCase[] = [
  {
    name: '[migrate-cache] already migrated',
    code: withHeader('memo(f, { key: (k) => k });'),
  },
  {
    name: '[migrate-cache] a TTL already written over the result kind',
    code: withHeader(
      "memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] a TTL already picking the failure by name',
    code: withHeader(
      "memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'failure' && result.error.name === 'NotFound' ? 1000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] a Cache object from another library',
    code: lines("import { Cache } from 'lru-cache-lib';", "Cache.get(store, 'k');"),
  },
  ...[
    { label: 'no option', options: undefined },
    { label: 'an empty list', options: [{ memoExports: [] }] },
    { label: 'an unrelated list', options: [{ memoExports: ['otherCache'] }] },
  ].map(({ label, options }): ValidCase => ({
    name: `[migrate-cache] with ${label} an imported read is left unchanged`,
    code: importedRead,
    ...(options === undefined ? {} : { options }),
  })),
  {
    name: '[migrate-cache] other uses of a listed name are left as written',
    options: LISTED,
    code: withHeader(
      lines(
        IMPORT_MEMO,
        'register(makeItemCache);',
        'const program = Effect.gen(function* () {',
        "  return yield* makeItemCache('a');",
        '});',
        'const other = op()(async ({ use }) => await use(makeItemCache, extra));',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] the hoisted form is clean',
    code: withHeader(
      lines(
        'const cache = memo((k) => load(k), { key: (k) => k });',
        "const program = op()(async ({ use }) => await use(cache('a')));",
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] an await use of a call that is not a cache construction is left alone',
    code: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        "  const one = await use(fetchOne('a'));",
        '  return one;',
        '});',
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] makeWith with a success-only TTL',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.makeWith((id: string) => lookup(id), {',
        '    capacity: 1,',
        '    timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? Duration.millis(ms) : Duration.zero),',
        '  });',
        '  return cache;',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo((id: string) => lookup(id), {',
        '    key: (id) => id,',
        '    capacity: 1,',
        "    ttl: (result) => (result.kind === 'ok' && result.value ? ms : 0),",
        '  });',
        '  return cache;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache] makeWith with a lookup that takes no arguments',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.makeWith(() => queryActive(config), {',
        '    capacity: 1,',
        '    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(config.cacheMs) : Duration.zero),',
        '  });',
        '  return cache;',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo(() => queryActive(config), {',
        '    capacity: 1,',
        "    ttl: (result) => (result.kind === 'ok' ? config.cacheMs : 0),",
        '  });',
        '  return cache;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache] make with a constant TTL',
    code: withHeader("const c = Cache.make({ lookup, capacity: 10, timeToLive: '1 minute' });"),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof lookup>[0]) => lookup(k), { key: (k) => k, capacity: 10, ttl: 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] make with a Duration constructor TTL and without capacity',
    code: withHeader('const c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof lookup>[0]) => lookup(k), { key: (k) => k, ttl: 30_000 });',
    ),
  },
  {
    name: '[migrate-cache] a lookup that is a function reference and a TTL function with a constant body',
    code: withHeader(
      'Cache.makeWith(queryActive, { capacity: 1, timeToLive: () => Duration.minutes(1) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'memo((k: Parameters<typeof queryActive>[0]) => queryActive(k), { key: (k) => k, capacity: 1, ttl: () => 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] a TTL given as a constant that migrate-time already made a number',
    code: withHeader(
      lines(
        'const TTL_MS = 5_000;',
        'const c = Cache.makeWith((id: string) => load(id), { capacity: 2, timeToLive: TTL_MS });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL_MS = 5_000;',
        'const c = memo((id: string) => load(id), { key: (id) => id, capacity: 2, ttl: TTL_MS });',
      ),
    ),
  },
  {
    name: '[migrate-cache] Cache.get becomes a call of the memoised function',
    code: withHeader("Cache.get(cache, 'active');"),
    errors: [report('autoCacheGet')],
    output: withHeader("cache('active');"),
  },
  {
    name: '[migrate-cache] Cache.get with a computed key expression',
    code: withHeader('Cache.get(cache, config.signatureSecretArn);'),
    errors: [report('autoCacheGet')],
    output: withHeader('cache(config.signatureSecretArn);'),
  },
  {
    name: '[migrate-cache] Cache.get as the operand of yield star in a generator',
    code: withHeader(
      lines('function* read(k: string) {', '  return yield* Cache.get(cache, k);', '}'),
    ),
    errors: [report('autoCacheGet')],
    output: withHeader(lines('function* read(k: string) {', '  return yield* cache(k);', '}')),
  },
  {
    name: '[migrate-cache] invalidate and invalidateAll become members of the memoised function',
    code: withHeader(lines('Cache.invalidate(c, k);', 'Cache.invalidateAll(c);')),
    errors: [report('autoCacheMember'), report('autoCacheMember')],
    output: withHeader(lines('c.invalidate(k);', 'c.invalidateAll();')),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that reads the exit tag and returns duration strings',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds'), requireServicesAt: 'lookup' });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that tests the Failure tag',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' ? Duration.seconds(5) : Duration.minutes(1)) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that negates the success test',
    code: withHeader(
      'const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (!Exit.isSuccess(exit) ? Duration.seconds(5) : Duration.minutes(1)) });',
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that uses the loose not-equal on the Failure tag',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag != 'Failure' ? Duration.minutes(1) : Duration.zero) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that picks a failure by the tag of its error',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Fail' && exit.cause.error._tag === 'NotFound' ? Duration.seconds(5) : Duration.minutes(1)) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind === 'failure' && result.error.name === 'NotFound' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that compares the error tag loosely and with the literal first',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag !== 'Fail' ? 0 : 'NotFound' == exit.cause.error._tag ? 1000 : 60000) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind !== 'failure' ? 0 : 'NotFound' == result.error.name ? 1000 : 60000) });",
    ),
  },
  {
    name: '[migrate-cache] a TTL reading the cause or other Exit members',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        '  timeToLive: (exit) => (Exit.isFailure(exit) && isTransient(exit.cause) ? Duration.seconds(1) : Duration.zero),',
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that tests a cause tag other than Fail',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        "  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Die' ? 0 : 60000),",
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that reads another member of the error',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        "  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause.error.retryable ? 1000 : 60000),",
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that is a function identifier',
    code: withHeader('Cache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] refresh and set have no counterpart',
    code: withHeader(lines('Cache.refresh(c, k);', 'Cache.set(c, k, v);')),
    errors: [report('fallbackCacheMember'), report('fallbackCacheMember')],
    output: null,
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-cache options', () => {
  const NAME = 'migrate-cache';
  it('[T-1188] accepts no option, an empty object and a list of export names', () => {
    expect(acceptsOptions(NAME, migrateCacheRule, [])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, [{}])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: [] }])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, LISTED)).toBe(true);
  });
  it('[T-1188] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: 'makeItemCache' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memos: [] }])).toBe(false);
  });
});
