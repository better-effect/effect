import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { GIT_IGNORE_FILE } from '../init/git-ignore.ts';
import type { PolishResult } from '../polish.ts';
import { formatFiles } from '../tidy.ts';
import type { FormatOutcome } from '../tidy.ts';
import type { Run } from './run.ts';

function noteFailure(run: Run, outcome: FormatOutcome): void {
  if (outcome.formatError === undefined) return;
  const note = `format: ${outcome.formatter} failed, files kept as written: ${outcome.formatError}`;
  if (!run.notes.includes(note)) run.notes.push(note);
}

function skipsFormat(run: Run): boolean {
  return run.options.plan !== undefined;
}

const formatPresent = (run: Run, files: Iterable<string>): Op<void> =>
  op('formatPresent')(async (ctx): Promise<void> => {
    if (skipsFormat(run)) return;
    const present: string[] = [];
    for (const file of files) {
      if (await run.ports.fs.exists(join(run.cwd, file))) present.push(file);
    }
    noteFailure(run, await ctx.use(formatFiles(run.cwd, present, run.ports)));
  });

export const formatChanged = (run: Run): Op<void> =>
  op('formatChanged')(async (ctx): Promise<void> => {
    const formattable = [...run.changed].filter((file) => file !== GIT_IGNORE_FILE);
    await ctx.use(formatPresent(run, formattable));
  });

export function keptRounds(result: PolishResult): PolishResult['rounds'] {
  return result.rounds.filter((round) => round.findingsAfter < round.findingsBefore);
}

export const formatPolished = (run: Run, result: PolishResult): Op<void> =>
  op('formatPolished')(async (ctx): Promise<void> => {
    await ctx.use(
      formatPresent(run, new Set(keptRounds(result).flatMap((round) => round.filesChanged))),
    );
  });

export const formatReports = (run: Run): Op<void> =>
  op('formatReports')(async (ctx): Promise<void> => {
    if (skipsFormat(run)) return;
    const reports = ['report.json', 'report.md'].map((name) => join(run.reportRoot, name));
    noteFailure(run, await ctx.use(formatFiles(run.cwd, reports, run.ports)));
  });

export const formatRecord = (run: Run): Op<void> =>
  op('formatRecord')(async (ctx): Promise<void> => {
    if (skipsFormat(run)) return;
    const files = [join(run.reportRoot, 'upgrade.json')];
    if (run.harness !== undefined) files.push(join(run.reportRoot, 'harness.json'));
    await ctx.use(formatFiles(run.cwd, files, run.ports));
  });
