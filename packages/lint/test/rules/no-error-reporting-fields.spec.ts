import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';
import { messagesOf, rowOf } from '../../src/catalogue.ts';
import { rules } from '../../src/rules/index.ts';
import {
  DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS,
  DEFAULT_REPORTING_FIELD_NAMES,
  noErrorReportingFieldsRule,
} from '../../src/rules/no-error-reporting-fields.ts';

const NAME = 'no-error-reporting-fields';
const IMPORT = "import { NamedError } from '@better-effect/core';";
const WHAT =
  'This error class carries the reporting field `{{field}}`, but how an error is reported is decided at the edge, not on the error';
const FIX =
  'remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies`';

const lines = (...rows: string[]): string => rows.join('\n');

function siteAt(
  rows: readonly string[],
  line: number,
  needle: string,
  field: string,
): ExpectedReport {
  const column = (rows[line - 1] ?? '').indexOf(needle) + 1;
  return reportAt('reportingField', line, column, { field });
}

const RF01_ROWS = [
  IMPORT,
  "export class PaymentDeclined extends NamedError('PaymentDeclined')<{ orderId: string }> {",
  '  readonly exitCode = 3;',
  "  readonly severity = 'warn';",
  '  readonly ignored = false;',
  '}',
];

const RF02_ROWS = [
  IMPORT,
  "export class Throttled extends NamedError('Throttled')<{ retryInMs: number; logLevel: 'warn' }> {}",
];

const RF03_ROWS = [IMPORT, "export class Quiet extends NamedError('Quiet')<{ silent: true }>() {}"];

const RF04_ROWS = [
  IMPORT,
  "export class A extends NamedError('A')<{}> { constructor() { super({}); this.reportable = false; } }",
  "export class B extends NamedError('B')<{}> { static severity = 'warn'; }",
  "export class C extends NamedError('C')<{}> { get exitCode(): number { return 3; } }",
  "export class D extends NamedError('D')<{}> { readonly 'ignore' = true; }",
  "export class E extends NamedError('E')<{}> { constructor(readonly exitCode: number) { super({}); } }",
  "export class F extends NamedError('F')<{}> { constructor(public severity = 'warn') { super({}); } }",
];

const RF05_ROWS = [
  IMPORT,
  "import { NamedError as Failure } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  "export class A extends Failure('A')<{}> { severity = 'warn'; }",
  "export class B extends core.NamedError('B')<{}> { exitCode = 2; }",
  "export const C = class extends NamedError('C')<{}> { silent = true; };",
];

const RF09_ROWS = [
  IMPORT,
  "export class Flaky extends NamedError('Flaky')<{}> { readonly retryable = true; readonly severity = 'warn'; }",
];

const RF17_ROWS = [
  IMPORT,
  "export class Deferred extends NamedError('Deferred')<{}> {",
  "  constructor() { super({}); const set = (): void => { this.severity = 'warn'; }; set(); }",
  '}',
];

const OVERLOAD_ROWS = [
  IMPORT,
  "export class Coded extends NamedError('Coded')<{}> {",
  '  constructor();',
  '  constructor(code: number);',
  "  constructor(code?: number) { super({}); this.severity = 'warn'; }",
  '}',
];

const valid: ValidCase[] = [
  {
    name: '[RF-06] the transient flag is allowed on an error class and in its data type',
    code: lines(
      IMPORT,
      "export class Timeout extends NamedError('Timeout')<{ ms: number; transient: true }> {",
      '  readonly transient = true;',
      '}',
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[RF-07] plain classes, plain Error subclasses, foreign factories and interfaces are not judged',
    code: lines(
      IMPORT,
      "import { NamedError as Foreign } from 'some-other-library';",
      "class Report { severity = 'warn'; }",
      'class BenchError extends Error { readonly exitCode = 2; }',
      "class D extends Foreign('D')<{ severity: 'warn' }> { exitCode = 1; }",
      'interface Policy { readonly severity: string; }',
      "export class Plain extends NamedError('Plain')<{ id: string }> {}",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[RF-08] near names, computed keys, methods, plain parameters, reads and nested writes stay silent',
    code: lines(
      IMPORT,
      "const severity = 'x';",
      "export class Near extends NamedError('Near')<{ severityText: string; Severity: string; exit_code: number }> {",
      "  readonly severityText = 'a';",
      "  readonly Severity = 'b';",
      '  readonly exit_code = 3;',
      '  [severity] = 1;',
      '  ignore(): void {}',
      '  constructor(severity: string) {',
      '    super({});',
      '    this.meta.severity = 1;',
      '    function inner(this: { severity: number }): void {',
      '      this.severity = 1;',
      '    }',
      '    inner.call({ severity: 0 });',
      '  }',
      '  read(): unknown {',
      '    return this.severity;',
      '  }',
      '}',
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[RF-09] an empty fieldNames list switches every field off',
    code: lines(...RF01_ROWS),
    filename: 'src/sample.ts',
    options: [{ fieldNames: [] }],
  },
  {
    name: '[RF-3206-1] [regression] a named type reference in the data type argument is not followed: the rule reads syntax only',
    code: lines(
      IMPORT,
      'interface PaymentData { severity: string }',
      "export class P extends NamedError('P')<PaymentData> {}",
    ),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[RF-17] a write inside an arrow function in the constructor is reported',
    code: lines(...RF17_ROWS),
    filename: 'src/sample.ts',
    errors: [siteAt(RF17_ROWS, 3, 'severity', 'severity')],
  },
  {
    name: '[RF-01] a class field with a reporting name is reported on its key, in source order',
    code: lines(...RF01_ROWS),
    filename: 'src/sample.ts',
    errors: [
      siteAt(RF01_ROWS, 3, 'exitCode', 'exitCode'),
      siteAt(RF01_ROWS, 4, 'severity', 'severity'),
      siteAt(RF01_ROWS, 5, 'ignored', 'ignored'),
    ],
  },
  {
    name: '[RF-02] a reporting key in the data type argument is reported',
    code: lines(...RF02_ROWS),
    filename: 'src/sample.ts',
    errors: [siteAt(RF02_ROWS, 2, 'logLevel', 'logLevel')],
  },
  {
    name: '[RF-03] the call form reads the data type argument of the outer call',
    code: lines(...RF03_ROWS),
    filename: 'src/sample.ts',
    errors: [siteAt(RF03_ROWS, 2, 'silent', 'silent')],
  },
  {
    name: '[RF-04] constructor assignments, static fields, getters, string keys and parameter properties are reported',
    code: lines(...RF04_ROWS),
    filename: 'src/sample.ts',
    errors: [
      siteAt(RF04_ROWS, 2, 'reportable', 'reportable'),
      siteAt(RF04_ROWS, 3, 'severity', 'severity'),
      siteAt(RF04_ROWS, 4, 'exitCode', 'exitCode'),
      siteAt(RF04_ROWS, 5, "'ignore'", 'ignore'),
      siteAt(RF04_ROWS, 6, 'exitCode', 'exitCode'),
      siteAt(RF04_ROWS, 7, 'severity', 'severity'),
    ],
  },
  {
    name: '[RF-04] a write in a constructor that has overload signatures is reported',
    code: lines(...OVERLOAD_ROWS),
    filename: 'src/sample.ts',
    errors: [siteAt(OVERLOAD_ROWS, 5, 'severity', 'severity')],
  },
  {
    name: '[RF-05] an aliased import,a namespace import and a class expression are judged like the plain form',
    code: lines(...RF05_ROWS),
    filename: 'src/sample.ts',
    errors: [
      siteAt(RF05_ROWS, 4, 'severity', 'severity'),
      siteAt(RF05_ROWS, 5, 'exitCode', 'exitCode'),
      siteAt(RF05_ROWS, 6, 'silent', 'silent'),
    ],
  },
  {
    name: '[RF-09] a fieldNames list replaces the default names',
    code: lines(...RF09_ROWS),
    filename: 'src/sample.ts',
    options: [{ fieldNames: ['retryable'] }],
    errors: [siteAt(RF09_ROWS, 2, 'retryable', 'retryable')],
  },
];

runRuleCases(
  'no-error-reporting-fields',
  noErrorReportingFieldsRule,
  { valid, invalid },
  {
    hosts: ['eslint', 'oxlint'],
  },
);

describe('no-error-reporting-fields options', () => {
  it('[RF-10] [regression] ESLint refuses options of the wrong shape with a schema error', () => {
    const wrong: readonly (readonly unknown[])[] = [
      [{ fieldNames: 'x' }],
      [{ fieldNames: [1] }],
      [{ fieldNames: [''] }],
      [{ other: true }],
    ];
    for (const options of wrong) {
      const error = optionsError(NAME, noErrorReportingFieldsRule, options);
      expect(typeof error, JSON.stringify(options)).toBe('string');
      expect(error, JSON.stringify(options)).toContain('no-error-reporting-fields');
    }
  });

  it('[RF-10] the host loads the rule with an empty object, an empty list or a custom list', () => {
    const fine: readonly (readonly unknown[])[] = [
      [{}],
      [{ fieldNames: [] }],
      [{ fieldNames: ['retryable'] }],
    ];
    for (const options of fine) {
      expect(
        optionsError(NAME, noErrorReportingFieldsRule, options),
        JSON.stringify(options),
      ).toBeUndefined();
    }
  });

  it('[RF-10] [regression] the default names and options are named constants', () => {
    expect([...DEFAULT_REPORTING_FIELD_NAMES]).toStrictEqual([
      'severity',
      'exitCode',
      'logLevel',
      'ignore',
      'ignored',
      'silent',
      'reportable',
    ]);
    expect(DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS.fieldNames).toBe(DEFAULT_REPORTING_FIELD_NAMES);
  });
});

describe('no-error-reporting-fields catalogue row', () => {
  it('[RF-11] the row is built, syntax-only, in three user presets, with no fix', () => {
    expect(rowOf(NAME)).toMatchObject({
      kind: 'enforce',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      engine: 'l1',
      status: 'built',
      host: ['oxlint'],
      presets: ['recommended', 'strict', 'migrate-from-effect'],
      docRow: 'D1 DL-135',
      goal: 'Errors carry no reporting policy (DL-135)',
    });
  });

  it('[RF-11] the row holds one message, reportingField, with the pinned words', () => {
    const row = rowOf(NAME);
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['reportingField']);
    expect(row?.messages['reportingField']).toStrictEqual({ what: WHAT, fix: FIX });
    expect(messagesOf(NAME)).toStrictEqual({ reportingField: `${WHAT}. Fix: ${FIX}` });
  });

  it('[RF-11] the rule is registered and carries the catalogue messages', () => {
    expect(rules[NAME]).toBe(noErrorReportingFieldsRule);
    expect(noErrorReportingFieldsRule.meta?.messages).toStrictEqual(messagesOf(NAME));
  });
});
