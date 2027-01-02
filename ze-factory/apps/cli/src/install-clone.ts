import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Exec } from '@better-effect/zf-ports';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';

export const INSTALL_LIMIT_MS = 20 * 60_000;
export const RESUME_INSTALL_MS = 10 * 60_000;
function failureOf(ran: Ran): string | undefined {
  if (ran.kind === 'error') return ran.text;
  return ran.output.code === 0 ? undefined : `exit ${String(ran.output.code)}`;
}

export function installClone(
  exec: Exec,
  mainClone: string,
  limitMs: number = INSTALL_LIMIT_MS,
): Op<string | undefined> {
  return op('main-install-clone')(async (ctx) => {
    const args = ['install', '--frozen-lockfile', '--prefer-offline'];
    const call = exec({ command: 'pnpm', args, cwd: mainClone, timeout: limitMs });
    return failureOf(await ctx.use(ranOf(call)));
  });
}
