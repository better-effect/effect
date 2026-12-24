import {
  NO_PUSH_URL,
  SLOT_VARIABLE,
  CLEARED_TOKENS,
  deniedNamesOf,
  GH_EMPTY_FOLDER,
  SLOT_NAME_PATTERN,
} from '@better-effect/zf-model';
import { deniedOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlugin, ModelProof } from '@better-effect/zf-harness-contract';
import type { JobName } from '@better-effect/zf-model';

export type ShellKind = 'posix' | 'fish';

const POSIX_SHELLS: readonly string[] = Object.freeze(['sh', 'bash', 'zsh', 'dash', 'ksh']);
export const DEFAULT_SHELL = '/bin/sh';

export function shellKindOf(shellPath: string): ShellKind | undefined {
  const name = shellPath.split('/').pop() ?? '';
  if (name === 'fish') return 'fish';
  return POSIX_SHELLS.includes(name) ? 'posix' : undefined;
}

export const ENV_WORD = 'ok';
export const ENV_MARK = 'ad-env-ok';
export const ENV_PRINT = 'ad-env-%s-%s';
export const PUSH_GUARD = 'GIT_CONFIG_VALUE_0';

export interface SessionEnvInput {
  readonly textReply?: boolean;
  readonly home: string;
  readonly nxCache: string;
  readonly slot: string;
  readonly model: string;
  readonly harness: HarnessPlugin;
}

export interface EnvLineInput {
  readonly env: Readonly<Record<string, string>>;
  readonly unset: readonly string[];
  readonly nonce: string;
  readonly shell: ShellKind;
  readonly guard?: boolean;
}

export function sessionEnv(input: SessionEnvInput): Readonly<Record<string, string>> {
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
    NX_NO_CLOUD: 'true',
    [SLOT_VARIABLE]: input.slot,
    ...input.harness.session.startEnv(input.model, input.textReply),
  });
}

export function shellQuote(value: string, shell: ShellKind): string {
  const quoted =
    shell === 'fish'
      ? value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
      : value.replaceAll("'", "'\\''");
  return `'${quoted}'`;
}

export const LAUNCHER_SHELL = '/bin/sh';
export const LAUNCHER_SCRIPT = 'cd "$1" && shift && exec "$@"';
export const LAUNCHER_NAME = 'ad-start';

export function launchLine(command: readonly string[], root: string, shell: ShellKind): string {
  return [
    LAUNCHER_SHELL,
    '-c',
    shellQuote(LAUNCHER_SCRIPT, shell),
    LAUNCHER_NAME,
    shellQuote(root, shell),
    ...command.map((word) => shellQuote(word, shell)),
  ].join(' ');
}

export function keyVariablesOf(harnesses: readonly HarnessPlugin[]): readonly string[] {
  const names = [
    ...harnesses.flatMap((harness) => harness.auth.keyVariables),
    ...CLEARED_TOKENS,
    ...deniedNamesOf(deniedOf(harnesses.map((harness) => harness.auth.deniedVariables))),
  ];
  return [...new Set(names)];
}

function exported(env: Readonly<Record<string, string>>): readonly [string, string][] {
  return Object.entries(env).filter(
    ([name, value]) => !(CLEARED_TOKENS.includes(name) && value === ''),
  );
}

function printOf(nonce: string): string {
  return `printf '${ENV_PRINT}\\n' ${ENV_WORD} ${nonce}`;
}

function fishParts(input: EnvLineInput): readonly string[] {
  const sets = exported(input.env).map(
    ([name, value]) => `set -gx ${name} ${shellQuote(value, 'fish')}`,
  );
  const unset = input.unset.length === 0 ? [] : [`set -e ${input.unset.join(' ')} 2>/dev/null`];
  const guard = input.guard === false ? [] : [`test "$${PUSH_GUARD}" = ${NO_PUSH_URL}`];
  return [...sets, ...unset, ...guard];
}

function posixParts(input: EnvLineInput): readonly string[] {
  const sets = exported(input.env).map(([name, value]) => `${name}=${shellQuote(value, 'posix')}`);
  const unset = input.unset.length === 0 ? [] : [`unset ${input.unset.join(' ')}`];
  const guard = input.guard === false ? [] : [`test "$${PUSH_GUARD}" = ${NO_PUSH_URL}`];
  return [...(sets.length === 0 ? [] : [`export ${sets.join(' ')}`]), ...unset, ...guard];
}

export function envLine(input: EnvLineInput): string {
  const print = printOf(input.nonce);
  if (input.shell === 'fish') return `${fishParts(input).join('; ')}; and ${print}`;
  return `${posixParts(input).join(' && ')} && ${print}`;
}

const ENV_FOLDER = 'session-env';
const ENV_EXTENSIONS: Readonly<Record<ShellKind, string>> = Object.freeze({
  posix: 'sh',
  fish: 'fish',
});

export function envFileOf(input: {
  readonly home: string;
  readonly slot: string;
  readonly shell: ShellKind;
}): string | undefined {
  if (!SLOT_NAME_PATTERN.test(input.slot)) return undefined;
  return `${input.home}/${ENV_FOLDER}/${input.slot}.${ENV_EXTENSIONS[input.shell]}`;
}

export function envFileText(input: EnvLineInput): string {
  if (input.shell === 'fish') return `${fishParts(input).join('\n')}\n`;
  return `${posixParts(input).join(' &&\n')}\n`;
}

export interface SourceLineInput {
  readonly file: string;
  readonly nonce: string;
  readonly shell: ShellKind;
}

export function sourceLine(input: SourceLineInput): string {
  const file = shellQuote(input.file, input.shell);
  const print = printOf(input.nonce);
  return input.shell === 'fish' ? `source ${file}; and ${print}` : `. ${file} && ${print}`;
}

const NOT_WORD: Readonly<RegExp> = Object.freeze(/[^a-z0-9]+/u);

function dashed(text: string): string {
  return `-${text
    .toLowerCase()
    .split(NOT_WORD)
    .filter((part) => part !== '')
    .join('-')}-`;
}

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

function modelForms(model: string, prefixes: readonly string[]): readonly string[] {
  const tail = (model.includes('/') ? model.slice(model.indexOf('/') + 1) : model).toLowerCase();
  const bare = prefixes.find((prefix) => tail.startsWith(prefix));
  const stripped = bare === undefined ? tail : tail.slice(bare.length);
  return [...new Set([model.toLowerCase(), tail, stripped])];
}

function unquoted(line: string): string {
  return line.toLowerCase().replaceAll(/\\?['"]/gu, '');
}

function quotedWord(line: string, forms: readonly string[]): boolean {
  const lower = line.toLowerCase();
  return forms.some((form) => lower.includes(`'${form}'`));
}

function typedAfterFlag(line: string, forms: readonly string[]): boolean {
  if (quotedWord(line, forms)) return true;
  const flagged = forms.map((form) => escaped(form)).join('|');
  return new RegExp(`(?:^|\\s)-{1,2}[a-z][a-z0-9-]*(?:\\s+|=)\\S*(?:${flagged})`, 'u').test(
    unquoted(line),
  );
}

export function provesModel(screen: string, proof: ModelProof | undefined, model: string): boolean {
  if (proof === undefined) return false;
  const matcher = new RegExp(proof.line.source, proof.line.flags.replaceAll(/[gy]/gu, ''));
  const forms = modelForms(model, proof.prefixes);
  const wanted = forms.map((form) => dashed(form));
  return screen
    .split(/\r?\n/u)
    .some(
      (line) =>
        matcher.test(line) &&
        !typedAfterFlag(line, forms) &&
        wanted.some((form) => dashed(line).includes(form)),
    );
}

export const JOB_VARIABLE = 'AGENT_DIRECTOR_JOB';

export function jobSessionEnv(input: {
  readonly nxCache: string;
  readonly slot: string;
  readonly job: JobName;
  readonly model: string;
  readonly harness: HarnessPlugin;
}): Readonly<Record<string, string>> {
  return Object.freeze({
    NX_CACHE_DIRECTORY: input.nxCache,
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
    [SLOT_VARIABLE]: input.slot,
    [JOB_VARIABLE]: input.job,
    ...input.harness.session.startEnv(input.model),
  });
}

export function jobUnset(harnesses: readonly HarnessPlugin[]): readonly string[] {
  return [
    ...new Set([
      ...harnesses.flatMap((harness) => harness.auth.keyVariables),
      ...deniedNamesOf(deniedOf(harnesses.map((harness) => harness.auth.deniedVariables))),
    ]),
  ].toSorted();
}
