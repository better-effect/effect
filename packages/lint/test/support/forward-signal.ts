import type { ExpectedReport } from './cases.ts';

export const lines = (...rows: string[]): string => rows.join('\n');

export function missing(
  line: number,
  column: number,
  output: string,
  name?: string,
): ExpectedReport {
  return {
    messageId: 'missingSignal',
    ...(name === undefined ? {} : { data: { name } }),
    line,
    column,
    suggestions: [{ messageId: 'addSignal', output }],
  };
}
