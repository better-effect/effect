import { existsSync, readFileSync, realpathSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import process, { argv, cwd, env } from 'node:process';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import local from '../lint-local/local.plugin.ts';
import {
  DEFAULT_BASE,
  GUEST_GIT_DIR,
  changedFiles,
  inScope,
  sweepRange,
} from '@better-effect/tools-changed-files/changed-files';
import type { SweepRange } from '@better-effect/tools-changed-files/changed-files';
import { EXIT_FINDINGS, EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import type { Environment } from '@better-effect/tools-changed-files/pr-identity';
import { CHANGED_LINT_SCOPE } from '../config/changed-lint/scope.ts';
import { oxlintDirectiveSet } from './changed-lint-oxlint-directives.ts';
import { publicExportsOf } from './changed-lint-public.ts';
import { pagePathsOf } from './changed-lint-pages.ts';
import { changedBlocks, changedHints, changedSet } from './changed-lint-rules.ts';
import {
  OXLINT_SUFFIX,
  SWEEP_TRAILER,
  createSweeper,
  missingFixOf,
  settled,
  verifySweeps,
} from './changed-lint-sweep.ts';
import type { Outcome } from './changed-lint-sweep.ts';
import { isRecordOrArray } from '@better-effect/kernel/guards';

const NAME = 'changed-lint';
const NOT_ENFORCED = `${NAME}: not enforced until packages/kernel is on the base (DL-224)`;
const BASE_FLAG = '--base';
const FILES_FLAG = '--files';
const SWEEP_FLAG = '--sweep';
const OXLINT_SWEEP_FLAG = '--sweep-oxlint';
const GUEST_FLAG = '--guest-git-dir';
const USAGE = `${NAME}: usage: node --conditions=@better-effect/source tools/scripts/changed-lint.ts [${GUEST_FLAG} <git dir>] [${BASE_FLAG} <ref>] | ${FILES_FLAG} <file>... | ${SWEEP_FLAG} <rule id> <file>... | ${OXLINT_SWEEP_FLAG} <rule id> <file>...`;
const CONFIG_FILE = 'eslint.config.ts';
const OWN_ROOT = path.resolve(import.meta.dirname, '../..');
const LINT_ENTRY = path.join(OWN_ROOT, 'packages/lint/src/lint.plugin.ts');

type Configured =
  | {
      readonly ok: true;
      readonly changed: Pass;
    }
  | { readonly ok: false; readonly reason: string };

interface Place {
  readonly root: string;
  readonly configRoot: string;
  readonly environment: Environment;
}

interface Pass extends Place {
  readonly config: readonly Linter.Config[];
  readonly hints: Readonly<Record<string, string>>;
}

interface Linted {
  readonly code: number;
  readonly remaining: readonly string[];
}

interface Target {
  readonly file: string;
  readonly target: string;
}

type Command =
  | { readonly kind: 'base'; readonly base: string }
  | { readonly kind: 'files'; readonly files: readonly string[] }
  | { readonly kind: 'sweep'; readonly rule: string; readonly files: readonly string[] };

interface LintEntry {
  readonly default: ESLint.Plugin;
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function refuse(reason: string): number {
  process.stderr.write(`${NAME}: ${reason}; nothing was linted\n`);
  return EXIT_SETUP;
}

function baseOf(args: readonly string[]): string | undefined {
  if (args.length === 0) return DEFAULT_BASE;
  const [flag, ref, ...rest] = args;
  if (flag !== BASE_FLAG || ref === undefined || rest.length > 0) return undefined;
  return ref.startsWith('-') ? undefined : ref;
}

async function load(file: string): Promise<unknown> {
  const noteExit = (status: number): void => {
    writeSync(process.stderr.fd, `${NAME}: ${file} did not load; nothing was linted\n`);
    if (status === 0) process.exitCode = EXIT_SETUP;
  };
  process.once('exit', noteExit);
  const loaded: unknown = await import(pathToFileURL(file).href);
  process.off('exit', noteExit);
  return loaded;
}

function isConfigList(value: unknown): value is readonly Linter.Config[] {
  return Array.isArray(value) && value.every(isRecordOrArray);
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecordOrArray(value) && isRecordOrArray(value['rules']);
}

function isLintEntry(value: unknown): value is LintEntry {
  return isRecordOrArray(value) && isPlugin(value['default']);
}

function position({ line = 0, column = 0 }: Partial<Linter.LintMessage>): string {
  return `${String(line)}:${String(column)}`;
}

function report(pass: Pass, results: readonly ESLint.LintResult[]): readonly string[] {
  return results.flatMap(({ filePath, messages }) => {
    const file = path.relative(pass.root, filePath);
    return messages.map((found) => {
      const text = found.message.replaceAll(/\s*\n\s*/g, ' ');
      const hint = found.ruleId === null ? undefined : pass.hints[found.ruleId];
      const line = `${file}:${position(found)} ${found.ruleId ?? 'parse'} ${text}`;
      return hint === undefined ? line : `${line} ${hint}`;
    });
  });
}

async function configOf(place: Place): Promise<Configured> {
  const { root, configRoot } = place;
  const configFile = path.join(configRoot, CONFIG_FILE);
  if (!existsSync(configFile)) return { ok: false, reason: `${configFile} is missing` };
  const base: unknown = Reflect.get(Object(await load(configFile)), 'default');
  if (!isConfigList(base)) {
    return { ok: false, reason: `${configFile} has no config array as its default export` };
  }
  const entry = await load(LINT_ENTRY);
  if (!isLintEntry(entry) || !isPlugin(local)) {
    return {
      ok: false,
      reason: `the rule plugins of ${LINT_ENTRY} and tools/lint-local cannot be read`,
    };
  }
  const sources = {
    ours: entry.default,
    local,
    publicExports: publicExportsOf(root),
    pagePaths: pagePathsOf(root),
  };
  const blocks = await changedBlocks([]);
  const hints = await changedHints();
  const rules = changedSet({ ...sources, blocks });
  const directives = oxlintDirectiveSet();
  return {
    ok: true,
    changed: { ...place, config: [...base, ...rules, ...directives], hints },
  };
}

async function lint(pass: Pass, files: readonly string[]): Promise<number> {
  if (files.length === 0) {
    say(`${NAME}: 0 files, 0 findings`);
    return 0;
  }
  const eslint = new ESLint({
    cwd: pass.root,
    overrideConfigFile: true,
    overrideConfig: [...pass.config],
  });
  const findings = report(pass, await eslint.lintFiles([...files]));
  for (const finding of findings) say(finding);
  say(`${NAME}: ${String(files.length)} files, ${String(findings.length)} findings`);
  return findings.length === 0 ? 0 : EXIT_FINDINGS;
}

async function lintChanged(
  pass: Pass,
  range: SweepRange,
  files: readonly string[],
): Promise<Outcome<Linted>> {
  if (files.length === 0) {
    say(`${NAME}: 0 files`);
    return { ok: true, value: { code: 0, remaining: [] } };
  }
  const { root, environment } = pass;
  const sweeper = createSweeper(pass.config, root, pass.configRoot);
  const verified = await verifySweeps({ root, range, environment, sweeper }, files);
  if (!verified.ok) return verified;
  const { notices, failures, remaining } = verified.value;
  for (const line of [...notices, ...failures]) say(line);
  const code = await lint(pass, remaining);
  return { ok: true, value: { code: failures.length > 0 ? EXIT_FINDINGS : code, remaining } };
}

function isOutside(root: string, target: string): boolean {
  const inside = path.relative(root, target);
  return inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside);
}

function targetsOf(root: string, files: readonly string[]): Outcome<readonly Target[]> {
  const outsideOf = (file: string): Outcome<readonly Target[]> => ({
    ok: false,
    reason: `${file} is outside the repository`,
  });
  const named = files.find((file) => isOutside(root, path.resolve(root, file)));
  if (named !== undefined) return outsideOf(named);
  const missing = files.find((file) => !existsSync(path.join(root, file)));
  if (missing !== undefined) return { ok: false, reason: `${missing} does not exist` };
  const base = realpathSync(root);
  const resolved = files.map((file) => ({ file, target: realpathSync(path.join(root, file)) }));
  const escaped = resolved.find(({ target }) => isOutside(base, target));
  if (escaped !== undefined) return outsideOf(escaped.file);
  const value = resolved.map(({ target }) => ({ file: path.relative(base, target), target }));
  return { ok: true, value };
}

async function countFiles(place: Place, files: readonly string[]): Promise<number> {
  const { root } = place;
  const targets = targetsOf(root, files);
  if (!targets.ok) return refuse(targets.reason);
  const ordered = [...new Map(targets.value.map(({ file, target }) => [target, file]))];
  const outside = ordered.find(([, file]) => !inScope(file, CHANGED_LINT_SCOPE));
  if (outside !== undefined) return refuse(`${outside[1]} is outside the changed-lint scope`);
  const configured = await configOf(place);
  if (!configured.ok) return refuse(configured.reason);
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [...configured.changed.config],
  });
  const results = await eslint.lintFiles(ordered.map(([target]) => target));
  const counts = new Map(results.map(({ filePath, messages }) => [filePath, messages.length]));
  for (const [target, file] of ordered) {
    say(`${NAME}: ${file} ${String(counts.get(target) ?? 0)} findings`);
  }
  return 0;
}

async function sweepFiles(place: Place, rule: string, files: readonly string[]): Promise<number> {
  const { root, configRoot } = place;
  const configured = await configOf(place);
  if (!configured.ok) return refuse(configured.reason);
  const sweeper = createSweeper(configured.changed.config, root, configRoot);
  const targets = targetsOf(root, files);
  if (!targets.ok) return refuse(targets.reason);
  for (const { file } of targets.value) {
    const fixable = settled(await sweeper.hasAutofix(file, rule));
    if (!fixable.ok) return refuse(fixable.reason);
    if (!fixable.value) {
      process.stderr.write(`${NAME}: ${SWEEP_TRAILER} ${rule}: ${missingFixOf(rule)}\n`);
      return EXIT_SETUP;
    }
  }
  let rewritten = 0;
  for (const { file, target } of targets.value) {
    const text = readFileSync(target, 'utf8');
    const swept = settled(await sweeper.sweptText(file, rule, text));
    if (!swept.ok) return refuse(swept.reason);
    if (swept.value === text) continue;
    writeFileSync(target, swept.value);
    rewritten += 1;
  }
  say(
    `${NAME}: ${SWEEP_TRAILER} ${rule}: rewrote ${String(rewritten)} of ${String(files.length)} files; commit them with the trailer "${SWEEP_TRAILER}: ${rule}"`,
  );
  return 0;
}

function commandOf(args: readonly string[]): Command | undefined {
  const [flag, rule, ...files] = args;
  if (flag === FILES_FLAG) {
    return rule === undefined ? undefined : { kind: 'files', files: [rule, ...files] };
  }
  if (flag === SWEEP_FLAG || flag === OXLINT_SWEEP_FLAG) {
    if (rule === undefined || files.length === 0) return undefined;
    const entry = flag === OXLINT_SWEEP_FLAG ? `${rule}${OXLINT_SUFFIX}` : rule;
    return { kind: 'sweep', rule: entry, files };
  }
  const base = baseOf(args);
  return base === undefined ? undefined : { kind: 'base', base };
}

async function lintRun(place: Place, range: SweepRange, files: readonly string[]): Promise<number> {
  if (files.length === 0) {
    say(`${NAME}: 0 files, 0 findings`);
    return 0;
  }
  const configured = await configOf(place);
  if (!configured.ok) return refuse(configured.reason);
  const outcome = await lintChanged(configured.changed, range, files);
  if (!outcome.ok) return refuse(outcome.reason);
  return outcome.value.code;
}

async function changedRun(place: Place, base: string): Promise<number> {
  const { root, environment } = place;
  const range = sweepRange(root, base, environment);
  if (!range.ok) return refuse(range.reason);
  const { base: from, head, queue } = range.range;
  const changed = queue
    ? changedFiles(root, from, environment, { scope: CHANGED_LINT_SCOPE, head })
    : changedFiles(root, base, environment, { scope: CHANGED_LINT_SCOPE });
  if (!changed.ok) return refuse(changed.reason);
  if (!changed.enforced) {
    say(NOT_ENFORCED);
    return 0;
  }
  return await lintRun(place, range.range, changed.files);
}

async function main(args: readonly string[], root: string): Promise<number> {
  const [flag, gitDir = '', ...rest] = args;
  const guest = flag === GUEST_FLAG;
  const command = guest && gitDir === '' ? undefined : commandOf(guest ? rest : args);
  if (command === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT_SETUP;
  }
  const place: Place = guest
    ? { root, configRoot: OWN_ROOT, environment: { ...env, [GUEST_GIT_DIR]: gitDir } }
    : { root, configRoot: root, environment: env };
  if (command.kind === 'sweep') return await sweepFiles(place, command.rule, command.files);
  if (command.kind === 'files') return await countFiles(place, command.files);
  return await changedRun(place, command.base);
}

process.exitCode = await main(argv.slice(2), cwd());
