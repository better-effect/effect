import { basename, dirname, join } from 'node:path';
import { op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { runFileCall } from './airlocks/bench-io.ts';
import type { BenchError } from './errors.ts';
import { EXIT_NOISY, EXIT_OVER, EXIT_PASS } from './model.ts';
import type { PairResult, ReportFiles } from './model.ts';

interface WriteSuccess {
  readonly published: true;
  readonly leftover?: { readonly path: string; readonly error: string };
}

interface WriteFailure {
  readonly published: false;
  readonly message: string;
}

type WriteOutcome = WriteSuccess | WriteFailure;

export const formatReport = (results: readonly PairResult[]): string =>
  results
    .map(
      ({ pair, ours, baseline, ratio, limit, verdict, runs }) =>
        `${pair}: ours ${ours.median.toFixed(3)} ms, baseline ${baseline.median.toFixed(3)} ms, ratio ${ratio.toFixed(2)} (limit ${limit.toFixed(2)}), spread ${(ours.spread * 100).toFixed(1)} % / ${(baseline.spread * 100).toFixed(1)} %, runs ${String(runs)}: ${verdict}`,
    )
    .join('\n');

export function exitCode(results: readonly PairResult[]): number {
  if (results.some((result) => result.verdict === 'over')) return EXIT_OVER;
  if (results.some((result) => result.verdict === 'noisy')) return EXIT_NOISY;
  return EXIT_PASS;
}

export const reportText = (results: readonly PairResult[]): string =>
  JSON.stringify({ version: 1, node: process.version, results }, null, 2);

export async function writeReport(
  path: string,
  results: readonly PairResult[],
  files: ReportFiles,
): Promise<Result<WriteOutcome, BenchError>> {
  return await run(
    op('write benchmark report')(async () => {
      const prefix = join(dirname(path), `.${basename(path)}-`);
      const made = await runFileCall(async () => await files.mkdtemp(prefix));
      if (made.kind !== 'ok') {
        return {
          published: false,
          message: `could not write ${path}: ${messageOf(made)}; this run did not publish its report`,
        };
      }
      const temporary = join(made.value, 'report.json');
      const written = await runFileCall(async () => {
        await files.writeFile(temporary, reportText(results));
      });
      let published = false;
      let failureMessage: string | undefined;
      if (written.kind !== 'ok') {
        failureMessage = messageOf(written);
      } else {
        const renamed = await runFileCall(async () => {
          await files.rename(temporary, path);
        });
        if (renamed.kind === 'ok') published = true;
        else failureMessage = messageOf(renamed);
      }
      const removed = await runFileCall(async () => {
        await files.rm(made.value, { recursive: true, force: true });
      });
      if (published) {
        return removed.kind === 'ok'
          ? { published: true }
          : { published: true, leftover: { path: made.value, error: messageOf(removed) } };
      }
      const baseMessage = `could not write ${path}: ${failureMessage ?? 'unknown error'}; this run did not publish its report`;
      return removed.kind === 'ok'
        ? { published: false, message: baseMessage }
        : {
            published: false,
            message: `${baseMessage}; also remove ${made.value} by hand (${messageOf(removed)})`,
          };
    }),
  );
}

function messageOf(result: Result<unknown, BenchError>): string {
  if (result.kind === 'failure') return result.error.message;
  if (result.kind === 'defect') return errorMessage(result.defect);
  if (result.kind === 'aborted') return errorMessage(result.reason);
  return 'no error';
}
