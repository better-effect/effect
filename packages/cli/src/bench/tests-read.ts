import { relative, sep } from 'node:path';
import { NamedError, op, panic, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import { settledRealPath } from './search-benches.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

class RunnerOutputError extends NamedError('RunnerOutputError')<{ readonly message: string }> {}

export type RunnerName = 'rstest' | 'vitest' | 'jest' | 'node-test' | 'mocha';

export type TestStatus = 'passed' | 'failed' | 'skipped';

export interface RunnerSpec {
  readonly name: RunnerName;
  readonly command: string;
  readonly prefix: readonly string[];
  readonly flags: readonly string[];
}

export const RUNNER_SPECS: Readonly<Record<RunnerName, RunnerSpec>> = Object.freeze({
  rstest: Object.freeze({
    name: 'rstest',
    command: 'pnpm',
    prefix: Object.freeze(['exec', 'rstest']),
    flags: Object.freeze(['--reporter=json']),
  }),
  vitest: Object.freeze({
    name: 'vitest',
    command: 'pnpm',
    prefix: Object.freeze(['exec', 'vitest']),
    flags: Object.freeze(['--reporter=json']),
  }),
  jest: Object.freeze({
    name: 'jest',
    command: 'pnpm',
    prefix: Object.freeze(['exec', 'jest']),
    flags: Object.freeze(['--json']),
  }),
  mocha: Object.freeze({
    name: 'mocha',
    command: 'pnpm',
    prefix: Object.freeze(['exec', 'mocha']),
    flags: Object.freeze(['--reporter', 'json']),
  }),
  'node-test': Object.freeze({
    name: 'node-test',
    command: 'node',
    prefix: Object.freeze([]),
    flags: Object.freeze(['--test-reporter=tap']),
  }),
});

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
  readonly duration: number;
}

const asArray = (value: unknown): readonly unknown[] => (isArray(value) ? value : []);
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number => (typeof value === 'number' ? value : 0);

function statusOf(raw: unknown): TestStatus {
  const text = asText(raw);
  if (text === 'passed' || text === 'pass') return 'passed';
  if (text === 'failed' || text === 'fail') return 'failed';
  return 'skipped';
}

function parseJSON(text: string): unknown {
  const whole = settleSync((): unknown => JSON.parse(text));
  if (whole.kind === 'ok') return whole.value;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return panic(new RunnerOutputError({ message: 'no JSON object in the output' }));
  }
  return JSON.parse(text.slice(start, end + 1));
}

export const rootsOf = (path: string, ports: Ports): Op<readonly string[]> =>
  op('rootsOf')(async (ctx): Promise<readonly string[]> => {
    const real = await ctx.use(settledRealPath(ports, path));
    if (real.kind === 'aborted') return panic(real.reason);
    return real.kind === 'ok' && real.value !== path ? [path, real.value] : [path];
  });

function relativeId(roots: readonly string[], file: string): string {
  const root = roots.find((candidate) => file.startsWith(candidate));
  const inside = root === undefined ? file : relative(root, file);
  return inside.split(sep).join('/');
}

function readJestShape(
  data: Readonly<Record<string, unknown>>,
  root: readonly string[],
): Map<string, Observed> {
  const found = new Map<string, Observed>();
  for (const file of asArray(data['testResults'])) {
    if (!isRecord(file)) continue;
    for (const test of asArray(file['assertionResults'])) {
      if (!isRecord(test)) continue;
      const fullName = asText(test['fullName']);
      const name = fullName === '' ? asText(test['title']) : fullName;
      found.set(`${relativeId(root, asText(file['name']))} > ${name}`, {
        status: statusOf(test['status']),
        duration: asNumber(test['duration']),
      });
    }
  }
  return found;
}

function readRstestShape(data: Readonly<Record<string, unknown>>): Map<string, Observed> {
  const found = new Map<string, Observed>();
  const visit = (file: string, entries: readonly unknown[]): void => {
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      const fullName = asText(entry['fullName']);
      const name = fullName === '' ? asText(entry['name']) : fullName;
      found.set(`${file} > ${name}`, {
        status: statusOf(entry['status']),
        duration: asNumber(entry['duration']),
      });
      visit(file, asArray(entry['results']));
    }
  };
  for (const file of asArray(data['files'])) {
    if (isRecord(file)) visit(asText(file['testPath']), asArray(file['results']));
  }
  return found;
}

function mochaStatus(failed: boolean, skipped: boolean): TestStatus {
  if (failed) return 'failed';
  return skipped ? 'skipped' : 'passed';
}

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
      status: mochaStatus(failed, pending.has(title)),
      duration: asNumber(test['duration']),
    });
  }
  return found;
}

const TAP_PLAN = Object.freeze(/^\s*(TAP version|1\.\.\d+)/);
const TAP_TIMING = Object.freeze(/^\s*duration_ms:\s*([\d.]+)/);
const TAP_RESULT = Object.freeze(/^(\s*)(not ok|ok)\s+\d+\s*-?\s*(.*)$/);

interface TapState {
  readonly found: Map<string, Observed>;
  readonly parents: string[];
  sawPlan: boolean;
  last: string | undefined;
}

function applyTapTiming(state: TapState, line: string): boolean {
  const timing = TAP_TIMING.exec(line);
  const known = state.last === undefined ? undefined : state.found.get(state.last);
  if (timing === null || state.last === undefined || known === undefined) return false;
  state.found.set(state.last, { ...known, duration: Number(timing[1]) });
  return true;
}

function tapStatus(word: string | undefined, text: string): TestStatus {
  if (/#\s*(SKIP|TODO)\b/i.test(text)) return 'skipped';
  return word === 'ok' ? 'passed' : 'failed';
}

function applyTapResult(state: TapState, match: RegExpExecArray): void {
  state.sawPlan = true;
  const depth = Math.floor((match[1] ?? '').length / 4);
  const text = match[3] ?? '';
  state.parents.length = depth;
  state.parents[depth] = text.replace(/\s*#.*$/, '').trim();
  const id = state.parents.join(' > ');
  state.found.set(id, { status: tapStatus(match[2], text), duration: 0 });
  state.last = id;
}

function readTap(text: string): Map<string, Observed> {
  const state: TapState = { found: new Map(), parents: [], sawPlan: false, last: undefined };
  for (const line of text.split(/\r?\n/)) {
    if (TAP_PLAN.test(line)) state.sawPlan = true;
    if (applyTapTiming(state, line)) continue;
    const match = TAP_RESULT.exec(line);
    if (match !== null) applyTapResult(state, match);
  }
  if (!state.sawPlan) {
    return panic(new RunnerOutputError({ message: 'no TAP lines in the output' }));
  }
  return state.found;
}

export function readOutput(
  runner: RunnerName,
  stdout: string,
  root: readonly string[],
): Map<string, Observed> {
  if (runner === 'node-test') return readTap(stdout);
  const data = parseJSON(stdout);
  if (!isRecord(data)) {
    return panic(new RunnerOutputError({ message: 'the result is not a JSON object' }));
  }
  if (runner === 'rstest') return readRstestShape(data);
  if (runner === 'mocha') return readMochaShape(data, root);
  return readJestShape(data, root);
}

export const compare = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};
