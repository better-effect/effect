import path from 'node:path';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { op } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { pathExists, readJsonFile, realPath, removePath, writeFile } from '@better-effect/tools-io';
import { runJscpd, withTempDirectory } from './airlocks/clean-room-io.ts';
import { loadAllowed, loadSize, parseArgs } from './options.ts';
import type { AllowEntry, Options, Size } from './options.ts';

export const SKIPPED_PATHS: readonly string[] = Object.freeze<string[]>([]);

export const SKIPPED_DIRECTORIES: readonly string[] = Object.freeze([
  'node_modules',
  'dist',
  'out-tsc',
  '.nx',
  'coverage',
  'artifacts',
  '.git',
]);

export const CLEAN_ROOM_FORMATS: readonly string[] = Object.freeze([
  'typescript',
  'tsx',
  'javascript',
]);

export const JSCPD_CONFIG = 'clean-room-jscpd.json';

const jscpdConfigFile = (): string => path.resolve(import.meta.dirname, '..', JSCPD_CONFIG);

export const TEMP_PREFIX = 'clean-room-jscpd-';

const REPORT_FILE = 'jscpd-report.json';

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
  const parsed = readJsonFile(file);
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

function skippedGlobs(directory: string): readonly string[] {
  const anchor = directory.replaceAll(/[*?[\]{}]/g, '[$&]');
  return SKIPPED_DIRECTORIES.map((name) => `${anchor}/**/${name}/**`);
}

function isAbsent(found: SyncResult<boolean, unknown>): boolean {
  return found.kind !== 'ok' || !found.value;
}

const scanClones = (
  scan: Scan,
  extraIgnore: readonly string[],
): Op<readonly CrossClone[] | undefined> =>
  op('scanClones')(async () => {
    const shared = readJsonFile(jscpdConfigFile());
    if (shared.kind !== 'ok') {
      console.error(`${JSCPD_CONFIG}: ${outcomeMessage(shared)}`);
      return undefined;
    }
    const configFile = path.join(scan.dir, 'config.json');
    const reportFile = path.join(scan.dir, REPORT_FILE);
    const removed = removePath(reportFile);
    if (removed.kind !== 'ok') {
      console.error(`jscpd failed: ${outcomeMessage(removed)}`);
      return undefined;
    }
    const written = writeFile(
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
    if (written.kind !== 'ok') {
      console.error(`jscpd failed: ${outcomeMessage(written)}`);
      return undefined;
    }
    const ran = await runJscpd(['--config', configFile, scan.upstream, ...scan.roots], scan.cwd);
    if (ran.kind !== 'ok') {
      console.error(`jscpd failed: ${outcomeMessage(ran)}`);
      return undefined;
    }
    const { status, stderr } = ran.value;
    if ((status !== 0 && status !== 1) || isAbsent(pathExists(reportFile))) {
      console.error(`jscpd failed: ${stderr}`);
      return undefined;
    }
    const clones = parseReport(reportFile);
    if (clones === undefined) {
      console.error('jscpd report cannot be read');
      return undefined;
    }
    return clones.flatMap((clone) => crossClone(clone, scan.upstream, scan.roots) ?? []);
  });

const findClones = (
  scan: Scan,
  allowed: readonly AllowEntry[],
): Op<readonly CrossClone[] | undefined> =>
  op('findClones')(async (ctx) => {
    const isAllowed = (clone: CrossClone): boolean => {
      const ours = path.relative(scan.cwd, clone.ours.name).split(path.sep).join('/');
      const theirs = path.relative(scan.upstream, clone.theirs.name).split(path.sep).join('/');
      return allowed.some((entry) => entry.ours === ours && entry.upstream === theirs);
    };
    const first = await ctx.use(scanClones(scan, []));
    if (first === undefined) return undefined;
    const hidden = first.filter(isAllowed).map((clone) => clone.ours.name);
    if (hidden.length === 0) return first;
    const again = await ctx.use(scanClones(scan, hidden));
    if (again === undefined) return undefined;
    return [...first, ...again].filter((clone) => !isAllowed(clone));
  });

function cloneKey(clone: CrossClone): string {
  return `${clone.ours.name}:${String(clone.ours.start)}>${clone.theirs.name}:${String(clone.theirs.start)}`;
}

function report(clones: readonly CrossClone[]): number {
  const unique = [...new Map(clones.map((clone) => [cloneKey(clone), clone])).values()];
  for (const clone of unique) {
    console.error(
      `${clone.ours.name}:${String(clone.ours.start)} copies upstream ${clone.theirs.name}:${String(clone.theirs.start)}, ${String(clone.lines)} lines, ${String(clone.tokens)} tokens`,
    );
  }
  const shared = unique.reduce((total, clone) => total + clone.lines, 0);
  console.log(`clean-room: ${String(shared)} shared lines`);
  return shared;
}

function resolveRoots(options: Options, cwd: string): readonly string[] | string {
  const missing = options.paths.find((root) => {
    const there = pathExists(path.resolve(cwd, root));
    return there.kind !== 'ok' || !there.value;
  });
  if (missing !== undefined) return `path not found: ${missing}`;
  const resolved = options.paths.map((root) => realPath(path.resolve(cwd, root)));
  const failed = resolved.find((entry) => entry.kind !== 'ok');
  if (failed !== undefined) return outcomeMessage(failed);
  return resolved.flatMap((entry) => (entry.kind === 'ok' ? [entry.value] : []));
}

const scanInTemp = (
  dir: string,
  size: Size,
  options: Options,
  roots: readonly string[],
  allowed: readonly AllowEntry[],
  cwd: string,
  upstreamDir: string,
): Op<number> =>
  op('scanInTemp')(async (ctx) => {
    const realCwd = realPath(cwd);
    const realUpstream = realPath(upstreamDir);
    if (realCwd.kind !== 'ok') {
      console.error(outcomeMessage(realCwd));
      return 2;
    }
    if (realUpstream.kind !== 'ok') {
      console.error(outcomeMessage(realUpstream));
      return 2;
    }
    const clones = await ctx.use(
      findClones(
        {
          dir,
          size,
          cwd: realCwd.value,
          upstream: realUpstream.value,
          roots,
          ignore: [...SKIPPED_PATHS, ...options.skips],
        },
        allowed,
      ),
    );
    if (clones === undefined) return 2;
    return report(clones) > 0 ? 1 : 0;
  });

export const main: (args: readonly string[], cwd: string) => Op<number> = (args, cwd) =>
  op('main')(async (ctx) => {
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
    const upstreamThere = pathExists(upstreamDir);
    if (upstreamThere.kind !== 'ok' || !upstreamThere.value) {
      console.warn(`warning: upstream not found at ${options.upstream}; clean-room check skipped`);
      return 0;
    }
    const size = loadSize(options.size, cwd);
    if (typeof size === 'string') {
      console.error(size);
      return 2;
    }
    const outcome = await withTempDirectory(
      TEMP_PREFIX,
      async (dir) =>
        await ctx.use(scanInTemp(dir, size, options, roots, allowed, cwd, upstreamDir)),
    );
    if (outcome.kind === 'ok') return outcome.value;
    console.error(outcomeMessage(outcome));
    return 2;
  });
