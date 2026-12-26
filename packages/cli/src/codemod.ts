import { matchesGlob, posix, resolve } from 'node:path';
import { causeOf, cryptoIds, NamedError, op, panic, provide } from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import type { AirlockPlacement } from './airlock-clashes.ts';
import { placeAirlocks, unmarkFiles, withNotes } from './airlock-placement.ts';
import type { PlacementInput } from './airlock-placement.ts';
import { markEntries, policyNotes, readAirlockPolicy } from './airlock-policy.ts';
import type { AirlockPolicy } from './airlock-policy.ts';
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
import { readMarks, textOrEmpty, tidyChanged } from './codemod-tidy.ts';
import { loadMappingTable, loadMessageKeyWins, loadMessageKeys } from './mapping-table.ts';
import { NO_RETRY_FILE } from './no-retry-helper.ts';
import type { Ports } from './ports.ts';
import type { FormatterName } from './tidy.ts';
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
  readonly airlockPlacement?: AirlockPlacement;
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

const readOrEmpty = (run: CodemodRun, file: string) =>
  op('readOrEmpty')(async (ctx): Promise<string> =>
    ctx.use(textOrEmpty(resolve(run.cwd, file), run.ports)),
  );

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

type Fixpoint = Pick<CodemodResult, 'passes' | 'residual' | 'maxPassesReached'>;

const fixToFixpoint = (run: CodemodRun, files: readonly string[], maxPasses: number) =>
  op('fixToFixpoint')(async (ctx): Promise<Fixpoint> => {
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
  });

interface Placed extends Fixpoint {
  readonly airlockPlacement: AirlockPlacement | undefined;
}

const fixAndPlace = (
  run: CodemodRun,
  active: readonly string[],
  maxPasses: number,
  policy: AirlockPolicy,
) =>
  op<{ deps: { ids: IdSource } }>('fixAndPlace')(async (ctx): Promise<Placed> => {
    const { cwd, plugin, ports, rules, ruleOptions } = run;
    const mark = `be-created-${ctx.deps.ids.randomUUID()}`;
    const marks = markEntries(policy, { plugin, mark, ruleOptions, rules });
    const marked: CodemodRun = { ...run, perFile: [...run.perFile, ...marks] };
    const fixed = await attempt(async () => ctx.use(fixToFixpoint(marked, active, maxPasses)));
    const input: PlacementInput = {
      cwd,
      mark,
      files: [...run.changed].toSorted(),
      borders: policy.borders,
      fail: (file, cause) => {
        failFile(run, file, cause);
      },
    };
    if (fixed.kind !== 'ok') {
      await ctx.use(unmarkFiles(input, ports));
      return panic(causeOf(fixed));
    }
    const placement = await ctx.use(placeAirlocks(input, ports));
    const applied = run.applied.filter((draft) => run.changed.has(draft.file));
    const notes = policyNotes(policy, plugin, applied);
    return { ...fixed.value, airlockPlacement: withNotes(placement, notes) };
  });

function errorsOf(run: CodemodRun): readonly CodemodWriteError[] {
  const listed = run.files.flatMap((file) => run.errors.get(file) ?? []);
  const helpers = [...run.errors.values()].filter(
    ({ file }) => posix.basename(file) === NO_RETRY_FILE && !run.files.includes(file),
  );
  return [...listed, ...helpers];
}

export const runCodemod = (options: CodemodOptions, ports: Ports): Op<CodemodResult> =>
  op('runCodemod')(async (ctx): Promise<CodemodResult> => {
    const { cwd, ruleOptions = {} } = options;
    const plugin = options.plugin ?? (await loadDefaultPlugin());
    const rules = buildRules(plugin, ruleOptions);
    const hints = await ctx.use(readHints(cwd, options.files, ports));
    const perFile = hintEntries(hints, ruleOptions, rules);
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
      ruleOptions,
      channel,
      errors: new Map(),
      changed: new Set(),
      applied: [],
    };
    const active = await activeFiles(run, options.files, options.only);
    const before = new Map<string, string>();
    for (const file of active) before.set(file, await ctx.use(readOrEmpty(run, file)));

    const policy = await ctx.use(readAirlockPolicy(cwd, active, ports));
    const placing = fixAndPlace(run, active, options.maxPasses ?? DEFAULT_MAX_PASSES, policy);
    const { passes, residual, maxPassesReached, airlockPlacement } = await ctx.use(
      provide(placing, { ids: cryptoIds }),
    );

    const written = airlockPlacement?.written ?? [];
    const { formatter, formatError } = await ctx.use(
      tidyChanged(cwd, [...run.changed, ...written], ports, (file, cause) => {
        failFile(run, file, cause);
      }),
    );
    const idempotentMarks = await ctx.use(readMarks(cwd, before, run.changed, ports));

    return {
      passes,
      formatter,
      idempotentMarks,
      ...(formatError === undefined ? {} : { formatError }),
      changedFiles: options.files.filter((file) => run.changed.has(file)),
      residual,
      applied: run.applied.filter((draft) => run.changed.has(draft.file)),
      maxPassesReached,
      ...(airlockPlacement === undefined ? {} : { airlockPlacement }),
      errors: errorsOf(run),
    };
  });
