import type { PolishResult } from '../polish.ts';
import type { Run } from './run.ts';
import { notImplemented } from '@better-effect/kernel';

const formatPresent: (run: Run, files: Iterable<string>) => Promise<void> = notImplemented;

export async function formatChanged(run: Run): Promise<void> {
  await formatPresent(run, run.changed);
}

export function keptRounds(result: PolishResult): PolishResult['rounds'] {
  return result.rounds.filter((round) => round.findingsAfter < round.findingsBefore);
}

export async function formatPolished(run: Run, result: PolishResult): Promise<void> {
  await formatPresent(run, new Set(keptRounds(result).flatMap((round) => round.filesChanged)));
}

export const formatReports: (run: Run) => Promise<void> = notImplemented;

export const formatRecord: (run: Run) => Promise<void> = notImplemented;
