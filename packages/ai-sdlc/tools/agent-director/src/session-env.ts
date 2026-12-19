import { HARNESS_KINDS, NO_PUSH_URL, SLOT_VARIABLE } from './constants.ts';
import type { HarnessKind } from './model.ts';
import type { HarnessPort } from './ports.ts';

export type ShellKind = 'posix' | 'fish';

export const ENV_WORD = 'ok';
export const ENV_MARK = 'ad-env-ok';
export const ENV_PRINT = 'ad-env-%s-%s';
export const GH_EMPTY_FOLDER = 'gh-empty';
export const PUSH_GUARD = 'GIT_CONFIG_VALUE_0';
export const CLEARED_TOKENS: readonly string[] = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN']);

export interface PaneEnvInput {
  readonly home: string;
  readonly nxCache: string;
  readonly slot: string;
  readonly model: string;
  readonly harness: HarnessPort;
}

export interface EnvLineInput {
  readonly env: Readonly<Record<string, string>>;
  readonly unset: readonly string[];
  readonly nonce: string;
  readonly shell: ShellKind;
  readonly guard?: boolean;
}

export function paneEnv(input: PaneEnvInput): Readonly<Record<string, string>> {
  return Object.freeze({
    GH_CONFIG_DIR: `${input.home}/${GH_EMPTY_FOLDER}`,
    GH_TOKEN: '',
    GITHUB_TOKEN: '',
    GH_PROMPT_DISABLED: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'remote.origin.pushurl',
    GIT_CONFIG_VALUE_0: NO_PUSH_URL,
    NX_CACHE_DIRECTORY: input.nxCache,
    NX_DAEMON: 'false',
    [SLOT_VARIABLE]: input.slot,
    ...input.harness.startEnv(input.model),
  });
}

export function shellQuote(value: string, shell: ShellKind): string {
  const escaped =
    shell === 'fish'
      ? value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
      : value.replaceAll("'", "'\\''");
  return `'${escaped}'`;
}

export function keyVariablesOf(harnessOf: (kind: HarnessKind) => HarnessPort): readonly string[] {
  const names = [
    ...HARNESS_KINDS.flatMap((kind) => harnessOf(kind).keyVariables),
    ...CLEARED_TOKENS,
  ];
  return [...new Set(names)];
}

function exported(env: Readonly<Record<string, string>>): readonly [string, string][] {
  return Object.entries(env).filter(
    ([name, value]) => !(CLEARED_TOKENS.includes(name) && value === ''),
  );
}

export function envLine(input: EnvLineInput): string {
  const { shell } = input;
  const print = `printf '${ENV_PRINT}\\n' ${ENV_WORD} ${input.nonce}`;
  const pairs = exported(input.env);
  if (shell === 'fish') {
    const sets = pairs.map(([name, value]) => `set -gx ${name} ${shellQuote(value, shell)}`);
    const unset = input.unset.length === 0 ? [] : [`set -e ${input.unset.join(' ')} 2>/dev/null`];
    const guard = input.guard === false ? [] : [`test "$${PUSH_GUARD}" = ${NO_PUSH_URL}`];
    return `${[...sets, ...unset, ...guard].join('; ')}; and ${print}`;
  }
  const sets = pairs.map(([name, value]) => `${name}=${shellQuote(value, shell)}`).join(' ');
  const unset = input.unset.length === 0 ? '' : ` && unset ${input.unset.join(' ')}`;
  return `export ${sets}${unset} && ${print}`;
}

export function provesModel(
  screen: string,
  proof: Readonly<RegExp> | undefined,
  model: string,
): boolean {
  if (proof === undefined) return false;
  const matcher = new RegExp(proof.source, proof.flags.replaceAll(/[gy]/gu, ''));
  const wanted = [model, model.includes('/') ? model.slice(model.indexOf('/') + 1) : model].map(
    (id) => id.toLowerCase(),
  );
  return screen
    .split(/\r?\n/u)
    .some((line) => matcher.test(line) && wanted.some((id) => line.toLowerCase().includes(id)));
}
