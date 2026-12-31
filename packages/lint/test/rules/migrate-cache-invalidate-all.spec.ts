import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';

const valid: ValidCase[] = [
  {
    name: '[MCO-03] [regression] a parameter named Cache hides the import',
    code: withHeader('function drop(Cache) { Cache.invalidateAll(users); }'),
  },
  {
    name: '[MCO-04] [regression] the call written in a string and in a comment is left alone',
    code: withHeader(
      lines(
        "const text = 'Cache.invalidateAll(users)';",
        '/* Cache.invalidateAll(users) */',
        'run(text);',
      ),
    ),
  },
  {
    name: '[MCO-05] [regression] the member read as a value is left alone',
    code: withHeader('const drop = Cache.invalidateAll;'),
  },
  {
    name: '[MCO-06] [regression] a type-only import read in a type position is left alone',
    code: lines("import type { Cache } from 'effect';", 'type Drop = typeof Cache.invalidateAll;'),
  },
];

const written = (label: string, call: string, output: string): InvalidCase => ({
  name: `${label} @DL-230`,
  code: withHeader(call),
  errors: [reportAt('autoCacheMember', 2, 1)],
  output: withHeader(output),
});

const invalid: InvalidCase[] = [
  {
    name: '[MCO-01] a renamed import calls invalidateAll on a receiver that stands once @DL-230',
    code: lines("import { Cache as C } from 'effect';", 'C.invalidateAll(getCache());'),
    errors: [reportAt('autoCacheMember', 2, 1)],
    output: lines("import { Cache as C } from 'effect';", 'getCache().invalidateAll();'),
  },
  {
    name: '[MCO-07] a namespace import of the Cache subpath is rewritten @DL-230',
    code: lines("import * as C from 'effect/Cache';", 'C.invalidateAll(users);'),
    errors: [reportAt('autoCacheMember', 2, 1)],
    output: lines("import * as C from 'effect/Cache';", 'users.invalidateAll();'),
  },
  {
    name: '[MCO-08] a namespace import of effect is rewritten @DL-230',
    code: lines("import * as E from 'effect';", 'E.Cache.invalidateAll(users);'),
    errors: [reportAt('autoCacheMember', 2, 1)],
    output: lines("import * as E from 'effect';", 'users.invalidateAll();'),
  },
  written(
    '[MCO-09] a receiver with a nullish fallback gets parentheses',
    'Cache.invalidateAll(a ?? b);',
    '(a ?? b).invalidateAll();',
  ),
  written(
    '[MCO-10] a receiver with a type assertion gets parentheses',
    'Cache.invalidateAll(c as Memo);',
    '(c as Memo).invalidateAll();',
  ),
  written(
    '[MCO-11] a receiver with a non-null mark gets parentheses',
    'Cache.invalidateAll(c!);',
    '(c!).invalidateAll();',
  ),
  written(
    '[MCO-12] an optional member receiver gets parentheses',
    'Cache.invalidateAll(owner?.c);',
    '(owner?.c).invalidateAll();',
  ),
  written(
    '[MCO-13] parentheses around the namespace and the receiver are dropped',
    '(Cache).invalidateAll((c));',
    'c.invalidateAll();',
  ),
  written(
    '[MCO-14] an awaited receiver gets parentheses',
    'Cache.invalidateAll(await getCache());',
    '(await getCache()).invalidateAll();',
  ),
  {
    name: '[MCO-15] a file converted in part gets the same member for the remaining call @DL-230',
    code: withHeader(lines('users.invalidateAll();', 'Cache.invalidateAll(profiles);')),
    errors: [reportAt('autoCacheMember', 3, 1)],
    output: withHeader(lines('users.invalidateAll();', 'profiles.invalidateAll();')),
  },
  {
    name: '[MCO-16] of two nested calls the outer one is rewritten first @DL-230',
    code: withHeader('Cache.invalidateAll(open(Cache.invalidateAll(users)));'),
    errors: [reportAt('autoCacheMember', 2, 1), reportAt('autoCacheMember', 2, 26)],
    output: withHeader('open(Cache.invalidateAll(users)).invalidateAll();'),
    followUp: true,
  },
  {
    name: '[MCO-17] [regression] a call with no argument or a spread stays manual',
    code: withHeader(lines('Cache.invalidateAll();', 'Cache.invalidateAll(...caches);')),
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
