import process from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { attempt, repositoryIo } from './airlocks/unused-disables-io.ts';
import type { UnusedDisablesSetupError } from './unused-disables-error.ts';
import {
  blankDirectives,
  findUnusedDirectives,
  parseDisableDirectives,
} from './unused-disables.ts';
import type { LintReport } from './unused-disables.ts';

export const REPORT_PREFIX = 'unused-disables:';
export const EXIT_CLEAN = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_SETUP = 2;
export const FIX_HINT = 'fix: remove the rule from the comment or delete the comment';

export interface DirectiveLinter {
  readonly lintText: (text: string, filePath: string) => Promise<readonly LintReport[]>;
  readonly close: () => Promise<void>;
}

export interface UnusedDisablesIo {
  readonly candidateFiles: () => Promise<readonly string[]>;
  readonly readText: (file: string) => Promise<string>;
  readonly startEngine: () => Promise<DirectiveLinter>;
}

interface Target {
  readonly file: string;
  readonly text: string;
}

interface Checked {
  readonly files: number;
  readonly findings: readonly string[];
}

type Outcome<T> = Result<T, UnusedDisablesSetupError>;

const hasDisable = ({ text }: Target): boolean =>
  parseDisableDirectives(text).some(({ kind }) => kind !== 'enable');

async function readTargets(io: UnusedDisablesIo): Promise<readonly Target[]> {
  const files = (await io.candidateFiles()).toSorted();
  const read = await Promise.all(
    files.map(async (file) => ({ file, text: await io.readText(file) })),
  );
  return read.filter(hasDisable);
}

async function findingsOf(linter: DirectiveLinter, target: Target): Promise<readonly string[]> {
  const reports = await linter.lintText(blankDirectives(target.text), target.file);
  return findUnusedDirectives(target.text, reports).map(
    ({ line, rule }) => `${target.file}:${String(line)}: unused rslint-disable for ${rule}`,
  );
}

async function lintTargets(
  linter: DirectiveLinter,
  targets: readonly Target[],
): Promise<readonly string[]> {
  const findings: string[] = [];
  for (const target of targets) findings.push(...(await findingsOf(linter, target)));
  return findings;
}

async function lintAndClose(
  linter: DirectiveLinter,
  targets: readonly Target[],
): Promise<Outcome<Checked>> {
  const linted = await attempt(async () => lintTargets(linter, targets));
  const closed = await attempt(async () => linter.close());
  if (linted.kind !== 'ok') return linted;
  if (closed.kind !== 'ok') return closed;
  return ok({ files: targets.length, findings: linted.value });
}

async function check(io: UnusedDisablesIo): Promise<Outcome<Checked>> {
  const targets = await attempt(async () => readTargets(io));
  if (targets.kind !== 'ok') return targets;
  if (targets.value.length === 0) return ok({ files: 0, findings: [] });
  const engine = await attempt(async () => io.startEngine());
  if (engine.kind !== 'ok') return engine;
  return lintAndClose(engine.value, targets.value);
}

function report({ files, findings }: Checked): number {
  for (const finding of findings) console.log(finding);
  if (findings.length > 0) console.log(`${REPORT_PREFIX} ${FIX_HINT}`);
  console.log(`${REPORT_PREFIX} ${String(files)} files, ${String(findings.length)} findings`);
  return findings.length === 0 ? EXIT_CLEAN : EXIT_FINDINGS;
}

function causeOf(outcome: Exclude<Outcome<Checked>, { readonly kind: 'ok' }>): string {
  if (outcome.kind === 'failure') return outcome.error.message;
  return String(outcome.kind === 'defect' ? outcome.defect : outcome.reason);
}

export async function main(
  _args: readonly string[],
  io: UnusedDisablesIo = repositoryIo(process.cwd()),
): Promise<number> {
  const outcome = await check(io);
  if (outcome.kind === 'ok') return report(outcome.value);
  console.error(`${REPORT_PREFIX} ${causeOf(outcome)}`);
  return EXIT_SETUP;
}
