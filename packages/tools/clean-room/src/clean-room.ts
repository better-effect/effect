import path from 'node:path';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { op, settle } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import type { ToolMain } from '@better-effect/tools-entry';
import {
  entryKind,
  pathExists,
  readJsonFile,
  realPath,
  removePath,
  writeFile,
} from '@better-effect/tools-io';
import { runJscpd, withTempDirectory } from './airlocks/clean-room-io.ts';
import { CleanRoomError, CleanRoomFindingsError } from './errors.ts';
import type { CleanRoomFailure } from './errors.ts';
import { loadSize, optionsOf } from './options.ts';
import type { Options, Size } from './options.ts';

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
  'markdown',
]);

const CLEAN_ROOM_EXTENSIONS: readonly string[] = Object.freeze([
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
]);

const CLEAN_ROOM_MARKDOWN_EXTENSIONS: readonly string[] = Object.freeze(['md']);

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
  readonly format: string;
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

function failureOf(message: string): CleanRoomError {
  return new CleanRoomError({ message });
}

function jscpdFormats(format: string): {
  readonly format: readonly string[];
  readonly formatsExts: Record<string, readonly string[]>;
} {
  if (format === 'markdown') {
    return {
      format: ['markdown', 'typescript'],
      formatsExts: {
        markdown: CLEAN_ROOM_MARKDOWN_EXTENSIONS,
        typescript: CLEAN_ROOM_EXTENSIONS,
      },
    };
  }
  return { format: [format], formatsExts: { [format]: CLEAN_ROOM_EXTENSIONS } };
}

const scanClones = (scan: Scan): Op<readonly CrossClone[], CleanRoomError> =>
  op<{ errors: CleanRoomError }>('scanClones')(async (ctx) => {
    const shared = readJsonFile(jscpdConfigFile());
    if (shared.kind !== 'ok') {
      return ctx.fail(failureOf(`${JSCPD_CONFIG}: ${outcomeMessage(shared)}`));
    }
    const configFile = path.join(scan.dir, 'config.json');
    const reportFile = path.join(scan.dir, REPORT_FILE);
    const removed = removePath(reportFile);
    if (removed.kind !== 'ok') {
      return ctx.fail(failureOf(`jscpd failed: ${outcomeMessage(removed)}`));
    }
    const written = writeFile(
      configFile,
      JSON.stringify({
        ...(isRecord(shared.value) ? shared.value : {}),
        ...jscpdFormats(scan.format),
        minTokens: scan.size.minTokens,
        minLines: scan.size.minLines,
        output: scan.dir,
        ignore: [...[scan.upstream, ...scan.roots].flatMap(skippedGlobs), ...scan.ignore],
      }),
    );
    if (written.kind !== 'ok') {
      return ctx.fail(failureOf(`jscpd failed: ${outcomeMessage(written)}`));
    }
    const ran = await runJscpd(['--config', configFile, scan.upstream, ...scan.roots], scan.cwd);
    if (ran.kind !== 'ok') {
      return ctx.fail(failureOf(`jscpd failed: ${outcomeMessage(ran)}`));
    }
    const { status, stderr } = ran.value;
    if (status !== 0 || isAbsent(pathExists(reportFile))) {
      return ctx.fail(failureOf(`jscpd failed: ${stderr}`));
    }
    const clones = parseReport(reportFile);
    if (clones === undefined) {
      return ctx.fail(failureOf('jscpd report cannot be read'));
    }
    return clones.flatMap((clone) => crossClone(clone, scan.upstream, scan.roots) ?? []);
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
  for (const root of options.paths) {
    const found = entryKind(path.resolve(cwd, root), true);
    if (found.kind !== 'ok') return outcomeMessage(found);
    if (found.value === 'missing') return `path not found: ${root}`;
  }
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
  cwd: string,
  upstreamDir: string,
): Op<number, CleanRoomError> =>
  op<{ errors: CleanRoomError }>('scanInTemp')(async (ctx) => {
    const realCwd = realPath(cwd);
    const realUpstream = realPath(upstreamDir);
    if (realCwd.kind !== 'ok') return ctx.fail(failureOf(outcomeMessage(realCwd)));
    if (realUpstream.kind !== 'ok') return ctx.fail(failureOf(outcomeMessage(realUpstream)));
    const clones: CrossClone[] = [];
    for (const format of CLEAN_ROOM_FORMATS) {
      const found = await ctx.use(
        scanClones({
          dir,
          size,
          format,
          cwd: realCwd.value,
          upstream: realUpstream.value,
          roots,
          ignore: options.skips,
        }),
      );
      clones.push(...found);
    }
    return report(clones);
  });

export const checkCleanRoom: ToolMain<CleanRoomFailure> = Object.freeze(
  op<{
    errors: CleanRoomFailure;
    deps: { readonly args: readonly string[]; readonly cwd: string };
  }>('clean-room')(async (ctx) => {
    const { args, cwd } = ctx.deps;
    const parsed = optionsOf(args);
    if (parsed.kind !== 'ok') return ctx.fail(parsed.error);
    const options = parsed.value;
    const roots = resolveRoots(options, cwd);
    if (typeof roots === 'string') return ctx.fail(failureOf(roots));
    const upstreamDir = path.resolve(cwd, options.upstream);
    const upstream = entryKind(upstreamDir, true);
    if (upstream.kind !== 'ok') return ctx.fail(failureOf(outcomeMessage(upstream)));
    if (upstream.value === 'missing') {
      console.warn(`warning: upstream not found at ${options.upstream}; clean-room check skipped`);
      return undefined;
    }
    const size = loadSize(options.size, cwd);
    if (size.kind !== 'ok') return ctx.fail(size.error);
    const outcome = await withTempDirectory(
      TEMP_PREFIX,
      async (dir) =>
        await ctx.use(settle(scanInTemp(dir, size.value, options, roots, cwd, upstreamDir))),
    );
    const shared = outcome.kind === 'ok' ? outcome.value : outcome;
    if (shared.kind !== 'ok') return ctx.fail(failureOf(outcomeMessage(shared)));
    if (shared.value > 0) {
      const message = `${String(shared.value)} lines are shared with upstream`;
      return ctx.fail(new CleanRoomFindingsError({ message }));
    }
    return undefined;
  }),
);
