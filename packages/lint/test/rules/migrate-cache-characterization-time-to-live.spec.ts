import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: '5 minutes' });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, timeToLive: '5 minutes' });"),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: 300_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: 5000 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: 5000 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: 5000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const TTL = 60 * 1000; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines(
        'const TTL = 60 * 1000;',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL = 60 * 1000;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const TTL = -5; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines('const TTL = -5;', 'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL = -5;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] let TTL = 5; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines('let TTL = 5;', 'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'let TTL = 5;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const TTL = compute(); / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines(
        'const TTL = compute();',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
      ),
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] function f(TTL) { return Cache.make({ lookup: fetchItem, timeToLive: TTL }); }',
    code: withHeader(
      'function f(TTL) { return Cache.make({ lookup: fetchItem, timeToLive: TTL }); }',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: config.ttl });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: config.ttl });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 60_000 : 0 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => !Exit.isSuccess(exit) ? 0 : Duration.seconds(5) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => !Exit.isSuccess(exit) ? 0 : Duration.seconds(5) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind !== 'ok' ? 0 : 5_000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag === 'Success' ? '1 minute' : '5 seconds' });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag === 'Success' ? '1 minute' : '5 seconds' });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 60_000 : 5_000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => 'Failure' !== exit._tag ? 1000 : 0 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => 'Failure' !== exit._tag ? 1000 : 0 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 1000 : 0 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag == 'Other' ? 1000 : 0 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag == 'Other' ? 1000 : 0 });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag === 'Fail' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag === 'Fail' ? 0 : 1000 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'failure' ? 0 : 1000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag !== 'Die' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag !== 'Die' ? 0 : 1000 });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause.error._tag === 'NotFound' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause.error._tag === 'NotFound' ? 0 : 1000 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.error.name === 'NotFound' ? 0 : 1000 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.value.ttl });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.value.ttl });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.value.ttl });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.other });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.other });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit['value'] });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit['value'] });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => use(exit) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => use(exit) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isFailure(exit) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isFailure(exit) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(other) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(other) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit, 1) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit, 1) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.decode(x) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.decode(x) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: () => Duration.minutes(2) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: () => Duration.minutes(2) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: () => 120_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: ({ value }) => 1 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: ({ value }) => 1 });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (a, b) => 1 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: (a, b) => 1 });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: function (exit) { return Exit.isSuccess(exit) ? 1 : 2; } });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: function (exit) { return Exit.isSuccess(exit) ? 1 : 2; } });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: function (result) { return result.kind === 'ok' ? 1 : 2; } });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => { if (exit._tag === 'Success') return Duration.hours(1); return 0; } });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => { if (exit._tag === 'Success') return Duration.hours(1); return 0; } });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => { if (result.kind === 'ok') return 3_600_000; return 0; } });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: Duration.decode(x) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: Duration.decode(x) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, { capacity: 10, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : 0 });',
    code: withHeader(
      'const c = Cache.makeWith(fetchItem, { capacity: 10, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : 0 });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10, ttl: (result) => result.kind === 'ok' ? 60_000 : 0 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith((k) => fetchItem(k), { capacity: 10 });',
    code: withHeader('const c = Cache.makeWith((k) => fetchItem(k), { capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader('const c = memo((k) => fetchItem(k), { key: (k) => k, capacity: 10 });'),
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, { lookup: other, capacity: 10 });',
    code: withHeader('const c = Cache.makeWith(fetchItem, { lookup: other, capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem);',
    code: withHeader('const c = Cache.makeWith(fetchItem);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, opts);',
    code: withHeader('const c = Cache.makeWith(fetchItem, opts);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(...args);',
    code: withHeader('const c = Cache.makeWith(...args);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
