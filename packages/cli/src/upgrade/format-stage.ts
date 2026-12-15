import { join } from 'node:path';
import type { PolishResult } from '../polish.ts';
import { promiseOfOp } from '../airlocks/op-promise.ts';
import { formatFiles } from '../tidy.ts';
import type { FormatOutcome } from '../tidy.ts';
import type { Run } from './run.ts';

function noteFailure(run: Run, outcome: FormatOutcome): void {
  if (outcome.formatError === undefined) return;
  const note = `format: ${outcome.formatter} failed, files kept as written: ${outcome.formatError}`;
  if (!run.notes.includes(note)) run.notes.push(note);
}

async function formatPresent(run: Run, files: Iterable<string>): Promise<void> {
  const present: string[] = [];
  for (const file of files) {
    if (await run.ports.fs.exists(join(run.cwd, file))) present.push(file);
  }
  noteFailure(run, await promiseOfOp(formatFiles(run.cwd, present, run.ports)));
}

export async function formatChanged(run: Run): Promise<void> {
  await formatPresent(run, run.changed);
}

export function keptRounds(result: PolishResult): PolishResult['rounds'] {
  return result.rounds.filter((round) => round.findingsAfter < round.findingsBefore);
}

export async function formatPolished(run: Run, result: PolishResult): Promise<void> {
  await formatPresent(run, new Set(keptRounds(result).flatMap((round) => round.filesChanged)));
}

export async function formatReports(run: Run): Promise<void> {
  const reports = ['report.json', 'report.md'].map((name) => join(run.reportRoot, name));
  noteFailure(run, await promiseOfOp(formatFiles(run.cwd, reports, run.ports)));
}

export async function formatRecord(run: Run): Promise<void> {
  const files = [join(run.reportRoot, 'upgrade.json')];
  if (run.harness !== undefined) files.push(join(run.reportRoot, 'harness.json'));
  await promiseOfOp(formatFiles(run.cwd, files, run.ports));
}
