import { join, relative, sep } from 'node:path';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isAwaitExpression,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isNamespaceImport,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
} from 'typescript';
import type { CallExpression, Node } from 'typescript';
import type { Ports } from '../ports.ts';
import { BenchError } from './types.ts';
import type { Worktree } from './types.ts';

/** Runners the harness knows how to start and read. */
export type RunnerName = 'rstest' | 'vitest' | 'jest' | 'node-test' | 'mocha';

/** Status of one test in one run. */
export type TestStatus = 'passed' | 'failed' | 'skipped';

/** One test of a run. */
export interface TestCase {
  /** Stable id: file and full test name. */
  readonly id: string;
  readonly status: TestStatus;
  /** Median duration over the runs, in milliseconds. */
  readonly durationMs: number;
}

/** The runs of one side. */
export interface TestRun {
  readonly runner: RunnerName;
  /** How many times the suite ran. */
  readonly runs: number;
  /** Tests whose status was the same in every run, sorted by id. */
  readonly cases: readonly TestCase[];
  /** Ids of tests whose status changed between runs; excluded from `cases`. */
  readonly flaky: readonly string[];
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
}

/** One difference between two sides. */
export interface TestDifference {
  readonly id: string;
  readonly kind: 'status' | 'missing' | 'added';
  readonly before?: TestStatus;
  readonly after?: TestStatus;
}

/** Result of comparing two sides. */
export interface TestComparison {
  readonly equal: boolean;
  readonly differences: readonly TestDifference[];
  /** Flaky ids of both sides (excluded from the comparison), sorted and unique. */
  readonly flaky: readonly string[];
  /** 0 equal, 4 differences. */
  readonly exitCode: 0 | 4;
}

/** One assertion text that differs between the sides. */
export interface AssertionChange {
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

/** Result of the assertion check. */
export interface AssertionDiff {
  /** True when every assertion is the same or differs only where an Effect call was. */
  readonly unchanged: boolean;
  /** Changes that weaken or alter an assertion (a matcher, an argument, a removed or added assertion). */
  readonly changed: readonly AssertionChange[];
  /** Changes confined to sub-expressions that were Effect API calls; listed, not failed. */
  readonly allowed: readonly AssertionChange[];
}

/** How each runner is started: the command prefix and the flags that make it print a machine-readable result. */
interface RunnerSpec {
  readonly name: RunnerName;
  readonly command: string;
  readonly prefix: readonly string[];
  readonly flags: readonly string[];
}

const RUNNER_SPECS: Readonly<Record<RunnerName, RunnerSpec>> = {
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
function detectRunner(script: string): { spec: RunnerSpec; args: readonly string[] } | undefined {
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

interface Observed {
  readonly status: TestStatus;
  readonly durationMs: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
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
async function rootsOf(path: string, ports: Ports): Promise<readonly string[]> {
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

/** Tests of TAP output: `ok`/`not ok` lines, subtests indented by four spaces, `# SKIP`/`# TODO` directives. */
function readTap(text: string): Map<string, Observed> {
  const found = new Map<string, Observed>();
  const parents: string[] = [];
  let sawPlan = false;
  let last: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(TAP version|1\.\.\d+)/.test(line)) sawPlan = true;
    const timing = /^\s*duration_ms:\s*([\d.]+)/.exec(line);
    const known = last === undefined ? undefined : found.get(last);
    if (timing !== null && last !== undefined && known !== undefined) {
      found.set(last, { ...known, durationMs: Number(timing[1]) });
      continue;
    }
    const match = /^(\s*)(not ok|ok)\s+\d+\s*-?\s*(.*)$/.exec(line);
    if (match === null) continue;
    sawPlan = true;
    const depth = Math.floor((match[1] ?? '').length / 4);
    parents.length = depth;
    const directive = /#\s*(SKIP|TODO)\b/i.test(match[3] ?? '');
    const title = (match[3] ?? '').replace(/\s*#.*$/, '').trim();
    parents[depth] = title;
    const id = parents.join(' > ');
    found.set(id, {
      status: directive ? 'skipped' : match[2] === 'ok' ? 'passed' : 'failed',
      durationMs: 0,
    });
    last = id;
  }
  if (!sawPlan) throw new Error('no TAP lines in the output');
  return found;
}

function readOutput(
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

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Runs the project's own test script `runs` times in `side` and reads the machine-readable result; an unknown runner rejects with a `BenchError` (exit 2). */
export async function runTests(side: Worktree, runs: number, ports: Ports): Promise<TestRun> {
  const manifestPath = join(side.path, 'package.json');
  let script: string | undefined;
  try {
    const manifest: unknown = JSON.parse(await ports.fs.readText(manifestPath));
    const scripts = isRecord(manifest) ? manifest['scripts'] : undefined;
    const candidate = isRecord(scripts) ? scripts['test'] : undefined;
    script = typeof candidate === 'string' ? candidate : undefined;
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new BenchError('package/unreadable', 2, `cannot read ${manifestPath}: ${reason}`);
  }
  if (script === undefined) {
    throw new BenchError('script/missing', 2, `${manifestPath} has no \`test\` script`);
  }
  const detected = detectRunner(script);
  if (detected === undefined) {
    throw new BenchError(
      'runner/unknown',
      2,
      `the test script \`${script}\` does not name a known runner (rstest, vitest, jest, node --test, mocha)`,
    );
  }
  const { spec, args } = detected;
  const roots = await rootsOf(side.path, ports);
  const observations: Map<string, Observed>[] = [];
  for (let round = 0; round < runs; round += 1) {
    const result = await ports.exec.run(
      spec.command,
      [...spec.prefix, ...args, ...spec.flags],
      side.path,
    );
    try {
      observations.push(readOutput(spec.name, result.stdout, roots));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new BenchError(
        'output/unreadable',
        7,
        `cannot read the ${spec.name} result (exit ${String(result.code)}): ${reason}; ${result.stderr.trim().slice(0, 300)}`,
      );
    }
  }
  const everyId = new Set(observations.flatMap((observed) => [...observed.keys()]));
  const cases: TestCase[] = [];
  const flaky: string[] = [];
  for (const id of [...everyId].sort(compare)) {
    const seen = observations.map((observed) => observed.get(id));
    const first = seen[0];
    if (first === undefined || !seen.every((entry) => entry?.status === first.status)) {
      flaky.push(id);
      continue;
    }
    cases.push({
      id,
      status: first.status,
      durationMs: median(seen.map((entry) => entry?.durationMs ?? 0)),
    });
  }
  return {
    runner: spec.name,
    runs,
    cases,
    flaky,
    total: cases.length,
    passed: cases.filter((entry) => entry.status === 'passed').length,
    failed: cases.filter((entry) => entry.status === 'failed').length,
  };
}

/** Compares the sides by test id and status, ignoring flaky ids of either side. */
export function compareTests(before: TestRun, after: TestRun): TestComparison {
  const flaky = [...new Set([...before.flaky, ...after.flaky])].sort(compare);
  const skip = new Set(flaky);
  const beforeById = new Map(before.cases.map((entry) => [entry.id, entry] as const));
  const afterById = new Map(after.cases.map((entry) => [entry.id, entry] as const));
  const differences: TestDifference[] = [];
  for (const id of [...new Set([...beforeById.keys(), ...afterById.keys()])].sort(compare)) {
    if (skip.has(id)) continue;
    const was = beforeById.get(id);
    const now = afterById.get(id);
    if (was !== undefined && now === undefined) {
      differences.push({ id, kind: 'missing', before: was.status });
    } else if (was === undefined && now !== undefined) {
      differences.push({ id, kind: 'added', after: now.status });
    } else if (was !== undefined && now !== undefined && was.status !== now.status) {
      differences.push({ id, kind: 'status', before: was.status, after: now.status });
    }
  }
  return {
    equal: differences.length === 0,
    differences,
    flaky,
    exitCode: differences.length === 0 ? 0 : 4,
  };
}

// ---- assertions (HM-01, section 7.2) ----

/** Namespaces that count as Effect API when no import says otherwise. */
const EFFECT_NAMESPACES: readonly string[] = [
  'Effect',
  'Option',
  'Either',
  'Exit',
  'Duration',
  'Schedule',
  'Layer',
  'Cause',
  'Context',
  'Data',
  'Stream',
  'Chunk',
  'Fiber',
  'Ref',
  'Match',
  'Scope',
  'Metric',
  'Config',
  'Clock',
];

const ASSERTION_ROOT = /^(expect|assert\w*)$/;

/** The identifier at the start of a call or property chain, when there is one. */
function chainRoot(node: Node): string | undefined {
  let current: Node = node;
  for (;;) {
    if (isIdentifier(current)) return current.text;
    if (
      isCallExpression(current) ||
      isPropertyAccessExpression(current) ||
      isElementAccessExpression(current) ||
      isNonNullExpression(current) ||
      isParenthesizedExpression(current) ||
      isAwaitExpression(current)
    ) {
      current = current.expression;
    } else {
      return undefined;
    }
  }
}

/** True when `node` is the object of a larger call or property chain. */
function growsUpward(node: Node): boolean {
  const { parent } = node;
  return (
    (isPropertyAccessExpression(parent) && parent.expression === node) ||
    (isElementAccessExpression(parent) && parent.expression === node) ||
    (isCallExpression(parent) && parent.expression === node) ||
    (isNonNullExpression(parent) && parent.expression === node)
  );
}

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** An assertion call chain with the source ranges of the Effect API calls inside it. */
interface Assertion {
  readonly text: string;
  readonly masked: readonly (readonly [number, number])[];
}

function effectNames(source: Node): ReadonlySet<string> {
  const names = new Set(EFFECT_NAMESPACES);
  const visit = (node: Node): void => {
    if (
      isImportDeclaration(node) &&
      /^(effect|@effect\/)/.test(node.moduleSpecifier.getText().slice(1))
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && isNamespaceImport(bindings)) names.add(bindings.name.text);
      if (bindings !== undefined && isNamedImports(bindings)) {
        for (const element of bindings.elements) names.add(element.name.text);
      }
    }
    forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function assertionsOf(file: string, text: string): readonly Assertion[] {
  const source = createSourceFile(file, text, ScriptTarget.Latest, true);
  const names = effectNames(source);
  const found: Assertion[] = [];
  const collectMasks = (root: Node, base: number): readonly (readonly [number, number])[] => {
    const ranges: (readonly [number, number])[] = [];
    const walk = (node: Node): void => {
      if (isCallExpression(node)) {
        const rootName = chainRoot(node.expression);
        if (
          rootName !== undefined &&
          names.has(rootName) &&
          isPropertyAccessExpression(node.expression)
        ) {
          ranges.push([node.getStart() - base, node.getEnd() - base]);
          return;
        }
      }
      forEachChild(node, walk);
    };
    forEachChild(root, walk);
    return ranges;
  };
  const visit = (node: Node): void => {
    if (isCallExpression(node) && !growsUpward(node)) {
      const rootName = chainRoot(node);
      if (rootName !== undefined && ASSERTION_ROOT.test(rootName)) {
        const call: CallExpression = node;
        found.push({ text: call.getText(), masked: collectMasks(call, call.getStart()) });
      }
    }
    forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** True when `after` equals `before` except inside the masked ranges of `before`. */
function differsOnlyInMasks(before: Assertion, after: Assertion): boolean {
  if (before.masked.length === 0) return false;
  const segments: string[] = [];
  let cursor = 0;
  for (const [start, end] of before.masked) {
    segments.push(squash(before.text.slice(cursor, start)));
    cursor = end;
  }
  segments.push(squash(before.text.slice(cursor)));
  const target = squash(after.text);
  const first = segments[0] ?? '';
  const last = segments[segments.length - 1] ?? '';
  if (!target.startsWith(first)) return false;
  let position = first.length;
  for (const middle of segments.slice(1, -1)) {
    const found = target.indexOf(middle, position);
    if (found < 0) return false;
    position = found + middle.length;
  }
  return target.length - last.length >= position && target.endsWith(last);
}

/** Pairs two assertion lists in order: identical texts are kept as anchors (longest common subsequence), the gaps between anchors pair up. */
function align(
  before: readonly Assertion[],
  after: readonly Assertion[],
): readonly { before?: Assertion; after?: Assertion }[] {
  const rows = before.length + 1;
  const cols = after.length + 1;
  const table: number[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      const row = table[i] ?? [];
      row[j] =
        squash(before[i]?.text ?? '') === squash(after[j]?.text ?? '')
          ? (table[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(table[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const pairs: { before?: Assertion; after?: Assertion }[] = [];
  let i = 0;
  let j = 0;
  let gapBefore: Assertion[] = [];
  let gapAfter: Assertion[] = [];
  const flush = (): void => {
    const length = Math.max(gapBefore.length, gapAfter.length);
    for (let k = 0; k < length; k += 1) {
      const was = gapBefore[k];
      const now = gapAfter[k];
      pairs.push({
        ...(was === undefined ? {} : { before: was }),
        ...(now === undefined ? {} : { after: now }),
      });
    }
    gapBefore = [];
    gapAfter = [];
  };
  while (i < before.length || j < after.length) {
    const was = before[i];
    const now = after[j];
    if (was !== undefined && now !== undefined && squash(was.text) === squash(now.text)) {
      flush();
      i += 1;
      j += 1;
    } else if (
      was !== undefined &&
      (now === undefined || (table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0))
    ) {
      gapBefore.push(was);
      i += 1;
    } else if (now !== undefined) {
      gapAfter.push(now);
      j += 1;
    }
  }
  flush();
  return pairs;
}

/** Compares every `expect(...)` and `assert...(...)` call text of the test files (path to text) of both sides. */
export function assertionsUnchanged(
  beforeFiles: Readonly<Record<string, string>>,
  afterFiles: Readonly<Record<string, string>>,
): AssertionDiff {
  const changed: AssertionChange[] = [];
  const allowed: AssertionChange[] = [];
  const files = [...new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)])].sort(
    compare,
  );
  for (const file of files) {
    const before = assertionsOf(file, beforeFiles[file] ?? '');
    const after = assertionsOf(file, afterFiles[file] ?? '');
    for (const pair of align(before, after)) {
      const entry: AssertionChange = {
        file,
        before: squash(pair.before?.text ?? ''),
        after: squash(pair.after?.text ?? ''),
      };
      if (
        pair.before !== undefined &&
        pair.after !== undefined &&
        differsOnlyInMasks(pair.before, pair.after)
      ) {
        allowed.push(entry);
      } else {
        changed.push(entry);
      }
    }
  }
  return { unchanged: changed.length === 0, changed, allowed };
}
