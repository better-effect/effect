import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

export const GUARDED_RULE = '@better-effect/no-weakmap-side-table';
export const FINDING_ID = 'local/undecided-side-table-disable';
export const COVERED_MESSAGE_ID = 'disableWithoutDecision';
export const DISABLE_DIRECTIVE = /^(eslint-disable(?:-line|-next-line)?)(?:\s|$)/u;
export const JUSTIFICATION_SEPARATOR = /\s-{2,}\s/u;
export const QUOTED_ENTRY = /^(?<quote>['"]?)(?<ruleId>.*)\k<quote>$/su;
export const DECISION_ID = /\bDL-[1-9]\d*\b/u;
export const MESSAGE =
  'A disable of no-weakmap-side-table needs a DL-<n> decision id in its justification.';

const DISABLE_BLOCK = 'eslint-disable';
const DISABLE_LINE = 'eslint-disable-line';
const STANDARD_SEVERITY = 2;

interface CommentView {
  readonly kind: string;
  readonly value: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly startColumn: number;
}

const record = (value: unknown): Readonly<Record<string, unknown>> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;

interface CommentText {
  readonly kind: string;
  readonly value: string;
}

interface CommentSpan {
  readonly startLine: number;
  readonly endLine: number;
  readonly startColumn: number;
}

function commentText(node: Readonly<Record<string, unknown>>): CommentText | undefined {
  if (typeof node['type'] !== 'string' || typeof node['value'] !== 'string') return undefined;
  return { kind: node['type'], value: node['value'] };
}

function commentSpan(node: Readonly<Record<string, unknown>>): CommentSpan | undefined {
  const loc = record(node['loc']);
  const start = loc === undefined ? undefined : record(loc['start']);
  const end = loc === undefined ? undefined : record(loc['end']);
  if (start === undefined || end === undefined) return undefined;
  if (
    typeof start['line'] !== 'number' ||
    typeof start['column'] !== 'number' ||
    typeof end['line'] !== 'number'
  ) {
    return undefined;
  }
  return { startLine: start['line'], endLine: end['line'], startColumn: start['column'] };
}

function commentOf(value: unknown): CommentView | undefined {
  const node = record(value);
  if (node === undefined) return undefined;
  const text = commentText(node);
  const span = commentSpan(node);
  return text === undefined || span === undefined ? undefined : { ...text, ...span };
}

function commentsOf(text: string): readonly CommentView[] {
  const parsed: unknown = tseslint.parser.parseForESLint(text);
  const ast =
    record(parsed) === undefined
      ? undefined
      : record((parsed as Readonly<Record<string, unknown>>)['ast']);
  const comments = ast === undefined ? undefined : ast['comments'];
  if (!Array.isArray(comments)) throw new TypeError('the parser returned no comment list');
  return comments.flatMap((comment) => {
    const view = commentOf(comment);
    return view === undefined ? [] : [view];
  });
}

function splitDirective(value: string): {
  readonly directive: string;
  readonly justification: string;
} {
  const separator = JUSTIFICATION_SEPARATOR.exec(value);
  if (separator === null) return { directive: value.trim(), justification: '' };
  return {
    directive: value.slice(0, separator.index).trim(),
    justification: value.slice(separator.index + separator[0].length).trim(),
  };
}

function acceptedLabel(comment: CommentView, directive: string): string | undefined {
  const matched = DISABLE_DIRECTIVE.exec(directive);
  const label = matched?.[1];
  if (label === undefined) return undefined;
  if (label === DISABLE_BLOCK) return comment.kind === 'Block' ? label : undefined;
  if (label === DISABLE_LINE && comment.kind === 'Block' && comment.startLine !== comment.endLine) {
    return undefined;
  }
  return label;
}

function unquoted(entry: string): string {
  const matched = QUOTED_ENTRY.exec(entry);
  const ruleId = matched?.groups?.['ruleId'];
  return ruleId ?? entry;
}

function ruleList(directive: string, label: string): readonly string[] {
  const rest = directive.slice(label.length).trim();
  if (rest === '') return [];
  return rest
    .split(',')
    .map((entry) => unquoted(entry.trim()))
    .filter((entry) => entry !== '');
}

function isUndecided(comment: CommentView): boolean {
  const { directive, justification } = splitDirective(comment.value);
  const label = acceptedLabel(comment, directive);
  if (label === undefined) return false;
  if (DECISION_ID.test(justification)) return false;
  const rules = ruleList(directive, label);
  return rules.length === 0 || rules.includes(GUARDED_RULE);
}

function covered(messages: readonly Linter.LintMessage[], comment: CommentView): boolean {
  return messages.some(
    (message) =>
      message.ruleId === GUARDED_RULE &&
      message.messageId === COVERED_MESSAGE_ID &&
      message.line === comment.startLine &&
      message.column === comment.startColumn + 1 &&
      !('suppressions' in message),
  );
}

/** Reports every disable of `no-weakmap-side-table` that carries no decision id. */
export function sideTableDisables(): Linter.Processor {
  const texts = new Map<string, string>();
  return {
    meta: { name: 'local/side-table-disables', version: '1' },
    supportsAutofix: true,
    preprocess(text: string, filename: string) {
      texts.set(filename, text);
      return [text];
    },
    postprocess(blocks: Linter.LintMessage[][], filename: string) {
      const text = texts.get(filename);
      texts.delete(filename);
      const messages = blocks.flat();
      if (text === undefined) return messages;
      if (messages.some((message) => message.fatal === true)) return messages;
      const findings: Linter.LintMessage[] = [];
      for (const comment of commentsOf(text)) {
        if (!isUndecided(comment) || covered(messages, comment)) continue;
        findings.push({
          ruleId: FINDING_ID,
          severity: STANDARD_SEVERITY,
          message: MESSAGE,
          line: comment.startLine,
          column: comment.startColumn + 1,
        });
      }
      return [...messages, ...findings];
    },
  };
}
