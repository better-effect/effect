import { createHash } from 'node:crypto';
import { isArray, isNonNegativeSafeInteger, isString } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { workLabelAdditions, workLabelProblems } from '@better-effect/zf-process-rules';
import type { LabelSource } from './label-sync.ts';

export type MigrationPolicy = Omit<LabelSource, 'endpoint'>;

export interface OpenIssue {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly author: string;
  readonly available: boolean;
}

export function stringList(value: unknown): value is readonly string[] {
  return isArray(value) && value.every(isString);
}

export function parseIssue(line: string): OpenIssue | undefined {
  const row = recordOfJSON(line);
  if (!row) return undefined;
  const { number, title, body, labels, author, available: free } = row;
  if (
    !isNonNegativeSafeInteger(number) ||
    number === 0 ||
    !isString(title) ||
    !isString(body) ||
    !isString(author)
  )
    return undefined;
  if (!stringList(labels) || typeof free !== 'boolean') return undefined;
  return { number, title, body, labels, author, available: free };
}

export interface MigrationRow {
  readonly number: number;
  readonly evidence: string;
  readonly before: readonly string[];
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export function evidence(issue: OpenIssue): string {
  return createHash('sha256')
    .update(JSON.stringify([issue.number, issue.author, issue.title, issue.body]))
    .digest('hex');
}

const LEGACY = Object.freeze([
  'scope:repo',
  'scope:tools',
  'scope:docs',
  'scope:plan',
  'scope:guide',
]);
const HOLDS = Object.freeze(['blocked', 'owner-merge', 'risk-path', 'system-change', 'epic']);
export function available(issue: OpenIssue): boolean {
  return (
    issue.available &&
    !issue.labels.some(
      (label) =>
        HOLDS.includes(label) ||
        /^(?:kind|epic|wait):/u.test(label) ||
        (label.startsWith('stage:') && label !== 'stage:plan'),
    )
  );
}

interface ReviewSource {
  readonly number: number;
  readonly origin: string;
}

export function reviewSource(policy: MigrationPolicy, issue: OpenIssue): ReviewSource | undefined {
  if (![...policy.bots, ...policy.maintainers].includes(issue.author)) return undefined;
  const text = (issue.body.split(/^\s*(?:`{3}|~{3})/mu, 1)[0] ?? '').replaceAll(/^\s*>.*$/gmu, '');
  if (!/\bfollow[- ]up\b/iu.test(text)) return undefined;
  const matches = text.matchAll(
    /\b(plan|red|code)[ -]review(?: verdict)? (?:of|on|for) \[?#([1-9]\d*)\b/giu,
  );
  const links = new Map<string, ReviewSource>();
  for (const match of matches) {
    const number = Number(match[2]);
    const origin = `from:${String(match[1]).toLowerCase()}-review`;
    if (number !== issue.number) links.set(`${origin}/${String(number)}`, { number, origin });
  }
  return links.size === 1 ? [...links.values()][0] : undefined;
}

function classifiedTitle(title: string): string {
  if (
    /^test\([^)]+\): (?:cover|add (?:a |the )?(?:missing |regression )?(?:tests?|cases?|coverage))\b/iu.test(
      title,
    )
  )
    return title.replace(/^test/u, 'test-gap');
  if (/^test\([^)]+\): (?:rename|renumber|retitle)\b/iu.test(title))
    return title.replace(/^test/u, 'test-upkeep');
  if (/^(?:chore|refactor)\([^)]+\): (?:delete|remove) (?:the )?(?:unused|dead)\b/iu.test(title))
    return title.replace(/^[a-z]+/u, 'cleanup');
  return title;
}

function mappedTitle(issue: OpenIssue): string {
  const title = classifiedTitle(issue.title);
  return title.replace('(ze-factory): ', '(factory): ').replace('(zf-job-triage): ', '(factory): ');
}

function staged(
  policy: MigrationPolicy,
  issue: OpenIssue,
  source: string | undefined,
): string[] | undefined {
  const labels = issue.labels.filter((name) => !LEGACY.includes(name));
  if (labels.includes('process') && !labels.includes('scope:process')) labels.push('scope:process');
  const existing = labels.find((label) => label.startsWith('from:'));
  if (source !== undefined && existing !== undefined && existing !== source) return undefined;
  if (source !== undefined && existing === undefined) labels.push(source);
  const title = mappedTitle(issue);
  const known = labels.filter(
    (name) =>
      policy.catalog.some((row) => row.name === name) ||
      /^(?:from|type|priority|scope|stage|size):/u.test(name),
  );
  const additions = workLabelAdditions(policy.catalog, { title, body: issue.body, labels: known });
  if (additions === undefined || additions === 'held') return undefined;
  const result = [...labels, ...additions];
  return priority(result, source);
}

function priority(result: readonly string[], source: string | undefined): string[] {
  if (source !== undefined && !result.includes('type:fix') && result.includes('priority:P2')) {
    return [...result.filter((name) => name !== 'priority:P2'), 'priority:P3'];
  }
  return [...result];
}

function possiblePlanNote(issue: OpenIssue): boolean {
  if (!issue.title.startsWith('docs(')) return false;
  const what = issue.body.split(/^## .*?Why/mu, 1)[0] ?? '';
  return (
    /\b(?:plan|criteria|criterion)\b/iu.test(issue.title) ||
    /\b(?:acceptance[- ]criteri(?:a|on)|its plan body|the plan of #\d+)\b/iu.test(what)
  );
}

export function migrationRow(
  policy: MigrationPolicy,
  issue: OpenIssue,
): MigrationRow | 'unchanged' | 'held' | 'ambiguous' {
  if (!available(issue)) return 'held';
  if (possiblePlanNote(issue)) return 'ambiguous';
  const after = staged(policy, issue, reviewSource(policy, issue)?.origin);
  if (!after) return 'ambiguous';
  const before = issue.labels.toSorted();
  const add = after.filter((name) => !before.includes(name));
  const remove = before.filter((name) => !after.includes(name));
  if (remove.some((name) => !policy.replacements.includes(name))) return 'ambiguous';
  const axes = after.filter((name) => /^(?:from|type|priority|scope|stage|size):/u.test(name));
  if (workLabelProblems(policy.catalog, axes).length !== 0) return 'ambiguous';
  if (add.length === 0 && remove.length === 0) return 'unchanged';
  return { number: issue.number, evidence: evidence(issue), before, add, remove };
}
