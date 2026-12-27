import { matchesGlob, resolve } from 'node:path';
import { causeOf, NamedError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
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
import { addedIdempotentCalls, idempotentCalls } from './idempotent-marks.ts';
import { loadMappingTable, loadMessageKeyWins, loadMessageKeys } from './mapping-table.ts';
import type { Ports } from './ports.ts';
import { formatFiles, mergeImports } from './tidy.ts';
import type { FormatOutcome, FormatterName } from './tidy.ts';
import type { IdempotentMark, SiteDraft } from './types.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export { DEFAULT_MAX_PASSES, hintRuleOptions } from './codemod-rules.ts';
export type { CodemodWriteError, FileHintOptions } from './codemod-rules.ts';

export interface CodemodOptions {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly only?: string;
  readonly maxPasses?: number;
  readonly ruleOptions?: Readonly<Record<string, unknown>>;
  readonly plugin?: ESLint.Plugin;
}

export interface CodemodResult {
  readonly passes: number;
  readonly changedFiles: readonly string[];
  readonly residual: readonly SiteDraft[];
  readonly applied?: readonly SiteDraft[];
  readonly idempotentMarks?: readonly IdempotentMark[];
  readonly idempotentCallsBefore?: ReadonlyMap<string, number>;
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
    for (const candidate of [loaded['default'], loaded]) {
      if (isPlugin(candidate)) return candidate;
    }
  }
  return panic(
    new LintPluginMissingError({
      message: '@better-effect/lint exports no plugin with rules; pass `plugin` explicitly',
    }),
  );
}

const tidyChanged = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
  fail: (file: string, cause: unknown) => void,
) =>
  op('tidyChanged')(async (ctx): Promise<FormatOutcome> => {
    const tidied: string[] = [];
    for (const file of files) {
      const merge = await attempt(async () => {
        const current = await ports.fs.readText(resolve(cwd, file));
        const merged = mergeImports(current);
        if (merged !== current) await ctx.use(writeAtomic(ports, resolve(cwd, file), merged));
      });
      if (merge.kind === 'ok') tidied.push(file);
      else fail(file, causeOf(merge));
    }
    return ctx.use(formatFiles(cwd, tidied, ports));
  });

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

const passConfigs = (run: CodemodRun) =>
  op('passConfigs')(async (ctx): Promise<readonly Linter.Config[]> => {
    const late = hintEntries(
      await ctx.use(readFactoryHints(run.cwd, run.files, run.ports, run.hints)),
      run.ruleOptions,
      run.rules,
    );
    return [...run.perFile, ...late];
  });

function fileKey(cwd: string, file: string): string {
  return toRelative(cwd, resolve(cwd, file));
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
    const key = fileKey(run.cwd, file);
    if (await run.ports.fs.exists(resolve(run.cwd, key))) active.push(key);
    else failFile(run, key, new ListedFileMissingError({ message: `file not found: ${file}` }));
  }
  return active;
}

const readOrEmpty = (run: CodemodRun, file: string) =>
  op('readOrEmpty')(async (): Promise<string> => {
    const read = await attempt(async () => run.ports.fs.readText(resolve(run.cwd, file)));
    return read.kind === 'ok' ? read.value : '';
  });

const readSource = (run: CodemodRun, file: string) =>
  op('readSource')(async (): Promise<string | undefined> => {
    const read = await attempt(async () => run.ports.fs.readText(resolve(run.cwd, file)));
    if (read.kind === 'ok') return read.value;
    failFile(run, file, causeOf(read));
    return undefined;
  });

const readSources = (run: CodemodRun, files: readonly string[]) =>
  op('readSources')(async (ctx): Promise<ReadonlyMap<string, string>> => {
    const sources = new Map<string, string>();
    for (const file of files) {
      const text = await ctx.use(readSource(run, file));
      if (text !== undefined) sources.set(file, text);
    }
    return sources;
  });

const readMarks = (run: CodemodRun, before: ReadonlyMap<string, string>) =>
  op('readMarks')(async (ctx): Promise<readonly IdempotentMark[]> => {
    const marks: IdempotentMark[] = [];
    for (const file of [...run.changed].toSorted()) {
      const text = await ctx.use(readSource(run, file));
      if (text === undefined) continue;
      for (const call of addedIdempotentCalls(before.get(file) ?? '', text)) {
        marks.push({ file, ...call });
      }
    }
    return marks;
  });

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
    draft.messageID,
    draft.key ?? '',
    coveredText(text, message),
  ];
  return parts.join('\u0000');
}

const probeApplied = (
  run: CodemodRun,
  active: readonly string[],
  previous: ReadonlyMap<string, number>,
) =>
  op('probeApplied')(async (ctx): Promise<ReadonlyMap<string, number>> => {
    const configs = await ctx.use(passConfigs(run));
    const eslint = createEslint(run.cwd, run.plugin, run.rules, false, configs);
    const probe = await eslint.lintFiles(active.map((file) => resolve(run.cwd, file)));
    const counts = new Map<string, number>();
    for (const result of probe) {
      const file = toRelative(run.cwd, result.filePath);
      const text = await ctx.use(readOrEmpty(run, file));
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
  });

interface FileOutcome {
  readonly failed: boolean;
  readonly fixed: boolean;
  readonly residual: readonly SiteDraft[];
}

const residualOf = (run: CodemodRun, file: string, result: ESLint.LintResult) =>
  op('residualOf')(async (ctx): Promise<SiteDraft[]> => {
    const left = result.messages.filter((message) => message.ruleId !== null);
    if (left.length === 0) return [];
    const leftText = result.output ?? (await ctx.use(readOrEmpty(run, file)));
    return left.map((message) =>
      draftOf(
        file,
        message,
        siteKey(leftText, message, run.channel) ?? quotedToken(message.message),
      ),
    );
  });

const writeFixed = (run: CodemodRun, file: string, output: string) =>
  op('writeFixed')(async (ctx): Promise<boolean> => {
    const write = await attempt(async () => {
      const path = resolve(run.cwd, file);
      const current = await run.ports.fs.readText(path);
      if (output !== current) {
        await ctx.use(writeAtomic(run.ports, path, output));
        run.changed.add(file);
      }
    });
    if (write.kind !== 'ok') failFile(run, file, causeOf(write));
    return write.kind === 'ok';
  });

const fixFile = (run: CodemodRun, result: ESLint.LintResult) =>
  op('fixFile')(async (ctx): Promise<FileOutcome> => {
    const file = toRelative(run.cwd, result.filePath);
    const fatal = result.messages.find((message) => message.fatal === true);
    if (fatal !== undefined) {
      if (await ctx.use(usesEffect(resolve(run.cwd, file), run.ports))) {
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
    const residual = await ctx.use(residualOf(run, file, result));
    if (result.output === undefined) return { failed: false, fixed: false, residual };
    const written = await ctx.use(writeFixed(run, file, result.output));
    return { failed: !written, fixed: true, residual };
  });

const fixPass = (run: CodemodRun, active: readonly string[]) =>
  op('fixPass')(
    async (
      ctx,
    ): Promise<{
      readonly failed: ReadonlySet<string>;
      readonly fixedAny: boolean;
      readonly residual: readonly SiteDraft[];
    }> => {
      const configs = await ctx.use(passConfigs(run));
      const eslint = createEslint(run.cwd, run.plugin, run.rules, true, configs);
      const results = await eslint.lintFiles(active.map((file) => resolve(run.cwd, file)));
      const failed = new Set<string>();
      const residual: SiteDraft[] = [];
      let fixedAny = false;
      for (const result of results) {
        const outcome = await ctx.use(fixFile(run, result));
        if (outcome.failed) failed.add(toRelative(run.cwd, result.filePath));
        fixedAny ||= outcome.fixed;
        residual.push(...outcome.residual);
      }
      return { failed, fixedAny, residual };
    },
  );

const fixToFixpoint = (run: CodemodRun, files: readonly string[], maxPasses: number) =>
  op('fixToFixpoint')(
    async (
      ctx,
    ): Promise<{
      readonly passes: number;
      readonly residual: readonly SiteDraft[];
      readonly maxPassesReached: boolean;
    }> => {
      let active = [...files];
      let passes = 0;
      let maxPassesReached = false;
      let residual: readonly SiteDraft[] = [];
      let probed: ReadonlyMap<string, number> = new Map();
      while (active.length > 0 && passes < maxPasses) {
        passes += 1;
        probed = await ctx.use(probeApplied(run, active, probed));
        const pass = await ctx.use(fixPass(run, active));
        residual = pass.residual;
        if (pass.failed.size > 0) {
          active = active.filter((file) => !pass.failed.has(file));
          residual = residual.filter((draft) => !pass.failed.has(draft.file));
        }
        if (!pass.fixedAny) break;
        if (passes === maxPasses) maxPassesReached = true;
      }
      return { passes, residual, maxPassesReached };
    },
  );

export const runCodemod = (options: CodemodOptions, ports: Ports): Op<CodemodResult> =>
  op('runCodemod')(async (ctx): Promise<CodemodResult> => {
    const { cwd } = options;
    const plugin = options.plugin ?? (await loadDefaultPlugin());
    const rules = buildRules(plugin, options.ruleOptions ?? {});
    const hints = await ctx.use(readHints(cwd, options.files, ports));
    const perFile = hintEntries(hints, options.ruleOptions ?? {}, rules);
    const channel: KeyChannel = {
      rows: (await ctx.use(loadMappingTable())).rows,
      messageKeys: await ctx.use(loadMessageKeys()),
      messageKeyWins: await ctx.use(loadMessageKeyWins()),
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
    const before = await ctx.use(readSources(run, active));

    const { passes, residual, maxPassesReached } = await ctx.use(
      fixToFixpoint(run, [...before.keys()], options.maxPasses ?? DEFAULT_MAX_PASSES),
    );

    const { formatter, formatError } = await ctx.use(
      tidyChanged(cwd, [...run.changed], ports, (file, cause) => {
        failFile(run, file, cause);
      }),
    );
    const idempotentMarks = await ctx.use(readMarks(run, before));
    const listed = new Set(options.files.map((file) => fileKey(cwd, file)));

    return {
      passes,
      formatter,
      idempotentMarks,
      idempotentCallsBefore: new Map(
        [...before].map(([file, text]) => [file, idempotentCalls(text).length]),
      ),
      ...(formatError === undefined ? {} : { formatError }),
      changedFiles: options.files.filter((file) => run.changed.has(fileKey(cwd, file))),
      residual,
      applied: run.applied.filter((draft) => run.changed.has(draft.file)),
      maxPassesReached,
      errors: [...listed].flatMap((file) => {
        const error = run.errors.get(file);
        return error === undefined ? [] : [error];
      }),
    };
  });
