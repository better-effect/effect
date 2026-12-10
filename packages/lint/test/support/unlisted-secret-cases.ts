import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from './cases.ts';

export const NAME = 'no-unlisted-secret';

export const lines = (...rows: string[]): string => rows.join('\n');

export interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

export interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

export function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      suggestions: suggestion === undefined ? [] : [suggestion],
    },
  };
}

export function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  const misplaced = hits.filter((hit) => {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    return !row.startsWith(hit.covering, (column ?? 1) - 1);
  });
  return {
    name: misplaced.length === 0 ? `[${NAME}] ${title}` : `[${NAME}] bad position in ${title}`,
    code,
    errors: misplaced.length === 0 ? hits.map((hit) => hit.report) : [],
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}
