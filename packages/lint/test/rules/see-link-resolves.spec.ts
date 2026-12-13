import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, rs } from '@rstest/core';
import { seeLinkResolvesRule } from '../../src/rules/see-link-resolves.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'see-link-resolves';
const SAMPLE = 'packages/demo/src/sample.ts';
const ORIGIN = 'https://better-effect.dev';
const OTHER_ORIGIN = 'https://docs.example.com';
const RUN_PATH = '/api/core/run';
const RUN_LINK = `${ORIGIN}${RUN_PATH}`;
const RUN = 'export function run() {}';
const RULE_FILE = new URL('../../src/rules/see-link-resolves.ts', import.meta.url);
const HELPER_DIR = new URL('../../src/rules/see-link-resolves/', import.meta.url);
const NETWORK_WORDS = [
  'fetch(',
  'node:http',
  'node:https',
  'node:net',
  'node:fs',
  'XMLHttpRequest',
  'WebSocket',
] as const;

const BEHAVIOURS = {
  'SL-01': 'a @see link to a page in the index is not reported',
  'SL-02': 'a function and its type that share one page both resolve',
  'SL-03': 'the link is judged next to @deprecated, @internal and in a multi-line layout',
  'SL-04': 'a block with no @see, with only tags, or with @mirrors is not judged here',
  'SL-05': 'a doc block that is not on a public export, and any other comment, is not judged',
  'SL-06': 'with no publicExports entry for the file nothing is judged, even a dead link',
  'SL-07':
    'with another docsOrigin a link on it resolves and a link on the default origin is malformed',
  'SL-08': 'an upper-case host with the default port names the docs origin and resolves',
  'SL-09': 'a page URL that is not in the index is dead, a wrong package or a wrong case too',
  'SL-10': 'a relative link, a bare word, or a link with words after it is malformed once',
  'SL-11': 'a link of the wrong host, scheme, shape or depth is malformed, never dead',
  'SL-12': 'every @see of a block is judged on its own',
  'SL-13': 'two public blocks of one file are reported in source order at the start of each',
  'SL-14': 'a docsOrigin that is not a URL makes every link malformed',
  'SL-15': 'without pagePaths a well-formed link is dead',
  'SL-16': 'ESLint rejects a wrong option shape and accepts the real options',
  'SL-17': 'the rule never calls fetch',
  'SL-18': 'the rule files hold no network or file-system word',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const lines = (...rows: readonly string[]): string => rows.join('\n');
const doc = (...links: readonly string[]): string =>
  `/** Runs an op. ${links.map((link) => `@see ${link}`).join(' ')} */`;
const optionsFor = (
  names: readonly string[],
  pagePaths?: readonly string[],
  docsOrigin?: string,
): unknown[] => [
  {
    publicExports: { [SAMPLE]: names },
    ...(pagePaths === undefined ? {} : { pagePaths }),
    ...(docsOrigin === undefined ? {} : { docsOrigin }),
  },
];
const OPTIONS = optionsFor(['run'], [RUN_PATH]);

const title = (id: Behaviour, validity: string, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (${validity}), ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`;

const allowed = (
  id: Behaviour,
  code: string,
  extra: Pick<ValidCase, 'filename' | 'options'> = {},
): ValidCase => {
  const filename = extra.filename ?? SAMPLE;
  return {
    name: title(id, 'valid', filename, code),
    code,
    filename,
    options: extra.options ?? OPTIONS,
  };
};

const reported = (
  id: Behaviour,
  code: string,
  errors: InvalidCase['errors'],
  extra: Pick<ValidCase, 'filename' | 'options'> = {},
): InvalidCase => {
  const filename = extra.filename ?? SAMPLE;
  return {
    name: title(id, 'invalid', filename, code),
    code,
    errors,
    filename,
    options: extra.options ?? OPTIONS,
  };
};

const dead = (link: string, line = 1, column = 1) =>
  reportAt('seeLinkDead', line, column, { link });
const malformed = (link: string, origin = ORIGIN, line = 1, column = 1) =>
  reportAt('seeLinkMalformed', line, column, { link, origin });

const LOOK_ALIKE_PAGES = [
  RUN_PATH,
  '/api/core',
  '/api/core/run/',
  '/api/core/run/extra',
  '/api/core/run.md',
  '/api/core/run.html',
  '/api/core/ru%6E',
  '/api/core/run%2Fextra',
  '/guide/core/run',
] as const;
const LOOK_ALIKE_OPTIONS = optionsFor(['run'], LOOK_ALIKE_PAGES);

const valid: readonly ValidCase[] = [
  allowed('SL-01', lines(doc(RUN_LINK), RUN)),
  allowed('SL-01', lines('/**', ' * Runs an op.', ' *', ` * @see ${RUN_LINK}`, ' */', RUN)),
  allowed('SL-01', lines(doc(RUN_LINK), 'export const run = () => 1;')),

  allowed(
    'SL-02',
    lines(
      `/** Makes an op. @see ${ORIGIN}/api/core/op */`,
      'export function op() {}',
      `/** The op type. @see ${ORIGIN}/api/core/Op */`,
      'export type Op = number;',
    ),
    { options: optionsFor(['op', 'Op'], ['/api/core/op', '/api/core/Op']) },
  ),

  allowed('SL-03', lines(`/** Runs an op. @deprecated @see ${RUN_LINK} */`, RUN)),
  allowed(
    'SL-03',
    lines(`/** Runs an op. @internal @deprecated Use start. @see ${RUN_LINK} */`, RUN),
  ),
  allowed('SL-03', lines(`/** Runs an op. @see ${RUN_LINK} @deprecated Use start. */`, RUN)),
  allowed(
    'SL-03',
    lines('/**', ' * Runs an op.', ' * @deprecated Use start.', ` * @see ${RUN_LINK}`, ' */', RUN),
  ),

  allowed('SL-04', lines('/** Runs an op. */', RUN)),
  allowed('SL-04', lines('/** @deprecated Use start. */', RUN)),
  allowed('SL-04', lines('/** @mirrors @standard-schema/spec */', RUN)),

  allowed('SL-05', lines(doc(`${ORIGIN}/api/core/missing`), 'function helper() {}')),
  allowed(
    'SL-05',
    lines(
      'export interface run {',
      `  /** Member. @see ${ORIGIN}/api/core/missing */`,
      '  readonly size: number;',
      '}',
    ),
  ),
  allowed('SL-05', lines(`const internal = 1; /** Runs. @see ${ORIGIN}/api/core/missing */`, RUN)),
  allowed('SL-05', lines(`// @see ${ORIGIN}/api/core/missing`, RUN)),
  allowed('SL-05', lines(`/* @see ${ORIGIN}/api/core/missing */`, RUN)),

  allowed('SL-06', lines(doc(`${ORIGIN}/api/core/missing`), RUN), { options: [] }),
  allowed('SL-06', lines(doc(`${ORIGIN}/api/core/missing`), RUN), {
    options: [{ pagePaths: [RUN_PATH] }],
  }),
  allowed('SL-06', lines(doc(`${ORIGIN}/api/core/missing`), RUN), {
    options: [{ publicExports: { 'packages/demo/src/other.ts': ['run'] }, pagePaths: [RUN_PATH] }],
  }),

  allowed('SL-07', lines(doc(`${OTHER_ORIGIN}${RUN_PATH}`), RUN), {
    options: optionsFor(['run'], [RUN_PATH], OTHER_ORIGIN),
  }),

  allowed('SL-08', lines(doc('https://BETTER-EFFECT.dev:443/api/core/run'), RUN)),
];

const invalid: readonly InvalidCase[] = [
  reported('SL-07', lines(doc(RUN_LINK), RUN), [malformed(RUN_LINK, OTHER_ORIGIN)], {
    options: optionsFor(['run'], [RUN_PATH], OTHER_ORIGIN),
  }),

  reported('SL-09', lines(doc(`${ORIGIN}/api/core/missing`), RUN), [
    dead(`${ORIGIN}/api/core/missing`),
  ]),
  reported('SL-09', lines(doc(`${ORIGIN}/api/cache/run`), RUN), [dead(`${ORIGIN}/api/cache/run`)]),
  reported('SL-09', lines(doc(`${ORIGIN}/api/core/Run`), RUN), [dead(`${ORIGIN}/api/core/Run`)]),
  reported('SL-09', lines(doc(`${ORIGIN}/api/core/run`), RUN), [dead(RUN_LINK)], {
    options: optionsFor(['run'], ['/api/core/op']),
  }),

  ...['/api/core/run', 'api/core/run', 'run', `${RUN_LINK} and more words`].map((link) =>
    reported('SL-10', lines(doc(link), RUN), [malformed(link)]),
  ),

  ...[
    'https://example.com/api/core/run',
    'http://better-effect.dev/api/core/run',
    `${RUN_LINK}?x=1`,
    `${RUN_LINK}#top`,
    `${RUN_LINK}/`,
    `${RUN_LINK}.md`,
    `${RUN_LINK}.html`,
    `${ORIGIN}/api/core/ru%6E`,
    `${RUN_LINK}%2Fextra`,
    `${ORIGIN}/api/core`,
    `${RUN_LINK}/extra`,
    `${ORIGIN}/guide/core/run`,
    `https://user@better-effect.dev${RUN_PATH}`,
  ].map((link) =>
    reported('SL-11', lines(doc(link), RUN), [malformed(link)], { options: LOOK_ALIKE_OPTIONS }),
  ),

  reported('SL-12', lines(doc(RUN_LINK, `${ORIGIN}/api/core/missing`), RUN), [
    dead(`${ORIGIN}/api/core/missing`),
  ]),
  reported('SL-12', lines(doc(`${ORIGIN}/api/core/missing`, RUN_LINK), RUN), [
    dead(`${ORIGIN}/api/core/missing`),
  ]),
  reported('SL-12', lines(doc(`${ORIGIN}/api/core/one`, `${ORIGIN}/api/core/two`), RUN), [
    dead(`${ORIGIN}/api/core/one`),
    dead(`${ORIGIN}/api/core/two`),
  ]),
  reported('SL-12', lines(doc('run', `${ORIGIN}/api/core/missing`), RUN), [
    malformed('run'),
    dead(`${ORIGIN}/api/core/missing`),
  ]),

  reported(
    'SL-13',
    lines(
      doc(`${ORIGIN}/api/core/one`),
      'export function run() {}',
      '/**',
      ' * Starts an op.',
      ` * @see ${ORIGIN}/api/core/two`,
      ' */',
      'export function start() {}',
    ),
    [dead(`${ORIGIN}/api/core/one`, 1, 1), dead(`${ORIGIN}/api/core/two`, 3, 1)],
    { options: optionsFor(['run', 'start'], [RUN_PATH]) },
  ),
  reported(
    'SL-13',
    lines(
      doc(`${ORIGIN}/api/core/one`),
      'export function run() {}',
      'export const other = 1;',
      doc('start'),
      'export function start() {}',
    ),
    [dead(`${ORIGIN}/api/core/one`, 1, 1), malformed('start', ORIGIN, 4, 1)],
    { options: optionsFor(['run', 'start'], [RUN_PATH]) },
  ),

  reported('SL-14', lines(doc(RUN_LINK), RUN), [malformed(RUN_LINK, 'not a url')], {
    options: optionsFor(['run'], [RUN_PATH], 'not a url'),
  }),
  reported(
    'SL-14',
    lines(doc(`${OTHER_ORIGIN}${RUN_PATH}`), RUN),
    [malformed(`${OTHER_ORIGIN}${RUN_PATH}`, 'not a url')],
    {
      options: optionsFor(['run'], [RUN_PATH], 'not a url'),
    },
  ),

  reported('SL-15', lines(doc(RUN_LINK), RUN), [dead(RUN_LINK)], {
    options: optionsFor(['run']),
  }),
  reported('SL-15', lines(doc(RUN_LINK), RUN), [dead(RUN_LINK)], {
    options: optionsFor(['run'], []),
  }),
];

const fetchSpy = rs.spyOn(globalThis, 'fetch');

runRuleCases(
  'see-link-resolves',
  seeLinkResolvesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe(`${NAME} options`, () => {
  it('[SL-16][regression] ESLint rejects a wrong option shape (exceptional)', () => {
    const errorOf = (options: readonly unknown[]): string | undefined =>
      optionsError(NAME, seeLinkResolvesRule, options);
    expect(errorOf([{ pagePaths: 'x' }])).toContain('should be array');
    expect(errorOf([{ pagePaths: [1] }])).toContain('should be string');
    expect(errorOf([{ docsOrigin: 1 }])).toContain('should be string');
    expect(errorOf([{ publicExports: 'x' }])).toContain('should be object');
    expect(errorOf([{ other: true }])).toContain('should NOT have additional properties');
  });

  it('[SL-16] ESLint accepts no option and a full option object (valid)', () => {
    expect(optionsError(NAME, seeLinkResolvesRule, [])).toBeUndefined();
    expect(
      optionsError(NAME, seeLinkResolvesRule, [
        { publicExports: { [SAMPLE]: ['run'] }, pagePaths: [RUN_PATH], docsOrigin: ORIGIN },
      ]),
    ).toBeUndefined();
  });
});

describe(`${NAME} and the network`, () => {
  it('[SL-17][regression] the rule never calls fetch (exceptional)', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('[SL-18][regression] the rule files hold no network or file-system word (exceptional)', () => {
    const helperFiles = readdirSync(HELPER_DIR).map((file) => new URL(file, HELPER_DIR));
    const sources = [RULE_FILE, ...helperFiles].map((file) => readFileSync(file, 'utf8'));
    expect(sources.length).toBeGreaterThan(1);
    for (const source of sources) {
      for (const word of NETWORK_WORDS) expect(source, word).not.toContain(word);
    }
  });
});
