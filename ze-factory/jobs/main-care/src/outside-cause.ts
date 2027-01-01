import { checkStateOf } from '@better-effect/zf-model';
import type { PullCheck } from '@better-effect/zf-model';
import type { FailedKey } from './failed-run.ts';

export interface PullFacts {
  readonly files: readonly string[] | undefined;
  readonly checks: readonly Pick<PullCheck, 'status'>[];
}

function samePath(named: string, changed: string): boolean {
  return named === changed || named.endsWith(`/${changed}`) || changed.endsWith(`/${named}`);
}

export function isOutsidePull(
  keys: readonly Pick<FailedKey, 'paths'>[],
  { files, checks }: PullFacts,
): boolean {
  if (keys.length === 0 || files === undefined || files.length === 0) return false;
  if (checks.some((check) => ['failure', 'pending'].includes(checkStateOf(check)))) return false;
  return keys.every(
    ({ paths }) =>
      paths.length > 0 && !paths.some((named) => files.some((file) => samePath(named, file))),
  );
}

export const SHA: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);
