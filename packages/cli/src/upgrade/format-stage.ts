import { join } from 'node:path';
import type { PolishResult } from '../polish.ts';
import { formatFiles } from '../tidy.ts';
import type { FormatOutcome } from '../tidy.ts';
import type { Run } from './run.ts';

/** Notes a failed formatter run; the files keep the text the stages wrote and the exit code does not change. */
function noteFailure(run: Run, outcome: FormatOutcome): void {
  if (outcome.formatError === undefined) return;
  const note = `format: ${outcome.formatter} failed, files kept as written: ${outcome.formatError}`;
  if (!run.notes.includes(note)) run.notes.push(note);
}

/** Formats the given project-relative files that still exist, in one run; a failure is noted. */
async function formatPresent(run: Run, files: Iterable<string>): Promise<void> {
  const present: string[] = [];
  for (const file of files) {
    if (await run.ports.fs.exists(join(run.cwd, file))) present.push(file);
  }
  noteFailure(run, await formatFiles(run.cwd, present, run.ports));
}

/**
 * Formats every file the stages changed so far (codemod, compose, generate, deps, repair) with the project's own
 * formatter, in one run (T-1392). It runs after repair, the last stage that writes sources, so the check, the
 * report hashes and the files the user commits all see the formatted text. Files that no longer exist are skipped.
 * `failRun` calls it too, so a run that stops on a thrown stage leaves the files it wrote formatted (T-1396).
 */
export function formatChanged(run: Run): Promise<void> {
  return formatPresent(run, run.changed);
}

/** The loop discards its last round when it stops for no progress or a fence violation; every other round was committed. */
function keptRounds(result: PolishResult): PolishResult['rounds'] {
  const discarded =
    result.stoppedBecause === 'no-progress' || result.stoppedBecause === 'fence-violated';
  return discarded ? result.rounds.slice(0, -1) : result.rounds;
}

/**
 * Formats the files the kept polish rounds changed, in one run after the loop (T-1396), so the check that follows the
 * loop and the reports see the formatted text. A discarded round's files are back to the committed text and are
 * not passed.
 */
export function formatPolished(run: Run, result: PolishResult): Promise<void> {
  return formatPresent(run, new Set(keptRounds(result).flatMap((round) => round.filesChanged)));
}

/** Formats report.json and report.md; a failure is noted, so upgrade.json (written next) records it. */
export async function formatReports(run: Run): Promise<void> {
  const reports = ['report.json', 'report.md'].map((name) => join(run.reportRoot, name));
  noteFailure(run, await formatFiles(run.cwd, reports, run.ports));
}

/**
 * Formats upgrade.json, the last file the upgrade writes. The record is already written, so a failure here is not
 * noted; an earlier formatter run of the same upgrade (changed files, reports) notes it when the formatter is broken.
 */
export async function formatRecord(run: Run): Promise<void> {
  await formatFiles(run.cwd, [join(run.reportRoot, 'upgrade.json')], run.ports);
}
