import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import {
  execProbe,
  listPackageDirectories,
  parseJsonText,
  readJsonFile,
} from './airlocks/global-changes-io.ts';
import { GlobalProbeError } from './errors.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

export { diffSnapshots, snapshotObjects, watchedObjects } from './global-changes-probe.ts';
export type {
  OwnerState,
  PropertyState,
  Snapshot,
  WatchedObjects,
} from './global-changes-probe.ts';

export interface GlobalChangesOptions {
  readonly timeoutMs?: number;
  readonly conditions?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const DIRECT_GROUP = '.';

export interface PackageEntriesOptions {
  readonly published?: boolean;
  readonly groups?: readonly string[];
}

type ProbeSettings = Required<GlobalChangesOptions>;

type Probed<A> = SyncResult<A, GlobalProbeError>;

export const SOURCE_CONDITION = '@better-effect/source';

export const ENTRY_CONDITIONS: readonly string[] = Object.freeze([
  SOURCE_CONDITION,
  'import',
  'default',
]);

export const PROBE_TIMEOUT_MS = 30_000;

export const PROBE_CONDITIONS: readonly string[] = Object.freeze([SOURCE_CONDITION]);

export const FOLLOWED_CONDITIONS: readonly string[] = Object.freeze(['node', 'import', 'default']);

export const IGNORED_CONDITIONS: readonly string[] = Object.freeze([
  SOURCE_CONDITION,
  'development',
  'types',
  'require',
]);

export const PLAIN_TARGET: RegExp = Object.freeze(
  /^(?!.*\/node_modules(?:\/|$))\.\/[\w@+*-][\w.@+*-]*(?:\/[\w@+*-][\w.@+*-]*)*$/iu,
);

const MANIFEST_SUBPATH = './package.json';

const PROBE_FILE: string = Object.freeze(join(import.meta.dirname, 'global-changes-probe.ts'));
const MANIFEST_FILE = 'package.json';

function probeBound(moduleUrl: string, timeoutMs: number): Probed<number> {
  if (Number.isSafeInteger(timeoutMs) && timeoutMs >= 1) return ok(timeoutMs);
  return err(
    new GlobalProbeError(
      `cannot probe ${moduleUrl}: timeoutMs must be a positive whole number of milliseconds, got ${String(timeoutMs)}`,
    ),
  );
}

function probeFailure(moduleUrl: string, timeoutMs: number, cause: unknown): GlobalProbeError {
  const details = isRecord(cause) ? cause : {};
  if (details['code'] === 'ETIMEDOUT') {
    return new GlobalProbeError(
      `cannot probe ${moduleUrl}: no result within ${String(timeoutMs)} ms`,
      {
        cause,
      },
    );
  }
  return new GlobalProbeError(`cannot probe ${moduleUrl}\n${String(details['stderr'])}`, { cause });
}

const runProbe = (
  moduleUrl: string,
  { timeoutMs, conditions, env }: ProbeSettings,
): Op<Probed<string>> =>
  op('runProbe')(async () =>
    Promise.resolve(
      execProbe(
        process.execPath,
        [...conditions.map((name) => `--conditions=${name}`), PROBE_FILE, moduleUrl],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: timeoutMs,
          killSignal: 'SIGKILL',
          env,
        },
        (thrown) => probeFailure(moduleUrl, timeoutMs, thrown),
      ),
    ),
  );

function isLines(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((line) => typeof line === 'string');
}

const parseLines = (moduleUrl: string, output: string): Op<Probed<readonly string[]>> =>
  op('parseLines')(async () => {
    const message = `cannot probe ${moduleUrl}: bad probe output`;
    const parsed = parseJsonText(output, (cause) => new GlobalProbeError(message, { cause }));
    if (parsed.kind !== 'ok') return Promise.resolve(parsed);
    return Promise.resolve(
      isLines(parsed.value) ? ok(parsed.value) : err(new GlobalProbeError(message)),
    );
  });

export const globalChanges: (
  moduleUrl: string,
  options?: GlobalChangesOptions,
) => Op<Probed<readonly string[]>> = (moduleUrl, options) =>
  op('globalChanges')(async (ctx) => {
    const timeoutMs = probeBound(moduleUrl, options?.timeoutMs ?? PROBE_TIMEOUT_MS);
    if (timeoutMs.kind !== 'ok') return timeoutMs;
    const output = await ctx.use(
      runProbe(moduleUrl, {
        timeoutMs: timeoutMs.value,
        conditions: options?.conditions ?? PROBE_CONDITIONS,
        env: options?.env ?? process.env,
      }),
    );
    return output.kind === 'ok' ? await ctx.use(parseLines(moduleUrl, output.value)) : output;
  });

function targetOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  return ENTRY_CONDITIONS.map((condition) => value[condition]).find(
    (target) => typeof target === 'string',
  );
}

function exportError(packageName: string, subpath: string, problem: string): GlobalProbeError {
  return new GlobalProbeError(`${packageName}: export "${subpath}" ${problem}`);
}

function followedTarget(
  packageName: string,
  subpath: string,
  value: unknown,
): Probed<string | undefined> {
  if (!isRecord(value)) return ok(undefined);
  const selected = Object.entries(value).find(
    ([condition]) => !IGNORED_CONDITIONS.includes(condition),
  );
  if (selected === undefined) return ok(undefined);
  const [condition, branch] = selected;
  if (!FOLLOWED_CONDITIONS.includes(condition)) {
    return err(exportError(packageName, subpath, `has the unsupported condition "${condition}"`));
  }
  if (typeof branch !== 'string') {
    return err(exportError(packageName, subpath, `condition "${condition}" does not name a file`));
  }
  return ok(branch);
}

function publishedTarget(packageName: string, subpath: string, value: unknown): Probed<string> {
  const followed =
    typeof value === 'string' ? ok(value) : followedTarget(packageName, subpath, value);
  if (followed.kind !== 'ok') return followed;
  const target = followed.value;
  if (target?.startsWith('./') !== true) {
    return err(exportError(packageName, subpath, 'has no JavaScript target'));
  }
  return PLAIN_TARGET.test(target)
    ? ok(target)
    : err(exportError(packageName, subpath, `target "${target}" is not a plain relative path`));
}

function scriptFile(
  packageName: string,
  subpath: string,
  target: string | undefined,
): Probed<string | undefined> {
  if (target?.endsWith('.json') === true) return ok(undefined);
  if (subpath.includes('*')) return err(exportError(packageName, subpath, 'is a pattern'));
  if (target === undefined) {
    return err(exportError(packageName, subpath, 'has no JavaScript target'));
  }
  return ok(target);
}

function entryFile(
  packageName: string,
  [subpath, value]: readonly [string, unknown],
  published: boolean,
): Probed<string | undefined> {
  if (published && !subpath.startsWith('.')) {
    return err(exportError(packageName, subpath, 'is not a subpath'));
  }
  if (!published && subpath === MANIFEST_SUBPATH) return ok(undefined);
  if (!published) return scriptFile(packageName, subpath, targetOf(value));
  const target = publishedTarget(packageName, subpath, value);
  return target.kind === 'ok' ? scriptFile(packageName, subpath, target.value) : target;
}

function exportsOf(manifest: unknown, published: boolean): unknown {
  if (!isRecord(manifest)) return undefined;
  const config = manifest['publishConfig'];
  const shipped = published && isRecord(config) ? config['exports'] : undefined;
  return shipped ?? manifest['exports'];
}

const entriesOfPackage = (
  packagesDir: string,
  directory: string,
  published: boolean,
): Op<Probed<readonly string[]>> =>
  op('entriesOfPackage')(async () => {
    const manifest = readJsonFile(
      join(packagesDir, directory, MANIFEST_FILE),
      (cause) =>
        new GlobalProbeError(`${directory}: ${MANIFEST_FILE} cannot be read as JSON`, { cause }),
    );
    if (manifest.kind !== 'ok') return Promise.resolve(manifest);
    const exported = exportsOf(manifest.value, published);
    if (!isRecord(exported)) {
      return Promise.resolve(err(new GlobalProbeError(`${directory}: no exports map`)));
    }
    const urls: string[] = [];
    for (const entry of Object.entries(exported)) {
      const file = entryFile(directory, entry, published);
      if (file.kind !== 'ok') return Promise.resolve(file);
      if (file.value !== undefined) {
        urls.push(pathToFileURL(join(packagesDir, directory, file.value)).href);
      }
    }
    return Promise.resolve(ok(urls));
  });

export const packageEntries: (
  packagesDir: string,
  options?: PackageEntriesOptions,
) => Op<Probed<readonly string[]>> = (packagesDir, options) =>
  op('packageEntries')(async (ctx) => {
    const published = options?.published ?? false;
    const directories = listPackageDirectories(
      packagesDir,
      options?.groups ?? [DIRECT_GROUP],
      MANIFEST_FILE,
    );
    if (directories.kind !== 'ok') return directories;
    const urls: string[] = [];
    for (const directory of directories.value) {
      const found = await ctx.use(entriesOfPackage(packagesDir, directory, published));
      if (found.kind !== 'ok') return found;
      urls.push(...found.value);
    }
    return ok(urls.toSorted());
  });
