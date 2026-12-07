import type { InvalidCase } from '../harness.ts';

export interface ExpectedSuggestion {
  readonly messageId: string;
  readonly output: string;
}

export type ExpectedReport = InvalidCase['errors'][number] & {
  readonly line?: number;
  readonly column?: number;
  readonly suggestions?: readonly ExpectedSuggestion[];
};

export function report(messageId: string, data?: Record<string, unknown>): ExpectedReport {
  return data === undefined ? { messageId } : { messageId, data };
}

export function reportAt(
  messageId: string,
  line: number,
  column: number,
  data?: Record<string, unknown>,
): ExpectedReport {
  return { ...report(messageId, data), line, column };
}

export function reportWithSuggestions(
  messageId: string,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport {
  return { messageId, suggestions };
}
