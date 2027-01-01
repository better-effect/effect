import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  causeOf,
  cryptoIds,
  NamedError,
  op,
  panic,
  provide,
  run,
  settle,
} from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

interface InstallCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export async function frozenInstall(cwd: string, ports: Ports): Promise<InstallCommand> {
  const has = async (name: string): Promise<boolean> => ports.fs.exists(join(cwd, name));
  if (await has('package-lock.json')) return { command: 'npm', args: ['ci'] };
  if (await has('yarn.lock')) {
    const berry = await has('.yarnrc.yml');
    return { command: 'yarn', args: ['install', berry ? '--immutable' : '--frozen-lockfile'] };
  }
  if ((await has('bun.lock')) || (await has('bun.lockb'))) {
    return { command: 'bun', args: ['install', '--frozen-lockfile'] };
  }
  return { command: 'pnpm', args: ['install', '--frozen-lockfile'] };
}

export class WorktreeError extends NamedError('WorktreeError')<{
  readonly message: string;
  readonly step: string;
  readonly code: number;
}> {}

function failure(step: string, code: number, output: string): WorktreeError {
  return new WorktreeError({ message: `${step} failed: ${output.trim()}`, step, code });
}

export interface BeforeWorktree extends Worktree {
  readonly root: string;
}

async function projectPrefix(cwd: string, ports: Ports): Promise<string> {
  const result = await ports.exec.run('git', ['rev-parse', '--show-prefix'], cwd);
  if (result.code !== 0) {
    return panic(
      failure('git rev-parse --show-prefix', result.code, `${result.stderr}${result.stdout}`),
    );
  }
  return result.stdout.trim().replace(/\/+$/, '');
}

const realTmpdir = (ports: Ports) =>
  op('realTmpdir')(async (ctx): Promise<string> => {
    const resolved = await ctx.use(
      settle(op('realPathOfTmpdir')(async () => ports.fs.realpath?.(tmpdir()))),
    );
    if (resolved.kind === 'aborted') return panic(resolved.reason);
    return (resolved.kind === 'ok' ? resolved.value : undefined) ?? tmpdir();
  });

const beforeRoot = (ports: Ports) =>
  op<{ deps: { ids: IdSource } }>('beforeRoot')(async (ctx): Promise<string> =>
    join(await ctx.use(realTmpdir(ports)), `be-before-${ctx.deps.ids.randomUUID()}`),
  );

const checkoutBefore = (cwd: string, { path, root }: BeforeWorktree, ports: Ports): Op<void> =>
  op('checkoutBefore')(async (ctx): Promise<void> => {
    const add = await ports.exec.run('git', ['worktree', 'add', '--detach', root, 'HEAD'], cwd, {
      signal: ctx.signal,
    });
    if (add.code !== 0) {
      panic(failure('git worktree add', add.code, `${add.stderr}${add.stdout}`));
    }
    const install = await frozenInstall(cwd, ports);
    const result = await ports.exec.run(install.command, install.args, path, {
      signal: ctx.signal,
    });
    if (result.code !== 0) {
      panic(
        failure(
          `${install.command} ${install.args.join(' ')}`,
          result.code,
          `${result.stderr}${result.stdout}`,
        ),
      );
    }
  });

export const addBeforeWorktree = (
  cwd: string,
  ports: Ports,
  cleanup: Ports = ports,
): Op<BeforeWorktree> =>
  op('addBeforeWorktree')(async (ctx): Promise<BeforeWorktree> => {
    const prefix = await projectPrefix(cwd, ports);
    const root = await ctx.use(provide(beforeRoot(ports), { ids: cryptoIds }));
    const path = prefix === '' ? root : join(root, prefix);
    const gitSha = await ports.git.headSha(cwd, { signal: ctx.signal });
    const before: BeforeWorktree = { path, gitSha, root };
    const added = await ctx.use(settle(checkoutBefore(cwd, before, ports)));
    if (added.kind === 'ok') return before;
    await removeDetached(cwd, root, cleanup);
    return panic(causeOf(added));
  });

export const removeWorktree = (cwd: string, path: string, ports: Ports): Op<void> =>
  op('removeWorktree')(async (ctx): Promise<void> => {
    const removed = await ctx.use(
      settle(
        op('gitWorktreeRemove')(async (inner) =>
          ports.exec.run('git', ['worktree', 'remove', '--force', path], cwd, {
            signal: inner.signal,
          }),
        ),
      ),
    );
    if (removed.kind === 'aborted') return panic(removed.reason);
  });

export async function removeDetached(cwd: string, path: string, ports: Ports): Promise<void> {
  const removed = await run(removeWorktree(cwd, path, ports));
  if (removed.kind !== 'ok') panic(causeOf(removed));
}
