import { PERSON_BUILT } from '@better-effect/zf-claims';
import type { BoardIssue } from '@better-effect/zf-model';
import { isEventTitle } from '@better-effect/zf-process-rules';

export interface Estimate {
  readonly files: readonly string[];
  readonly lines: number;
}
export interface Member {
  readonly issue: BoardIssue;
  readonly key: string;
  readonly rule: string;
  readonly lines: number;
  readonly type: string;
  readonly priority: string;
  readonly scope: string;
}
const MECHANICAL: readonly string[] = Object.freeze([
  'type:cleanup',
  'type:test-upkeep',
  'type:apply-rule',
]);
const SINGLE_FILE: readonly string[] = Object.freeze(['type:test-gap', 'type:docs']);
const BOUNDS: readonly number[] = Object.freeze([50, 200, 500, 1000]);
const SIZES: readonly string[] = Object.freeze(['XS', 'S', 'M', 'L']);

export function sizeLabel(lines: number): string {
  const pos = BOUNDS.findIndex((bound) => lines <= bound);
  return `size:${SIZES[pos] ?? 'XL'}`;
}

export function plannedLines(body: string): number | undefined {
  const rows = body.split(/\r?\n/u).filter((line) => line.startsWith('Planned added lines:'));
  const count = Number(/^Planned added lines: (0|[1-9]\d*)$/u.exec(rows[0] ?? '')?.[1]);
  return rows.length === 1 && Number.isSafeInteger(count) ? count : undefined;
}

function one(labels: readonly string[], prefix: string): string | undefined {
  const found = labels.filter((l) => l.startsWith(prefix));
  return found.length === 1 ? found[0] : undefined;
}
function packageOf(file: string): string | undefined {
  if (
    !/^[\w@.-]+(?:\/[\w@.-]+)+$/u.test(file) ||
    file.split('/').some((v) => v === '.' || v === '..')
  )
    return undefined;
  const parts = file.split('/');
  const source = parts.findLastIndex(
    (part, index) => index >= 2 && (part === 'src' || part === 'test'),
  );
  const depth = source < 0 ? parts.length - 1 : source;
  return depth >= 2 ? parts.slice(0, depth).join('/') : undefined;
}
function location(body: string, plan?: Estimate): string | undefined {
  if (plan === undefined) {
    const file =
      /^Finding: #[1-9]\d*\/F[1-9]\d*\r?\nOrigin: (?:plan|code|red)-review\r?\nFiles: ([^\r\n]+)(?:\r?\n|$)/u.exec(
        body,
      )?.[1];
    return file !== undefined && packageOf(file) !== undefined ? file : undefined;
  }
  const packages = new Set(plan.files.map(packageOf));
  return packages.size === 1 ? packageOf(plan.files[0] ?? '') : undefined;
}

function safe(issue: BoardIssue, planned: boolean): boolean {
  if (
    issue.blockedBy !== 0 ||
    issue.blocking !== 0 ||
    isEventTitle(issue.title) ||
    PERSON_BUILT.test(issue.body)
  )
    return false;
  const allowed = planned
    ? /^(?:type:|scope:|from:|priority:|size:|stage:(?:red|green)$)/u
    : /^(?:type:|scope:|from:|priority:)/u;
  if (!issue.labels.every((label) => allowed.test(label))) return false;
  return !planned || one(issue.labels, 'stage:') !== undefined;
}
function ruleOf(body: string): string | undefined {
  const rules = body.split(/\r?\n/u).filter((line) => line.startsWith('Rule:'));
  return rules.length === 1 ? /^Rule: ([\w@./-]+)$/u.exec(rules[0] ?? '')?.[1] : undefined;
}
function axesOf(issue: BoardIssue, planned: boolean) {
  const { labels } = issue;
  if (!safe(issue, planned) || one(labels, 'from:') === undefined) return undefined;
  const type = one(labels, 'type:');
  const scope = one(labels, 'scope:');
  const priority = one(labels, 'priority:');
  if (type === undefined || scope === undefined || priority !== 'priority:P2') return undefined;
  if (!MECHANICAL.includes(type) && (planned || !SINGLE_FILE.includes(type))) return undefined;
  return { type, scope, priority };
}

export function memberOf(issue: BoardIssue, plan?: Estimate): readonly Member[] {
  const axes = axesOf(issue, plan !== undefined);
  if (axes === undefined) return [];
  const { type, scope, priority } = axes;
  const { body } = issue;
  const place = location(body, plan);
  const rule = type === 'type:apply-rule' ? ruleOf(body) : '';
  if (place === undefined || rule === undefined) return [];
  const key = [
    plan === undefined ? 'file' : 'package',
    scope,
    priority,
    plan === undefined ? type : '',
    plan === undefined ? rule : '',
    place,
  ].join('|');
  return [{ issue, type, scope, priority, key, rule, lines: plan?.lines ?? 0 }];
}
export function groupBatches(
  members: readonly Member[],
  maxLines: number,
): readonly (readonly Member[])[] {
  const groups = new Map<string, Member[]>();
  const totals = new Map<string, number>();
  const result: Member[][] = [];
  for (const m of members.toSorted((a, b) => a.issue.number - b.issue.number)) {
    if (m.lines > maxLines) continue;
    const group = groups.get(m.key) ?? [];
    const total = (totals.get(m.key) ?? 0) + m.lines;
    if (
      total > maxLines ||
      (m.rule !== '' && group.some((other) => other.rule !== '' && other.rule !== m.rule))
    ) {
      if (group.length > 1) result.push(group);
      groups.set(m.key, [m]);
      totals.set(m.key, m.lines);
    } else {
      totals.set(m.key, total);
      group.push(m);
      groups.set(m.key, group);
    }
  }
  return [...result, ...[...groups.values()].filter((g) => g.length > 1)];
}
