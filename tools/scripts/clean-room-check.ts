import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';

/** Shortest normalised line (in characters) that counts as shared. */
export const MIN_SHARED_LINE_LENGTH = 40;

/** File extensions that are compared. */
export const TEXT_EXTENSIONS: readonly string[] = [
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.md',
  '.json',
];

/** Folder names that are never scanned. */
export const SKIPPED_DIRECTORIES: readonly string[] = [
  'node_modules',
  'dist',
  'out-tsc',
  '.nx',
  'coverage',
  'artifacts',
  '.git',
];

/** Largest file (in bytes) that is read. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Default upstream clone, relative to the working directory. */
export const DEFAULT_UPSTREAM = 'ai-plans/upstream/effect-src';

/** Roots scanned when no path is given. */
export const DEFAULT_ROOTS: readonly string[] = ['packages', 'tools'];

/** Default allow file, relative to the working directory. */
export const DEFAULT_ALLOW_FILE = 'tools/scripts/clean-room-allow.json';

export function normaliseLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ').replace(/["`]/g, "'").replace(/[;,]$/, '');
}

/** True for import/export declarations that name a module specifier (not expression worth protecting). */
export function isModuleSpecifierLine(normalised: string): boolean {
  return (
    (normalised.startsWith('import ') || normalised.startsWith('export ')) &&
    (normalised.includes(' from ') || normalised.startsWith("import '"))
  );
}

export interface LineLocation {
  readonly file: string;
  readonly line: number;
}

function isTextFile(name: string): boolean {
  return !name.startsWith('LICENSE') && TEXT_EXTENSIONS.includes(path.extname(name));
}

/** Calls `visit` with the display path and absolute path of each readable text file. */
function walkFiles(
  absolute: string,
  display: string,
  visit: (display: string, absolute: string) => void,
): void {
  const info = statSync(absolute);
  if (info.isFile()) {
    if (isTextFile(path.basename(absolute)) && info.size <= MAX_FILE_BYTES) {
      visit(display, absolute);
    }
    return;
  }
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.includes(entry.name)) {
      continue;
    }
    if (entry.isDirectory() || entry.isFile()) {
      walkFiles(
        path.join(absolute, entry.name),
        display === '' ? entry.name : `${display}/${entry.name}`,
        visit,
      );
    }
  }
}

function scan(
  absolute: string,
  display: string,
  minLength: number,
  record: (text: string, location: LineLocation) => void,
): void {
  walkFiles(absolute, display, (file, fullPath) => {
    const lines = readFileSync(fullPath, 'utf8').split('\n');
    lines.forEach((raw, index) => {
      const text = normaliseLine(raw);
      if (text.length >= minLength && !isModuleSpecifierLine(text)) {
        record(text, { file, line: index + 1 });
      }
    });
  });
}

/** First location per normalised line; files are relative to `root`. */
export function collectLines(root: string, minLength: number): ReadonlyMap<string, LineLocation> {
  const result = new Map<string, LineLocation>();
  scan(root, '', minLength, (text, location) => {
    if (!result.has(text)) {
      result.set(text, location);
    }
  });
  return result;
}

export interface SharedLine {
  readonly text: string;
  readonly ours: LineLocation;
  readonly upstream: LineLocation;
}

export function findSharedLines(
  ours: ReadonlyMap<string, readonly LineLocation[]>,
  upstream: ReadonlyMap<string, LineLocation>,
  allowed: ReadonlySet<string>,
): readonly SharedLine[] {
  const found: SharedLine[] = [];
  for (const [text, locations] of ours) {
    const theirs = upstream.get(text);
    if (theirs === undefined || allowed.has(text)) {
      continue;
    }
    for (const location of locations) {
      found.push({ text, ours: location, upstream: theirs });
    }
  }
  return found;
}

/**
 * `root` may be a file or a directory; locations keep the path as given in `root`
 * (read relative to `cwd`).
 */
export function collectAllLocations(
  root: string,
  minLength: number,
  cwd: string = process.cwd(),
): ReadonlyMap<string, readonly LineLocation[]> {
  const result = new Map<string, LineLocation[]>();
  scan(path.resolve(cwd, root), root.split(path.sep).join('/'), minLength, (text, location) => {
    const existing = result.get(text);
    if (existing === undefined) {
      result.set(text, [location]);
    } else {
      existing.push(location);
    }
  });
  return result;
}

interface Options {
  readonly paths: readonly string[];
  readonly upstream: string;
  readonly min: number;
  readonly allow: string;
}

interface MutableOptions {
  paths: string[];
  upstream: string;
  min: number;
  allow: string;
}

const VALUE_OPTIONS: ReadonlySet<string> = new Set(['--upstream', '--root', '--min', '--allow']);

/** Applies a value option; returns an error message when the value is invalid. */
function applyValueOption(state: MutableOptions, arg: string, value: string): string | undefined {
  switch (arg) {
    case '--upstream':
      state.upstream = value;
      return undefined;
    case '--root':
      state.paths.push(value);
      return undefined;
    case '--allow':
      state.allow = value;
      return undefined;
    default:
      state.min = Number(value);
      return !Number.isInteger(state.min) || state.min < 1 ? `invalid --min: ${value}` : undefined;
  }
}

function parseArgs(args: readonly string[]): Options | string {
  const state: MutableOptions = {
    paths: [],
    upstream: DEFAULT_UPSTREAM,
    min: MIN_SHARED_LINE_LENGTH,
    allow: DEFAULT_ALLOW_FILE,
  };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (!VALUE_OPTIONS.has(arg)) {
      if (arg.startsWith('--')) {
        return `unknown option: ${arg}`;
      }
      state.paths.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) {
      return `missing value for ${arg}`;
    }
    index++;
    const problem = applyValueOption(state, arg, value);
    if (problem !== undefined) {
      return problem;
    }
  }
  return state;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the normalised allowed texts, or an error message. */
function loadAllowed(file: string): ReadonlySet<string> | string {
  if (!existsSync(file)) {
    return new Set();
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return `${file}: ${error instanceof Error ? error.message : String(error)}`;
  }
  const entries = isRecord(data) ? data['lines'] : undefined;
  if (!Array.isArray(entries)) {
    return `${file}: expected { "lines": [{ "text", "reason" }] }`;
  }
  const allowed = new Set<string>();
  for (const entry of entries as readonly unknown[]) {
    if (
      !isRecord(entry) ||
      typeof entry['text'] !== 'string' ||
      typeof entry['reason'] !== 'string'
    ) {
      return `${file}: every entry needs a string "text" and a string "reason"`;
    }
    allowed.add(normaliseLine(entry['text']));
  }
  return allowed;
}

function countSharedLines(
  roots: readonly string[],
  options: Options,
  cwd: string,
  upstream: ReadonlyMap<string, LineLocation>,
  allowed: ReadonlySet<string>,
): number {
  let count = 0;
  for (const root of roots) {
    const display = path.isAbsolute(root) ? path.relative(cwd, root) : root;
    const ours = collectAllLocations(display, options.min, cwd);
    for (const hit of findSharedLines(ours, upstream, allowed)) {
      count++;
      console.error(
        `${hit.ours.file}:${String(hit.ours.line)} shares a line with upstream ${hit.upstream.file}:${String(hit.upstream.line)}: ${hit.text}`,
      );
    }
  }
  return count;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return Promise.resolve(2);
  }
  const allowed = loadAllowed(path.resolve(cwd, options.allow));
  if (typeof allowed === 'string') {
    console.error(`invalid allow file: ${allowed}`);
    return Promise.resolve(2);
  }
  const roots =
    options.paths.length > 0
      ? options.paths
      : DEFAULT_ROOTS.filter((candidate) => existsSync(path.resolve(cwd, candidate)));
  const missing = options.paths.find((root) => !existsSync(path.resolve(cwd, root)));
  if (missing !== undefined) {
    console.error(`path not found: ${missing}`);
    return Promise.resolve(2);
  }
  const upstreamDir = path.resolve(cwd, options.upstream);
  if (!existsSync(upstreamDir)) {
    console.warn(`warning: upstream not found at ${options.upstream}; clean-room check skipped`);
    return Promise.resolve(0);
  }
  const upstream = collectLines(upstreamDir, options.min);
  const count = countSharedLines(roots, options, cwd, upstream, allowed);
  console.log(`clean-room: ${String(count)} shared lines`);
  return Promise.resolve(count > 0 ? 1 : 0);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
