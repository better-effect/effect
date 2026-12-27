import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';

const RUN_COMMANDS = 'nx:run-commands';
const PLAIN_WORD: Readonly<RegExp> = Object.freeze(/^[\w@./=:-]+$/u);
const KNOWN_OPTIONS: readonly string[] = Object.freeze([
  'command',
  'commands',
  'cwd',
  'env',
  'parallel',
]);
export const DIRECT_TARGETS: readonly string[] = Object.freeze(['test', 'typecheck', 'lint']);
export const TOOL_ENTRIES: Readonly<Record<string, string>> = Object.freeze({
  rstest: 'node_modules/@rstest/core/bin/rstest.js',
  eslint: 'node_modules/eslint/bin/eslint.js',
  oxlint: 'node_modules/oxlint/bin/oxlint',
});

export interface TargetCommand {
  readonly line: string;
  readonly args: readonly string[];
}
export interface TargetPlan {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly commands: readonly TargetCommand[];
}
export interface TargetTexts {
  readonly graph: string | undefined;
  readonly nx: string | undefined;
  readonly projectOf: (root: string) => string | undefined;
}
export interface TargetAsk {
  readonly tree: string;
  readonly project: string;
  readonly target: string;
}

type Fields = Readonly<Record<string, unknown>>;

function fieldsOf(text: string | undefined): Fields {
  const parsed = settleSync((): unknown => JSON.parse(text ?? ''));
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

function inside(value: unknown, ...keys: readonly string[]): Fields {
  let found = value;
  for (const key of keys) found = isRecord(found) ? found[key] : undefined;
  return isRecord(found) ? found : {};
}

function filledOf(value: unknown, root: string): unknown {
  return fieldsOf(
    JSON.stringify({ value })
      .replaceAll('{projectRoot}', root)
      .replaceAll('{workspaceRoot}/', '')
      .replaceAll('{workspaceRoot}', '.'),
  )['value'];
}

function sameText(left: unknown, right: unknown): boolean {
  const sorted = (value: unknown): unknown =>
    isRecord(value) ? Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)) : value;
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

function needsNothing(dependsOn: unknown, target: string, lines: readonly string[]): boolean {
  if (dependsOn === undefined) return true;
  if (!isArray(dependsOn)) return false;
  const buildsItsOwn = lines.every((line) => line.split(' ').includes('--build'));
  return dependsOn.length === 0 || (buildsItsOwn && sameText(dependsOn, [`^${target}`]));
}

function linesOf(options: Fields): readonly string[] | undefined {
  const { command, commands, parallel } = options;
  if (Object.keys(options).some((key) => !KNOWN_OPTIONS.includes(key))) return undefined;
  if (isString(command) && commands === undefined) return [command];
  if (command !== undefined || !isArray(commands) || !commands.every(isString)) return undefined;
  return commands.length > 0 && (commands.length === 1 || parallel === false)
    ? commands
    : undefined;
}

function commandOf(tree: string, line: string): TargetCommand | undefined {
  const [program = '', ...args] = line.split(' ');
  if (![program, ...args].every((word) => PLAIN_WORD.test(word))) return undefined;
  if (program === 'node') return args.length === 0 ? undefined : { line, args };
  const entry = Object.hasOwn(TOOL_ENTRIES, program) ? TOOL_ENTRIES[program] : undefined;
  return entry === undefined ? undefined : { line, args: [path.join(tree, entry), ...args] };
}

function envOf(value: unknown): Readonly<Record<string, string>> | undefined {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const pairs = Object.entries(value).flatMap(([key, each]): [string, string][] =>
    isString(each) ? [[key, each]] : [],
  );
  return pairs.length === Object.keys(value).length ? Object.fromEntries(pairs) : undefined;
}

interface Resolved {
  readonly options: Fields;
  readonly dependsOn: unknown;
}

function resolvedOf(ask: TargetAsk, texts: TargetTexts): Resolved | undefined {
  const data = inside(fieldsOf(texts.graph), 'nodes', ask.project, 'data');
  const listed = inside(data, 'targets', ask.target);
  const { root } = data;
  if (!isString(root) || listed['executor'] !== RUN_COMMANDS) return undefined;
  const shared = inside(fieldsOf(texts.nx), 'targetDefaults', ask.target);
  const own = inside(fieldsOf(texts.projectOf(root)), 'targets', ask.target);
  const merged = { ...inside(shared, 'options'), ...inside(own, 'options') };
  const options = filledOf(merged, root);
  if (!isRecord(options) || !sameText(options, filledOf(inside(listed, 'options'), root))) {
    return undefined;
  }
  return { options, dependsOn: own['dependsOn'] ?? shared['dependsOn'] ?? listed['dependsOn'] };
}

export function targetPlanOf(ask: TargetAsk, texts: TargetTexts): TargetPlan | undefined {
  const { tree, target } = ask;
  const found = DIRECT_TARGETS.includes(target) ? resolvedOf(ask, texts) : undefined;
  if (found === undefined) return undefined;
  const { options, dependsOn } = found;
  const lines = linesOf(options);
  const env = envOf(options['env']);
  const { cwd = '.' } = options;
  if (lines === undefined || env === undefined || !isString(cwd)) return undefined;
  const commands = lines.flatMap((line) => commandOf(tree, line) ?? []);
  const isWhole = commands.length === lines.length && needsNothing(dependsOn, target, lines);
  return isWhole ? { cwd: path.join(tree, cwd), env, commands } : undefined;
}
