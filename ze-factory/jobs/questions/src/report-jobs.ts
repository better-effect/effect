import { STAGE_ORDER } from '@better-effect/tools-pick';
import { leaseEndOf } from '@better-effect/tools-pick/lease';
import { HOUR_MS, LEASE_MS, oldestFirst } from '@better-effect/zf-model';
import { parseJobLease } from '@better-effect/zf-process-rules';
import type { Morning } from './morning-report.ts';
import { minuteOf } from './queue-body.ts';
import { brief, part } from './report-lines.ts';

const LEASE_LOOK_HOURS = 48;
function jobLines(logs: Morning['logs'], now: number): string[] {
  if (!logs) return ['Job leases not known.'];
  const latest = new Map<string, { holder: string; end: number }>();
  for (const c of logs.comments.toSorted(oldestFirst)) {
    if (!c.trusted) continue;
    const lease = parseJobLease(c.body);
    if (!lease || lease.job === 'questions' || lease.holder.split('/')[0] !== c.author) continue;
    const end = leaseEndOf({
      leaseUntil: lease.leaseUntil,
      editedAt: c.updatedAt,
      leaseMs: LEASE_MS,
    });
    latest.set(lease.job, { holder: lease.holder, end });
  }
  const lines: string[] = [];
  for (const [job, { holder, end }] of latest) {
    if (end > now) lines.push(`${brief(job)} is running on ${brief(holder)}.`);
    else if (now - end <= LEASE_LOOK_HOURS * HOUR_MS)
      lines.push(`${brief(job)} last ran until ${minuteOf(end)} on ${brief(holder)}.`);
  }
  return lines;
}
export function teamLines({ board, logs }: Morning, now: number): string[] {
  const urgent = board.issues
    .filter((i) => i.labels.includes('priority:P0'))
    .map((i) => `P0 #${String(i.number)}: ${brief(i.title)}`);
  const stages = STAGE_ORDER.flatMap((stage) => {
    const n = board.issues.filter((i) => i.labels.includes(`stage:${stage}`)).length;
    return n === 0 ? [] : [`${stage} ${String(n)}`];
  });
  return part('The team', [
    ...urgent,
    `Issues in each stage: ${stages.length === 0 ? 'none' : stages.join(', ')}`,
    ...jobLines(logs, now),
  ]);
}
