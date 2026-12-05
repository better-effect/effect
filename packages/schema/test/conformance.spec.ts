import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, settle } from '@better-effect/core';
import { describe, expect, it, onTestFinished } from '@rstest/core';
import { decode } from '../src/index.ts';
import { EXPECTED, SUITE_FAMILIES } from './support/conformance-cases.ts';
import type { CaseSummary, ChildFamily, ChildReport, Family } from './support/conformance-cases.ts';
import { validator } from './support/validators.ts';

const CHILD_TIMEOUT_MS = 30_000;
const SCHEMA_DIR = join(import.meta.dirname, '..');
const CHILD_PATH = join(import.meta.dirname, 'support', 'conformance-child.ts');
const NON_GENERATING = 'z.config({ jitless: true })';
const LABELS: Record<Family, string> = { zod: 'zod', 'zod-mini': 'zod/mini' };
const ENTRY_NAMES = ['decode', 'encode', 'codec', 'jsonSchema', 'ParseError', 'formatIssues'];

const TABLE: readonly (readonly [string, string, string, string])[] = [
  ['K01', 'D-32', '[regression] ', 'a matching object decodes to its value'],
  ['K02', 'D-32', '[regression] ', 'a transforming schema yields its output'],
  ['K03', 'DL-132', '[regression] ', 'a wrong object is a ParseError with the paths of its issues'],
  ['K04', 'DL-132', '[regression] ', 'rejected input stays out of the error'],
  ['K05', 'DL-132', '[regression] ', 'a throwing refinement is a defect'],
  ['K06', 'D-32', '[regression] ', 'an asynchronous refinement is awaited'],
  [
    'K07',
    'B-SchemaParser-schema04-01',
    '[regression] ',
    'building runs nothing, every run validates',
  ],
  [
    'K08',
    'B-SchemaParser-schema05-02',
    '[regression] ',
    'look-alike values pass through untouched',
  ],
  ['K09', 'B-SchemaParser-schema05-04', '[regression] ', 'ParseError through settle and run'],
  ['K10', 'B-SchemaParser-schema04-03', '[regression] ', 'a set of objects decodes to a new set'],
  [
    'K11',
    'B-SchemaParser-schema04-03',
    '[regression] ',
    'a set with a wrong member is a ParseError',
  ],
  ['K12', 'B-SchemaParser-schema04-02', '[regression] ', 'optional keys stay absent or stay'],
  ['K13', 'DL-132', '[regression] ', 'an already aborted run never calls the validator'],
  ['K14', 'PC-049', '[regression] ', 'encoding through a codec is a stable round trip'],
  ['K15', 'D-32', '[regression] ', 'a value that cannot be encoded is a ParseError'],
  ['K16', 'DL-132', '[regression] ', 'a throwing encode function is a defect'],
  ['K17', 'DL-132', '[regression] ', 'an abort during validation ends the run first'],
  ['K18', 'B-SchemaParser-schema05-02', '', 'a thenable output is not awaited'],
];

const MATRIX: readonly (readonly [string, Family, string])[] = SUITE_FAMILIES.flatMap((family) =>
  TABLE.map(
    ([id, source, label, title]) =>
      [`[${id}] [${source}] ${label}${family}: ${title}`, family, id] as const,
  ),
);

const CASE_KINDS: readonly unknown[] = ['ok', 'failure', 'defect', 'aborted'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCaseSummary(value: unknown): value is CaseSummary {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    CASE_KINDS.includes(value['kind']) &&
    (value['errorName'] === undefined || typeof value['errorName'] === 'string') &&
    (value['issuePaths'] === undefined || Array.isArray(value['issuePaths'])) &&
    (value['checks'] === undefined || isRecord(value['checks']))
  );
}

function isChildReport(value: unknown): value is ChildReport {
  return (
    isRecord(value) &&
    (value['codegen'] === 'allowed' || value['codegen'] === 'blocked') &&
    typeof value['jitless'] === 'boolean' &&
    Array.isArray(value['summaries']) &&
    value['summaries'].every(isCaseSummary)
  );
}

interface ChildOptions {
  readonly disallowCodegen: boolean;
  readonly setup?: string;
}

function runChild(family: ChildFamily, options: ChildOptions): ChildReport {
  const done = spawnSync(
    process.execPath,
    [
      ...(options.disallowCodegen ? ['--disallow-code-generation-from-strings'] : []),
      '--conditions=@better-effect/source',
      CHILD_PATH,
      family,
      ...(options.setup === undefined ? [] : ['--setup', options.setup]),
    ],
    {
      cwd: SCHEMA_DIR,
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS,
      env: { ...process.env, NODE_OPTIONS: '' },
    },
  );
  expect(done.status, done.stderr).toBe(0);
  const parsed: unknown = JSON.parse(done.stdout);
  assert(isChildReport(parsed), `the child of ${family} printed no report: ${done.stdout}`);
  return parsed;
}

const reports = new Map<string, ChildReport>();

function sharedRun(family: Family, disallowCodegen: boolean): ChildReport {
  const key = `${family} ${String(disallowCodegen)}`;
  const known = reports.get(key);
  if (known !== undefined) return known;
  const report = runChild(family, { disallowCodegen });
  reports.set(key, report);
  return report;
}

function summaryOf(summaries: readonly CaseSummary[], id: string): CaseSummary | undefined {
  return summaries.find((entry) => entry.id === id);
}

function readme(): string {
  return readFileSync(join(SCHEMA_DIR, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
}

function section(text: string, heading: string): string {
  const level = heading.indexOf(' ');
  const lines = text.split('\n');
  expect(lines, `README.md has no "${heading}" heading`).toContain(heading);
  const rest = lines.slice(lines.indexOf(heading) + 1);
  let fenced = false;
  const end = rest.findIndex((line) => {
    if (line.startsWith('```')) fenced = !fenced;
    const marks = /^(#+) /.exec(line)?.[1];
    return !fenced && marks !== undefined && marks.length <= level;
  });
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

function setupBlock(label: string): string {
  const under = section(section(readme(), '## Validators'), `### ${label}`);
  const blocks = [...under.matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
  expect(blocks, `README.md needs exactly one ts block under "### ${label}"`).toHaveLength(1);
  return blocks[0]?.[1] ?? '';
}

function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) =>
      line
        .trim()
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.replaceAll('`', '').trim()),
    );
}

function pinnedZod(): string {
  const manifest: unknown = JSON.parse(readFileSync(join(SCHEMA_DIR, 'package.json'), 'utf8'));
  assert(
    isRecord(manifest) && isRecord(manifest['devDependencies']),
    'package.json has no devDependencies',
  );
  const zod = manifest['devDependencies']['zod'];
  assert(typeof zod === 'string', 'package.json does not pin zod');
  return zod;
}

describe('the case table without code generation', () => {
  it.each(MATRIX)(
    '%s',
    (_name, family, id) => {
      const expected = summaryOf(EXPECTED, id);
      expect(expected).toBeDefined();
      expect(summaryOf(sharedRun(family, true).summaries, id)).toEqual(expected);
    },
    CHILD_TIMEOUT_MS,
  );
});

describe('the code generation mode', () => {
  it.each(SUITE_FAMILIES)(
    '[AC2] [B-SchemaParser-schema04-05] [regression] %s: forbidding code generation changes no result',
    (family) => {
      const open = sharedRun(family, false);
      const banned = sharedRun(family, true);
      expect([open.codegen, banned.codegen]).toEqual(['allowed', 'blocked']);
      expect([open.jitless, banned.jitless]).toEqual([false, false]);
      expect(open.summaries).toEqual(banned.summaries);
    },
    CHILD_TIMEOUT_MS,
  );

  it(
    '[AC4] [QS-59] [regression] a validator that generates code cannot pass the suite',
    () => {
      const report = runChild('codegen-fixture', { disallowCodegen: true });
      expect(report.codegen).toBe('blocked');
      expect(report.summaries).toHaveLength(1);
      const summary = summaryOf(report.summaries, 'K01');
      expect(summary).toMatchObject({ kind: 'defect', errorName: 'EvalError' });
      expect(summary).not.toEqual(summaryOf(EXPECTED, 'K01'));
    },
    CHILD_TIMEOUT_MS,
  );
});

describe('the README', () => {
  it.each(SUITE_FAMILIES)(
    '[AC6] [Q-B-schema01-01] %s: the documented setup runs the whole table without code generation',
    (family) => {
      const label = LABELS[family];
      const block = setupBlock(label);
      expect(block).toContain(`from '${label}'`);
      expect(block).toContain(NON_GENERATING);
      mkdirSync(join(SCHEMA_DIR, 'out-tsc'), { recursive: true });
      const dir = mkdtempSync(join(SCHEMA_DIR, 'out-tsc', 'conformance-setup-'));
      onTestFinished(() => {
        rmSync(dir, { recursive: true, force: true });
      });
      const setup = join(dir, 'setup.ts');
      writeFileSync(setup, block);
      const report = runChild(family, { disallowCodegen: true, setup });
      expect(report.codegen).toBe('blocked');
      expect(report.jitless).toBe(true);
      expect(report.summaries).toEqual(EXPECTED);
    },
    CHILD_TIMEOUT_MS,
  );

  it.each(SUITE_FAMILIES)(
    '[AC6] [Q-B-schema01-01] %s: the README lists the family, its version and its mode',
    (family) => {
      const rows = tableRows(section(readme(), '## Validators')).filter(
        (cells) => cells[0] === LABELS[family],
      );
      expect(rows).toHaveLength(1);
      const row = (rows[0] ?? []).join(' | ');
      expect(row).toContain(pinnedZod());
      expect(row).toContain(NON_GENERATING);
    },
  );

  it('[AC6] [Q-B-schema01-01] the README drops the skeleton lines and names the real entry', () => {
    const text = readme();
    expect(text).not.toContain('Status: skeleton — no public API yet');
    expect(text).not.toContain('(empty)');
    const entry = tableRows(text).find((cells) => cells[0] === '@better-effect/schema');
    const contents = (entry ?? []).slice(1).join(' ');
    for (const name of ENTRY_NAMES) {
      expect(contents).toMatch(new RegExp(`\\b${name}\\b`));
    }
  });
});

describe('an abort after the result was chosen', () => {
  function abortingValidator(controller: AbortController) {
    return validator<unknown, string>(() => ({
      get value() {
        controller.abort(new Error('sentinel'));
        return 'ordinary';
      },
    }));
  }

  it('[AC7a] [DL-132] [regression] it does not change the result', async () => {
    const direct = new AbortController();
    const result = await run(
      decode(abortingValidator(direct))('in'),
      {},
      { signal: direct.signal },
    );
    expect(direct.signal.aborted).toBe(true);
    expect(result).toEqual({ kind: 'ok', value: 'ordinary' });
    const settled = new AbortController();
    const outcome = await run(
      settle(decode(abortingValidator(settled))('in')),
      {},
      { signal: settled.signal },
    );
    expect(settled.signal.aborted).toBe(true);
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'ok', value: 'ordinary' } });
  });
});
