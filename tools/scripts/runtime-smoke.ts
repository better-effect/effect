import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process, { argv, cwd, env } from 'node:process';
import { pathToFileURL } from 'node:url';
import { DEFAULT_PACKAGES_ROOT, listPublishable } from './pack-offline.ts';
import type { PackageDir } from './pack-offline.ts';
import { isUnknownList } from '@better-effect/tools-io/unknown-list';
import { isRecord, isString, propertyOf } from '@better-effect/kernel/guards';

export const SMOKE_TIMEOUT_MS = 60_000;

export const STAGE_PREFIX = 'runtime-smoke-';

export const OP_PACKAGE = '@better-effect/core';

export const PROBE_FILE = 'runtime-smoke-probe.ts';

export const PROBE_DONE = 'runtime-smoke-probe: done';

const NAME = 'runtime-smoke';
const ROOT_SUBPATH = '.';
const PUBLISH_FIELD = 'publishConfig';
const TYPES_CONDITION = 'types';
const JAVASCRIPT_FILE = Object.freeze(/\.[cm]?js$/);
const DEPENDENCY_FIELDS = Object.freeze([
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
]);
const ERROR_LINES = 5;
const MAX_OUTPUT_BYTES = 16_777_216;
const EXIT_FAILED = 1;
const EXIT_SETUP = 2;

export type RuntimeName = 'bun' | 'deno';

export interface Runtime {
  readonly command: string;
  readonly args: readonly string[];
  readonly blocking: boolean;
}

export const RUNTIMES: Readonly<Record<RuntimeName, Runtime>> = Object.freeze({
  bun: Object.freeze({ command: 'bun', args: Object.freeze(['--no-install']), blocking: true }),
  deno: Object.freeze({
    command: 'deno',
    args: Object.freeze([
      'run',
      '--allow-read',
      '--allow-env',
      '--node-modules-dir=manual',
      '--cached-only',
    ]),
    blocking: false,
  }),
});

export interface Entry {
  readonly name: string;
  readonly subpath: string;
  readonly file: string;
}

export interface SmokeOptions {
  readonly timeoutMs?: number;
  readonly githubActions?: boolean;
  readonly stageRoot?: string;
}

export interface SmokeReport {
  readonly lines: readonly string[];
  readonly exitCode: number;
}

type Fields = Readonly<Record<string, unknown>>;

interface Published extends PackageDir {
  readonly manifest: Fields;
  readonly entries: readonly Entry[];
  readonly fromBin: boolean;
}

interface Link {
  readonly name: string;
  readonly sibling: Published | undefined;
  readonly installed: string;
}

interface Stage extends Disposable {
  readonly folder: string;
}

function recordAt(fields: Fields, key: string): Fields {
  const value = fields[key];
  return isRecord(value) ? value : {};
}

function publishedManifest(dir: string): Fields {
  const parsed: unknown = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const manifest = isRecord(parsed) ? parsed : {};
  const fields = Object.entries(manifest).filter(([field]) => field !== PUBLISH_FIELD);
  return { ...Object.fromEntries(fields), ...recordAt(manifest, PUBLISH_FIELD) };
}

function targetsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') return JAVASCRIPT_FILE.test(value) ? [value] : [];
  if (isUnknownList(value)) return value.flatMap(targetsOf);
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([condition, nested]) =>
    condition === TYPES_CONDITION ? [] : targetsOf(nested),
  );
}

function subpathsOf(exported: unknown): readonly (readonly [string, unknown])[] {
  if (isRecord(exported) && Object.keys(exported).every((key) => key.startsWith(ROOT_SUBPATH))) {
    return Object.entries(exported);
  }
  return [[ROOT_SUBPATH, exported]];
}

function binFiles(value: unknown): readonly string[] {
  if (typeof value === 'string') return JAVASCRIPT_FILE.test(value) ? [value] : [];
  if (!isRecord(value)) return [];
  return Object.values(value).flatMap((item) =>
    typeof item === 'string' && JAVASCRIPT_FILE.test(item) ? [item] : [],
  );
}

function publishedPackage({ dir, name }: PackageDir): Published {
  const manifest = publishedManifest(dir);
  const exported = subpathsOf(manifest['exports']).flatMap(([subpath, target]) =>
    [...new Set(targetsOf(target))].map((file) => ({ name, subpath, file: path.join(dir, file) })),
  );
  if (exported.length > 0) return { dir, name, manifest, entries: exported, fromBin: false };
  const entries = [...new Set(binFiles(manifest['bin']))].map((file) => ({
    name,
    subpath: file,
    file: path.join(dir, file),
  }));
  return { dir, name, manifest, entries, fromBin: true };
}

function publishedPackages(root: string): readonly Published[] {
  return listPublishable(path.join(root, DEFAULT_PACKAGES_ROOT)).map(publishedPackage);
}

export function smokeEntries(root: string): readonly Entry[] {
  return publishedPackages(root).flatMap((published) => published.entries);
}

function isOptional(manifest: Fields, name: string): boolean {
  if (Object.hasOwn(recordAt(manifest, 'optionalDependencies'), name)) return true;
  return recordAt(recordAt(manifest, 'peerDependenciesMeta'), name)['optional'] === true;
}

function linksOf(published: Published, packages: readonly Published[]): readonly Link[] {
  const declared = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(recordAt(published.manifest, field)),
  );
  return [...new Set(declared)].map((name) => ({
    name,
    sibling: packages.find((other) => other.name === name),
    installed: path.join(published.dir, 'node_modules', name),
  }));
}

function isLinkable(link: Link): boolean {
  return link.sibling !== undefined || existsSync(link.installed);
}

function dependencyProblems(
  published: Published,
  packages: readonly Published[],
): readonly string[] {
  return linksOf(published, packages)
    .filter((link) => !isLinkable(link) && !isOptional(published.manifest, link.name))
    .map((link) => `${published.name}: the declared dependency ${link.name} is not installed`);
}

function entryProblems(root: string, { name, subpath, file }: Entry): readonly string[] {
  const where = `${name} ${subpath}: ${path.relative(root, file)}`;
  if (file.includes('*')) return [`${where} has a *, so it cannot be probed`];
  if (existsSync(file)) return [];
  return [`${where} is missing; build first with pnpm nx run-many -t build`];
}

function packageProblems(
  root: string,
  published: Published,
  packages: readonly Published[],
): readonly string[] {
  const empty =
    published.entries.length === 0 ? [`${published.name}: no JavaScript entry to probe`] : [];
  return [
    ...empty,
    ...published.entries.flatMap((entry) => entryProblems(root, entry)),
    ...dependencyProblems(published, packages),
  ];
}

function isOpEntry({ name, subpath }: Entry): boolean {
  return name === OP_PACKAGE && subpath === ROOT_SUBPATH;
}

function setupProblems(root: string, packages: readonly Published[]): readonly string[] {
  if (packages.length === 0) return ['no publishable package, so there is nothing to probe'];
  const runnable = packages.some((published) => published.entries.some(isOpEntry));
  const core = runnable ? [] : [`${OP_PACKAGE}: no root entry to run the op probe with`];
  return [...core, ...packages.flatMap((published) => packageProblems(root, published, packages))];
}

function makeStage(stageRoot: string): Stage {
  const folder = realpathSync(mkdtempSync(path.join(stageRoot, STAGE_PREFIX)));
  return {
    folder,
    [Symbol.dispose]: (): void => {
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function modulesFolder(stage: string, { dir }: PackageDir): string {
  return path.join(stage, 'store', path.basename(dir), 'node_modules');
}

function stagedFolder(stage: string, published: PackageDir): string {
  return path.join(modulesFolder(stage, published), published.name);
}

function copyPackage(stage: string, published: Published): void {
  const target = stagedFolder(stage, published);
  mkdirSync(target, { recursive: true });
  const listed = published.manifest['files'];
  if (listed === undefined && published.fromBin) {
    cpSync(published.dir, target, {
      recursive: true,
      filter: (source) => {
        if (source === published.dir) return true;
        const name = path.basename(source);
        if (name === 'node_modules' || name === '.git' || name === '.npmrc') return false;
        if (name === '.env' || name.startsWith('.env.')) return false;
        const stat = lstatSync(source);
        return stat.isDirectory() || stat.isFile();
      },
    });
  }
  const files = isUnknownList(listed) ? listed : [];
  for (const file of files.filter((item) => typeof item === 'string')) {
    const from = path.join(published.dir, file);
    if (existsSync(from)) cpSync(from, path.join(target, file), { recursive: true });
  }
  writeFileSync(path.join(target, 'package.json'), JSON.stringify(published.manifest));
}

function linkDependency(stage: string, published: Published, link: Link): void {
  const at = path.join(modulesFolder(stage, published), link.name);
  mkdirSync(path.dirname(at), { recursive: true });
  const target =
    link.sibling === undefined
      ? realpathSync(link.installed)
      : path.relative(path.dirname(at), stagedFolder(stage, link.sibling));
  symlinkSync(target, at, 'dir');
}

function fillStage(stage: string, packages: readonly Published[]): void {
  writeFileSync(
    path.join(stage, 'package.json'),
    JSON.stringify({ private: true, type: 'module' }),
  );
  copyFileSync(path.join(import.meta.dirname, PROBE_FILE), path.join(stage, PROBE_FILE));
  for (const published of packages) {
    copyPackage(stage, published);
    for (const link of linksOf(published, packages).filter(isLinkable)) {
      linkDependency(stage, published, link);
    }
  }
}

function endingOf(result: SpawnSyncReturns<string>, timeoutMs: number): string {
  if (propertyOf(result.error, 'code', isString) === 'ETIMEDOUT') {
    return `did not finish within ${String(timeoutMs)} ms`;
  }
  const lines = result.stderr.split('\n').filter((line) => line.trim() !== '');
  if (lines.length > 0) {
    return lines
      .slice(0, ERROR_LINES)
      .map((line) => line.trim())
      .join(' | ');
  }
  if (result.error !== undefined) return result.error.message;
  if (result.status === 0) return 'the process ended before the probe finished';
  return `the process ended with ${String(result.status ?? result.signal)}`;
}

interface Probing {
  readonly runtime: Runtime;
  readonly stage: string;
  readonly timeoutMs: number;
}

function probeEntry(
  { runtime, stage, timeoutMs }: Probing,
  published: Published,
  entry: Entry,
): readonly string[] {
  const staged = path.join(
    stagedFolder(stage, published),
    path.relative(published.dir, entry.file),
  );
  const mode = isOpEntry(entry) ? 'op' : 'import';
  const args = [path.join(stage, PROBE_FILE), pathToFileURL(staged).href, PROBE_DONE, mode];
  const result = spawnSync(runtime.command, [...runtime.args, ...args], {
    cwd: stage,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
  if (result.status === 0 && result.stdout.split('\n').includes(PROBE_DONE)) return [];
  return [`${entry.name} ${entry.subpath}: ${endingOf(result, timeoutMs)}`];
}

function failuresOf(
  runtime: Runtime,
  packages: readonly Published[],
  timeoutMs: number,
  stageRoot: string,
): readonly string[] {
  using stage = makeStage(stageRoot);
  fillStage(stage.folder, packages);
  const probing = { runtime, stage: stage.folder, timeoutMs };
  return packages.flatMap((published) =>
    published.entries.flatMap((entry) => probeEntry(probing, published, entry)),
  );
}

function isInstalled({ command }: Runtime, timeoutMs: number): boolean {
  return spawnSync(command, ['--version'], { timeout: timeoutMs }).status === 0;
}

function annotated(
  lines: readonly string[],
  warning: string,
  githubActions: boolean,
): readonly string[] {
  return githubActions ? [...lines, `::warning::${warning}`] : lines;
}

function absentReport(name: string, blocking: boolean, githubActions: boolean): SmokeReport {
  if (blocking) {
    return { lines: [`${NAME}: ${name}: ${name} is not installed`], exitCode: EXIT_SETUP };
  }
  const line = `${NAME}: ${name}: skipped: ${name} is not installed`;
  return { lines: annotated([line], line, githubActions), exitCode: 0 };
}

interface Outcome {
  readonly name: string;
  readonly blocking: boolean;
  readonly githubActions: boolean;
  readonly total: number;
}

function probedReport(outcome: Outcome, failures: readonly string[]): SmokeReport {
  const say = (text: string): string => `${NAME}: ${outcome.name}: ${text}`;
  const total = String(outcome.total);
  if (failures.length === 0) {
    return { lines: [say(`passed ${total} of ${total} entries`)], exitCode: 0 };
  }
  const loaded = String(outcome.total - failures.length);
  const lines = [...failures.map(say), say(`${loaded} of ${total} entries loaded`)];
  if (outcome.blocking) return { lines, exitCode: EXIT_FAILED };
  const skipped = say('skipped (best effort, not blocking)');
  const warning = `${skipped}: ${String(failures.length)} of ${total} entries failed`;
  return { lines: annotated([skipped, ...lines], warning, outcome.githubActions), exitCode: 0 };
}

export function smokeRuntime(
  name: string,
  runtime: Runtime,
  root: string,
  options: SmokeOptions = {},
): SmokeReport {
  const { timeoutMs = SMOKE_TIMEOUT_MS, githubActions = false, stageRoot = tmpdir() } = options;
  const packages = publishedPackages(root);
  const problems = setupProblems(root, packages);
  if (problems.length > 0) {
    const lines = problems.map((problem) => `${NAME}: ${name}: ${problem}`);
    return { lines, exitCode: EXIT_SETUP };
  }
  const { blocking } = runtime;
  if (!isInstalled(runtime, timeoutMs)) return absentReport(name, blocking, githubActions);
  const total = packages.flatMap((published) => published.entries).length;
  const failures = failuresOf(runtime, packages, timeoutMs, stageRoot);
  return probedReport({ name, blocking, githubActions, total }, failures);
}

function isRuntimeName(value: string): value is RuntimeName {
  return Object.hasOwn(RUNTIMES, value);
}

function main(names: readonly string[], root: string): number {
  if (names.length === 0 || !names.every(isRuntimeName)) {
    const usage = `usage: node tools/scripts/${NAME}.ts <${Object.keys(RUNTIMES).join(' | ')}>…`;
    process.stderr.write(`${NAME}: ${usage}; got "${names.join(' ')}"\n`);
    return EXIT_SETUP;
  }
  const githubActions = env['GITHUB_ACTIONS'] === 'true';
  const codes = names.map((name) => {
    const report = smokeRuntime(name, RUNTIMES[name], root, { githubActions });
    process.stdout.write(`${report.lines.join('\n')}\n`);
    return report.exitCode;
  });
  return Math.max(...codes);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), cwd());
}
