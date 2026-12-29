import { LINE_BREAK } from '../../kit/directive-scope.ts';
import { isHttpsLink } from './links.ts';

export const WORKAROUND_FORM: RegExp = Object.freeze(/^workaround:\s+(\S+)$/);

export const ISSUE_REFERENCE_FORM: RegExp = Object.freeze(/^#[1-9]\d*$/);

export const DIRECTIVE_FORM: RegExp = Object.freeze(
  /^(?:(?:eslint|oxlint|rslint)-(?:disable(?:-next-line|-line)?|enable)|@ts-expect-error)(?=\s|$)/,
);

export const DIRECTIVE_REASON_FORM: RegExp = Object.freeze(/\s--\s+\S/);

const REASON_GAP_FORM = Object.freeze(
  /^\s*@ts-expect-error(\s+(?:(?:-{2,}|[:\u2013\u2014]+|-(?=\s))\s*)?)(?=.*[\p{L}\p{N}])/u,
);

export const WORKAROUND_WORD: RegExp = Object.freeze(/^workaround\b/);

export type DirectiveKind = 'enable' | 'needs-reason';

interface CommentText {
  readonly type: string;
  readonly value: string;
}

export function isWorkaround(comment: CommentText): boolean {
  if (comment.type !== 'Line') return false;
  const target = WORKAROUND_FORM.exec(comment.value.trim())?.[1];
  return target !== undefined && (ISSUE_REFERENCE_FORM.test(target) || isHttpsLink(target));
}

export function startsWorkaround(text: string): boolean {
  return WORKAROUND_WORD.test(text.trim());
}

export function directiveOf(text: string): DirectiveKind | undefined {
  const found = DIRECTIVE_FORM.exec(text.trim());
  if (found === null) return undefined;
  return found[0].endsWith('-enable') ? 'enable' : 'needs-reason';
}

export function hasReason(text: string): boolean {
  const trimmed = text.trim();
  const word = DIRECTIVE_FORM.exec(trimmed)?.[0] ?? '';
  return DIRECTIVE_REASON_FORM.test(trimmed.slice(word.length));
}

export function reasonGapOf(text: string): readonly [number, number] | undefined {
  if (LINE_BREAK.test(text)) return undefined;
  const found = REASON_GAP_FORM.exec(text);
  if (found === null) return undefined;
  const end = found[0].length;
  return [end - (found[1] ?? '').length, end];
}
