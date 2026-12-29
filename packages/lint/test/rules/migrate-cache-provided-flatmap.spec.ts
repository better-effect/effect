import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = lines(
  "import { Cache, Effect } from 'effect';",
  "import { op, provide } from '@better-effect/core';",
);
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const MEMO = 'memo((k: string) => fetchItem(k), { key: (k) => k, capacity: 10 })';
const CALL = "(cache) => cache('a')";
const inProvide = (operand: string): string =>
  lines(IMPORTS, `export const x = op('x')(async ({ use }) => use(provide(${operand}, deps)));`);

const inCapture = (operand: string, provided = 'effect'): string =>
  lines(
    IMPORTS,
    `export const x = ((effect) => op('x')(async ({ use }) => use(provide(${provided}, deps))))(${operand});`,
  );

const converted = (name: string, code: string, output: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('autoMemo')],
  output,
});

const fallback = (name: string, code: string): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('fallbackCacheShape')],
  output: null,
});

const FLAT_MAPS: readonly string[] = [
  `Effect.flatMap(${MAKE}, ${CALL})`,
  `Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 10 }), ${CALL})`,
];
const PROVIDED = 'use(provide(effect, deps))';

const wrapperOf = (context: string, used: string, builder = 'op'): string =>
  `((effect) => ${builder}('x')(async (${context}) => ${used}))`;

const unproved = (name: string, wrapper: string, before = ''): InvalidCase => ({
  name: `[migrate-cache] ${name}`,
  filename: 'src/sample.ts',
  code: lines(
    IMPORTS,
    ...FLAT_MAPS.map(
      (operand, index) => `export const x${String(index)} = ${before}${wrapper}(${operand});`,
    ),
  ),
  errors: [report('fallbackCacheShape'), report('fallbackCacheShape')],
  output: null,
});

const inAliases = (operand: string): string =>
  lines(
    IMPORTS,
    `export const x = ((effectOp) => op('x')(async ({ use: useOp }) => useOp(provide(effectOp, deps))))(${operand});`,
  );

const withoutCore = (code: string): string =>
  code.replace("import { op, provide } from '@better-effect/core';\n", '');

const hidden: readonly InvalidCase[] = [
  unproved(
    '[RTC-250][regression] a context binding named effect hides the captured flatMap @DL-294',
    wrapperOf('{ use, effect }', PROVIDED),
  ),
  unproved(
    '[RTC-251][regression] a renamed context binding hides the captured flatMap @DL-294',
    wrapperOf('{ use, other: effect }', PROVIDED),
  ),
  unproved(
    '[RTC-252][regression] a second parameter hides the captured flatMap @DL-294',
    wrapperOf('{ use }, effect', PROVIDED),
  ),
  unproved(
    '[RTC-253][regression] a parameter named provide is not the provider @DL-294',
    wrapperOf('{ use }', PROVIDED),
    '(provide) => ',
  ),
  unproved(
    '[RTC-254][regression] a parameter named op is not the op builder @DL-294',
    wrapperOf('{ use }', PROVIDED),
    '(op) => ',
  ),
  unproved(
    '[RTC-255][regression] another builder does not run the captured flatMap @DL-294',
    wrapperOf('{ use }', PROVIDED, 'keep'),
  ),
  unproved(
    '[RTC-256][regression] another function in place of use does not run the captured flatMap @DL-294',
    wrapperOf('{ use }', 'keep(provide(effect, deps))'),
  ),
  unproved(
    '[RTC-257][regression] a use that is not the use of the context does not run the captured flatMap @DL-294',
    wrapperOf('{ other }', PROVIDED),
  ),
];

const invalid: InvalidCase[] = [
  converted(
    'a flatMap over Cache.make as the op of provide becomes the callback applied to the memo',
    inProvide(`Effect.flatMap(${MAKE}, ${CALL})`),
    inProvide(`(${CALL})(${MEMO})`),
  ),
  converted(
    'a flatMap over Cache.makeWith with a path lookup becomes the callback applied to a typed memo',
    inProvide(`Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 10 }), ${CALL})`),
    inProvide(
      `(${CALL})(memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 }))`,
    ),
  ),
  fallback(
    'a flatMap that is the deps argument of provide stays a fallback',
    lines(
      IMPORTS,
      `export const x = op('x')(async ({ use }) => use(provide(op, Effect.flatMap(${MAKE}, ${CALL}))));`,
    ),
  ),
  fallback(
    'a flatMap inside a plain call stays a fallback',
    lines(IMPORTS, `export const x = keep(Effect.flatMap(${MAKE}, ${CALL}));`),
  ),
  fallback(
    'an Effect.map over a construction inside provide stays a fallback',
    inProvide(`Effect.map(${MAKE}, (cache) => cache)`),
  ),
  converted(
    '[RTC-218] a flatMap that the wrapper captures and provides becomes the callback applied to the memo @DL-294',
    inCapture(`Effect.flatMap(${MAKE}, ${CALL})`),
    inCapture(`(${CALL})(${MEMO})`),
  ),
  fallback(
    '[RTC-219][regression] a flatMap that a wrapper captures and does not provide stays a fallback @DL-294',
    inCapture(`Effect.flatMap(${MAKE}, ${CALL})`, 'other'),
  ),
  converted(
    '[RTC-258] a wrapper with other names for use and for the capture is converted @DL-294',
    inAliases(`Effect.flatMap(${MAKE}, ${CALL})`),
    inAliases(`(${CALL})(${MEMO})`),
  ),
  converted(
    '[RTC-259] a wrapper whose core names are not imported yet is converted @DL-294',
    withoutCore(inCapture(`Effect.flatMap(${MAKE}, ${CALL})`)),
    withoutCore(inCapture(`(${CALL})(${MEMO})`)),
  ),
  ...hidden,
];

runRuleCases(
  'migrate-cache rewrites a flatMap over a construction that provide runs (T-1414)',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
