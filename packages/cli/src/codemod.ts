import { matchesGlob, relative, resolve, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { writeAtomic } from './atomic-write.ts';
import {
  scanClockRuntimeFactories,
  scanFactoryMapImports,
  scanGenOpImports,
  scanImporters,
  scanMemoReads,
  scanOpImports,
  scanPlainDepsImports,
  scanServiceImports,
} from './compose/importers.ts';
import { idempotentCalls, retryCalls } from './idempotent-marks.ts';
import { loadMappingTable, loadMessageKeyWins, loadMessageKeys } from './mapping-table.ts';
import type { Ports } from './ports.ts';
import { formatFiles, mergeImports } from './tidy.ts';
import type { FormatOutcome, FormatterName } from './tidy.ts';
import type { IdempotentMark, SiteDraft } from './types.ts';

/** Upper bound of fix passes when the caller gives none. */
export const DEFAULT_MAX_PASSES = 10;

/** Namespace under which the plugin is registered while the codemod runs. */
const PLUGIN_NAMESPACE = 'be';

/** Prefix of the rules the codemod switches on. */
const MIGRATE_PREFIX = 'migrate-';

/** Options of one codemod run. Paths are relative to `cwd` and use `/`. */
export interface CodemodOptions {
  readonly cwd: string;
  readonly files: readonly string[];
  /** Keep only the files matching this glob (`--only`). */
  readonly only?: string;
  readonly maxPasses?: number;
  /** Per-rule options, keyed by rule name without the plugin prefix. */
  readonly ruleOptions?: Readonly<Record<string, unknown>>;
  /** Plugin whose `migrate-*` rules run at `error`; defaults to `@better-effect/lint`. */
  readonly plugin?: ESLint.Plugin;
}

/** Options one file gets from the importer scan, keyed by rule name without the plugin prefix. */
export type FileHintOptions = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

/** Rule that takes the provided-deps hint; it fixes the module that exports the layer factory. */
const SERVICES_RULE = 'migrate-services';
/** Rule that takes the clock runtime import hint: it passes the fixture clock to the factory (T-1360). */
const TIME_RULE = 'migrate-time';

/** Rule that takes the factory map hint and the op hint; both are read again before every pass, because earlier passes make the factory maps (T-1361) and the ops (T-1410). */
const RUN_RULE = 'migrate-run';
/** Rule that takes the memo hint; it fixes the module that reads the memo, by its local name. */
const CACHE_RULE = 'migrate-cache';
/** Rule that takes the same memo hint to build the op generic from the memo, not from the read (T-1261). */
const GEN_RULE = 'migrate-gen';

/** Per-file rule options derived from how the given sources (absolute posix path to text) import each other. */
export function hintRuleOptions(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, FileHintOptions> {
  const options = new Map<string, Record<string, Readonly<Record<string, readonly string[]>>>>();
  const entry = (file: string): Record<string, Readonly<Record<string, readonly string[]>>> => {
    const found = options.get(file) ?? {};
    options.set(file, found);
    return found;
  };
  for (const [file, hints] of scanImporters(sources)) {
    if (hints.providedDepsExports.length > 0) {
      entry(file)[SERVICES_RULE] = {
        providedDepsExports: hints.providedDepsExports,
      };
    }
  }
  for (const [file, plainDepsImports] of scanPlainDepsImports(sources)) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      plainDepsImports,
    };
  }
  for (const [file, found] of scanServiceImports(sources)) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      ...(found.staticLayerImports.length > 0
        ? { staticLayerImports: found.staticLayerImports }
        : {}),
      serviceImports: found.serviceImports,
    };
  }
  const clockRuntime = scanClockRuntimeFactories(sources);
  for (const [file, names] of clockRuntime.exports) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      clockRuntimeExports: names,
    };
  }
  for (const [file, names] of clockRuntime.imports) {
    entry(file)[TIME_RULE] = { runtimeFactoryImports: names };
  }
  for (const [file, names] of scanMemoReads(sources)) {
    if (names.length > 0) {
      entry(file)[CACHE_RULE] = { memoExports: names };
      entry(file)[GEN_RULE] = { memoExports: names };
    }
  }
  return new Map(
    [...options.keys()]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((file) => [file, options.get(file) ?? {}]),
  );
}

/**
 * The hints of the pass per listed file: the run rule keeps what the scans found, and migrate-gen is told the relative
 * imports of each file that it may read as ops (also none) over the start hints. An import that is left out was seen to be
 * a plain Effect-returning function, so its site waits; every import the scan cannot see stays listed (T-1580).
 */
function withGenOpImports(
  cwd: string,
  listed: readonly string[],
  found: ReadonlyMap<string, Record<string, readonly string[]>>,
  readable: ReadonlyMap<string, readonly string[]>,
  base: ReadonlyMap<string, FileHintOptions>,
): ReadonlyMap<string, FileHintOptions> {
  const entries = new Map<string, FileHintOptions>();
  for (const absolute of listed) {
    const file = toRelative(cwd, absolute);
    const run = found.get(file);
    entries.set(file, {
      ...(run === undefined ? {} : { [RUN_RULE]: run }),
      [GEN_RULE]: {
        ...base.get(file)?.[GEN_RULE],
        opImports: readable.get(absolute) ?? [],
      },
    });
  }
  return entries;
}

/** The text of every listed file that exists, keyed by its absolute path with `/` separators. */
async function readListedTexts(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const file of files) {
    const absolute = resolve(cwd, file);
    const text = await ports.fs.readText(absolute).catch(() => undefined);
    if (text !== undefined) texts.set(absolute.split(sep).join('/'), text);
  }
  return texts;
}

/**
 * The hints that are read again before every pass, of every listed file as its current text reads, keyed by relative
 * path: the factory map hint (T-1361) and the op hint (T-1410). Both depend on what earlier passes made of the exporting
 * module: a layer becomes a factory map, a generator becomes `op(...)`.
 */
async function readFactoryHints(
  cwd: string,
  files: readonly string[],
  ports: Ports,
  base: ReadonlyMap<string, FileHintOptions> = new Map(),
): Promise<ReadonlyMap<string, FileHintOptions>> {
  const texts = await readListedTexts(cwd, files, ports);
  const found = new Map<string, Record<string, readonly string[]>>();
  const add = (absolute: string, key: string, names: readonly string[]): void => {
    const file = toRelative(cwd, absolute);
    found.set(file, { ...found.get(file), [key]: names });
  };
  for (const [absolute, names] of scanFactoryMapImports(texts))
    add(absolute, 'factoryMapImports', names);
  const ops = scanOpImports(texts);
  const genOps = scanGenOpImports(texts);
  for (const [absolute, names] of ops) add(absolute, 'opImports', names);
  return withGenOpImports(cwd, [...texts.keys()], found, genOps, base);
}

/** A file the codemod could not read, parse or write. */
export interface CodemodWriteError {
  readonly file: string;
  readonly message: string;
}

/** Outcome of a codemod run. */
export interface CodemodResult {
  /** Number of passes that ran (the last one may have changed nothing). */
  readonly passes: number;
  readonly changedFiles: readonly string[];
  readonly residual: readonly SiteDraft[];
  /** Sites a migrate rule offered a fix for in the first pass (the rewrites); optional so fake results may omit it. */
  readonly applied?: readonly SiteDraft[];
  /** Every `idempotent(...)` the codemod wrote (SP-17); optional so fake results may omit it. */
  readonly idempotentMarks?: readonly IdempotentMark[];
  readonly maxPassesReached: boolean;
  readonly errors: readonly CodemodWriteError[];
  /** Formatter that ran over the changed files; `none` when the project has none. Optional so fake results may omit it. */
  readonly formatter?: FormatterName;
  /** Why the formatter failed; the files keep their merged, unformatted text. */
  readonly formatError?: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value) && isRecord(value['rules']);
}

class LintPluginMissing extends NamedError('LintPluginMissing')<{ readonly message: string }> {}

class CodemodFileError extends NamedError('CodemodFileError')<{
  readonly message: string;
  readonly file: string;
}> {}

/** The workspace lint plugin: its `plugin` or default export, or the bare `rules` map. */
export async function loadDefaultPlugin(): Promise<ESLint.Plugin> {
  const loaded: unknown = await import('@better-effect/lint');
  if (isRecord(loaded)) {
    for (const candidate of [loaded['plugin'], loaded['default'], loaded]) {
      if (isPlugin(candidate)) return candidate;
    }
  }
  throw new LintPluginMissing({
    message: '@better-effect/lint exports no plugin with rules; pass `plugin` explicitly',
  });
}

/** Matches a module specifier of `effect`, `effect/*` or `@effect/*` in an import, export-from, dynamic import or require. */
const EFFECT_SPECIFIER = /['"](?:effect|effect\/[^'"]*|@effect\/[^'"]*)['"]/u;

/** True when the file names an Effect module; a file that does not has nothing to migrate, so a parse error in it is no codemod failure (T-1281). */
async function usesEffect(path: string, ports: Ports): Promise<boolean> {
  const text = await ports.fs.readText(path).catch(() => undefined);
  return text !== undefined && EFFECT_SPECIFIER.test(text);
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Path relative to `cwd`, with `/` separators. */
function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

/** First back-quoted token of a diagnostic message; names a module or API, not always a mapping key. */
function quotedToken(message: string): string | undefined {
  return /`([^`]+)`/.exec(message)?.[1];
}

/** Offset of a 1-based line and column inside `text`. */
function offsetOf(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return offset + column - 1;
}

/** Matches the `Module.member` an expression starts with. */
const LEADING_MEMBER = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)/;

/** The mapping key of a site, read from the source text where the rule reported it (the message may quote the replacement instead); `undefined` when the text names no mapped member. */
function keyFromSource(
  text: string,
  message: Linter.LintMessage,
  known: ReadonlyMap<string, unknown>,
): string | undefined {
  const start = offsetOf(text, message.line, message.column);
  const match = LEADING_MEMBER.exec(text.slice(start, start + 120));
  const key = match === null ? undefined : `${match[1] ?? ''}.${match[2] ?? ''}`;
  return key !== undefined && known.has(key) ? key : undefined;
}

/** The lint facts that turn a diagnostic into a mapping key. */
interface KeyChannel {
  readonly rows: ReadonlyMap<string, unknown>;
  /** `<rule>/<messageId>` to key, for reports that sit on no `Module.member` text. */
  readonly messageKeys: ReadonlyMap<string, string>;
  /** `<rule>/<messageId>` whose key is taken from `messageKeys` even where the source text names another row (T-1415). */
  readonly messageKeyWins: ReadonlySet<string>;
}

/** Mapping key of a diagnostic: the key of its rule message where the message wins, else the member at its location, else the key of its message; `undefined` when no mapping row is behind it (message text is never read). */
function siteKey(
  text: string,
  message: Linter.LintMessage,
  channel: KeyChannel,
): string | undefined {
  const id = `${ruleName(message.ruleId ?? '')}/${message.messageId ?? ''}`;
  const viaMessage = channel.messageKeys.get(id);
  const messageRow =
    viaMessage !== undefined && channel.rows.has(viaMessage) ? viaMessage : undefined;
  if (messageRow !== undefined && channel.messageKeyWins.has(id)) return messageRow;
  return keyFromSource(text, message, channel.rows) ?? messageRow;
}

function ruleName(ruleId: string): string {
  const prefix = `${PLUGIN_NAMESPACE}/`;
  return ruleId.startsWith(prefix) ? ruleId.slice(prefix.length) : ruleId;
}

function draftOf(file: string, message: Linter.LintMessage, key?: string): SiteDraft {
  return {
    rule: ruleName(message.ruleId ?? ''),
    messageId: message.messageId ?? '',
    file,
    line: message.line,
    column: message.column,
    key,
    message: message.message,
  };
}

/** Options the codemod gives a rule when the caller gives none: a rewritten tag switch is closed with an exhaustive default (T-1598). */
const DEFAULT_RULE_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'migrate-tagged-error': { closeTagSwitch: true },
};

/** The hint options of a rule laid over the codemod defaults, so a hint never drops a default it does not mention. */
function optionsFor(name: string, hint: unknown): unknown {
  const defaults = DEFAULT_RULE_OPTIONS[name];
  if (defaults === undefined) return hint;
  if (hint === undefined) return defaults;
  return typeof hint === 'object' && hint !== null && !Array.isArray(hint)
    ? { ...defaults, ...hint }
    : hint;
}

function buildRules(
  plugin: ESLint.Plugin,
  ruleOptions: Readonly<Record<string, unknown>>,
): Linter.RulesRecord {
  const rules: Linter.RulesRecord = {};
  for (const name of Object.keys(plugin.rules ?? {})) {
    if (!name.startsWith(MIGRATE_PREFIX)) continue;
    const options = optionsFor(name, ruleOptions[name]);
    rules[`${PLUGIN_NAMESPACE}/${name}`] = options === undefined ? 'error' : ['error', options];
  }
  return rules;
}

/** Escapes the glob characters of a literal relative path. */
function literalGlob(file: string): string {
  return file.replace(/[\\*?[\]{}()!+@]/gu, (char) => `\\${char}`);
}

/** One flat-config entry per hinted file; the hint is merged over the run-wide options of the rule. */
function hintEntries(
  hints: ReadonlyMap<string, FileHintOptions>,
  ruleOptions: Readonly<Record<string, unknown>>,
  rules: Linter.RulesRecord,
): Linter.Config[] {
  return [...hints].flatMap(([file, byRule]) => {
    const fileRules: Linter.RulesRecord = {};
    for (const [rule, hint] of Object.entries(byRule)) {
      const id = `${PLUGIN_NAMESPACE}/${rule}`;
      if (rules[id] === undefined) continue;
      const base = ruleOptions[rule];
      fileRules[id] = ['error', isRecord(base) ? { ...base, ...hint } : hint];
    }
    return Object.keys(fileRules).length === 0
      ? []
      : [{ files: [literalGlob(file)], rules: fileRules }];
  });
}

function createEslint(
  cwd: string,
  plugin: ESLint.Plugin,
  rules: Linter.RulesRecord,
  fix: boolean,
  perFile: readonly Linter.Config[] = [],
): ESLint {
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    ignore: false,
    fix,
    overrideConfig: [
      {
        files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
        plugins: { [PLUGIN_NAMESPACE]: plugin },
        rules,
        languageOptions: {
          parser,
          parserOptions: { projectService: true, tsconfigRootDir: cwd },
        },
      },
      ...perFile,
    ],
  });
}

/** Reads every listed file that exists (absolute path to text) and turns the importer scan into per-file entries keyed by relative path. */
async function readHints(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<ReadonlyMap<string, FileHintOptions>> {
  const texts = await readListedTexts(cwd, files, ports);
  const hints = new Map<string, FileHintOptions>();
  for (const [absolute, options] of hintRuleOptions(texts)) {
    hints.set(toRelative(cwd, absolute), options);
  }
  return hints;
}

/** Merges same-module imports in every changed file, then formats those files with the project's own formatter. */
async function tidyChanged(
  cwd: string,
  files: readonly string[],
  ports: Ports,
  fail: (file: string, cause: unknown) => void,
): Promise<FormatOutcome> {
  const tidied: string[] = [];
  for (const file of files) {
    try {
      const current = await ports.fs.readText(resolve(cwd, file));
      const merged = mergeImports(current);
      if (merged !== current) await writeAtomic(ports, resolve(cwd, file), merged);
      tidied.push(file);
    } catch (cause) {
      fail(file, cause);
    }
  }
  return formatFiles(cwd, tidied, ports);
}

/** The `idempotent(` calls the run wrote (SP-17): read from the final text of each changed file, since the schedule rule marks a retry inside one of the engine's own passes, after the operand has been rewritten. The old retry is the original text of the retry at the same position among the file's retry calls; empty when the retry calls no longer pair one to one. */
async function readMarks(
  cwd: string,
  before: ReadonlyMap<string, string>,
  changed: ReadonlySet<string>,
  ports: Ports,
): Promise<readonly IdempotentMark[]> {
  const marks: IdempotentMark[] = [];
  for (const file of [...changed].sort()) {
    const text = await ports.fs.readText(resolve(cwd, file)).catch(() => '');
    const calls = idempotentCalls(text);
    if (calls.length === 0) continue;
    const after = retryCalls(text);
    const olds = retryCalls(before.get(file) ?? '');
    const paired = after.length === olds.length;
    const wrapped = after.flatMap((retry, index) =>
      retry.marked ? [olds[index]?.text ?? ''] : [],
    );
    calls.forEach((call, index) => {
      marks.push({
        file,
        line: call.line,
        op: call.op,
        oldRetry: paired && wrapped.length === calls.length ? (wrapped[index] ?? '') : '',
      });
    });
  }
  return marks;
}

/** What one codemod run shares between its phases. */
interface CodemodRun {
  readonly cwd: string;
  readonly ports: Ports;
  readonly plugin: ESLint.Plugin;
  readonly rules: Linter.RulesRecord;
  readonly perFile: readonly Linter.Config[];
  /** The hints read at the start; the late hints of a pass keep the options of a rule they extend. */
  readonly hints: ReadonlyMap<string, FileHintOptions>;
  /** Every listed file, also those that --only leaves unrewritten (the factory map hint reads them all). */
  readonly files: readonly string[];
  readonly ruleOptions: Readonly<Record<string, unknown>>;
  readonly channel: KeyChannel;
  readonly errors: Map<string, CodemodWriteError>;
  readonly changed: Set<string>;
  /** Sites a rule offered a fix for, from every pass (each listed once). */
  readonly applied: SiteDraft[];
}

/** The per-file configs of one pass: the hints of the start plus the factory map hint of the files as they read now. */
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

/** The listed files that pass `--only` and exist; a missing one is an error entry. */
async function activeFiles(
  run: CodemodRun,
  files: readonly string[],
  only: string | undefined,
): Promise<string[]> {
  const active: string[] = [];
  for (const file of files) {
    if (only !== undefined && !matchesGlob(file, only)) continue;
    if (await run.ports.fs.exists(resolve(run.cwd, file))) active.push(file);
    else failFile(run, file, new CodemodFileError({ message: `file not found: ${file}`, file }));
  }
  return active;
}

async function readOrEmpty(run: CodemodRun, file: string): Promise<string> {
  return run.ports.fs.readText(resolve(run.cwd, file)).catch(() => '');
}

/** The text a diagnostic covers (the rest of its line when the rule gave no end): it names a site when the position moves between passes. */
function coveredText(text: string, message: Linter.LintMessage): string {
  const start = offsetOf(text, message.line, message.column);
  const lineEnd = text.indexOf('\n', start);
  const end =
    message.endLine === undefined || message.endColumn === undefined
      ? lineEnd < 0
        ? text.length
        : lineEnd
      : offsetOf(text, message.endLine, message.endColumn);
  return text.slice(start, Math.max(start, end));
}

/** Identity of a site across passes: its file, rule, message and the text it covers (never a position, which a rewrite elsewhere in the file moves). */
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

/** Every site a rule would rewrite in the text a pass starts from (they are what the report lists as applied). A site that the previous pass already listed and that is still there (the same identity, counted by multiplicity) is not listed again. Returns the identity counts of this pass. */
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

/** What one linted file leaves behind after a fix pass. */
interface FileOutcome {
  readonly failed: boolean;
  readonly fixed: boolean;
  readonly residual: readonly SiteDraft[];
}

/** The leftover diagnostics of a file as drafts; positions refer to the fixed text. */
async function residualOf(
  run: CodemodRun,
  file: string,
  result: ESLint.LintResult,
): Promise<SiteDraft[]> {
  const left = result.messages.filter((message) => message.ruleId !== null);
  if (left.length === 0) return [];
  const leftText = result.output ?? (await readOrEmpty(run, file));
  // A leftover diagnostic that maps to no row keeps the token its message quotes (a module such as `pipe`).
  return left.map((message) =>
    draftOf(file, message, siteKey(leftText, message, run.channel) ?? quotedToken(message.message)),
  );
}

/** Writes the fixed text when it differs from the file; false when reading or writing failed. */
async function writeFixed(run: CodemodRun, file: string, output: string): Promise<boolean> {
  try {
    const path = resolve(run.cwd, file);
    const current = await run.ports.fs.readText(path);
    if (output !== current) {
      await writeAtomic(run.ports, path, output);
      run.changed.add(file);
    }
    return true;
  } catch (cause) {
    failFile(run, file, cause);
    return false;
  }
}

async function fixFile(run: CodemodRun, result: ESLint.LintResult): Promise<FileOutcome> {
  const file = toRelative(run.cwd, result.filePath);
  const fatal = result.messages.find((message) => message.fatal === true);
  if (fatal !== undefined) {
    if (await usesEffect(resolve(run.cwd, file), run.ports)) {
      failFile(
        run,
        file,
        new CodemodFileError({
          message: `${fatal.message} (${String(fatal.line)}:${String(fatal.column)})`,
          file,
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

/** One fix pass over the active files. */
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

/** Fix passes until one changes nothing, the passes run out, or no file is left. */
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

/** Runs the migrate rules with `fix: true` to a fixpoint and writes every changed file atomically through `ports.fs`. */
export async function runCodemod(options: CodemodOptions, ports: Ports): Promise<CodemodResult> {
  const { cwd } = options;
  const plugin = options.plugin ?? (await loadDefaultPlugin());
  const rules = buildRules(plugin, options.ruleOptions ?? {});
  // Hints come from every listed file, also those that --only leaves unrewritten.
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

  const { formatter, formatError } = await tidyChanged(
    cwd,
    [...run.changed],
    ports,
    (file, cause) => {
      failFile(run, file, cause);
    },
  );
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
