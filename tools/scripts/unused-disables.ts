/* eslint-disable @better-effect/kernel-boundary, @better-effect/no-generic-error, @typescript-eslint/no-unused-vars -- RED stub: GREEN replaces every body (docs/process.md, RED scope) */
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

export function parseDisableDirectives(_text: string): readonly DisableDirective[] {
  throw new Error('not implemented');
}

export function findUnusedDirectives(
  _text: string,
  _reports: readonly LintReport[],
): readonly UnusedFinding[] {
  throw new Error('not implemented');
}

export function blankDirectives(_text: string): string {
  throw new Error('not implemented');
}
