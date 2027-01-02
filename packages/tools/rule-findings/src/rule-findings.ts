import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { causeOf, err, ok, op, panic, settle } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { isArray } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RuleFindingsError } from './errors.ts';
import { eslintConfigText, findingsOf, oxlintConfigText } from './hosts.ts';
import type { Finding, HostCommand, HostName, Outcome, RuleRequest, Sources } from './model.ts';
import { lintPathsOf } from './targets.ts';

export const EXIT_PASS = 0;
export const EXIT_USAGE = 2;
export const USAGE =
  'usage: rule-findings --oxlint-config <path> --eslint-config <path> [--root <dir>] (--oxlint|--eslint) <rule>[=<JSON array>] ...';

const LINE_PREFIX = 'rule-findings:';
const UNSUPPORTED_ESLINT_ID = '__proto__';
const CONFIG_PREFIX = '.rule-findings-';
const CONFIG_SUFFIXES: Readonly<Record<HostName, string>> = Object.freeze({
  oxlint: '.oxlintrc.json',
  eslint: '.eslint.config.mjs',
});
const RULE_FLAGS: ReadonlyMap<string, HostName> = new Map<string, HostName>([
  ['--oxlint', 'oxlint'],
  ['--eslint', 'eslint'],
]);
const SETTING_FLAGS: readonly string[] = Object.freeze([
  '--root',
  '--oxlint-config',
  '--eslint-config',
]);

interface Options {
  readonly root: string;
  readonly configs: Readonly<Record<HostName, string>>;
  readonly rules: readonly RuleRequest[];
}

interface Pair {
  readonly flag: string;
  readonly value: string;
}

interface HostRun {
  readonly command: HostCommand;
  readonly rules: readonly RuleRequest[];
}

type FilesOfRule = ReadonlyMap<RuleRequest, readonly string[]>;

function refused(message: string): SyncResult<never, RuleFindingsError> {
  return err(new RuleFindingsError({ message }));
}

function ruleOf(host: HostName, text: string): SyncResult<RuleRequest, RuleFindingsError> {
  const split = text.indexOf('=');
  const id = split === -1 ? text : text.slice(0, split);
  if (id === '') return refused(`--${host} needs a rule id`);
  if (host === 'eslint' && id === UNSUPPORTED_ESLINT_ID) return refused(`eslint has no rule ${id}`);
  if (split === -1) return ok({ host, id, options: [] });
  const parsed = parseJson(text.slice(split + 1));
  if (parsed.kind === 'ok' && isArray(parsed.value)) return ok({ host, id, options: parsed.value });
  return refused(`the options of ${id} are no JSON array`);
}

function optionsOf(
  settings: ReadonlyMap<string, string>,
  rules: readonly RuleRequest[],
): SyncResult<Options, RuleFindingsError> {
  const oxlint = settings.get('--oxlint-config');
  const eslint = settings.get('--eslint-config');
  if (oxlint === undefined || eslint === undefined) {
    return refused('--oxlint-config and --eslint-config are both needed');
  }
  if (rules.length === 0) return refused('no rule is given');
  return ok({
    root: path.resolve(settings.get('--root') ?? '.'),
    configs: { oxlint: path.resolve(oxlint), eslint: path.resolve(eslint) },
    rules,
  });
}

function pairsOf(args: readonly string[]): readonly Pair[] {
  const flags = args.filter((_entry, at) => at % 2 === 0);
  return flags.map((flag, at) => ({ flag, value: args[at * 2 + 1] ?? '' }));
}

function rulesOf(pairs: readonly Pair[]): SyncResult<readonly RuleRequest[], RuleFindingsError> {
  const rules: RuleRequest[] = [];
  for (const { flag, value } of pairs) {
    const host = RULE_FLAGS.get(flag);
    if (host === undefined) continue;
    const rule = ruleOf(host, value);
    if (rule.kind !== 'ok') return rule;
    const { id } = rule.value;
    if (rules.some((other) => other.host === host && other.id === id)) {
      return refused(`${flag} ${id} is given twice`);
    }
    rules.push(rule.value);
  }
  return ok(rules);
}

function parseOptions(args: readonly string[]): SyncResult<Options, RuleFindingsError> {
  const pairs = pairsOf(args);
  const missing = pairs.find(
    ({ value }) => value === '' || RULE_FLAGS.has(value) || SETTING_FLAGS.includes(value),
  );
  if (missing !== undefined) return refused(`${missing.flag} needs a value`);
  const settings = new Map<string, string>();
  for (const { flag, value } of pairs.filter((pair) => !RULE_FLAGS.has(pair.flag))) {
    if (!SETTING_FLAGS.includes(flag)) return refused(`${flag} is no option`);
    if (settings.has(flag)) return refused(`${flag} is given twice`);
    settings.set(flag, value);
  }
  const rules = rulesOf(pairs);
  return rules.kind === 'ok' ? optionsOf(settings, rules.value) : rules;
}

function given<A>(answer: SyncResult<A, RuleFindingsError>): Op<A, RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('given')(async (ctx) => {
    if (answer.kind === 'failure') return ctx.fail(answer.error);
    if (answer.kind === 'defect') return panic(answer.defect);
    return Promise.resolve(answer.value);
  });
}

function labelled<A>(
  label: string,
  answer: SyncResult<A, RuleFindingsError>,
): SyncResult<A, RuleFindingsError> {
  if (answer.kind !== 'failure') return answer;
  const { error } = answer;
  return err(new RuleFindingsError({ message: `${label}: ${error.message}`, cause: error }));
}

function temporaryConfig(host: HostName, base: string): string {
  const name = `${CONFIG_PREFIX}${randomUUID()}${CONFIG_SUFFIXES[host]}`;
  return path.join(path.dirname(base), name);
}

function oxlintRuns(
  { root, configs }: Options,
  rules: readonly RuleRequest[],
  paths: readonly string[],
  sources: Sources,
): Op<readonly HostRun[], RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('oxlint-runs')(async (ctx) => {
    const base = await ctx.use(sources.readText(configs.oxlint));
    const runs: HostRun[] = [];
    for (const rule of rules) {
      const text = labelled(configs.oxlint, oxlintConfigText(base, [rule]));
      const configText = await ctx.use(given(text));
      const configFile = temporaryConfig('oxlint', configs.oxlint);
      const command: HostCommand = { host: 'oxlint', root, configFile, configText, paths };
      runs.push({ command, rules: [rule] });
    }
    return runs;
  });
}

function eslintRuns(
  { root, configs }: Options,
  rules: readonly RuleRequest[],
  paths: readonly string[],
): readonly HostRun[] {
  const configText = eslintConfigText(configs.eslint, rules);
  return paths.map((entry) => ({
    command: {
      host: 'eslint',
      root,
      configFile: temporaryConfig('eslint', configs.eslint),
      configText,
      paths: [entry],
    },
    rules,
  }));
}

function plannedRuns(
  options: Options,
  sources: Sources,
): Op<readonly HostRun[], RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('planned-runs')(async (ctx) => {
    const oxlintRules = options.rules.filter(({ host }) => host === 'oxlint');
    const eslintRules = options.rules.filter(({ host }) => host === 'eslint');
    const projects = await ctx.use(sources.projectFiles(options.root));
    const oxlintPaths =
      oxlintRules.length === 0 ? [] : await ctx.use(given(lintPathsOf('oxlint', projects)));
    const eslintPaths =
      eslintRules.length === 0 ? [] : await ctx.use(given(lintPathsOf('eslint', projects)));
    const oxlint =
      oxlintRules.length === 0
        ? []
        : await ctx.use(oxlintRuns(options, oxlintRules, oxlintPaths, sources));
    return [...oxlint, ...eslintRuns(options, eslintRules, eslintPaths)];
  });
}

function requestOf({ command, rules }: HostRun, id: string): RuleRequest | undefined {
  return command.host === 'oxlint' ? rules[0] : rules.find((rule) => rule.id === id);
}

function labelOf({ command, rules }: HostRun): string {
  const ids = rules.map((rule) => rule.id).join(', ');
  return `${command.host} with ${ids} over ${command.paths.join(' ')}`;
}

function sectionOf(rule: RuleRequest, files: readonly string[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file, (counts.get(file) ?? 0) + 1);
  const sorted = [...counts].toSorted(([leftFile, left], [rightFile, right]) =>
    left === right ? leftFile.localeCompare(rightFile, 'en') : right - left,
  );
  return [
    `${rule.host} ${rule.id}: total ${String(files.length)}`,
    ...sorted.map(([file, count]) => `${String(count)} ${file}`),
  ];
}

function addResponse(
  files: ReadonlyMap<RuleRequest, string[]>,
  hostRun: HostRun,
  findings: readonly Finding[],
): void {
  const counted = new Map([...files].map(([rule, found]) => [rule, new Set(found)]));
  for (const { rule, file } of findings) {
    const request = requestOf(hostRun, rule);
    if (request === undefined || counted.get(request)?.has(file) === true) continue;
    files.get(request)?.push(file);
  }
}

function filesOfRules(
  options: Options,
  runs: readonly HostRun[],
  sources: Sources,
): Op<FilesOfRule, RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('files-of-rules')(async (ctx) => {
    const files = new Map<RuleRequest, string[]>(options.rules.map((rule) => [rule, []]));
    for (const hostRun of runs) {
      const { host, root } = hostRun.command;
      const output = await ctx.use(sources.runHost(hostRun.command));
      const answer = labelled(labelOf(hostRun), findingsOf(host, output, root));
      addResponse(files, hostRun, await ctx.use(given(answer)));
    }
    return files;
  });
}

function measure(options: Options, sources: Sources): Op<readonly string[], RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('measure')(async (ctx) => {
    const runs = await ctx.use(plannedRuns(options, sources));
    const files = await ctx.use(filesOfRules(options, runs, sources));
    return [...files].flatMap(([rule, found]) => sectionOf(rule, found));
  });
}

export function run(args: readonly string[], sources: Sources): Op<Outcome> {
  return op('rule-findings')(async (ctx) => {
    const options = parseOptions(args);
    if (options.kind === 'defect') return panic(options.defect);
    if (options.kind === 'failure') {
      return { code: EXIT_USAGE, lines: [`${LINE_PREFIX} ${options.error.message}`, USAGE] };
    }
    const done = await ctx.use(settle(measure(options.value, sources)));
    if (done.kind === 'ok') return { code: EXIT_PASS, lines: done.value };
    if (done.kind !== 'failure') return panic(causeOf(done));
    return { code: EXIT_USAGE, lines: [`${LINE_PREFIX} ${done.error.message}`] };
  });
}
