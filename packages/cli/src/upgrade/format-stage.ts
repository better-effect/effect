import { join } from 'node:path';
import { formatFiles } from '../tidy.ts';
import type { FormatOutcome } from '../tidy.ts';
import type { Run } from './run.ts';

/** Notes a failed formatter run; the files keep the text the stages wrote and the exit code does not change. */
function noteFailure(run: Run, outcome: FormatOutcome): void {
  if (outcome.formatError === undefined) return;
  const note = `format: ${outcome.formatter} failed, files kept as written: ${outcome.formatError}`;
  if (!run.notes.includes(note)) run.notes.push(note);
}

/**
 * Formats every file the stages changed so far (codemod, compose, generate, deps, repair) with the project's own
 * formatter, in one run (T-1392). It runs after repair, the last stage that writes sources, so the check, the
 * report hashes and the files the user commits all see the formatted text. Files that no longer exist are skipped.
 */
export async function formatChanged(run: Run): Promise<void> {
  const present: string[] = [];
  for (const file of run.changed) {
    if (await run.ports.fs.exists(join(run.cwd, file))) present.push(file);
  }
  noteFailure(run, await formatFiles(run.cwd, present, run.ports));
}

/** Formats report.json and report.md; a failure is noted, so upgrade.json (written next) records it. */
export async function formatReports(run: Run): Promise<void> {
  const reports = ['report.json', 'report.md'].map((name) => join(run.reportRoot, name));
  noteFailure(run, await formatFiles(run.cwd, reports, run.ports));
}

/** Formats upgrade.json, the last file the upgrade writes; a failure here was already noted by `formatReports`. */
export async function formatRecord(run: Run): Promise<void> {
  await formatFiles(run.cwd, [join(run.reportRoot, 'upgrade.json')], run.ports);
}
