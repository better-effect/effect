import { relative, sep } from 'node:path';
import type { Ports } from '../ports.ts';

/** Runners the harness knows how to start and read. */
export type RunnerName = 'rstest' | 'vitest' | 'jest' | 'node-test' | 'mocha';

/** Status of one test in one run. */
export type TestStatus = 'passed' | 'failed' | 'skipped';

/** How each runner is started: the command prefix and the flags that make it print a machine-readable result. */
export interface RunnerSpec {
  readonly name: RunnerName;
  readonly command: string;
  readonly prefix: readonly string[];
  readonly flags: readonly string[];
}

export const RUNNER_SPECS: Readonly<Record<RunnerName, RunnerSpec>> = {
  rstest: {
    name: 'rstest',
    command: 'pnpm',
    prefix: ['exec', 'rstest'],
    flags: ['--reporter=json'],
  },
  vitest: {
    name: 'vitest',
    command: 'pnpm',
    prefix: ['exec', 'vitest'],
    flags: ['--reporter=json'],
  },
  jest: { name: 'jest', command: 'pnpm', prefix: ['exec', 'jest'], flags: ['--json'] },
  mocha: {
    name: 'mocha',
    command: 'pnpm',
    prefix: ['exec', 'mocha'],
    flags: ['--reporter', 'json'],
  },
  'node-test': { name: 'node-test', command: 'node', prefix: [], flags: ['--test-reporter=tap'] },
};

/** Arguments of the project's own script that follow the runner name (for example `run` of `vitest run`). */
export function detectRunner(
  script: string,
): { spec: RunnerSpec; args: readonly string[] } | undefined {
  const [command = ''] = script.split(/&&|\|\||;|\|/);
  const tokens = command
    .trim()
    .split(/\s+/)
    .filter((token) => token !== '');
  const start = tokens.findIndex((token) => !/^\w+=/.test(token));
  const rest = start < 0 ? [] : tokens.slice(start);
  const [head = '', ...args] = rest;
  const base = head.slice(head.lastIndexOf('/') + 1);
  if (base === 'rstest' || base === 'vitest' || base === 'jest' || base === 'mocha') {
    return { spec: RUNNER_SPECS[base], args };
  }
  if (base === 'node' && args.includes('--test')) {
    return { spec: RUNNER_SPECS['node-test'], args };
  }
  return undefined;
}

export interface Observed {
  readonly status: TestStatus;
  readonly durationMs: number;
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number => (typeof value === 'number' ? value : 0);

function statusOf(raw: unknown): TestStatus {
  const text = asText(raw);
  if (text === 'passed' || text === 'pass') return 'passed';
  if (text === 'failed' || text === 'fail') return 'failed';
  return 'skipped';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('no JSON object in the output');
    return JSON.parse(text.slice(start, end + 1));
  }
}

/** The roots a runner may report files under: the side path and its symlink-resolved form. */
export async function rootsOf(path: string, ports: Ports): Promise<readonly string[]> {
  try {
    const real = (await ports.fs.realpath?.(path)) ?? path;
    return real === path ? [path] : [path, real];
  } catch {
    return [path];
  }
}

function relativeId(roots: readonly string[], file: string): string {
  const root = roots.find((candidate) => file.startsWith(candidate));
  const inside = root === undefined ? file : relative(root, file);
  return inside.split(sep).join('/');
}

/** Tests of a jest or vitest JSON result (`testResults[].assertionResults[]`). */
function readJestShape(
  data: Readonly<Record<string, unknown>>,
  root: readonly string[],
): Map<string, Observed> {
  const found = new Map<string, Observed>();
  for (const file of asArray(data['testResults'])) {
    if (!isRecord(file)) continue;
    for (const test of asArray(file['assertionResults'])) {
      if (!isRecord(test)) continue;
      const name = asText(test['fullName']) || asText(test['title']);
      found.set(`${relativeId(root, asText(file['name']))} > ${name}`, {
        status: statusOf(test['status']),
        durationMs: asNumber(test['duration']),
      });
    }
  }
  return found;
}

/** Tests of the rstest JSON reporter (`files[].results[]`, nested results included). */
function readRstestShape(data: Readonly<Record<string, unknown>>): Map<string, Observed> {
  const found = new Map<string, Observed>();
  const visit = (file: string, entries: readonly unknown[]): void => {
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      const name = asText(entry['fullName']) || asText(entry['name']);
      found.set(`${file} > ${name}`, {
        status: statusOf(entry['status']),
        durationMs: asNumber(entry['duration']),
      });
      visit(file, asArray(entry['results']));
    }
  };
  for (const file of asArray(data['files'])) {
    if (isRecord(file)) visit(asText(file['testPath']), asArray(file['results']));
  }
  return found;
}

/** Tests of the mocha JSON reporter (`tests[]` with `err` when failed, `pending` list for skipped). */
function readMochaShape(
  data: Readonly<Record<string, unknown>>,
  root: readonly string[],
): Map<string, Observed> {
  const found = new Map<string, Observed>();
  const pending = new Set(
    asArray(data['pending']).flatMap((test) => (isRecord(test) ? [asText(test['fullTitle'])] : [])),
  );
  for (const test of asArray(data['tests'])) {
    if (!isRecord(test)) continue;
    const title = asText(test['fullTitle']);
    const failed = isRecord(test['err']) && Object.keys(test['err']).length > 0;
    found.set(`${relativeId(root, asText(test['file']))} > ${title}`, {
      status: failed ? 'failed' : pending.has(title) ? 'skipped' : 'passed',
      durationMs: asNumber(test['duration']),
    });
  }
  return found;
}

const TAP_PLAN = /^\s*(TAP version|1\.\.\d+)/;
const TAP_TIMING = /^\s*duration_ms:\s*([\d.]+)/;
const TAP_RESULT = /^(\s*)(not ok|ok)\s+\d+\s*-?\s*(.*)$/;

interface TapState {
  readonly found: Map<string, Observed>;
  readonly parents: string[];
  sawPlan: boolean;
  last: string | undefined;
}

/** A `duration_ms:` line gives the duration of the test read just before it. */
function applyTapTiming(state: TapState, line: string): boolean {
  const timing = TAP_TIMING.exec(line);
  const known = state.last === undefined ? undefined : state.found.get(state.last);
  if (timing === null || state.last === undefined || known === undefined) return false;
  state.found.set(state.last, { ...known, durationMs: Number(timing[1]) });
  return true;
}

function tapStatus(word: string | undefined, text: string): TestStatus {
  if (/#\s*(SKIP|TODO)\b/i.test(text)) return 'skipped';
  return word === 'ok' ? 'passed' : 'failed';
}

/** An `ok` or `not ok` line: the nesting depth is the indent divided by four. */
function applyTapResult(state: TapState, match: RegExpExecArray): void {
  state.sawPlan = true;
  const depth = Math.floor((match[1] ?? '').length / 4);
  const text = match[3] ?? '';
  state.parents.length = depth;
  state.parents[depth] = text.replace(/\s*#.*$/, '').trim();
  const id = state.parents.join(' > ');
  state.found.set(id, { status: tapStatus(match[2], text), durationMs: 0 });
  state.last = id;
}

/** Tests of TAP output: `ok`/`not ok` lines, subtests indented by four spaces, `# SKIP`/`# TODO` directives. */
function readTap(text: string): Map<string, Observed> {
  const state: TapState = { found: new Map(), parents: [], sawPlan: false, last: undefined };
  for (const line of text.split(/\r?\n/)) {
    if (TAP_PLAN.test(line)) state.sawPlan = true;
    if (applyTapTiming(state, line)) continue;
    const match = TAP_RESULT.exec(line);
    if (match !== null) applyTapResult(state, match);
  }
  if (!state.sawPlan) throw new Error('no TAP lines in the output');
  return state.found;
}

/** Reads the machine-readable result of `runner`; `root` are the paths a runner may report files under. */
export function readOutput(
  runner: RunnerName,
  stdout: string,
  root: readonly string[],
): Map<string, Observed> {
  if (runner === 'node-test') return readTap(stdout);
  const data = parseJson(stdout);
  if (!isRecord(data)) throw new Error('the result is not a JSON object');
  if (runner === 'rstest') return readRstestShape(data);
  if (runner === 'mocha') return readMochaShape(data, root);
  return readJestShape(data, root);
}

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
