import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { panic, settleSync } from '@better-effect/kernel';

export interface ClonePair {
  readonly first: string;
  readonly second: string;
}

export interface ScanOptions {
  readonly root?: string;
  readonly bin?: string;
}

export const REPO_ROOT: string = resolve(import.meta.dirname, '../../../../..');
export const JSCPD_BIN: string = join(REPO_ROOT, 'node_modules/.bin/jscpd');
export const BASELINE_FIELDS: readonly string[] = ['baselineFromRef', 'failOnNewClones'];
export interface SliceScan {
  readonly path: readonly string[];
  readonly pattern: string;
  readonly minTokens: number;
  readonly minLines: number;
}
export const SLICE_SCAN: SliceScan = Object.freeze({
  path: ['packages', 'ze-factory'],
  pattern: '*/src/**/*.ts',
  minTokens: 50,
  minLines: 5,
});
export const STRICT_ONLY_FIELDS: readonly string[] = ['mode', 'ignorePattern'];
export const SCAN_TIMEOUT_MS = 60_000;

const CONFIG_FILE = '.jscpd.json';
const REPORT_FILE = 'jscpd-report.json';

type JSONObject = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function baselineFreeConfig(root: string): JSONObject {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) return panic(new Error(`no settings file ${file}`));
  const config: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(config)) return panic(new Error(`${file} holds no settings object`));
  const kept = Object.entries(config).filter(
    ([key]) => !BASELINE_FIELDS.includes(key) && !STRICT_ONLY_FIELDS.includes(key),
  );
  return {
    ...Object.fromEntries(kept),
    path: SLICE_SCAN.path.map((path) => resolve(root, path)),
    pattern: SLICE_SCAN.pattern,
    minTokens: SLICE_SCAN.minTokens,
    minLines: SLICE_SCAN.minLines,
  };
}

function failure(cause: string, run: SpawnSyncReturns<string>): never {
  return panic(
    new Error([cause, `jscpd exit ${String(run.status)}`, run.stdout, run.stderr].join('\n')),
  );
}

function parsedReport(file: string, run: SpawnSyncReturns<string>): unknown {
  if (!existsSync(file)) return failure('jscpd wrote no report', run);
  const parsed = settleSync((): unknown => JSON.parse(readFileSync(file, 'utf8')));
  if (parsed.kind !== 'ok') return failure('jscpd wrote a malformed report', run);
  return parsed.value;
}

function nameOfSide(side: unknown, run: SpawnSyncReturns<string>): string {
  const name = isRecord(side) ? side['name'] : undefined;
  if (typeof name !== 'string') return failure('jscpd wrote a malformed report', run);
  return name;
}

function pairOf(duplicate: unknown, run: SpawnSyncReturns<string>): ClonePair {
  const sides = isRecord(duplicate) ? duplicate : {};
  return {
    first: nameOfSide(sides['firstFile'], run),
    second: nameOfSide(sides['secondFile'], run),
  };
}

function clonesOf(report: unknown, run: SpawnSyncReturns<string>): readonly ClonePair[] {
  const statistics = isRecord(report) ? report['statistics'] : undefined;
  const total = isRecord(statistics) ? statistics['total'] : undefined;
  const sources = isRecord(total) ? total['sources'] : undefined;
  const duplicates: unknown = isRecord(report) ? report['duplicates'] : undefined;
  if (typeof sources !== 'number' || !Number.isInteger(sources) || sources < 0) {
    return failure('jscpd wrote a malformed report', run);
  }
  if (!Array.isArray(duplicates)) return failure('jscpd wrote a malformed report', run);
  if (sources === 0) return failure('jscpd analysed no file', run);
  return duplicates.map((duplicate: unknown) => pairOf(duplicate, run));
}

function checkRun(run: SpawnSyncReturns<string>): void {
  if (run.error !== undefined) {
    const what = run.signal === null ? 'did not start' : 'did not finish';
    return failure(`jscpd ${what}: ${run.error.message}`, run);
  }
  if (run.status !== 0) return failure('jscpd failed', run);
}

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

export function pairsAmong(
  pairs: readonly ClonePair[],
  wanted: readonly ClonePair[],
): readonly ClonePair[] {
  return pairs.filter((pair) => wanted.some((other) => samePair(pair, other)));
}
