import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec, GitPort } from '@better-effect/zf-ports';

const STOP_MS = 10_000;
const NODE_PROGRAM: string = Object.freeze(String.raw`(?:\S*/)?node`);
const SERVER_SCRIPT: string = Object.freeze(
  String.raw`(?:\S*/)?nx/(?:dist/)?src/daemon/server/start\.js`,
);

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

export function isBuildDaemon(command: string, worktree: string): boolean {
  if (worktree === '') return false;
  const pattern = new RegExp(
    `^${NODE_PROGRAM}(?:\\s+-\\S*)*\\s+${escaped(worktree)}/node_modules/${SERVER_SCRIPT}(?:\\s|$)`,
    'u',
  );
  return pattern.test(command);
}

export function stopBuildDaemons(git: GitPort, exec: Exec, worktree: string): Op<void> {
  return op('stop-build-daemons')(async (ctx) => {
    const seen = await ctx.use(attemptGit(git.processesIn(worktree)));
    const daemons = seen.ok
      ? seen.value.filter((entry) => isBuildDaemon(entry.command, worktree))
      : [];
    for (const daemon of daemons) {
      await ctx.use(
        ranOf(
          exec({
            command: 'kill',
            args: ['-TERM', String(daemon.pid)],
            cwd: worktree,
            timeout: STOP_MS,
          }),
        ),
      );
    }
  });
}
