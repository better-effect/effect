import { comparisonLines } from './trials.ts';
import type { Data } from './trials.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPass, JobPassPorts, JobFault } from '@better-effect/zf-job-contract';
import type { TrackerComment } from '@better-effect/zf-model';
import { learningReported as reported } from '@better-effect/zf-process-rules';
import { digest } from './history.ts';
import { publish } from './records.ts';

interface Pending {
  readonly notes: readonly TrackerComment[];
  readonly ids: ReadonlySet<number>;
  readonly tracking: number;
}

function proofLinks(
  notes: readonly TrackerComment[],
  key: string,
  start: number,
  report: number,
): readonly string[] {
  const proofs = notes.filter((n) => n.trusted && n.id > start && n.id < report);
  for (const note of proofs.toReversed()) {
    const [header, ...links] = note.body.split('\n');
    if (header !== `LEARNING LINKS ${key} ${digest(links)}`) continue;
    const proposals = links.filter((line) => line.startsWith('Proposal: '));
    if (
      !proposals.every((line) =>
        proofs.some((n) => n.id < note.id && line === `Proposal: ${n.url} ${digest(n.body)}`),
      )
    )
      return [];
    return links.filter(
      (line) =>
        line.startsWith('Comparison: ') &&
        notes.some(
          (n) => n.trusted && n.id < note.id && line === `Comparison: ${n.url} ${digest(n.body)}`,
        ),
    );
  }
  return [];
}
export function sealedWindow(lines: readonly string[]): readonly string[] {
  return [...lines, `Manifest ${digest(lines)}`];
}
function completed(
  notes: readonly TrackerComment[],
  note: TrackerComment,
  legacy?: { readonly data: Data; readonly engine: JobPassPorts['comparison'] },
): readonly string[] | undefined {
  const lines = note.body.split('\n');
  const signature = lines.pop();
  if (signature !== `Manifest ${digest(lines)}`) return undefined;
  const [header = '', summary = ''] = lines;
  const key = header.split(' ').at(-1) ?? '';
  const orders = lines.find((line) => line.startsWith('Orders '));
  if (orders === undefined) return undefined;
  const id = reported(
    notes.filter((n) => n.id >= note.id),
    header,
    key,
  );
  const report = notes.find((n) => n.id === id);
  if (!report || report.id <= note.id) return undefined;
  return [
    `${header.replace('WINDOW', 'COVERAGE')} report=${String(report.id)}`,
    summary,
    orders,
    `Report: ${digest(report.body)}`,
    ...(legacy
      ? comparisonLines(
          { ...legacy.data, notes: notes.filter((n) => n.id < report.id) },
          legacy.engine,
        ).filter((line) => line.startsWith('Comparison: '))
      : proofLinks(notes, key, note.id, report.id)),
  ];
}

export function settle(
  ports: JobPassPorts,
  pass: JobPass,
  pending: Pending,
): Op<string | undefined, JobFault> {
  return op<{ errors: JobFault }>('reconcile-learning-report')(async (ctx) => {
    for (const note of pending.notes) {
      if (!pending.ids.has(note.id) || !note.trusted) continue;
      const lines = completed(pending.notes, note);
      if (!lines) continue;
      const written = await ctx.use(publish(ports, pass, pending.tracking, lines));
      return written ? lines[1] : 'Coverage interrupted';
    }
    return undefined;
  });
}

export function beginWindow(
  ports: JobPassPorts,
  pass: JobPass,
  pending: Pending & Data,
  lines: readonly string[],
): Op<string | undefined, JobFault> {
  return op<{ errors: JobFault }>('begin-learning-window')(async (ctx) => {
    const legacy = lines
      .slice(
        0,
        lines.findIndex((line) => line.startsWith('Orders ')),
      )
      .join('\n')
      .trimEnd();
    const original = pending.notes.find(
      (n) => n.trusted && pending.ids.has(n.id) && n.body.trimEnd() === legacy,
    );
    if (original) {
      const coverage = completed(
        pending.notes,
        { ...original, body: lines.join('\n') },
        { data: pending, engine: ports.comparison },
      );
      if (coverage) {
        const written = await ctx.use(publish(ports, pass, pending.tracking, coverage));
        return written ? coverage[1] : 'Coverage interrupted';
      }
    }
    const written = await ctx.use(publish(ports, pass, pending.tracking, lines));
    return written ? undefined : 'Window publication interrupted';
  });
}
