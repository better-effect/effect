import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhRead } from '@better-effect/zf-ports';

export const MAIN_CHECKS_LIMIT_MS = 30_000;

const FAILED_NAMES = '.check_runs[] | select(.conclusion == "failure") | .name';

export type MainRed = (names: readonly string[]) => Op<readonly string[]>;

export function mainRedOf(input: {
  readonly ghRead: GhRead | undefined;
  readonly repository: string;
  readonly branch: string;
}): MainRed {
  const { ghRead, repository, branch } = input;
  const path = `repos/${repository}/commits/${encodeURIComponent(branch)}/check-runs?filter=latest&per_page=100`;
  const args = ['api', path, '--paginate', '--jq', FAILED_NAMES];
  return (names) =>
    op('red-checks-main')(async (ctx) => {
      if (ghRead === undefined || names.length === 0) return [];
      const read = await ctx.use(settle(ghRead(args, { timeoutMs: MAIN_CHECKS_LIMIT_MS })));
      if (read.kind !== 'ok') return [];
      const failed = new Set(read.value.split('\n').map((line) => line.trim()));
      return names.filter((name) => failed.has(name));
    });
}
