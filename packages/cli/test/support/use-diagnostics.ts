import type { RepairResult } from '../../src/repair.ts';
import type { TsDiagnostic } from '../../src/types.ts';

export const ARGUMENT_MISMATCH_CODE = 2345;

const ARGUMENT_FIRST_LINE = 'Argument of type';

export const opType = (value: string, errors?: string, deps?: string): string =>
  `Op<${[value, errors, deps].filter((part) => part !== undefined).join(', ')}>`;

export interface UseMismatchText {
  readonly argument: string;
  readonly parameter: string;
  readonly argumentErrors: string;
  readonly parameterErrors: string;
}

export const plainUseMismatch = ({
  argument,
  parameter,
  argumentErrors,
  parameterErrors,
}: UseMismatchText): string =>
  [
    `${ARGUMENT_FIRST_LINE} '${argument}' is not assignable to parameter of type '${parameter}'.`,
    `Type '${argumentErrors}' is not assignable to type '${parameterErrors}'.`,
  ].join('\n');

export const diagnosticAt = (
  text: string,
  needle: string,
  message: string,
  code: number = ARGUMENT_MISMATCH_CODE,
): TsDiagnostic => {
  const index = text.indexOf(needle);
  const before = text.slice(0, index).split('\n');
  return {
    file: 'src/a.ts',
    line: before.length,
    column: (before[before.length - 1] ?? '').length + 1,
    code,
    message,
  };
};

export const lineOf = (text: string, needle: string): number =>
  text.slice(0, text.indexOf(needle)).split('\n').length;

export const siteAt = (file: string, line: number): string => `${file}:${String(line)}`;

const siteOf = (diagnostic: TsDiagnostic): string =>
  diagnostic.code === ARGUMENT_MISMATCH_CODE
    ? siteAt(diagnostic.file, diagnostic.line)
    : `${diagnostic.file}:${String(diagnostic.line)} TS${String(diagnostic.code)}`;

export const remainingSites = (result: RepairResult): readonly string[] =>
  result.remaining
    .toSorted((left, right) => left.file.localeCompare(right.file) || left.line - right.line)
    .map(siteOf);
