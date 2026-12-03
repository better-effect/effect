import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** One clone: the two files that hold the same block, as the report names them (relative to `packages/`). */
export interface ClonePair {
  readonly first: string;
  readonly second: string;
}

export interface ScanOptions {
  /** The tree to scan; it holds `.jscpd.json` and `packages`. */
  readonly root?: string;
  /** The jscpd program to run. */
  readonly bin?: string;
}

export const REPO_ROOT: string = resolve(import.meta.dirname, '../../../..');
export const JSCPD_BIN: string = join(REPO_ROOT, 'node_modules/.bin/jscpd');
/** The settings that make jscpd read a git ref (#907). */
export const BASELINE_FIELDS: readonly string[] = ['baselineFromRef', 'failOnNewClones'];
/** Time one scan may take; a case that scans uses it as its own timeout. */
export const SCAN_TIMEOUT_MS = 60_000;

const CONFIG_FILE = '.jscpd.json';
const REPORT_FILE = 'jscpd-report.json';

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The settings of `root` without the baseline fields, with absolute scan paths, so a copy elsewhere scans `root`. */
function baselineFreeConfig(root: string): Json {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) throw new Error(`no settings file ${file}`);
  const config: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const paths: unknown = isRecord(config) ? config['path'] : undefined;
  if (!isRecord(config) || !Array.isArray(paths)) throw new Error(`${file} names no scan path`);
  const kept = Object.entries(config).filter(([key]) => !BASELINE_FIELDS.includes(key));
  return { ...Object.fromEntries(kept), path: paths.map((path) => resolve(root, String(path))) };
}

function failure(cause: string, run: SpawnSyncReturns<string>): Error {
  return new Error([cause, `jscpd exit ${String(run.status)}`, run.stdout, run.stderr].join('\n'));
}

function parsedReport(file: string, run: SpawnSyncReturns<string>): unknown {
  if (!existsSync(file)) throw failure('jscpd wrote no report', run);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw failure('jscpd wrote a malformed report', run);
  }
}

/** The file name of one side of a reported clone. */
function nameOfSide(side: unknown, run: SpawnSyncReturns<string>): string {
  const name = isRecord(side) ? side['name'] : undefined;
  if (typeof name !== 'string') throw failure('jscpd wrote a malformed report', run);
  return name;
}

function pairOf(duplicate: unknown, run: SpawnSyncReturns<string>): ClonePair {
  const sides = isRecord(duplicate) ? duplicate : {};
  return {
    first: nameOfSide(sides['firstFile'], run),
    second: nameOfSide(sides['secondFile'], run),
  };
}

/** The clones of a report that proves a scan: a count of analysed files and a list of duplicates. */
function clonesOf(report: unknown, run: SpawnSyncReturns<string>): readonly ClonePair[] {
  const statistics = isRecord(report) ? report['statistics'] : undefined;
  const total = isRecord(statistics) ? statistics['total'] : undefined;
  const sources = isRecord(total) ? total['sources'] : undefined;
  const duplicates: unknown = isRecord(report) ? report['duplicates'] : undefined;
  if (typeof sources !== 'number' || !Number.isInteger(sources) || sources < 0) {
    throw failure('jscpd wrote a malformed report', run);
  }
  if (!Array.isArray(duplicates)) throw failure('jscpd wrote a malformed report', run);
  if (sources === 0) throw failure('jscpd analysed no file', run);
  return duplicates.map((duplicate: unknown) => pairOf(duplicate, run));
}

function checkRun(run: SpawnSyncReturns<string>): void {
  if (run.error !== undefined) {
    const what = run.signal === null ? 'did not start' : 'did not finish';
    throw failure(`jscpd ${what}: ${run.error.message}`, run);
  }
  if (run.status !== 0) throw failure('jscpd failed', run);
}

/** The clone pairs of a tree, scanned without any git ref. Every way a run can prove nothing throws. */
export function clonePairs(options: ScanOptions = {}): readonly ClonePair[] {
  const root = options.root ?? REPO_ROOT;
  const settings = baselineFreeConfig(root);
  const out = mkdtempSync(join(tmpdir(), 'lint-clones-'));
  try {
    const config = join(out, 'jscpd.json');
    writeFileSync(config, JSON.stringify(settings));
    const args = ['--config', config, '--reporters', 'json', '--output', out];
    const run = spawnSync(options.bin ?? JSCPD_BIN, args, {
      cwd: root,
      encoding: 'utf8',
      timeout: SCAN_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    checkRun(run);
    return clonesOf(parsedReport(join(out, REPORT_FILE), run), run);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const samePair = (left: ClonePair, right: ClonePair): boolean =>
  (left.first === right.first && left.second === right.second) ||
  (left.first === right.second && left.second === right.first);

/** The clones whose two files form one of the wanted pairs, in either order. */
export function pairsAmong(
  pairs: readonly ClonePair[],
  wanted: readonly ClonePair[],
): readonly ClonePair[] {
  return pairs.filter((pair) => wanted.some((other) => samePair(pair, other)));
}
