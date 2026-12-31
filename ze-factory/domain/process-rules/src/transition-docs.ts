import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CheckFailed } from '@better-effect/zf-model';
import type { StateError, TransitionRow } from '@better-effect/zf-model';
import { notWorkerRows, rowRules, tableOf } from './transition-rows.ts';
import type { RowRule, Target, TransitionTable } from './transition-rows.ts';

export interface DocRow {
  readonly key: string;
  readonly file: string;
  readonly from: string;
  readonly event: string;
  readonly to: string;
  readonly after: string;
}
export interface MirrorProblem {
  readonly key: string;
  readonly field: 'unknown-row' | 'missing-row' | 'from' | 'to' | 'events' | 'release';
  readonly doc: string;
  readonly code: string;
}
export const TRANSITION_CHECK = 'transition-table';
const BEFORE_SWAP_TEXT = 'the release comes before the swap';
export function parseTable(text: string, file: string): readonly DocRow[] {
  const rows: DocRow[] = [];
  let current: { key: string; fields: Record<string, string> } | undefined;
  const flush = (): void => {
    if (current === undefined) return;
    const { key, fields } = current;
    rows.push({
      key,
      file,
      from: fields['From'] ?? '',
      event: fields['Event'] ?? '',
      to: fields['To'] ?? '',
      after: fields['After'] ?? '',
    });
  };
  for (const line of text.split(/\r?\n/u)) {
    const head = /^- `([a-z0-9-]+)`: (.+)\.$/u.exec(line);
    if (head?.[1] !== undefined) {
      flush();
      current = { key: head[1], fields: {} };
      continue;
    }
    const field = /^ {2}- (From|Event|To|After): (.*)$/u.exec(line);
    if (current !== undefined && field?.[1] !== undefined && field[2] !== undefined) {
      current.fields[field[1]] = field[2];
    }
  }
  flush();
  return rows;
}

export function stagesOf(text: string): readonly string[] {
  return [
    ...new Set(
      [
        ...text.matchAll(
          /\b(plan review|red review|code review|plan|red|green|merge|decide|approval)\b/giu,
        ),
      ].map((m) => m[1]?.toLowerCase().replace(' ', '-') ?? ''),
    ),
  ];
}

export function factKeysOf(text: string): readonly string[] {
  return [
    ...new Set(
      [...text.matchAll(/<fact>tracker\.markers:([a-z0-9-]+)<\/fact>/gu)].map((m) => m[1] ?? ''),
    ),
  ];
}

function listOrNone(items: readonly string[]): string {
  return items.length === 0 ? 'none' : items.join(', ');
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

function codeEventKeys(rule: RowRule): readonly string[] {
  return rule.events.kind === 'none' ? [] : rule.events.markers.filter((key) => key !== 'none');
}

const OPEN_TARGETS: readonly Target[] = Object.freeze(['before-frozen-line', 'earlier-review']);

function targetNamed(
  target: Target,
  doc: DocRow,
  rule: RowRule,
  named: readonly string[],
): boolean {
  if (OPEN_TARGETS.includes(target)) return true;
  if (target === 'same') {
    return /\bsame\b/iu.test(doc.to) || rule.from.some((stage) => named.includes(stage));
  }
  if (target === 'closed-completed' || target === 'closed-not-planned') {
    return /\bclosed?\b/iu.test(doc.to);
  }
  return named.includes(target);
}

function toProblems(doc: DocRow, rule: RowRule): readonly MirrorProblem[] {
  const named = stagesOf(doc.to);
  return rule.to.every((target) => targetNamed(target, doc, rule, named))
    ? []
    : [{ key: doc.key, field: 'to', doc: named.join(', '), code: rule.to.join(', ') }];
}

function mirrorOf(doc: DocRow, rule: RowRule): readonly MirrorProblem[] {
  const problems: MirrorProblem[] = [...toProblems(doc, rule)];
  const docFrom = stagesOf(doc.from);
  if (!sameSet(docFrom, rule.from)) {
    problems.push({
      key: doc.key,
      field: 'from',
      doc: docFrom.join(', '),
      code: rule.from.join(', '),
    });
  }
  const docKeys = factKeysOf(doc.event);
  const codeKeys = codeEventKeys(rule);
  const noneText = /^none\b/iu.test(doc.event.trim());
  if ((docKeys.length > 0 && !sameSet(docKeys, codeKeys)) || (noneText && codeKeys.length > 0)) {
    problems.push({
      key: doc.key,
      field: 'events',
      doc: listOrNone(docKeys),
      code: listOrNone(codeKeys),
    });
  }
  const docRelease = doc.after.includes(BEFORE_SWAP_TEXT) ? 'before-swap' : 'after-swap';
  if (docRelease !== rule.release) {
    problems.push({ key: doc.key, field: 'release', doc: docRelease, code: rule.release });
  }
  return problems;
}

export function checkMirror(
  doc: readonly DocRow[],
  rules: readonly RowRule[] = rowRules(),
): readonly MirrorProblem[] {
  const byKey = new Map(rules.map((rule) => [rule.key, rule]));
  const problems: MirrorProblem[] = [];
  for (const row of doc) {
    const rule = byKey.get(row.key);
    if (rule !== undefined) problems.push(...mirrorOf(row, rule));
    else if (!notWorkerRows().includes(row.key)) {
      problems.push({ key: row.key, field: 'unknown-row', doc: row.key, code: 'no rule' });
    }
  }
  const seen = new Set(doc.map((row) => row.key));
  for (const rule of rules) {
    if (!seen.has(rule.key)) {
      problems.push({ key: rule.key, field: 'missing-row', doc: 'no row', code: rule.key });
    }
  }
  return problems;
}

export function problemText(problem: MirrorProblem): string {
  return `${problem.key} ${problem.field}: ${problem.doc} in the table, ${problem.code} in ROW_RULES`;
}

export interface TransitionsParsed {
  readonly rows: readonly TransitionRow[];
  readonly problems: readonly string[];
}

export function parseTransitions(
  input: readonly { readonly file: string; readonly text: string }[],
): TransitionsParsed {
  const doc = input.flatMap((entry) => parseTable(entry.text, entry.file));
  return {
    rows: doc.map((row) => ({
      key: row.key,
      file: row.file,
      from: stagesOf(row.from),
      to: row.to,
      event: row.event === '' ? undefined : row.event,
    })),
    problems: checkMirror(doc).map(problemText),
  };
}

export function readTable(
  read: (file: string) => Op<string, StateError>,
  files: readonly string[],
): Op<TransitionTable, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-transition-table')(async (ctx) => {
    const texts: { file: string; text: string }[] = [];
    for (const file of files) texts.push({ file, text: await ctx.use(read(file)) });
    const parsed = parseTransitions(texts);
    const first = parsed.problems[0];
    if (first === undefined) return tableOf();
    return ctx.fail(
      new CheckFailed({
        message: `the transition table and ROW_RULES differ in ${String(parsed.problems.length)} places`,
        check: TRANSITION_CHECK,
        fix: `update ROW_RULES: ${first}`,
      }),
    );
  });
}
