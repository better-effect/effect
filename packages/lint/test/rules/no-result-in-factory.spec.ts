import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noResultInFactoryRule } from '../../src/rules/no-result-in-factory.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-result-in-factory';

const DECLS = [
  'declare function makePool(...args: unknown[]): unknown;',
  'declare function makeRepo(...args: unknown[]): unknown;',
  'declare function makeA(): unknown;',
  'declare function makeB(): unknown;',
  'declare function makeQueue(): unknown;',
  'declare function buildMailerOp(): unknown;',
  'declare function readConfig(): Promise<string | undefined>;',
  'declare function parse(raw: string): unknown;',
  'declare const ready: boolean;',
  'declare function other(map: unknown): void;',
  'declare class Missing {}',
  'declare class NoConfig {}',
  'declare class Broken {}',
  'declare class NoStore {}',
  'declare function makeKind(): string;',
];
const WIRE = "import { wire } from '@better-effect/wire';";
const HEAD = [WIRE, "import { ok, err } from '@better-effect/core';", ...DECLS];

type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      panic(new Error(`bad position ${String(line)}:${String(column)} "${covering}"`));
    }
    return { messageId: 'resultInFactory', line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('a typed build failure raised through the factory context is valid', [
    'wire({',
    '  db: (_, { fail }) => fail(new Missing()),',
    '  repo: (_, { fail }) => {',
    '    return fail(new Broken())',
    '  },',
    '})',
  ]),
  valid1('returning a plain value or an op is valid while Q-LT-14 is open', [
    'wire({',
    '  db: () => makePool(),',
    '  repo: ({ db }) => makeRepo(db),',
    '  mailer: () => buildMailerOp(),',
    '})',
  ]),
  valid1(
    'an ok of another library is valid',
    ['wire({', '  db: () => ok(makePool()),', '})'],
    [WIRE, "import { ok } from 'some-result-lib';", ...DECLS],
  ),
  valid1('an ok that is not the returned expression is valid', [
    'wire({',
    '  db: () => {',
    '    const seed = ok(1)',
    '    const all = [1, 2].map((n) => ok(n))',
    '    return makePool(seed, all)',
    '  },',
    '})',
  ]),
  valid1('wrapped forms are not recognised', [
    'wire({',
    '  a: () => Promise.resolve(ok(1)),',
    '  b: () => (ready ? ok(1) : makeB()),',
    '})',
  ]),
  valid1('a Result returned outside a wire map is valid', [
    'const build = () => ok(makePool())',
    'wire(build)',
    'other({ db: () => ok(1) })',
  ]),
  valid1('the old ok-flag literal and other kind values are plain data', [
    'wire({',
    '  a: () => ({ ok: true, value: makePool() }),',
    "  b: () => ({ kind: 'pending' }),",
    '  c: () => ({ kind: makeKind(), value: 1 }),',
    '  d: () => ({ value: 1 }),',
    "  e: () => ({ ['kind']: 'ok' }),",
    '})',
  ]),
  valid1('a kind-shaped object that is not the returned expression is valid', [
    'wire({',
    '  db: () => {',
    "    const probe = { kind: 'ok', value: 1 }",
    "    const all = [1].map((n) => ({ kind: 'ok', value: n }))",
    '    return makePool(probe, all)',
    '  },',
    '})',
  ]),
  valid1(
    'a wire function of another library is valid',
    ['wire({', '  db: () => err(new Broken()),', '})'],
    ["import { wire } from 'some-di-lib';", "import { err } from '@better-effect/core';", ...DECLS],
  ),
  valid1('[RF-01] a factory whose ok or err is a local binding is valid', [
    'wire({',
    '  a: () => {',
    '    const ok = makeA',
    '    return ok()',
    '  },',
    '  b: (_, { err }) => err(new Broken()),',
    '  c: () => {',
    '    return ok(1)',
    '    function ok(value: unknown) {',
    '      return value',
    '    }',
    '  },',
    '})',
    'function build(ok: (value: number) => number) {',
    '  return wire({ d: () => ok(1) })',
    '}',
  ]),
  valid1(
    '[RF-02] a core namespace root shadowed by a parameter hides its ok and err members',
    [
      'wire({',
      '  a: (deps: unknown, core: { err: (value: unknown) => unknown }) => core.err(deps),',
      '})',
      'function build(core: { ok: (value: number) => unknown }) {',
      '  return wire({ b: () => core.ok(1) })',
      '}',
    ],
    [
      WIRE,
      "import { ok, err } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      ...DECLS,
    ],
  ),
  valid1(
    '[RF-03] a local wire or a shadowed wire namespace root is not judged',
    [
      'function build(wire: { (map: unknown): unknown }) {',
      "  return wire({ a: () => ok(1), b: () => ({ kind: 'ok', value: 1 }) })",
      '}',
      'function send(di: { wire: (map: unknown) => unknown }) {',
      '  return di.wire({ c: () => err(new Broken()) })',
      '}',
    ],
    [
      WIRE,
      "import { ok, err } from '@better-effect/core';",
      "import * as di from '@better-effect/wire';",
      ...DECLS,
    ],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'an arrow factory returns ok',
    ['wire({', '  db: () => ok(makePool()),', '})'],
    [[2, 13, 'ok(makePool())']],
  ),
  invalid1(
    'a factory returns err on one path and a value on another',
    [
      'wire({',
      '  repo: ({ db }) => {',
      '    if (!db) return err(new Missing())',
      '    return makeRepo(db)',
      '  },',
      '})',
    ],
    [[3, 21, 'err(new Missing())']],
  ),
  invalid1(
    'every returned Result of the same factory is reported',
    [
      'wire({',
      '  cfg: async () => {',
      '    const raw = await readConfig()',
      '    if (raw === undefined) return err(new NoConfig())',
      '    return ok(parse(raw))',
      '  },',
      '})',
    ],
    [
      [4, 35, 'err(new NoConfig())'],
      [5, 12, 'ok(parse(raw))'],
    ],
  ),
  invalid1(
    'a method shorthand and a function expression factory are checked',
    [
      'wire({',
      '  a() {',
      '    return ok(1)',
      '  },',
      '  b: function () {',
      '    return err(new Broken())',
      '  },',
      '})',
    ],
    [
      [3, 12, 'ok(1)'],
      [6, 12, 'err(new Broken())'],
    ],
  ),
  invalid1(
    'ok reached through an alias or a namespace member is followed',
    ['wire({', '  a: () => success(makeA()),', '  b: () => core.err(new Broken()),', '})'],
    [
      [2, 12, 'success(makeA())'],
      [3, 12, 'core.err(new Broken())'],
    ],
    [
      WIRE,
      "import { ok as success } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      ...DECLS,
    ],
  ),
  invalid1(
    'an arrow factory returns an object literal in the ok shape',
    ['wire({', "  db: () => ({ kind: 'ok', value: makePool() }),", '})'],
    [[2, 14, "{ kind: 'ok', value: makePool() }"]],
  ),
  invalid1(
    'returned object literals of the failure, defect and aborted shapes are reported',
    [
      'wire({',
      '  a: () => {',
      "    return { kind: 'failure', error: new Broken() }",
      '  },',
      "  b: () => ({ 'kind': 'defect', defect: 1 }),",
      "  c: () => ({ kind: 'aborted', reason: 1 }),",
      '})',
    ],
    [
      [3, 12, "{ kind: 'failure', error: new Broken() }"],
      [5, 13, "{ 'kind': 'defect', defect: 1 }"],
      [6, 13, "{ kind: 'aborted', reason: 1 }"],
    ],
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['wire({', '  queue: () => ok(makeQueue()),', '})'],
    [[2, 16, 'ok(makeQueue())']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['wire({', '  store: () => err(new NoStore()),', '})'],
    [[2, 16, 'err(new NoStore())']],
  ),
  invalid1(
    '[RF-04] a sibling factory that calls the imported ok is still reported',
    [
      'wire({',
      '  a: () => {',
      '    const ok = makeA',
      '    return ok()',
      '  },',
      '  b: () => ok(makeB()),',
      '})',
    ],
    [[6, 12, 'ok(makeB())']],
  ),
  invalid1(
    '[RF-05][regression] a local type or interface with the name of the import does not hide it',
    [
      'wire({',
      '  a: () => {',
      '    type ok = string',
      "    const label: ok = 'a'",
      '    return ok(label)',
      '  },',
      '  b: () => {',
      '    interface err { code: number }',
      '    const value: err = { code: 1 }',
      '    return err(value)',
      '  },',
      '})',
    ],
    [
      [5, 12, 'ok(label)'],
      [10, 12, 'err(value)'],
    ],
  ),
  {
    name: '[no-result-in-factory] [RF-06] an op returned by a factory of the imported wire is judged under a local type wire',
    code: lines(
      WIRE,
      "import { op } from '@better-effect/core';",
      'function build() {',
      '  type wire = string;',
      "  const label: wire = 'a';",
      "  return wire({ a: () => op('a')(async () => label) });",
      '}',
    ),
    errors: [reportAt('opInFactory', 6, 26)],
    output: null,
  },
];

runRuleCases(NAME, noResultInFactoryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-result-in-factory options', () => {
  it('[no-result-in-factory] takes no options', () => {
    expect(acceptsOptions(NAME, noResultInFactoryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noResultInFactoryRule, [{ any: true }])).toBe(false);
  });
});
