import { REPOSITORY_LOCAL_VARIABLES } from '@better-effect/tools-io';
import type { Environment } from '@better-effect/zf-model';

export const HARDENED_WORDS: readonly string[] = Object.freeze([
  '--no-replace-objects',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'gc.auto=0',
  '-c',
  'maintenance.auto=false',
  '-c',
  'submodule.recurse=false',
  '-c',
  'log.showSignature=false',
  '-c',
  'merge.verifySignatures=false',
]);

export const DIFF_SAFE_WORDS: readonly string[] = Object.freeze(['--no-ext-diff', '--no-textconv']);

const PIN_WORD = Object.freeze(/^--(git-dir|work-tree)=/u);

function missingWords(args: readonly string[]): readonly string[] {
  const missing: string[] = [];
  for (const word of HARDENED_WORDS) {
    if (word === '-c') continue;
    if (!args.includes(word)) missing.push(...(word.startsWith('--') ? [word] : ['-c', word]));
  }
  return missing;
}

export function withHardenedWords(args: readonly string[]): readonly string[] {
  const first = args.findIndex((word) => !PIN_WORD.test(word));
  const at = first === -1 ? args.length : first;
  return [...args.slice(0, at), ...missingWords(args), ...args.slice(at)];
}

export interface NetworkWords {
  readonly protocol: 'https' | 'ssh' | 'file';
  readonly sshCommand?: string;
}

const KEPT_NAMES: readonly string[] = Object.freeze([
  'PATH',
  'HOME',
  'XDG_CONFIG_HOME',
  'TMPDIR',
  'USER',
  'LOGNAME',
]);
const NETWORK_NAMES: readonly string[] = Object.freeze([
  'SSH_AUTH_SOCK',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'all_proxy',
  'no_proxy',
]);
const TOKEN_NAMES: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);
const FIXED_WORDS: Readonly<Record<string, string>> = Object.freeze({
  LC_ALL: 'C',
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_NO_LAZY_FETCH: '1',
});

function keptFrom(base: Environment, names: readonly string[]): Environment {
  const kept: Record<string, string> = {};
  for (const name of names) {
    const value = base[name];
    if (value !== undefined && value !== '') kept[name] = value;
  }
  return kept;
}

export function hardenedEnvironment(base: Environment, network?: NetworkWords): Environment {
  const cleared = Object.fromEntries(
    [...REPOSITORY_LOCAL_VARIABLES, ...Object.keys(base)].map((name) => [name, undefined]),
  );
  const names = [
    ...KEPT_NAMES,
    ...(network === undefined ? [] : NETWORK_NAMES),
    ...(network?.protocol === 'https' ? TOKEN_NAMES : []),
  ];
  const fixed: Record<string, string> = { ...FIXED_WORDS };
  if (network !== undefined) fixed['GIT_ALLOW_PROTOCOL'] = network.protocol;
  if (network?.sshCommand !== undefined) fixed['GIT_SSH_COMMAND'] = network.sshCommand;
  return { ...cleared, ...keptFrom(base, names), ...fixed };
}
