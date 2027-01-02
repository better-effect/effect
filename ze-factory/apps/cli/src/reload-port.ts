import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { ReloadPort } from '@better-effect/zf-director';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import { DEFAULT_JOBS } from '@better-effect/zf-model';
import type { Answer, CheckFailed, Flags } from '@better-effect/zf-model';
import { answerFailure } from './ask-kit.ts';
import type { MachineReport } from './checks.ts';
import { answerProblem, decodeAnswer } from './choose.ts';
import { decodeConfig } from './cli-config.ts';
import type { PriceSource } from './cli-types.ts';
import { jobsToStart, knownJobLines } from './jobs-to-start.ts';
import { priceCheck } from './price-check.ts';

export const RELOAD_FIX = 'correct answer.json, or run pnpm contribute --setup at the next start';

export interface ReloadInput {
  readonly flags: Pick<Flags, 'config' | 'allowUnpriced' | 'jobs'>;
  readonly cwd: string;
  readonly mainClone: string;
  readonly login: string;
  readonly report: Pick<MachineReport, 'usable' | 'leftOut'>;
  readonly prices: PriceSource;
  readonly harnesses: readonly HarnessPlugin[];
}

function answerOf(input: ReloadInput, text: string): OpResult<Answer, CheckFailed> {
  const decoded = decodeAnswer(text);
  if (decoded.kind !== 'ok') return decoded;
  const answer = decoded.value;
  const { usable, leftOut = [] } = input.report;
  const lines = answer.lines.filter((line) => !leftOut.includes(line.harness));
  const problem =
    lines.length === 0 && answer.lines.length > 0
      ? undefined
      : answerProblem({ ...answer, lines }, input.login, usable);
  if (problem !== undefined) return err(answerFailure(problem, RELOAD_FIX));
  const { refusal } = priceCheck({
    lines: [...answer.lines, ...knownJobLines(answer)],
    prices: input.prices.read(),
    file: input.prices.file,
    allowUnpriced: input.flags.allowUnpriced,
    plugins: input.harnesses,
  });
  return refusal === undefined ? ok(answer) : err(refusal);
}

export function reloadPortOf(input: ReloadInput): ReloadPort {
  const file = path.resolve(input.cwd, input.flags.config ?? '');
  return {
    configPath: path.relative(input.mainClone, file),
    configOf: decodeConfig,
    answerOf: (text) => answerOf(input, text),
    jobsOf: (answer, config) =>
      jobsToStart({
        flagged: input.flags.jobs,
        fromAnswer: (config.jobs ?? DEFAULT_JOBS).fromAnswer,
        answer,
        usable: input.report.usable,
        leftOut: input.report.leftOut ?? [],
      }),
  };
}
