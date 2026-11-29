import type { InvalidCase } from '../harness.ts';

/** One suggestion expected on a report. */
export interface ExpectedSuggestion {
  readonly messageId: string;
  readonly output: string;
}

/** An expected report: the harness shape plus the optional position and suggestions of the RuleTester. */
export type ExpectedReport = InvalidCase['errors'][number] & {
  readonly line?: number;
  readonly column?: number;
  readonly suggestions?: readonly ExpectedSuggestion[];
};

/** Expected report without position. */
export function report(messageId: string, data?: Record<string, unknown>): ExpectedReport {
  return data === undefined ? { messageId } : { messageId, data };
}

/** Expected report at a 1-based line and column. */
export function reportAt(
  messageId: string,
  line: number,
  column: number,
  data?: Record<string, unknown>,
): ExpectedReport {
  return { ...report(messageId, data), line, column };
}

/** Expected report that carries suggestions (an empty list means the rule must offer none). */
export function reportWithSuggestions(
  messageId: string,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport {
  return { messageId, suggestions };
}
