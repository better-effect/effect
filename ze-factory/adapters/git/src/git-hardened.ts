import { REPOSITORY_LOCAL_VARIABLES } from '@better-effect/tools-io';
import type { Environment } from '@better-effect/zf-model';
import type { ConfigFinding } from '@better-effect/zf-ports';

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
  '-c',
  'push.gpgSign=false',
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

export function withHardenedWords(
  args: readonly string[],
  extra: readonly string[] = [],
): readonly string[] {
  const first = args.findIndex((word) => !PIN_WORD.test(word));
  const at = first === -1 ? args.length : first;
  return [...args.slice(0, at), ...missingWords(args), ...extra, ...args.slice(at)];
}

export interface NetworkWords {
  readonly protocol: 'https' | 'ssh' | 'file';
  readonly sshCommand?: string;
}

export const LOW_SPEED_LIMIT = 1000;
export const LOW_SPEED_SECONDS = 60;
const LOW_SPEED_WORDS: readonly string[] = Object.freeze([
  '-c',
  `http.lowSpeedLimit=${String(LOW_SPEED_LIMIT)}`,
  '-c',
  `http.lowSpeedTime=${String(LOW_SPEED_SECONDS)}`,
]);

export function networkWordsOf(
  network: NetworkWords | undefined,
  args: readonly string[],
): readonly string[] {
  if (network?.protocol !== 'https') return [];
  return args.some((word) => word.startsWith('http.lowSpeed')) ? [] : LOW_SPEED_WORDS;
}

const KEPT_NAMES: readonly string[] = Object.freeze([
  'PATH',
  'HOME',
  'XDG_CONFIG_HOME',
  'TMPDIR',
  'USER',
  'LOGNAME',
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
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
  const names = [...KEPT_NAMES, ...(network === undefined ? [] : NETWORK_NAMES)];
  const fixed: Record<string, string> = { ...FIXED_WORDS };
  if (network !== undefined) fixed['GIT_ALLOW_PROTOCOL'] = network.protocol;
  if (network?.sshCommand !== undefined) fixed['GIT_SSH_COMMAND'] = network.sshCommand;
  return { ...cleared, ...keptFrom(base, names), ...fixed };
}

export const CONFIG_LIST_ARGS: readonly string[] = Object.freeze([
  'config',
  '--list',
  '--show-scope',
  '-z',
]);
export const CONFIG_LIST_LIMIT = 10_000;

export const CONFIG_REFUSALS: readonly RegExp[] = Object.freeze([
  /^filter\..+\.(clean|smudge|process)$/iu,
  /^diff\.external$/iu,
  /^diff\..+\.(command|textconv)$/iu,
  /^merge\..+\.driver$/iu,
  /^credential\.(.+\.)?helper$/iu,
  /^url\..+\.(insteadof|pushinsteadof)$/iu,
  /^http\.(.+\.)?(proxy|proxyauthmethod|extraheader|sslverify|sslcainfo|sslcapath|sslcert|sslkey|cookiefile|curloptresolve)$/iu,
  /^include\.path$/iu,
  /^includeif\..+\.path$/iu,
  /^core\.(askpass|gitproxy|alternaterefscommand)$/iu,
  /^lfs\.standalonetransferagent$/iu,
  /^lfs\.customtransfer\..+\.path$/iu,
  /^lfs\.extension\..+\.(clean|smudge)$/iu,
]);

export const MAIN_CLONE_REFUSED = 'git-config-refused: main-clone:';
export const WORKTREE_REFUSED = 'git-config-refused: worktree';

export function refusalMessage(finding: ConfigFinding, where: string): string {
  return finding.scope === 'worktree'
    ? `${WORKTREE_REFUSED} ${finding.key} in ${where}`
    : `${MAIN_CLONE_REFUSED} ${finding.key}`;
}

const OWN_SCOPES: readonly string[] = Object.freeze(['local', 'worktree']);

export function configFindingsOf(listing: string): readonly ConfigFinding[] {
  const parts = listing.split('\0');
  const found: ConfigFinding[] = [];
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const scope = parts[at] ?? '';
    const key = (parts[at + 1] ?? '').split('\n')[0] ?? '';
    if (!OWN_SCOPES.includes(scope)) continue;
    if (!CONFIG_REFUSALS.some((pattern) => pattern.test(key))) continue;
    found.push({ scope: scope === 'worktree' ? 'worktree' : 'local', key });
  }
  return found.toSorted((left, right) => left.key.localeCompare(right.key));
}
