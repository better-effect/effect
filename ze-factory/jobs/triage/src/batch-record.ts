import type { IssueSnapshot } from '@better-effect/zf-model';
import type { NewIssue } from '@better-effect/zf-ports';
import { digestOf } from './intake-memory.ts';
import type { Member } from './batch-groups.ts';

export const HOLD = 'wait:batch';
export const KIND = 'kind:batch';
export interface Entry {
  readonly number: number;
  readonly digest: string;
}
export const HEADER = 'Batch members v1';
const END = 'End batch members';
export function entryOf(issue: Pick<IssueSnapshot, 'number' | 'title' | 'body' | 'labels'>): Entry {
  return {
    number: issue.number,
    digest: digestOf({ ...issue, labels: issue.labels.filter((l) => l !== HOLD) }),
  };
}

function criteria(body: string): string {
  const section = body
    .split(/^## [^\n]*?\bAcceptance criteria\s*$/imu)[1]
    ?.split(/^## /mu)[0]
    ?.trim();
  return (
    section
      ?.split(/\r?\n/u)
      .map((line) => `> ${line}`)
      .join('\n') ?? ''
  );
}
export function batchIssue(members: readonly Member[]): NewIssue | undefined {
  const first = members[0];
  if (!first || members.length < 2 || members.some((m) => m.key !== first.key)) return undefined;
  if (members.some((m) => criteria(m.issue.body) === '')) return undefined;
  const { scope, priority } = first;
  const type = members.every((m) => m.type === first.type) ? first.type : 'type:cleanup';
  const rows = members.map(({ issue }) => entryOf(issue));
  const title = `${type.slice(5)}(${scope.slice(6)}): combine related work from #${String(first.issue.number)}`;
  const body = [
    HEADER,
    ...rows.map(({ number, digest }) => `Member #${String(number)} ${digest}`),
    END,
    '',
    '## What',
    'Use one plan and PR for these related changes. Keep each member open until coverage is verified on the merged revision.',
    '',
    '## Acceptance criteria',
    ...members.map(({ issue }) => `- [ ] #${String(issue.number)} \n${criteria(issue.body)}\n`),
    '',
    'Reference members without closing keywords. The reviewer records coverage for each member in the final code verdict.',
  ].join('\n');
  if (body.length > 65536) return undefined;
  return { title, body, labels: [type, scope, priority, 'from:audit', KIND, HOLD] };
}

export function membersOf(body: string): readonly Entry[] {
  const lines = body.split(/\r?\n/u);
  const end = lines.indexOf(END);
  if (lines[0] !== HEADER || end < 3) return [];
  const seen = new Set<number>();
  const entries: Entry[] = [];
  for (const line of lines.slice(1, end)) {
    const row = /^Member #([1-9]\d*) ([a-f0-9]{16})$/u.exec(line);
    const number = Number(row?.[1]);
    const digest = row?.[2];
    if (digest === undefined || !Number.isSafeInteger(number) || seen.has(number)) return [];
    entries.push({ number, digest });
    seen.add(number);
  }
  return entries;
}
