import { matchesGlob, resolve } from 'node:path';
import { causeOf, NamedError, panic } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import {
  DEFAULT_MAX_PASSES,
  buildRules,
  createEslint,
  draftOf,
  hintEntries,
  isPlugin,
  isRecord,
  offsetOf,
  quotedToken,
  readFactoryHints,
  readHints,
  siteKey,
  toRelative,
  usesEffect,
} from './codemod-rules.ts';
import type { CodemodWriteError, FileHintOptions, KeyChannel } from './codemod-rules.ts';
import { idempotentCalls, retryCalls } from './idempotent-marks.ts';
import { loadMappingTable, loadMessageKeyWins, loadMessageKeys } from './mapping-table.ts';
import type { Ports } from './ports.ts';
import { formatFiles, mergeImports } from './tidy.ts';
import type { FormatOutcome, FormatterName } from './tidy.ts';
import type { IdempotentMark, SiteDraft } from './types.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export { DEFAULT_MAX_PASSES, hintRuleOptions } from './codemod-rules.ts';
export type { CodemodWriteError, FileHintOptions } from './codemod-rules.ts';

export type CodemodFormat = 'project' | 'none';

export const DEFAULT_CODEMOD_FORMAT: CodemodFormat = 'project';

export interface CodemodOptions {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly only?: string;
  readonly maxPasses?: number;
  readonly ruleOptions?: Readonly<Record<string, unknown>>;
  readonly plugin?: ESLint.Plugin;
  readonly format?: CodemodFormat;
}

export interface CodemodResult {
  readonly passes: number;
  readonly changedFiles: readonly string[];
  readonly residual: readonly SiteDraft[];
  readonly applied?: readonly SiteDraft[];
  readonly idempotentMarks?: readonly IdempotentMark[];
  readonly maxPassesReached: boolean;
  readonly errors: readonly CodemodWriteError[];
  readonly formatter?: FormatterName;
  readonly formatError?: string;
}

class LintPluginMissingError extends NamedError('LintPluginMissingError')<{
  readonly message: string;
}> {}

class ListedFileMissingError extends NamedError('ListedFileMissingError')<{
  readonly message: string;
}> {}

class SourceParseError extends NamedError('SourceParseError')<{ readonly message: string }> {}

export async function loadDefaultPlugin(): Promise<ESLint.Plugin> {
  const loaded: unknown = await import('@better-effect/lint');
  if (isRecord(loaded)) {
    for (const candidate of [loaded['plugin'], loaded['default'], loaded]) {
      if (isPlugin(candidate)) return candidate;
    }
  }
  return panic(
    new LintPluginMissingError({
      message: '@better-effect/lint exports no plugin with rules; pass `plugin` explicitly',
    }),
  );
}

async function tidyChanged(
  cwd: string,
  files: readonly string[],
  ports: Ports,
  fail: (file: string, cause: unknown) => void,
): Promise<readonly string[]> {
  const tidied: string[] = [];
  for (const file of files) {
    const merge = await attempt(async () => {
      const current = await ports.fs.readText(resolve(cwd, file));
      const merged = mergeImports(current);
      if (merged !== current) await writeAtomic(ports, resolve(cwd, file), merged);
    });
    if (merge.kind === 'ok') tidied.push(file);
    else fail(file, causeOf(merge));
  }
  return tidied;
}

async function formatTidied(
  options: CodemodOptions,
  files: readonly string[],
  ports: Ports,
): Promise<FormatOutcome> {
  if ((options.format ?? DEFAULT_CODEMOD_FORMAT) === 'none') return { formatter: 'none' };
  return formatFiles(options.cwd, files, ports);
}

async function textOrEmpty(path: string, ports: Ports): Promise<string> {
  const read = await attempt(async () => ports.fs.readText(path));
  return read.kind === 'ok' ? read.value : '';
}

async function readMarks(
  cwd: string,
  before: ReadonlyMap<string, string>,
  changed: ReadonlySet<string>,
  ports: Ports,
): Promise<readonly IdempotentMark[]> {
  const marks: IdempotentMark[] = [];
  for (const file of [...changed].toSorted()) {
    const text = await textOrEmpty(resolve(cwd, file), ports);
    const calls = idempotentCalls(text);
    if (calls.length === 0) continue;
    const after = retryCalls(text);
    const olds = retryCalls(before.get(file) ?? '');
    const paired = after.length === olds.length;
    const wrapped = after.flatMap((retry, index) =>
      retry.marked ? [olds[index]?.text ?? ''] : [],
    );
    for (const [index, call] of calls.entries()) {
      marks.push({
        file,
        line: call.line,
        op: call.op,
        oldRetry: paired && wrapped.length === calls.length ? (wrapped[index] ?? '') : '',
      });
    }
  }
  return marks;
}

interface CodemodRun {
  readonly cwd: string;
  readonly ports: Ports;
  readonly plugin: ESLint.Plugin;
  readonly rules: Linter.RulesRecord;
  readonly perFile: readonly Linter.Config[];
  readonly hints: ReadonlyMap<string, FileHintOptions>;
  readonly files: readonly string[];
  readonly ruleOptions: Readonly<Record<string, unknown>>;
  readonly channel: KeyChannel;
  readonly errors: Map<string, CodemodWriteError>;
  readonly changed: Set<string>;
  readonly applied: SiteDraft[];
}

async function passConfigs(run: CodemodRun): Promise<readonly Linter.Config[]> {
  const late = hintEntries(
    await readFactoryHints(run.cwd, run.files, run.ports, run.hints),
    run.ruleOptions,
    run.rules,
  );
  return [...run.perFile, ...late];
}

function failFile(run: CodemodRun, file: string, cause: unknown): void {
  run.errors.set(file, { file, message: errorMessage(cause) });
}

async function activeFiles(
  run: CodemodRun,
  files: readonly string[],
  only: string | undefined,
): Promise<string[]> {
  const active: string[] = [];
  for (const file of files) {
    if (only !== undefined && !matchesGlob(file, only)) continue;
    if (await run.ports.fs.exists(resolve(run.cwd, file))) active.push(file);
    else failFile(run, file, new ListedFileMissingError({ message: `file not found: ${file}` }));
  }
  return active;
}

async function readOrEmpty(run: CodemodRun, file: string): Promise<string> {
  return textOrEmpty(resolve(run.cwd, file), run.ports);
}

function coveredText(text: string, message: Linter.LintMessage): string {
  const start = offsetOf(text, message.line, message.column);
  const lineEnd = text.indexOf('\n', start);
  const lineStop = lineEnd < 0 ? text.length : lineEnd;
  const end =
    message.endLine === undefined || message.endColumn === undefined
      ? lineStop
      : offsetOf(text, message.endLine, message.endColumn);
  return text.slice(start, Math.max(start, end));
}

function identityOf(draft: SiteDraft, text: string, message: Linter.LintMessage): string {
  const parts = [
    draft.file,
    draft.rule,
    draft.messageId,
    draft.key ?? '',
    coveredText(text, message),
  ];
  return parts.join('\u0000');
}

async function probeApplied(
  run: CodemodRun,
  active: readonly string[],
  previous: ReadonlyMap<string, number>,
): Promise<ReadonlyMap<string, number>> {
  const eslint = createEslint(run.cwd, run.plugin, run.rules, false, await passConfigs(run));
  const probe = await eslint.lintFiles(active.map((file) => resolve(run.cwd, file)));
  const counts = new Map<string, number>();
  for (const result of probe) {
    const file = toRelative(run.cwd, result.filePath);
    const text = await readOrEmpty(run, file);
    for (const message of result.messages) {
      if (message.ruleId === null || message.fix === undefined) continue;
      const draft = draftOf(file, message, siteKey(text, message, run.channel));
      const id = identityOf(draft, text, message);
      const seen = (counts.get(id) ?? 0) + 1;
      counts.set(id, seen);
      if (seen > (previous.get(id) ?? 0)) run.applied.push(draft);
    }
  }
  return counts;
}

interface FileOutcome {
  readonly failed: boolean;
  readonly fixed: boolean;
  readonly residual: readonly SiteDraft[];
}

async function residualOf(
  run: CodemodRun,
  file: string,
  result: ESLint.LintResult,
): Promise<SiteDraft[]> {
  const left = result.messages.filter((message) => message.ruleId !== null);
  if (left.length === 0) return [];
  const leftText = result.output ?? (await readOrEmpty(run, file));
  return left.map((message) =>
    draftOf(file, message, siteKey(leftText, message, run.channel) ?? quotedToken(message.message)),
  );
}

async function writeFixed(run: CodemodRun, file: string, output: string): Promise<boolean> {
  const write = await attempt(async () => {
    const path = resolve(run.cwd, file);
    const current = await run.ports.fs.readText(path);
    if (output !== current) {
      await writeAtomic(run.ports, path, output);
      run.changed.add(file);
    }
  });
  if (write.kind !== 'ok') failFile(run, file, causeOf(write));
  return write.kind === 'ok';
}

async function fixFile(run: CodemodRun, result: ESLint.LintResult): Promise<FileOutcome> {
  const file = toRelative(run.cwd, result.filePath);
  const fatal = result.messages.find((message) => message.fatal === true);
  if (fatal !== undefined) {
    if (await usesEffect(resolve(run.cwd, file), run.ports)) {
      failFile(
        run,
        file,
        new SourceParseError({
          message: `${fatal.message} (${String(fatal.line)}:${String(fatal.column)})`,
        }),
      );
    }
    return { failed: true, fixed: false, residual: [] };
  }
  const residual = await residualOf(run, file, result);
  if (result.output === undefined) return { failed: false, fixed: false, residual };
  const written = await writeFixed(run, file, result.output);
  return { failed: !written, fixed: true, residual };
}

async function fixPass(
  run: CodemodRun,
  active: readonly string[],
): Promise<{
  readonly failed: ReadonlySet<string>;
  readonly fixedAny: boolean;
  readonly residual: readonly SiteDraft[];
}> {
  const eslint = createEslint(run.cwd, run.plugin, run.rules, true, await passConfigs(run));
  const results = await eslint.lintFiles(active.map((file) => resolve(run.cwd, file)));
  const failed = new Set<string>();
  const residual: SiteDraft[] = [];
  let fixedAny = false;
  for (const result of results) {
    const outcome = await fixFile(run, result);
    if (outcome.failed) failed.add(toRelative(run.cwd, result.filePath));
    fixedAny ||= outcome.fixed;
    residual.push(...outcome.residual);
  }
  return { failed, fixedAny, residual };
}

async function fixToFixpoint(
  run: CodemodRun,
  files: readonly string[],
  maxPasses: number,
): Promise<{
  readonly passes: number;
  readonly residual: readonly SiteDraft[];
  readonly maxPassesReached: boolean;
}> {
  let active = [...files];
  let passes = 0;
  let maxPassesReached = false;
  let residual: readonly SiteDraft[] = [];
  let probed: ReadonlyMap<string, number> = new Map();
  while (active.length > 0 && passes < maxPasses) {
    passes += 1;
    probed = await probeApplied(run, active, probed);
    const pass = await fixPass(run, active);
    residual = pass.residual;
    if (pass.failed.size > 0) {
      active = active.filter((file) => !pass.failed.has(file));
      residual = residual.filter((draft) => !pass.failed.has(draft.file));
    }
    if (!pass.fixedAny) break;
    if (passes === maxPasses) maxPassesReached = true;
  }
  return { passes, residual, maxPassesReached };
}

export async function runCodemod(options: CodemodOptions, ports: Ports): Promise<CodemodResult> {
  const { cwd } = options;
  const plugin = options.plugin ?? (await loadDefaultPlugin());
  const rules = buildRules(plugin, options.ruleOptions ?? {});
  const hints = await readHints(cwd, options.files, ports);
  const perFile = hintEntries(hints, options.ruleOptions ?? {}, rules);
  const channel: KeyChannel = {
    rows: (await loadMappingTable()).rows,
    messageKeys: await loadMessageKeys(),
    messageKeyWins: await loadMessageKeyWins(),
  };
  const run: CodemodRun = {
    cwd,
    ports,
    plugin,
    rules,
    perFile,
    hints,
    files: options.files,
    ruleOptions: options.ruleOptions ?? {},
    channel,
    errors: new Map(),
    changed: new Set(),
    applied: [],
  };
  const active = await activeFiles(run, options.files, options.only);
  const before = new Map<string, string>();
  for (const file of active) before.set(file, await readOrEmpty(run, file));

  const { passes, residual, maxPassesReached } = await fixToFixpoint(
    run,
    active,
    options.maxPasses ?? DEFAULT_MAX_PASSES,
  );

  const tidied = await tidyChanged(cwd, [...run.changed], ports, (file, cause) => {
    failFile(run, file, cause);
  });
  const { formatter, formatError } = await formatTidied(options, tidied, ports);
  const idempotentMarks = await readMarks(cwd, before, run.changed, ports);

  return {
    passes,
    formatter,
    idempotentMarks,
    ...(formatError === undefined ? {} : { formatError }),
    changedFiles: options.files.filter((file) => run.changed.has(file)),
    residual,
    applied: run.applied.filter((draft) => run.changed.has(draft.file)),
    maxPassesReached,
    errors: options.files.flatMap((file) => {
      const error = run.errors.get(file);
      return error === undefined ? [] : [error];
    }),
  };
}
