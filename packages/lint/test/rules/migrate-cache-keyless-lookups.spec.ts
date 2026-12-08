import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache][T-1335] a read of a key-less lookup is a call without arguments',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        "const rows = Cache.get(cache, 'active');",
      ),
    ),
    errors: [reportAt('autoMemo', 2, 15), reportAt('autoCacheGet', 3, 14)],
    output: withHeader(
      lines('const cache = memo(() => queryRows(), { capacity: 1 });', 'const rows = cache();'),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a make with a key-less lookup property: get and invalidate drop the constant key',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.make({ lookup: () => queryRows(), capacity: 1 });',
        "  Cache.invalidate(cache, 'active');",
        "  return yield* Cache.get(cache, 'active');",
        '}',
      ),
    ),
    errors: [
      reportAt('autoMemo', 3, 24),
      reportAt('autoCacheMember', 4, 3),
      reportAt('autoCacheGet', 5, 17),
    ],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo(() => queryRows(), { capacity: 1 });',
        '  cache.invalidate();',
        '  return yield* cache();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1335] an identifier or member key is dropped on a key-less lookup',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, id);',
        'Cache.get(cache, cfg.name);',
      ),
    ),
    errors: [
      reportAt('autoMemo', 2, 15),
      reportAt('autoCacheGet', 3, 1),
      reportAt('autoCacheGet', 4, 1),
    ],
    output: withHeader(
      lines('const cache = memo(() => queryRows(), { capacity: 1 });', 'cache();', 'cache();'),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a lookup with a parameter, a function reference or an unknown cache keeps the key',
    code: withHeader(
      lines(
        'const byId = Cache.makeWith((id: string) => load(id), { capacity: 4 });',
        'const byRef = Cache.make({ lookup: load, capacity: 4 });',
        "Cache.get(byId, 'a');",
        "Cache.get(byRef, 'b');",
        "Cache.get(other, 'c');",
      ),
    ),
    errors: [
      reportAt('autoMemo', 2, 14),
      reportAt('autoMemo', 3, 15),
      reportAt('autoCacheGet', 4, 1),
      reportAt('autoCacheGet', 5, 1),
      reportAt('autoCacheGet', 6, 1),
    ],
    output: withHeader(
      lines(
        'const byId = memo((id: string) => load(id), { key: (id) => id, capacity: 4 });',
        'const byRef = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 4 });',
        "byId('a');",
        "byRef('b');",
        "other('c');",
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a call as the key of a key-less lookup is reported and left (exceptional)',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, nextKey());',
      ),
    ),
    errors: [reportAt('autoMemo', 2, 15), reportAt('fallbackCacheMember', 3, 1)],
    output: withHeader(
      lines(
        'const cache = memo(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, nextKey());',
      ),
    ),
    followUp: true,
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
