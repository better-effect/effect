import { createHash } from 'node:crypto';
import { reviewSource, evidence, rowForLabels, eligible } from './migration-plan.ts';
import type { MigrationPolicy, MigrationRow, OpenIssue, Resolution } from './migration-plan.ts';

const AXIS = Object.freeze(/^(?:type|scope|priority|from):/u);
const ENTRY = Object.freeze(/^- #([1-9]\d*) ([a-f0-9]{64}) ([^|]+) \| (\S.*)$/u);

export function fingerprint(issue: OpenIssue): string {
  return createHash('sha256')
    .update(JSON.stringify([evidence(issue), issue.labels.toSorted()]))
    .digest('hex');
}

export function parseResolutions(text: string): ReadonlyMap<number, Resolution> | undefined {
  const result = new Map<number, Resolution>();
  for (const line of text.split(/\r?\n/u)) {
    if (line.trim() === '' || line.startsWith('# ')) continue;
    const match = ENTRY.exec(line);
    if (!match) return undefined;
    const number = Number(match[1]);
    const labels = String(match[3]).split(' ');
    if (
      !Number.isSafeInteger(number) ||
      result.has(number) ||
      !labels.every((name) => AXIS.test(name))
    )
      return undefined;
    result.set(number, { fingerprint: String(match[2]), labels, reason: String(match[4]) });
  }
  return result.size > 0 ? result : undefined;
}

function consistent(
  issue: OpenIssue,
  want: readonly string[],
  replace: readonly string[],
): boolean {
  const axes = issue.labels.filter((name) => AXIS.test(name));
  const removed = axes.filter((name) => !want.includes(name));
  const added = want.filter((name) => !axes.includes(name));
  if (!removed.every((name) => replace.includes(name))) return false;
  if (added.includes('priority:P3') && want.includes('type:fix')) return false;
  return added.every(
    (name) => !name.startsWith('priority:') || ['priority:P2', 'priority:P3'].includes(name),
  );
}

export function resolvedRow(policy: MigrationPolicy, issue: OpenIssue): MigrationRow | undefined {
  const entry = policy.resolutions?.get(issue.number);
  if (entry?.fingerprint !== fingerprint(issue) || !eligible(policy, issue)) return undefined;
  if (!consistent(issue, entry.labels, policy.replacements)) return undefined;
  if (!canPark(policy, issue, entry.labels)) return undefined;
  const keep = issue.labels.filter((name) => !AXIS.test(name));
  const after = [...new Set([...keep, ...entry.labels])];
  const row = rowForLabels(policy, issue, after);
  return typeof row === 'string' ? undefined : row;
}

export function sameResolution(
  policy: MigrationPolicy,
  issue: OpenIssue,
  row: MigrationRow,
): boolean {
  const expected = resolvedRow(policy, { ...issue, labels: row.before });
  return expected !== undefined && JSON.stringify(expected) === JSON.stringify(row);
}

function canPark(policy: MigrationPolicy, issue: OpenIssue, want: readonly string[]): boolean {
  if (!want.includes('priority:P3') || issue.labels.includes('priority:P3')) return true;
  const source = reviewSource(policy, issue);
  return (
    issue.labels.includes('priority:P2') && source !== undefined && want.includes(source.origin)
  );
}
