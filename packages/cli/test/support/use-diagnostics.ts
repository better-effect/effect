import type { RepairResult } from '../../src/repair.ts';
import type { TsDiagnostic } from '../../src/types.ts';

export const ARGUMENT_MISMATCH_CODE = 2345;

export const lineOf = (text: string, needle: string): number =>
  text.slice(0, text.indexOf(needle)).split('\n').length;

export const siteAt = (file: string, line: number): string => `${file}:${String(line)}`;

const siteOf = (diagnostic: TsDiagnostic): string =>
  diagnostic.code === ARGUMENT_MISMATCH_CODE
    ? siteAt(diagnostic.file, diagnostic.line)
    : `${diagnostic.file}:${String(diagnostic.line)} TS${String(diagnostic.code)}`;

export const remainingSites = (result: RepairResult): readonly string[] =>
  result.remaining
    .toSorted((left, right) => {
      const fileOrder = left.file.localeCompare(right.file);
      return fileOrder !== 0 ? fileOrder : left.line - right.line;
    })
    .map(siteOf);
