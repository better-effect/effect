import { extname, join, matchesGlob } from 'node:path';
import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage, isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { rowOf } from '@better-effect/lint';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { attempt } from '../airlocks/attempt.ts';
import { loadDefaultPlugin } from '../codemod.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';
import { COMPANION_KEY } from './fix-agent-companions.ts';
import { DELETED_MODE, UNREADABLE_MODES, blobDiff, blobText } from './fix-agent-git.ts';
import type { ChangedEntry, Snapshot } from './fix-agent-git.ts';
import { hunksOf, newOccurrences, occurrencesOf } from './fix-agent-retained.ts';
import type { Occurrence, ReportedFinding } from './fix-agent-retained.ts';
import { FINDING_PREFIX, IGNORED, SOURCE_GLOB } from './lint.ts';
import { formatFinding } from './output.ts';

export const AGENT_RULES_FIELD = 'agentRules';

export type AgentRules =
  | { readonly ok: true; readonly rules: readonly string[] }
  | { readonly ok: false; readonly line: string };

export interface UncheckedFile {
  readonly file: string;
  readonly reason: string;
}

export interface RuleVerdict {
  readonly broken: readonly CheckFinding[];
  readonly unchecked: readonly UncheckedFile[];
}

export interface RuleRun {
  readonly project: ProjectInfo;
  readonly ports: Ports;
  readonly agentRules: readonly string[];
}

export interface RuleCheckout {
  readonly dir: string;
  readonly start: string;
}

type LintedText = { readonly occurrences: readonly Occurrence[] } | { readonly reason: string };

interface Judge {
  readonly run: RuleRun;
  readonly checkout: RuleCheckout;
  readonly tree: string;
  readonly eslint: ESLint;
}

const FIELD_NAME = `${COMPANION_KEY}.${AGENT_RULES_FIELD}`;

const BYTE_ORDER_MARK = '\uFEFF';

const RULES_HEADING = 'Every change must also follow these rules of the repository:';

const REPAIR_HEADING =
  'The change in this checkout breaks rules of the repository. Fix only what is listed here and keep the rest of the change:';

const NO_OLD_TEXT_MODES: readonly string[] = Object.freeze([DELETED_MODE, ...UNREADABLE_MODES]);

export const CLEAN_VERDICT: RuleVerdict = Object.freeze({
  broken: Object.freeze([]),
  unchecked: Object.freeze([]),
});

const refusedRules = (problem: string): AgentRules => ({
  ok: false,
  line: `check --fix: ${FIELD_NAME} in package.json ${problem}; nothing was written`,
});

const ruleID = (rule: string): string => rule.slice(FINDING_PREFIX.length);

function isSupplied(rule: string, plugin: ESLint.Plugin): boolean {
  if (!rule.startsWith(FINDING_PREFIX)) return false;
  const id = ruleID(rule);
  const row = rowOf(id);
  return (
    row?.status === 'built' &&
    row.needs === 'syntax' &&
    row.kind !== 'borrowed' &&
    Object.hasOwn(plugin.rules ?? {}, id)
  );
}

export async function agentRulesOf(project: ProjectInfo): Promise<AgentRules> {
  const field = project.packageJson[COMPANION_KEY];
  const listed = isRecord(field) ? field[AGENT_RULES_FIELD] : undefined;
  if (listed === undefined) return { ok: true, rules: [] };
  if (!isArray(listed)) {
    return refusedRules(`is ${JSON.stringify(listed)}, not a list of rule names`);
  }
  const plugin = await loadDefaultPlugin();
  const rules = new Set<string>();
  for (const entry of listed) {
    if (!isString(entry) || !isSupplied(entry, plugin)) {
      return refusedRules(
        `lists ${JSON.stringify(entry)}, which is not a syntax rule that @better-effect/lint itself supplies under the prefix ${FINDING_PREFIX}`,
      );
    }
    rules.add(entry);
  }
  return { ok: true, rules: [...rules] };
}

export function agentRulesText(rules: readonly string[]): string {
  if (rules.length === 0) return '';
  const lines = rules.map((rule) => `- ${rule}: ${rowOf(ruleID(rule))?.goal ?? ''}`);
  return [RULES_HEADING, ...lines].join('\n');
}

export function repairText(verdict: RuleVerdict, rules: readonly string[]): string {
  return [
    REPAIR_HEADING,
    ...verdict.broken.map(formatFinding),
    ...verdict.unchecked.map(({ file, reason }) => `${file} could not be checked: ${reason}`),
    agentRulesText(rules),
  ].join('\n');
}

export function verdictLine({ broken, unchecked }: RuleVerdict): string | undefined {
  const [finding] = broken;
  if (finding !== undefined) {
    const { file, line, rule } = finding;
    return `${file}:${String(line)} breaks ${rule}, which package.json lists in ${FIELD_NAME}`;
  }
  const [missed] = unchecked;
  return missed === undefined
    ? undefined
    : `${missed.file} could not be checked for ${FIELD_NAME}: ${missed.reason}`;
}

async function ruleLinter(cwd: string, rules: readonly string[]): Promise<ESLint> {
  const plugin = await loadDefaultPlugin();
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: [...IGNORED] },
      { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' } },
      {
        files: [SOURCE_GLOB],
        languageOptions: { parser },
        plugins: { [FINDING_PREFIX.slice(0, -1)]: plugin },
        rules: Object.fromEntries(rules.map((rule) => [rule, 'error'] as const)),
      },
    ],
  });
}

function reportedOf(message: Linter.LintMessage): readonly ReportedFinding[] {
  const { ruleId, messageId, line, column } = message;
  if (ruleId === null) return [];
  return [
    {
      rule: ruleId,
      messageID: messageId ?? '',
      message: message.message,
      line,
      column,
      endLine: message.endLine ?? line,
      endColumn: message.endColumn ?? column,
    },
  ];
}

const lintedText = (eslint: ESLint, filePath: string, source: string): Op<LintedText> =>
  op('lintedText')(async (): Promise<LintedText> => {
    const text = source.startsWith(BYTE_ORDER_MARK) ? source.slice(1) : source;
    const linted = await attempt(async () => eslint.lintText(text, { filePath }));
    if (linted.kind !== 'ok') return { reason: errorMessage(causeOf(linted)) };
    const [result, ...others] = linted.value;
    if (result === undefined || others.length > 0) {
      return { reason: `the linter gave ${String(linted.value.length)} results for one file` };
    }
    const fatal = result.messages.find((message) => message.fatal === true);
    if (fatal !== undefined) return { reason: fatal.message };
    return { occurrences: occurrencesOf(text, result.messages.flatMap(reportedOf)) };
  });

const oldText = (judge: Judge, entry: ChangedEntry, filePath: string): Op<LintedText> =>
  op('oldText')(async (ctx): Promise<LintedText> => {
    const { run, checkout, eslint } = judge;
    if (NO_OLD_TEXT_MODES.includes(entry.startMode)) return { occurrences: [] };
    const source = await blobText(run.ports, checkout.dir, checkout.start, entry.file);
    if (!source.ok) return { reason: source.cause };
    const linted = await ctx.use(lintedText(eslint, filePath, source.out));
    return 'reason' in linted ? { occurrences: [] } : linted;
  });

const addedIn = (judge: Judge, entry: ChangedEntry, filePath: string): Op<LintedText> =>
  op('addedIn')(async (ctx): Promise<LintedText> => {
    const { run, checkout, tree, eslint } = judge;
    const source = await blobText(run.ports, checkout.dir, tree, entry.file);
    if (!source.ok) return { reason: source.cause };
    const after = await ctx.use(lintedText(eslint, filePath, source.out));
    if ('reason' in after || after.occurrences.length === 0) return after;
    const before = await ctx.use(oldText(judge, entry, filePath));
    if ('reason' in before) return before;
    if (before.occurrences.length === 0) return after;
    const range = { start: checkout.start, tree };
    const diff = await blobDiff(run.ports, checkout.dir, range, entry.file);
    if (!diff.ok) return { reason: diff.cause };
    return {
      occurrences: newOccurrences(before.occurrences, after.occurrences, hunksOf(diff.out)),
    };
  });

const isSource = ({ file, mode }: ChangedEntry): boolean =>
  mode !== DELETED_MODE && matchesGlob(`source${extname(file)}`, SOURCE_GLOB);

const firstLine = (reason: string): string => reason.split('\n')[0] ?? reason;

export const judgeRules = (
  run: RuleRun,
  checkout: RuleCheckout,
  snapshot: Snapshot,
): Op<RuleVerdict> =>
  op('judgeRules')(async (ctx): Promise<RuleVerdict> => {
    const { cwd } = run.project;
    const eslint = await ruleLinter(cwd, run.agentRules);
    const judge: Judge = { run, checkout, tree: snapshot.tree, eslint };
    const broken: CheckFinding[] = [];
    const unchecked: UncheckedFile[] = [];
    for (const entry of snapshot.entries.filter(isSource)) {
      const { file } = entry;
      const filePath = join(cwd, file);
      if (await eslint.isPathIgnored(filePath)) continue;
      const added = await ctx.use(addedIn(judge, entry, filePath));
      if ('reason' in added) {
        unchecked.push({ file, reason: firstLine(added.reason) });
        continue;
      }
      broken.push(
        ...added.occurrences.map(({ rule, line, message }) => ({ rule, file, line, message })),
      );
    }
    return { broken, unchecked };
  });
