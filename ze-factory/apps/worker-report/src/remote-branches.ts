import { acceptedOrigin, pinnedSshCommand, protocolOf } from '@better-effect/zf-git';
import { gitRunOf } from './airlocks/git-run.ts';
import type { GitRunOf } from './airlocks/git-run.ts';
import { configVerdictOf } from './config-check.ts';
import type { GitRun } from './model.ts';
import { BRANCH_PREFIX } from './worktree-list.ts';

export interface RemoteInput {
  readonly repository: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly runOf?: GitRunOf;
}

export async function remoteBranchesOf(
  clone: string,
  run: GitRun,
  input: RemoteInput,
): Promise<ReadonlySet<string> | undefined> {
  const verdict = await configVerdictOf(clone, run);
  if (verdict.kind !== 'clear') return undefined;
  const read = await run(clone, ['config', '--get', 'remote.origin.url']);
  const url = read.stdout.trim();
  if (read.failed || !acceptedOrigin(input.repository, url)) return undefined;
  const protocol = protocolOf(url);
  const listing =
    protocol === 'ssh'
      ? await run(clone, ['config', '--show-scope', '--get-all', 'core.sshCommand'])
      : undefined;
  const sshCommand =
    listing === undefined
      ? undefined
      : pinnedSshCommand(input.env['GIT_SSH_COMMAND'], listing.stdout);
  const network = (input.runOf ?? gitRunOf)(
    input.env,
    undefined,
    sshCommand === undefined ? { protocol } : { protocol, sshCommand },
  );
  const answer = await network(clone, ['ls-remote', '--heads', url]);
  if (answer.failed) return undefined;
  return new Set(
    answer.stdout.split('\n').flatMap((line) => {
      const ref = line.split('\t')[1];
      return ref?.startsWith(BRANCH_PREFIX) === true ? [ref.slice(BRANCH_PREFIX.length)] : [];
    }),
  );
}
