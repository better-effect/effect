import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import { MEASURE_LIMIT_MS } from './measure-kit.ts';
import type { ScratchContext } from './scratch-request.ts';

export function ranIn(
  context: ScratchContext,
  cwd: string,
  command: string,
  args: readonly string[],
  heavy?: boolean,
): Op<Ran> {
  return ranOf(
    context.exec({
      command,
      args,
      cwd,
      env: prepareEnv(context.mainClone, context.nxCacheFolder),
      timeout: context.measureMs ?? MEASURE_LIMIT_MS,
      abort: context.signal,
      ...(heavy === undefined ? {} : { heavy }),
    }),
  );
}

export function statusOf(ran: Ran): string {
  return ran.kind === 'error'
    ? `not run: ${ran.text}`
    : `ran, exit code ${String(ran.output.code)}`;
}
