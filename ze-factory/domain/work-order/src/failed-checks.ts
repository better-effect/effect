import type { PullCheck, PullSnapshot } from '@better-effect/zf-model';
import { FAILED_EXCLUDED, VERDICT_CHECK } from './route.ts';
import { checkStateOf } from './snapshot.ts';

export const AGGREGATE_CHECK = 'CI';
const REVIEW_CHECKS: readonly string[] = Object.freeze(['Verdict', VERDICT_CHECK]);

const AFTER_REVIEW =
  '`Verdict` fails until the code review approves this head, and `CI` fails with it. No other job failed. This is no finding of the code. The log of `CI` names only the job `Verdict`: do not ask for it';
const UNNAMED =
  '`CI` fails when one job of its run failed or was cancelled, and no failed job is listed. Read its log in the inputs';

function failedOf(checks: readonly PullCheck[]): readonly PullCheck[] {
  return checks.filter((check) => checkStateOf(check) === 'failure');
}

export function reportedFailures(checks: readonly PullCheck[]): readonly PullCheck[] {
  const failed = failedOf(checks);
  const named = failed.filter((check) => !FAILED_EXCLUDED.includes(check.name));
  if (named.length > 0) return named;
  return failed.some((check) => check.name === AGGREGATE_CHECK) ? failed : [];
}

export function failedChecksOf(pull: PullSnapshot | undefined): readonly string[] {
  return reportedFailures(pull?.checks ?? []).map((check) => check.name);
}

export function loggedFailures(checks: readonly PullCheck[]): readonly PullCheck[] {
  const reported = reportedFailures(checks);
  return reported.some((check) => REVIEW_CHECKS.includes(check.name)) ? [] : reported;
}

export function failedChecksText(names: readonly string[]): string {
  if (names.length === 0) return 'none';
  const list = names.join(', ');
  if (!names.includes(AGGREGATE_CHECK)) return list;
  return `${list} (${names.some((name) => REVIEW_CHECKS.includes(name)) ? AFTER_REVIEW : UNNAMED})`;
}
