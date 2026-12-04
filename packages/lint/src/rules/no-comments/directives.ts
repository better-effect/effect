import { isHttpsLink } from './links.ts';

export const WORKAROUND_FORM: RegExp = /^workaround:\s+(\S+)$/;

export const ISSUE_REFERENCE_FORM: RegExp = /^#[1-9]\d*$/;

export const DIRECTIVE_FORM: RegExp =
  /^(?:(?:eslint|oxlint|rslint)-(?:disable(?:-next-line|-line)?|enable)|@ts-expect-error)(?=\s|$)/;

export const DIRECTIVE_REASON_FORM: RegExp = /\s--\s+\S/;

export const WORKAROUND_WORD: RegExp = /^workaround\b/;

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
