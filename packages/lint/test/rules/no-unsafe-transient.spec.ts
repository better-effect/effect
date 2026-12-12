import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnsafeTransientRule } from '../../src/rules/no-unsafe-transient.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const CORE = "import { airlock, isTransient, NamedError } from '@better-effect/core';";
const BEHAVIOURS = {
  'NUT-01': 'the default and disabled retry choices do not report',
  'NUT-02': 'a predicate that accepts every failure is reported once',
  'NUT-03': 'an unsafe named error class is reported by instanceof',
  'NUT-04': 'the first unsafe class in a base family is reported',
  'NUT-05': 'an unsafe flag inherited by a child is reported',
  'NUT-06': 'unsafe tags are reported and safe tags are ignored',
  'NUT-07': 'name and tag comparisons report unsafe tags',
  'NUT-08': 'safe, missing, static and external classes stay quiet',
  'NUT-09': 'syntax the rule cannot place stays quiet',
  'NUT-10': 'statement-level deadlock names are reported',
  'NUT-11': 'transaction-level deadlock names stay quiet',
  'NUT-12': 'removed options and other airlocks stay quiet',
  'NUT-13': 'renamed and namespace imports are followed',
  'NUT-14': 'heritage cycles finish without a report',
  'NUT-15': 'the rule rejects configured options',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const REGRESSIONS: readonly Behaviour[] = [
  'NUT-01',
  'NUT-08',
  'NUT-09',
  'NUT-11',
  'NUT-14',
  'NUT-15',
];
const title = (id: Behaviour): string =>
  `[${id}] ${REGRESSIONS.includes(id) ? '[regression] ' : ''}${BEHAVIOURS[id]} @D-169`;
const valid = (id: Behaviour, ...body: string[]): ValidCase => ({
  name: title(id),
  code: lines(CORE, ...body),
});

function locationOf(code: string, marker: string, offset = 0): readonly [number, number] {
  const index = code.indexOf(marker);
  const position = index + offset;
  const before = code.slice(0, position);
  const previousLine = before.lastIndexOf('\n');
  return [before.split('\n').length, position - previousLine];
}

function invalid(
  id: Behaviour,
  body: readonly string[],
  expected: readonly {
    readonly marker: string;
    readonly messageId: string;
    readonly name?: string;
    readonly offset?: number;
  }[],
  head = CORE,
): InvalidCase {
  const code = lines(head, ...body);
  return {
    name: title(id),
    code,
    errors: expected.map(({ marker, messageId, name, offset }) => {
      const [line, column] = locationOf(code, marker, offset);
      return reportAt(messageId, line, column, name === undefined ? undefined : { name });
    }),
    output: null,
  };
}

const cases: { readonly valid: readonly ValidCase[]; readonly invalid: readonly InvalidCase[] } = {
  valid: [
    valid(
      'NUT-01',
      "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
      'airlock({ classify });',
      'airlock({ classify, retryOnError: false });',
      'airlock({ classify, retryOnError: isTransient });',
    ),
    valid(
      'NUT-08',
      "class Safe extends NamedError('Safe')<{}> { readonly transient = true; }",
      'class Child extends Safe {}',
      "class Missing extends NamedError('Missing')<{}> {}",
      "class StaticSafe extends NamedError('StaticSafe')<{}> { static readonly transient = true; }",
      "class StaticUnsafe extends NamedError('StaticUnsafe')<{}> { static readonly transient = false; }",
      "import type { Fatal } from './errors.ts';",
      'airlock({ classify, retryOnError: (error) => error instanceof Safe });',
      'airlock({ classify, retryOnError: (error) => error instanceof Child });',
      'airlock({ classify, retryOnError: (error) => error instanceof Missing });',
      'airlock({ classify, retryOnError: (error) => error instanceof StaticSafe });',
      'airlock({ classify, retryOnError: (error) => error instanceof StaticUnsafe });',
      'airlock({ classify, retryOnError: (error) => error instanceof Fatal });',
      'airlock({ classify, retryOnError: (error) => error instanceof errors.Fatal });',
      "airlock({ classify, retryOnError: 'NoLocalClass' });",
    ),
    valid(
      'NUT-09',
      "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
      'const pick = (error) => error instanceof Fatal;',
      'airlock({ classify, retryOnError: pick });',
      'airlock({ classify, retryOnError: (error) => isTransient(error) && error instanceof Fatal });',
      'airlock({ classify, retryOnError: (error) => !(error instanceof Fatal) });',
      'airlock({ classify, retryOnError: (error) => { const chosen = error instanceof Fatal; return chosen; } });',
      'airlock({ classify, retryOnError: makeChoice() });',
      'airlock({ classify, retryOnError: [...names] });',
    ),
    valid(
      'NUT-11',
      "class Deadlock extends NamedError('Deadlock')<{}> { readonly transient = false; }",
      "airlock({ classify, retryOnError: ['Deadlock'] })(() => db.transaction(work));",
      "const deferred = airlock({ classify, retryOnError: ['Deadlock'] });",
    ),
    valid(
      'NUT-12',
      "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
      'airlock({ classify, transient: [Fatal] });',
      'settings({ retryOnError: () => true });',
      'airlock({ classify, retryOnError: () => true });',
      "import { airlock as otherAirlock } from 'other-package';",
      'otherAirlock({ classify, retryOnError: () => true });',
    ),
    valid(
      'NUT-14',
      'class I extends J {}',
      'class J extends I {}',
      'airlock({ classify, retryOnError: (error) => error instanceof I });',
    ),
    { name: `${title('NUT-14')} with an empty file`, code: '' },
  ],
  invalid: [
    invalid(
      'NUT-02',
      [
        "class Busy extends NamedError('Busy')<{}> { readonly transient = true; }",
        'airlock({ classify, retryOnError: () => true });',
        'airlock({ classify, retryOnError: async (error) => true });',
        'airlock({ classify, retryOnError: function () { return true; } });',
        'airlock({ classify, retryOnError: (error) => error instanceof Busy || true });',
      ],
      [
        { marker: '() => true', messageId: 'retryAll' },
        { marker: 'async (error) => true', messageId: 'retryAll' },
        { marker: 'function () { return true; }', messageId: 'retryAll' },
        { marker: '(error) => error instanceof Busy || true', messageId: 'retryAll' },
      ],
    ),
    invalid(
      'NUT-03',
      [
        "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
        'airlock({ classify, retryOnError: (error) => error instanceof Fatal });',
      ],
      [
        {
          marker: 'instanceof Fatal',
          offset: 'instanceof '.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
      ],
    ),
    invalid(
      'NUT-04',
      [
        "class Base extends NamedError('Base')<{}> { readonly transient = true; }",
        'class Child extends Base { readonly transient = false; }',
        "class UnsafeBase extends NamedError('UnsafeBase')<{}> { readonly transient = false; }",
        'class SafeChild extends UnsafeBase { readonly transient = true; }',
        'airlock({ classify, retryOnError: (error) => error instanceof Base });',
        'airlock({ classify, retryOnError: (error) => error instanceof UnsafeBase });',
      ],
      [
        {
          marker: 'instanceof Base',
          offset: 'instanceof '.length,
          messageId: 'retryNotTransient',
          name: 'Child',
        },
        {
          marker: 'instanceof UnsafeBase',
          offset: 'instanceof '.length,
          messageId: 'retryNotTransient',
          name: 'UnsafeBase',
        },
      ],
    ),
    invalid(
      'NUT-05',
      [
        "class Base extends NamedError('Base')<{}> { readonly transient = false; }",
        'class Child extends Base {}',
        'airlock({ classify, retryOnError: (error) => error instanceof Child });',
      ],
      [
        {
          marker: 'instanceof Child',
          offset: 'instanceof '.length,
          messageId: 'retryNotTransient',
          name: 'Child',
        },
      ],
    ),
    invalid(
      'NUT-06',
      [
        "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
        "class Busy extends NamedError('Busy')<{}> { readonly transient = true; }",
        "class Base extends NamedError('Base')<{}> { readonly transient = true; }",
        'class Child extends Base { readonly transient = false; }',
        "airlock({ classify, retryOnError: 'Fatal' });",
        "airlock({ classify, retryOnError: ['Busy', 'Fatal'] as const });",
        "airlock({ classify, retryOnError: ['Base'] });",
      ],
      [
        {
          marker: "retryOnError: 'Fatal'",
          offset: 'retryOnError: '.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
        {
          marker: "['Busy', 'Fatal']",
          offset: "['Busy', ".length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
        {
          marker: "retryOnError: ['Base']",
          offset: 'retryOnError: ['.length,
          messageId: 'retryNotTransient',
          name: 'Child',
        },
      ],
    ),
    invalid(
      'NUT-07',
      [
        "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
        "airlock({ classify, retryOnError: (error) => error.name === 'Fatal' || 'Fatal' == error._tag });",
      ],
      [
        {
          marker: "error.name === 'Fatal'",
          offset: 'error.name === '.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
        {
          marker: "|| 'Fatal' == error._tag",
          offset: '|| '.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
      ],
    ),
    invalid(
      'NUT-10',
      [
        "class DeadlockDetected extends NamedError('DeadlockDetected')<{}> { readonly transient = true; }",
        "class Serialization extends NamedError('Serialization')<{}> { readonly transient = false; }",
        "airlock({ classify, retryOnError: ['DeadlockDetected'] })(() => db.query('update t'));",
        "airlock({ classify, retryOnError: (error) => error instanceof Serialization })(() => db.query('select 1'));",
      ],
      [
        {
          marker: "retryOnError: ['DeadlockDetected']",
          offset: 'retryOnError: ['.length,
          messageId: 'retryDeadlock',
          name: 'DeadlockDetected',
        },
        {
          marker: 'instanceof Serialization',
          offset: 'instanceof '.length,
          messageId: 'retryDeadlock',
          name: 'Serialization',
        },
      ],
    ),
    invalid(
      'NUT-13',
      [
        "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }",
        "gate({ classify, retryOnError: ['Fatal'] });",
        "be.airlock({ classify, retryOnError: ['Fatal'] });",
      ],
      [
        {
          marker: "gate({ classify, retryOnError: ['Fatal'] })",
          offset: 'gate({ classify, retryOnError: ['.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
        {
          marker: "be.airlock({ classify, retryOnError: ['Fatal'] })",
          offset: 'be.airlock({ classify, retryOnError: ['.length,
          messageId: 'retryNotTransient',
          name: 'Fatal',
        },
      ],
      "import { airlock as gate, NamedError } from '@better-effect/core';\nimport * as be from '@better-effect/core';",
    ),
  ],
};

runRuleCases('no-unsafe-transient', noUnsafeTransientRule, cases, { hosts: ['eslint', 'oxlint'] });

describe('no-unsafe-transient options', () => {
  it('[NUT-15] [regression] the rule takes no options @D-169', () => {
    expect(acceptsOptions('no-unsafe-transient', noUnsafeTransientRule, [])).toBe(true);
    expect(
      acceptsOptions('no-unsafe-transient', noUnsafeTransientRule, [{ marker: 'safe:' }]),
    ).toBe(false);
  });
});
