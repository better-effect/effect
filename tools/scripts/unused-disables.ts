export type DirectiveKind = 'disable' | 'disable-line' | 'disable-next-line' | 'enable';

export interface DisableDirective {
  readonly kind: DirectiveKind;
  readonly rules: readonly string[];
  readonly line: number;
  readonly endLine: number;
}

export interface LintReport {
  readonly ruleId: string | null;
  readonly line: number;
}

export interface UnusedFinding {
  readonly line: number;
  readonly rule: string;
}

export const DIRECTIVE_PREFIX = 'rslint-';
export const REASON_SEPARATOR = ' -- ';

export function parseDisableDirectives(text: string): readonly DisableDirective[] {
  throw notImplemented(text);
}

export function findUnusedDirectives(
  text: string,
  reports: readonly LintReport[],
): readonly UnusedFinding[] {
  throw notImplemented(text, reports);
}

export function blankDirectives(text: string): string {
  throw notImplemented(text);
}
