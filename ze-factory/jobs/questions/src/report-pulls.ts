import { pullLinkOf } from '@better-effect/tools-pick';
import type { Morning } from './morning-report.ts';
import { numbers, part } from './report-lines.ts';
export function pullLines({ issues, pulls }: Morning['board']): string[] {
  const open = new Set(issues.map((i) => i.number));
  const groups = new Map<string, number[]>();
  const add = (name: string, n: number): void => {
    const rows = groups.get(name) ?? [];
    rows.push(n);
    groups.set(name, rows);
  };
  for (const { body, signals, number } of pulls) {
    if (signals?.failed === true) add('Failed checks on', number);
    const conflict = signals?.conflict;
    if (conflict === true) add('Conflicts on', number);
    if (conflict === undefined) add('State not known for', number);
    const link = pullLinkOf(body, (n) => open.has(n));
    if (link.kind === 'no-issue') add('No issue for', number);
    if (link.kind === 'not-open') add('Closed issue for', number);
    if (link.kind === 'other-form') add('Other closing form for', number);
  }
  return part('Pull requests', [
    `${String(pulls.length)} open`,
    ...[...groups].map(([name, ids]) => `${name} ${String(ids.length)}: ${numbers(ids)}`),
  ]);
}
