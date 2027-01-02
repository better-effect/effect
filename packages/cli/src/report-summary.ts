import { unreachable } from '@better-effect/core';
import { CONFIDENCES, OUTCOMES, TARGETS, compare } from './report-model.ts';
import type { FileRecord, MigrationReport, SiteRecord } from './report-model.ts';

function countBy<K extends string>(keys: readonly K[], values: readonly K[]): Record<K, number> {
  const counts: Partial<Record<K, number>> = {};
  for (const key of keys) counts[key] = 0;
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  const isComplete = (candidate: Partial<Record<K, number>>): candidate is Record<K, number> =>
    keys.every((key) => candidate[key] !== undefined);
  return isComplete(counts) ? counts : unreachable('countBy lost a key');
}

function tally(values: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].toSorted(([a], [b]) => compare(a, b)));
}

export function summaryOf(
  files: readonly FileRecord[],
  sites: readonly SiteRecord[],
  repairRounds: number,
): MigrationReport['summary'] {
  return {
    files: files.length,
    filesChanged: files.filter((file) => file.changed).length,
    sites: sites.length,
    byOutcome: countBy(
      OUTCOMES,
      sites.map((site) => site.outcome),
    ),
    byConfidence: countBy(
      CONFIDENCES,
      sites.map((site) => site.confidence),
    ),
    byTarget: countBy(
      TARGETS,
      sites.map((site) => site.to.kind),
    ),
    byGroup: tally(sites.map((site) => site.group)),
    semantics: tally(sites.flatMap((site) => site.semantics)),
    repairRounds,
  };
}
