import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { argv } from 'node:process';
import { settleSync } from '@better-effect/core';

export const DEFAULT_UPSTREAM = 'ai-plans/upstream/effect-src';

export const DEFAULT_ROOTS: readonly string[] = ['packages', 'tools'];

export const DEFAULT_ALLOW_FILE = 'tools/scripts/clean-room-allow.json';

export const SKIPPED_PATHS: readonly string[] = [];

export const SKIPPED_DIRECTORIES: readonly string[] = [
  'node_modules',
  'dist',
  'out-tsc',
  '.nx',
  'coverage',
  'artifacts',
  '.git',
];

export const CLEAN_ROOM_FORMATS: readonly string[] = ['typescript', 'tsx', 'javascript'];

export const JSCPD_CONFIG = 'tools/scripts/clean-room-jscpd.json';

const SIZE_CONFIG = '.jscpd.json';
const REPORT_FILE = 'jscpd-report.json';
const VALUE_OPTIONS: readonly string[] = ['--upstream', '--root', '--allow', '--skip'];
const ISSUE_PATTERN = /#[1-9][0-9]*/;
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

interface Options {
  readonly paths: readonly string[];
  readonly skips: readonly string[];
  readonly upstream: string;
  readonly allow: string;
}

interface Location {
  readonly name: string;
  readonly start: number;
}

interface Clone {
  readonly first: Location;
  readonly second: Location;
  readonly lines: number;
  readonly tokens: number;
}

interface CrossClone {
  readonly ours: Location;
  readonly theirs: Location;
  readonly lines: number;
  readonly tokens: number;
}

interface AllowEntry {
  readonly ours: string;
  readonly upstream: string;
}

interface Size {
  readonly minTokens: number;
  readonly minLines: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseArgs(args: readonly string[]): Options | string {
  const paths: string[] = [];
  const skips: string[] = [];
  let upstream = DEFAULT_UPSTREAM;
  let allow = DEFAULT_ALLOW_FILE;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (!VALUE_OPTIONS.includes(arg)) {
      if (arg.startsWith('--')) return `unknown option: ${arg}`;
      paths.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) return `missing value for ${arg}`;
    index++;
    if (arg === '--upstream') upstream = value;
    else if (arg === '--allow') allow = value;
    else if (arg === '--skip') skips.push(value);
    else paths.push(value);
  }
  return { paths, skips, upstream, allow };
}

function parseAllowEntry(entry: unknown): AllowEntry | undefined {
  if (!isRecord(entry)) return undefined;
  const { ours, upstream, reason } = entry;
  if (typeof ours !== 'string' || typeof upstream !== 'string' || typeof reason !== 'string') {
    return undefined;
  }
  return ISSUE_PATTERN.test(reason) ? { ours, upstream } : undefined;
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function loadAllowed(file: string): readonly AllowEntry[] | string {
  if (!existsSync(file)) return [];
  const data = settleSync(() => readJson(file));
  if (data.kind !== 'ok')
    return `${file}: ${describeError(data.kind === 'defect' ? data.defect : data)}`;
  const entries = isRecord(data.value) ? data.value['clones'] : undefined;
  if (!Array.isArray(entries)) {
    return `${file}: expected { "clones": [{ "ours", "upstream", "reason" }] }`;
  }
  const allowed: AllowEntry[] = [];
  for (const entry of entries) {
    const parsed = parseAllowEntry(entry);
    if (parsed === undefined) {
      return `${file}: every entry needs a string "ours", "upstream" and a "reason" with #<issue>`;
    }
    allowed.push(parsed);
  }
  return allowed;
}

function loadSize(): Size | string {
  const file = path.join(REPO_ROOT, SIZE_CONFIG);
  const data = settleSync(() => readJson(file));
  if (data.kind !== 'ok')
    return `${SIZE_CONFIG}: ${describeError(data.kind === 'defect' ? data.defect : data)}`;
  if (!isRecord(data.value)) return `${SIZE_CONFIG}: expected an object`;
  const { minTokens, minLines } = data.value;
  if (typeof minTokens !== 'number' || typeof minLines !== 'number') {
    return `${SIZE_CONFIG}: needs numbers minTokens and minLines`;
  }
  return { minTokens, minLines };
}

function parseLocation(value: unknown): Location | undefined {
  if (!isRecord(value)) return undefined;
  const { name, start } = value;
  return typeof name === 'string' && typeof start === 'number' ? { name, start } : undefined;
}

function parseClone(value: unknown): Clone | undefined {
  if (!isRecord(value)) return undefined;
  const first = parseLocation(value['firstFile']);
  const second = parseLocation(value['secondFile']);
  const { lines, tokens } = value;
  if (first === undefined || second === undefined) return undefined;
  if (typeof lines !== 'number' || typeof tokens !== 'number') return undefined;
  return { first, second, lines, tokens };
}

function parseReport(file: string): readonly Clone[] | undefined {
  const parsed = settleSync(() => readJson(file));
  if (parsed.kind !== 'ok') return undefined;
  const contents = parsed.value;
  const duplicates = isRecord(contents) ? contents['duplicates'] : undefined;
  if (!Array.isArray(duplicates)) return undefined;
  const clones: Clone[] = [];
  for (const duplicate of duplicates) {
    const clone = parseClone(duplicate);
    if (clone === undefined) return undefined;
    clones.push(clone);
  }
  return clones;
}

function jscpdBinary(): string {
  const manifest = createRequire(import.meta.url).resolve('jscpd/package.json');
  return path.join(path.dirname(manifest), 'run-jscpd.js');
}

function isUnder(file: string, directory: string): boolean {
  return file === directory || file.startsWith(`${directory}${path.sep}`);
}

function crossClone(
  clone: Clone,
  upstream: string,
  roots: readonly string[],
): CrossClone | undefined {
  const { first, second, lines, tokens } = clone;
  const ours = (location: Location): boolean => roots.some((root) => isUnder(location.name, root));
  if (isUnder(first.name, upstream) && ours(second))
    return { ours: second, theirs: first, lines, tokens };
  if (isUnder(second.name, upstream) && ours(first))
    return { ours: first, theirs: second, lines, tokens };
  return undefined;
}

interface Scan {
  readonly dir: string;
  readonly size: Size;
  readonly cwd: string;
  readonly upstream: string;
  readonly roots: readonly string[];
  readonly ignore: readonly string[];
}

interface Ran {
  readonly status: number | null;
  readonly stderr: string;
}

async function runJscpd(args: readonly string[], cwd: string): Promise<Ran> {
  const child = spawn(process.execPath, [jscpdBinary(), ...args], {
    cwd,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const chunks: string[] = [];
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => chunks.push(chunk));
  const ran = await new Promise<Ran>((resolve) => {
    child.on('error', (error) => {
      resolve({ status: null, stderr: error.message });
    });
    child.on('close', (status) => {
      resolve({ status, stderr: chunks.join('') });
    });
  });
  return ran;
}

function skippedGlobs(directory: string): readonly string[] {
  const anchor = directory.replaceAll(/[*?[\]{}]/g, '[$&]');
  return SKIPPED_DIRECTORIES.map((name) => `${anchor}/**/${name}/**`);
}

async function scanClones(
  scan: Scan,
  extraIgnore: readonly string[],
): Promise<readonly CrossClone[] | undefined> {
  const shared = settleSync(() => readJson(path.join(REPO_ROOT, JSCPD_CONFIG)));
  if (shared.kind !== 'ok') {
    console.error(
      `${JSCPD_CONFIG}: ${describeError(shared.kind === 'defect' ? shared.defect : shared)}`,
    );
    return undefined;
  }
  const configFile = path.join(scan.dir, 'config.json');
  const reportFile = path.join(scan.dir, REPORT_FILE);
  rmSync(reportFile, { force: true });
  writeFileSync(
    configFile,
    JSON.stringify({
      ...(isRecord(shared.value) ? shared.value : {}),
      format: CLEAN_ROOM_FORMATS,
      minTokens: scan.size.minTokens,
      minLines: scan.size.minLines,
      output: scan.dir,
      ignore: [
        ...[scan.upstream, ...scan.roots].flatMap(skippedGlobs),
        ...scan.ignore,
        ...extraIgnore,
      ],
    }),
  );
  const ran = await runJscpd(['--config', configFile, scan.upstream, ...scan.roots], scan.cwd);
  if ((ran.status !== 0 && ran.status !== 1) || !existsSync(reportFile)) {
    console.error(`jscpd failed: ${ran.stderr}`);
    return undefined;
  }
  const clones = parseReport(reportFile);
  if (clones === undefined) {
    console.error('jscpd report cannot be read');
    return undefined;
  }
  return clones.flatMap((clone) => crossClone(clone, scan.upstream, scan.roots) ?? []);
}

async function findClones(
  scan: Scan,
  allowed: readonly AllowEntry[],
): Promise<readonly CrossClone[] | undefined> {
  const isAllowed = (clone: CrossClone): boolean => {
    const ours = path.relative(scan.cwd, clone.ours.name).split(path.sep).join('/');
    const theirs = path.relative(scan.upstream, clone.theirs.name).split(path.sep).join('/');
    return allowed.some((entry) => entry.ours === ours && entry.upstream === theirs);
  };
  const first = await scanClones(scan, []);
  if (first === undefined) return undefined;
  const hidden = first.filter(isAllowed).map((clone) => clone.ours.name);
  if (hidden.length === 0) return first;
  const again = await scanClones(scan, hidden);
  if (again === undefined) return undefined;
  return [...first, ...again].filter((clone) => !isAllowed(clone));
}

function report(clones: readonly CrossClone[]): number {
  const seen = new Set<string>();
  let shared = 0;
  for (const clone of clones) {
    const key = `${clone.ours.name}:${String(clone.ours.start)}>${clone.theirs.name}:${String(clone.theirs.start)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    shared += clone.lines;
    console.error(
      `${clone.ours.name}:${String(clone.ours.start)} copies upstream ${clone.theirs.name}:${String(clone.theirs.start)}, ${String(clone.lines)} lines, ${String(clone.tokens)} tokens`,
    );
  }
  console.log(`clean-room: ${String(shared)} shared lines`);
  return shared;
}

function resolveRoots(options: Options, cwd: string): readonly string[] | string {
  const missing = options.paths.find((root) => !existsSync(path.resolve(cwd, root)));
  if (missing !== undefined) return `path not found: ${missing}`;
  const names =
    options.paths.length > 0
      ? options.paths
      : DEFAULT_ROOTS.filter((candidate) => existsSync(path.resolve(cwd, candidate)));
  return names.map((root) => realpathSync(path.resolve(cwd, root)));
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return 2;
  }
  const allowed = loadAllowed(path.resolve(cwd, options.allow));
  if (typeof allowed === 'string') {
    console.error(`invalid allow file: ${allowed}`);
    return 2;
  }
  const roots = resolveRoots(options, cwd);
  if (typeof roots === 'string') {
    console.error(roots);
    return 2;
  }
  const upstreamDir = path.resolve(cwd, options.upstream);
  if (!existsSync(upstreamDir)) {
    console.warn(`warning: upstream not found at ${options.upstream}; clean-room check skipped`);
    return 0;
  }
  const size = loadSize();
  if (typeof size === 'string') {
    console.error(size);
    return 2;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'clean-room-jscpd-'));
  try {
    const clones = await findClones(
      {
        dir,
        size,
        cwd: realpathSync(cwd),
        upstream: realpathSync(upstreamDir),
        roots,
        ignore: [...SKIPPED_PATHS, ...options.skips],
      },
      allowed,
    );
    if (clones === undefined) return 2;
    return report(clones) > 0 ? 1 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
