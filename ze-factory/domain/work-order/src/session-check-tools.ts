import { settleSync } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { SessionCheckAsk } from '@better-effect/zf-model';
import { CHANGED_LINT_CHECK } from '@better-effect/zf-model';

export const SESSION_CHECK_LIMIT_MS = 300_000;
export const OXLINT_LIMIT_MS = 60_000;
export const OXLINT_CONFIG = '.oxlintrc.json';
export const REBASED_OXLINT_CONFIG = '.nx/session-check/oxlintrc.json';
export const CHANGED_LINT_PROJECT = 'tools';
const GUEST_FLAG = '--guest-git-dir';
const TSC = 'node_modules/typescript-7/bin/tsc';
const ANY_FOLDER = '**/';
const HERE = './';

export interface CheckStep {
  readonly args: readonly string[];
  readonly limitMs: number;
  readonly oxlint: boolean;
}

function fieldOf(value: unknown, name: string): unknown {
  return isRecord(value) ? value[name] : undefined;
}

function parsed(text: string | undefined): unknown {
  const read = settleSync((): unknown => JSON.parse(text ?? ''));
  return read.kind === 'ok' ? read.value : undefined;
}

export function targetLinesOf(
  graph: string | undefined,
  project: string,
  target: string,
): readonly string[] | undefined {
  const nodes = fieldOf(parsed(graph), 'nodes');
  if (!isRecord(nodes) || !Object.hasOwn(nodes, project)) return undefined;
  const targets = fieldOf(fieldOf(nodes[project], 'data'), 'targets');
  const options = fieldOf(fieldOf(targets, target), 'options');
  const lines = fieldOf(options, 'commands') ?? [fieldOf(options, 'command')];
  return isArray(lines) ? lines.filter(isString) : [];
}

function wordsOf(line: string): readonly string[] {
  return line.split(' ').filter((word) => word !== '');
}

function stepOf(mainClone: string, line: string): CheckStep | undefined {
  const [program, ...rest] = wordsOf(line);
  if (program === 'oxlint') {
    return {
      args: [
        `${mainClone}/node_modules/oxlint/bin/oxlint`,
        '--disable-nested-config',
        '--config',
        `${mainClone}/${REBASED_OXLINT_CONFIG}`,
        ...rest,
      ],
      limitMs: OXLINT_LIMIT_MS,
      oxlint: true,
    };
  }
  if (program === 'eslint') {
    return {
      args: [
        `${mainClone}/node_modules/eslint/bin/eslint.js`,
        '--config',
        `${mainClone}/eslint.config.ts`,
        ...rest,
      ],
      limitMs: SESSION_CHECK_LIMIT_MS - OXLINT_LIMIT_MS,
      oxlint: false,
    };
  }
  const [script, ...words] = rest;
  return program === 'node' && script === TSC
    ? { args: [`${mainClone}/${TSC}`, ...words], limitMs: SESSION_CHECK_LIMIT_MS, oxlint: false }
    : undefined;
}

export function stepsOfLines(
  mainClone: string,
  lines: readonly string[],
): readonly CheckStep[] | undefined {
  const steps = lines.flatMap((line) => stepOf(mainClone, line) ?? []);
  return steps.length > 0 && steps.length === lines.length ? steps : undefined;
}

export function changedLintSteps(
  mainClone: string,
  gitDir: string,
  lines: readonly string[],
): readonly CheckStep[] | undefined {
  const [line = '', ...more] = lines;
  const [program, ...rest] = wordsOf(line);
  const at = rest.findIndex((word) => !word.startsWith('-'));
  const script = rest[at];
  if (program !== 'node' || script === undefined || more.length > 0) return undefined;
  return [
    {
      args: [
        ...rest.slice(0, at),
        `${mainClone}/${script}`,
        GUEST_FLAG,
        gitDir,
        ...rest.slice(at + 1),
      ],
      limitMs: SESSION_CHECK_LIMIT_MS,
      oxlint: false,
    },
  ];
}

export function isChangedLint(ask: SessionCheckAsk): boolean {
  return ask.target === CHANGED_LINT_CHECK || ask.project === undefined;
}

function globsOf(value: unknown): unknown {
  return isArray(value)
    ? value.map((glob) =>
        isString(glob) && !glob.startsWith(ANY_FOLDER) ? `${ANY_FOLDER}${glob}` : glob,
      )
    : value;
}

function overrideOf(value: unknown): unknown {
  return isRecord(value)
    ? {
        ...value,
        files: globsOf(value['files']),
        ...(value['excludeFiles'] === undefined
          ? {}
          : { excludeFiles: globsOf(value['excludeFiles']) }),
      }
    : value;
}

export function rebasedOxlintConfig(
  text: string | undefined,
  mainClone: string,
): string | undefined {
  const config = parsed(text);
  if (!isRecord(config)) return undefined;
  const { jsPlugins, overrides, ignorePatterns } = config;
  if (!isArray(jsPlugins) || !isArray(overrides)) return undefined;
  return JSON.stringify({
    ...config,
    jsPlugins: jsPlugins.map((plugin) =>
      isString(plugin) && plugin.startsWith(HERE)
        ? `${mainClone}/${plugin.slice(HERE.length)}`
        : plugin,
    ),
    overrides: overrides.map(overrideOf),
    ...(ignorePatterns === undefined ? {} : { ignorePatterns: globsOf(ignorePatterns) }),
  });
}
