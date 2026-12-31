import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { GitRaw } from './git-call.ts';
import type { NetworkWords } from './git-hardened.ts';

export type GitNetwork =
  | { readonly kind: 'repository'; readonly repository: string }
  | { readonly kind: 'url'; readonly url: string };

export interface Remote {
  readonly url: string;
  readonly words: NetworkWords;
}

export interface NetworkInput {
  readonly mainClone: string;
  readonly network: GitNetwork | undefined;
  readonly env: Environment;
  readonly raw: GitRaw;
  readonly guard: (cwd: string) => Op<void, GitError>;
}

const USERINFO = Object.freeze(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/iu);
const OWN_SSH_SCOPES: readonly string[] = Object.freeze(['global', 'system']);
const DEFAULT_SSH = 'ssh';

export function pinnedSshCommand(fromEnv: string | undefined, listing: string): string {
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  const own = listing
    .split('\n')
    .map((line) => line.split('\t'))
    .filter(([scope = '', value = '']) => OWN_SSH_SCOPES.includes(scope) && value !== '');
  return own.at(-1)?.[1] ?? DEFAULT_SSH;
}

export const SSH_ALIVE_OPTIONS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['ServerAliveInterval', '15'] as const),
  Object.freeze(['ServerAliveCountMax', '4'] as const),
  Object.freeze(['ConnectTimeout', '20'] as const),
]);
const SSH_PROGRAM: Readonly<RegExp> = Object.freeze(/^(?:\S*\/)?ssh(?:\s|$)/u);

export function withAliveOptions(command: string): string {
  const trimmed = command.trim();
  if (!SSH_PROGRAM.test(trimmed)) return command;
  const missing = SSH_ALIVE_OPTIONS.filter(
    ([key]) => !new RegExp(`\\b${key}\\b`, 'iu').test(trimmed),
  ).map(([key, value]) => `-o ${key}=${value}`);
  return [trimmed, ...missing].join(' ');
}

export function withoutUserinfo(url: string): string {
  return url.replace(USERINFO, '$1');
}

export function protocolOf(url: string): NetworkWords['protocol'] {
  if (/^https:\/\//iu.test(url)) return 'https';
  if (/^ssh:\/\//iu.test(url) || /^[^/:@]+@[^/:]+:/u.test(url)) return 'ssh';
  return 'file';
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function acceptedOrigin(repository: string, url: string): boolean {
  const name = escaped(repository);
  const forms = [
    `https://github\\.com/${name}(\\.git)?`,
    `git@github\\.com:${name}(\\.git)?`,
    `ssh://git@github\\.com/${name}(\\.git)?`,
  ];
  return forms.some((form) => new RegExp(`^${form}$`, 'iu').test(url));
}

export function refusedOrigin(url: string): GitError {
  return new GitError({
    message: `remote-refused-url: ${withoutUserinfo(url)}`,
    args: ['remote'],
    stderr: '',
  });
}

export function refspecOf(refspec: string | undefined): string {
  if (refspec === undefined) return '+refs/heads/*:refs/remotes/origin/*';
  const plain = !refspec.includes(':') && !/^(pull\/|refs\/|\+)/u.test(refspec);
  return plain ? `+refs/heads/${refspec}:refs/remotes/origin/${refspec}` : refspec;
}

export function remoteTools(input: NetworkInput): { readonly remote: () => Op<Remote, GitError> } {
  const cached: { value: Remote | undefined } = { value: undefined };
  const fail = (message: string): GitError =>
    new GitError({ message, args: ['remote'], stderr: '' });
  const originOf = (repository: string): Op<string, GitError> =>
    op<{ errors: GitError }>('git-origin-url')(async (ctx) => {
      await ctx.use(input.guard(input.mainClone));
      const read = await ctx.use(
        input.raw({ args: ['config', '--get', 'remote.origin.url'], cwd: input.mainClone }),
      );
      const url = read.stdout.trim();
      if (read.code !== 0 || url === '') return ctx.fail(fail('remote-unknown: no origin url'));
      return acceptedOrigin(repository, url) ? url : ctx.fail(refusedOrigin(url));
    });
  const sshCommandOf = (): Op<string, GitError> =>
    op<{ errors: GitError }>('git-ssh-command')(async (ctx) => {
      const fromEnv = input.env['GIT_SSH_COMMAND'];
      if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
      const read = await ctx.use(
        input.raw({
          args: ['config', '--show-scope', '--get-all', 'core.sshCommand'],
          cwd: input.mainClone,
        }),
      );
      return pinnedSshCommand(undefined, read.stdout);
    });
  const remote = (): Op<Remote, GitError> =>
    op<{ errors: GitError }>('git-remote')(async (ctx) => {
      if (cached.value !== undefined) return cached.value;
      const target = input.network;
      if (target === undefined)
        return ctx.fail(fail('remote-unknown: the git port has no network'));
      const url = target.kind === 'url' ? target.url : await ctx.use(originOf(target.repository));
      const protocol = protocolOf(url);
      const sshCommand = protocol === 'ssh' ? await ctx.use(sshCommandOf()) : undefined;
      const words: NetworkWords =
        sshCommand === undefined
          ? { protocol }
          : { protocol, sshCommand: withAliveOptions(sshCommand) };
      cached.value = { url, words };
      return cached.value;
    });
  return { remote };
}
